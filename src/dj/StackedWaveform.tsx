import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useNotify } from "@/notifications/NotificationsContext";
import { useEffect, useRef, useState } from "react";
import type { DeckData } from "./Deck/Context";

const PIXELS_PER_SECOND = 100;
const POLL_INTERVAL_MS = 250;
const BYTES_PER_BLOCK = 7;
const FALLBACK_SEGMENT_SECONDS = 16;

type BeatGrid = {
    bpm: number;
    beats: number[];
    downbeats: number[];
    confidence: number;
};

type TrackAnalysisMeta = {
    hash: string;
    duration: number;
    status: "ready" | "analyzing";
    sample_rate: number;
    level_block_sizes: number[];
    level_block_counts: number[];
};

type WaveChunk = {
    hash: string;
    level: number;
    startBlock: number;
    count: number;
    bytes: Uint8Array;
};

type DeckEventPayload = DeckData;

const EMPTY_DECK: DeckData = {
    id: 0,
    playback: 0,
    playback_rate: 1,
    playing: false,
    track: null,
};

function isSameDeckSnapshot(a: DeckData, b: DeckData) {
    return (
        a.id === b.id &&
        (a.track?.path ?? null) === (b.track?.path ?? null) &&
        (a.track?.duration ?? 0) === (b.track?.duration ?? 0) &&
        (a.track?.bpm ?? 0) === (b.track?.bpm ?? 0)
    );
}

function decodeBlock(chunk: Uint8Array, i: number) {
    const pos = i * BYTES_PER_BLOCK;
    if (pos + BYTES_PER_BLOCK > chunk.length) {
        return { min: 0, max: 0, low: 0, mid: 0, high: 0 };
    }
    const minRaw = chunk[pos] | (chunk[pos + 1] << 8);
    const maxRaw = chunk[pos + 2] | (chunk[pos + 3] << 8);
    const minI16 = minRaw > 0x7fff ? minRaw - 0x10000 : minRaw;
    const maxI16 = maxRaw > 0x7fff ? maxRaw - 0x10000 : maxRaw;
    return {
        min: minI16 / 32767,
        max: maxI16 / 32767,
        low: chunk[pos + 4] / 255,
        mid: chunk[pos + 5] / 255,
        high: chunk[pos + 6] / 255,
    };
}

function concatUint8(a: Uint8Array, b: Uint8Array) {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
}

function pickLevel(meta: TrackAnalysisMeta, secondsPerPixel: number) {
    let best = 0;
    let bestError = Number.POSITIVE_INFINITY;
    for (let i = 0; i < meta.level_block_sizes.length; i += 1) {
        const blockSeconds = meta.level_block_sizes[i] / meta.sample_rate;
        const error = Math.abs(blockSeconds - secondsPerPixel);
        if (error < bestError) {
            bestError = error;
            best = i;
        }
    }
    return best;
}

export function StackedWaveform({ deck }: { deck: number }) {
    const notify = useNotify();
    const [data, setData] = useState<DeckData>({ ...EMPTY_DECK, id: deck });
    const [size, setSize] = useState({ width: 0, height: 0 });
    const [analysis, setAnalysis] = useState<TrackAnalysisMeta | null>(null);
    const [beatgrid, setBeatgrid] = useState<BeatGrid | null>(null);
    const [chunk, setChunk] = useState<WaveChunk | null>(null);
    const [loading, setLoading] = useState(false);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const transportRef = useRef({
        playback: 0,
        playbackRate: 1,
        playing: false,
        duration: 0,
        syncTs: performance.now(),
    });
    const visualPlaybackRef = useRef(0);
    const trackPathRef = useRef<string | null>(null);
    const currentHashRef = useRef<string | null>(null);
    const trackPath = data.track?.path ?? null;
    const trackDuration = data.track?.duration ?? 0;
    const trackBpm = data.track?.bpm ?? 0;
    const playbackRate = Math.max(0, data.playback_rate ?? 1);

    useEffect(() => {
        let cancelled = false;
        const fetchDeck = async () => {
            try {
                const next = await invoke<DeckData | null>("get_deck", { id: deck });
                if (!next || cancelled) return;
                setData((prev) => (isSameDeckSnapshot(prev, next) ? prev : next));
                const now = performance.now();
                const prev = transportRef.current;
                const nextPlayback = next.playback ?? 0;
                const nextPlaybackRate = next.playback_rate ?? prev.playbackRate ?? 1;
                const nextPlaying = Boolean(next.playing);
                const nextTrackPath = next.track?.path ?? null;
                const prevTrackPath = trackPathRef.current;
                const trackChanged = prevTrackPath !== nextTrackPath;
                trackPathRef.current = nextTrackPath;

                // `get_deck` can report stale playback while playing.
                // Keep local clock unless snapshot is coherent or state changed.
                if (trackChanged || prev.playing !== nextPlaying) {
                    transportRef.current = {
                        playback: nextPlayback,
                        playbackRate: nextPlaybackRate,
                        playing: nextPlaying,
                        duration: next.track?.duration ?? 0,
                        syncTs: now,
                    };
                } else if (!nextPlaying) {
                    transportRef.current = {
                        playback: nextPlayback,
                        playbackRate: nextPlaybackRate,
                        playing: false,
                        duration: next.track?.duration ?? 0,
                        syncTs: now,
                    };
                } else {
                    const predictedNow = prev.playback + (now - prev.syncTs) / 1000 * prev.playbackRate;
                    const drift = Math.abs(nextPlayback - predictedNow);
                    const staleBackJump = nextPlayback + 0.2 < predictedNow;
                    if (!staleBackJump && drift > 0.35) {
                        transportRef.current = {
                            playback: nextPlayback,
                            playbackRate: nextPlaybackRate,
                            playing: true,
                            duration: next.track?.duration ?? 0,
                            syncTs: now,
                        };
                    }
                }
                if (!next.playing) {
                    visualPlaybackRef.current = next.playback ?? 0;
                }
            } catch (e) {
                if (!cancelled) {
                    const message = e instanceof Error ? e.message : String(e);
                    notify({ message, kind: "error" });
                }
            }
        };
        fetchDeck();
        const timer = window.setInterval(fetchDeck, POLL_INTERVAL_MS);

        let unlisten: (() => void) | null = null;
        listen<DeckEventPayload>("deck_state_changed", (event) => {
            if (cancelled) return;
            const payload = event.payload;
            if (!payload || payload.id !== deck) return;
            setData((prev) => (isSameDeckSnapshot(prev, payload) ? prev : payload));
            const now = performance.now();
            transportRef.current = {
                playback: payload.playback ?? 0,
                playbackRate: payload.playback_rate ?? transportRef.current.playbackRate ?? 1,
                playing: Boolean(payload.playing),
                duration: payload.track?.duration ?? 0,
                syncTs: now,
            };
            if (!payload.playing) {
                visualPlaybackRef.current = payload.playback ?? 0;
            }
        }).then((stop) => {
            unlisten = stop;
        });

        return () => {
            cancelled = true;
            window.clearInterval(timer);
            if (unlisten) unlisten();
        };
    }, [deck, notify]);

    useEffect(() => {
        let raf = 0;
        const animate = () => {
            const state = transportRef.current;
            if (state.playing) {
                const elapsed = (performance.now() - state.syncTs) / 1000;
                const next = state.playback + elapsed * state.playbackRate;
                visualPlaybackRef.current = Math.min(next, Math.max(0, state.duration));
            }
            raf = window.requestAnimationFrame(animate);
        };
        raf = window.requestAnimationFrame(animate);
        return () => window.cancelAnimationFrame(raf);
    }, []);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const observer = new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (!rect) return;
            setSize({
                width: Math.max(0, Math.floor(rect.width)),
                height: Math.max(0, Math.floor(rect.height)),
            });
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        setAnalysis(null);
        setBeatgrid(null);
        setChunk(null);

        const path = trackPath;
        if (!path) return;

        let cancelled = false;
        setLoading(true);

        const fetchAnalysis = async () => {
            try {
                const meta = await invoke<TrackAnalysisMeta>("analyze_track", { path });
                if (cancelled) return;
                currentHashRef.current = meta.hash;
                if (meta.status === "ready") {
                    setAnalysis(meta);
                    const grid = await invoke<BeatGrid>("get_beatgrid", { hash: meta.hash });
                    if (!cancelled) setBeatgrid(grid);
                    setLoading(false);
                } else {
                    setLoading(true);
                }
            } catch (e) {
                if (!cancelled) {
                    const message = e instanceof Error ? e.message : String(e);
                    notify({ message, kind: "error" });
                    setLoading(false);
                }
            }
        };

        fetchAnalysis();

        let unlisten: (() => void) | null = null;
        listen<{ hash: string }>("analysis_ready", async (event) => {
            if (cancelled) return;
            const currentHash = currentHashRef.current;
            if (!currentHash || event.payload.hash !== currentHash) return;
            try {
                const meta = await invoke<TrackAnalysisMeta>("analyze_track", { path });
                if (cancelled) return;
                if (meta.status === "ready") {
                    setAnalysis(meta);
                    const grid = await invoke<BeatGrid>("get_beatgrid", { hash: meta.hash });
                    if (!cancelled) {
                        setBeatgrid(grid);
                        setLoading(false);
                    }
                }
            } catch {
                // silent
            }
        }).then((stop) => {
            unlisten = stop;
        });

        return () => {
            cancelled = true;
            if (unlisten) unlisten();
        };
    }, [trackPath, notify]);

    useEffect(() => {
        if (!analysis || size.width <= 0 || !trackPath) return;
        const duration = trackDuration > 0 ? trackDuration : analysis.duration;
        if (duration <= 0) return;

        const secondsPerPixel = playbackRate > 0
            ? playbackRate / PIXELS_PER_SECOND
            : 1 / PIXELS_PER_SECOND;
        const level = pickLevel(analysis, secondsPerPixel);
        const blockSeconds = analysis.level_block_sizes[level] / analysis.sample_rate;
        if (!Number.isFinite(blockSeconds) || blockSeconds <= 0) return;

        const totalBlocks = analysis.level_block_counts[level] ?? 0;
        if (totalBlocks <= 0) {
            setChunk(null);
            return;
        }

        let cancelled = false;
        (async () => {
            const bpm = beatgrid?.bpm && beatgrid.bpm > 0 ? beatgrid.bpm : trackBpm;
            const segmentSeconds = bpm && bpm > 0 ? (60 / bpm) * 16 : FALLBACK_SEGMENT_SECONDS; // 4 compases
            const segmentBlocks = Math.max(8, Math.ceil(segmentSeconds / blockSeconds));
            let accumulated = new Uint8Array(0);

            for (let start = 0; start < totalBlocks; start += segmentBlocks) {
                const count = Math.min(segmentBlocks, totalBlocks - start);
                try {
                    const bytes = await invoke<number[]>("get_waveform_chunk", {
                        hash: analysis.hash,
                        level,
                        startBlock: start,
                        blockCount: count,
                    });
                    if (cancelled) return;
                    accumulated = concatUint8(accumulated, Uint8Array.from(bytes));
                    setChunk({
                        hash: analysis.hash,
                        level,
                        startBlock: 0,
                        count: start + count,
                        bytes: accumulated,
                    });
                    await new Promise((resolve) => window.setTimeout(resolve, 0));
                } catch (e) {
                    if (!cancelled) {
                        const message = e instanceof Error ? e.message : String(e);
                        notify({ message, kind: "error" });
                    }
                    break;
                }
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [analysis, beatgrid?.bpm, trackPath, trackBpm, trackDuration, size.width, playbackRate, notify]);

    useEffect(() => {
        if (!canvasRef.current || size.width <= 0 || size.height <= 0) return;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        let raf = 0;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.floor(size.width * dpr));
        canvas.height = Math.max(1, Math.floor(size.height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const draw = () => {
            ctx.clearRect(0, 0, size.width, size.height);

            const bg = ctx.createLinearGradient(0, 0, 0, size.height);
            bg.addColorStop(0, "#030811");
            bg.addColorStop(1, "#020409");
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, size.width, size.height);

            if (trackPath && analysis && chunk) {
                const duration = trackDuration > 0 ? trackDuration : analysis.duration;
                if (duration > 0) {
                    const renderRate = Math.max(0, transportRef.current.playbackRate);
                    const effectiveRate = renderRate > 0 ? renderRate : 1e-6;
                    const middleY = size.height / 2;
                    // Keep waveform slightly shorter so beat/bar lines stand taller.
                    const halfHeight = Math.max(1, (size.height / 2 - 1) * 0.78);
                    const centerTime = visualPlaybackRef.current;
                    const centerX = size.width / 2;
                    const blockSeconds = analysis.level_block_sizes[chunk.level] / analysis.sample_rate;

                    for (let x = 0; x < size.width; x += 1) {
                        const secondsFromCenter = (x - centerX) / PIXELS_PER_SECOND;
                        const time = centerTime + secondsFromCenter * effectiveRate;
                        const blockPos = time / blockSeconds - chunk.startBlock;
                        if (blockPos < 0 || blockPos > chunk.count - 1) continue;

                        const i = Math.round(blockPos);
                        const b = decodeBlock(chunk.bytes, i);

                        const min = b.min;
                        const max = b.max;
                        const low = b.low;
                        const mid = b.mid;
                        const high = b.high;

                        const outerTop = middleY + min * halfHeight;
                        const outerBottom = middleY + max * halfHeight;
                        const xPos = x + 0.5;

                        const color = `rgb(${Math.floor((mid + high * 0.8) * 255)}, ${Math.floor(
                            (high * 0.9 + low * 0.2) * 255
                        )}, ${Math.floor((low + high * 0.2) * 255)})`;

                        ctx.strokeStyle = color;
                        ctx.beginPath();
                        ctx.moveTo(xPos, outerTop);
                        ctx.lineTo(xPos, outerBottom);
                        ctx.stroke();

                        ctx.strokeStyle = `rgba(255,255,255,${0.2 + high * 0.6})`;
                        ctx.beginPath();
                        ctx.moveTo(xPos, middleY - (outerBottom - middleY) * 0.45);
                        ctx.lineTo(xPos, middleY + (middleY - outerTop) * 0.45);
                        ctx.stroke();
                    }

                    if (beatgrid) {
                        for (const beat of beatgrid.beats) {
                            const x = centerX + ((beat - centerTime) / effectiveRate) * PIXELS_PER_SECOND;
                            if (x < 0 || x > size.width) continue;
                            ctx.strokeStyle = "rgba(255,255,255,0.12)";
                            ctx.beginPath();
                            ctx.moveTo(Math.floor(x) + 0.5, 0);
                            ctx.lineTo(Math.floor(x) + 0.5, size.height);
                            ctx.stroke();
                        }
                        for (const beat of beatgrid.downbeats) {
                            const x = centerX + ((beat - centerTime) / effectiveRate) * PIXELS_PER_SECOND;
                            if (x < 0 || x > size.width) continue;
                            ctx.strokeStyle = "rgba(255,70,70,0.55)";
                            ctx.beginPath();
                            ctx.moveTo(Math.floor(x) + 0.5, 0);
                            ctx.lineTo(Math.floor(x) + 0.5, size.height);
                            ctx.stroke();
                        }
                    }
                }
            }

            const centerX = Math.floor(size.width / 2) + 0.5;
            ctx.strokeStyle = "rgba(255, 65, 65, 0.95)";
            ctx.beginPath();
            ctx.moveTo(centerX, 0);
            ctx.lineTo(centerX, size.height);
            ctx.stroke();

            raf = window.requestAnimationFrame(draw);
        };

        raf = window.requestAnimationFrame(draw);
        return () => window.cancelAnimationFrame(raf);
    }, [analysis, beatgrid, chunk, trackPath, trackDuration, size.height, size.width]);

    return (
        <div className="module-1 h-12 w-full relative overflow-hidden" ref={containerRef}>
            <div className="absolute bg-black/80 size-4 text-xs flex items-center justify-center z-10 text-white/60 pointer-events-none">{deck}</div>
            <div style={{ maskImage: "linear-gradient(to right, transparent 0px, black 100px, black calc(100% - 100px), transparent 100%)" }}>
                <canvas ref={canvasRef} className="h-full w-full block" />
            </div>
            {loading ? (
                <div className="pointer-events-none absolute left-2 top-1 text-[0.62rem] text-white/60">
                    analyzing...
                </div>
            ) : null}
        </div>
    );
}
