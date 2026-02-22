import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useNotify } from "@/notifications/NotificationsContext";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import type { DeckData } from "./Deck/Context";

const PIXELS_PER_SECOND = 100;
const BYTES_PER_BLOCK = 7;
const FALLBACK_SEGMENT_SECONDS = 16;
const SCRATCH_SEND_INTERVAL_MS = 16;
const SCRATCH_SEND_MIN_DELTA_SECONDS = 0.02;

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
    vinyl: false,
    slip: false,
    cue_playback: null,
    cue_previewing: false,
    loop_in_playback: null,
    loop_out_playback: null,
    loop_active: false,
    loop_size_beats: 4,
    hot_cues: [null, null, null, null, null, null, null, null],
    track: null,
};

function areHotCuesEqual(a: DeckData["hot_cues"], b: DeckData["hot_cues"]) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        const left = a[i];
        const right = b[i];
        if (left == null && right == null) continue;
        if (left == null || right == null) return false;
        if (
            Math.abs((left.playback ?? 0) - (right.playback ?? 0)) > 1e-6 ||
            Math.abs((left.loop_in_playback ?? 0) - (right.loop_in_playback ?? 0)) > 1e-6 ||
            Math.abs((left.loop_out_playback ?? 0) - (right.loop_out_playback ?? 0)) > 1e-6
        ) {
            return false;
        }
    }
    return true;
}

function isSameDeckSnapshot(a: DeckData, b: DeckData) {
    return (
        a.id === b.id &&
        a.playing === b.playing &&
        a.playback_rate === b.playback_rate &&
        a.vinyl === b.vinyl &&
        a.slip === b.slip &&
        (a.cue_playback ?? null) === (b.cue_playback ?? null) &&
        a.cue_previewing === b.cue_previewing &&
        (a.loop_in_playback ?? null) === (b.loop_in_playback ?? null) &&
        (a.loop_out_playback ?? null) === (b.loop_out_playback ?? null) &&
        a.loop_active === b.loop_active &&
        Math.abs((a.loop_size_beats ?? 0) - (b.loop_size_beats ?? 0)) <= 1e-6 &&
        areHotCuesEqual(a.hot_cues ?? [], b.hot_cues ?? []) &&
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

function clampPlayback(playback: number, duration: number) {
    const safe = Number.isFinite(playback) ? playback : 0;
    if (Number.isFinite(duration) && duration > 0) {
        return Math.min(Math.max(safe, 0), duration);
    }
    return Math.max(safe, 0);
}

function getBarStarts(grid: BeatGrid) {
    if (grid.downbeats.length > 0) {
        return grid.downbeats;
    }
    // Fallback: every 4 beats marks compas start.
    return grid.beats.filter((_, index) => index % 4 === 0);
}

function resolveCuePlayback(cuePlayback: number | null | undefined, beatgrid: BeatGrid | null) {
    if (cuePlayback != null && Number.isFinite(cuePlayback) && cuePlayback >= 0) {
        return cuePlayback;
    }

    const firstBeat = beatgrid?.beats?.[0];
    if (firstBeat != null && Number.isFinite(firstBeat)) {
        return Math.max(0, firstBeat);
    }

    return 0;
}

export function StackedWaveform({ deck }: { deck: number }) {
    const notify = useNotify();
    const [data, setData] = useState<DeckData>({ ...EMPTY_DECK, id: deck });
    const [size, setSize] = useState({ width: 0, height: 0 });
    const [analysis, setAnalysis] = useState<TrackAnalysisMeta | null>(null);
    const [beatgrid, setBeatgrid] = useState<BeatGrid | null>(null);
    const [chunk, setChunk] = useState<WaveChunk | null>(null);
    const [loading, setLoading] = useState(false);
    const [scratching, setScratching] = useState(false);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const visualPlaybackRef = useRef(0);
    const currentHashRef = useRef<string | null>(null);
    const scratchRef = useRef({
        active: false,
        pointerId: -1,
        startX: 0,
        startPlayback: 0,
        duration: 0,
        wasPlaying: false,
        lastSentTs: 0,
        lastSentPlayback: 0,
    });
    const seekInFlightRef = useRef(false);
    const queuedSeekRef = useRef<number | null>(null);
    const trackPath = data.track?.path ?? null;
    const trackDuration = data.track?.duration ?? 0;
    const playbackRate = Math.max(0, data.playback_rate ?? 1);
    const cuePlayback = data.cue_playback ?? null;
    const loopInPlayback = data.loop_in_playback ?? null;
    const loopOutPlayback = data.loop_out_playback ?? null;
    const loopActive = data.loop_active;

    useEffect(() => {
        let cancelled = false;

        (async () => {
            try {
                const next = await invoke<DeckData | null>("get_deck", { id: deck });
                if (!next || cancelled) return;
                setData((prev) => (isSameDeckSnapshot(prev, next) ? prev : next));
                if (!scratchRef.current.active) {
                    const duration = Math.max(0, next.track?.duration ?? 0);
                    visualPlaybackRef.current = clampPlayback(next.playback ?? 0, duration);
                }
            } catch (e) {
                if (cancelled) return;
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();

        let unlisten: (() => void) | null = null;
        listen<DeckEventPayload>("deck_state_changed", (event) => {
            if (cancelled) return;
            const payload = event.payload;
            if (!payload || payload.id !== deck) return;
            setData((prev) => (isSameDeckSnapshot(prev, payload) ? prev : payload));
            if (!scratchRef.current.active) {
                const duration = Math.max(0, payload.track?.duration ?? 0);
                visualPlaybackRef.current = clampPlayback(payload.playback ?? 0, duration);
            }
        }).then((stop) => {
            unlisten = stop;
        });

        return () => {
            cancelled = true;
            if (unlisten) unlisten();
            scratchRef.current.active = false;
        };
    }, [deck, notify]);

    useEffect(() => {
        if (scratchRef.current.active) return;
        visualPlaybackRef.current = clampPlayback(data.playback ?? 0, trackDuration);
    }, [data.playback, trackDuration]);

    const flushScratchSeek = useCallback(async (nextPlayback: number) => {
        const target = Math.max(0, nextPlayback);
        if (seekInFlightRef.current) {
            queuedSeekRef.current = target;
            return;
        }

        seekInFlightRef.current = true;
        try {
            const res = await invoke<DeckData | null>("seek_deck", {
                deck,
                playback: target,
            });
            if (res) {
                visualPlaybackRef.current = res.playback ?? target;
                setData((prev) => (isSameDeckSnapshot(prev, res) ? prev : res));
            }
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            notify({ message, kind: "error" });
        } finally {
            seekInFlightRef.current = false;
            const queued = queuedSeekRef.current;
            queuedSeekRef.current = null;
            if (queued != null && Math.abs(queued - target) > 1e-6) {
                void flushScratchSeek(queued);
            }
        }
    }, [deck, notify]);

    const handleScratchPointerUp = useCallback((pointerId: number) => {
        const scratch = scratchRef.current;
        if (!scratch.active || scratch.pointerId !== pointerId) return;

        scratch.active = false;
        scratch.pointerId = -1;
        setScratching(false);

        const target = clampPlayback(visualPlaybackRef.current, scratch.duration);
        void flushScratchSeek(target);

        if (scratch.wasPlaying) {
            (async () => {
                try {
                    const res = await invoke<DeckData | null>("play_deck", { deck });
                    if (res) {
                        setData((prev) => (isSameDeckSnapshot(prev, res) ? prev : res));
                        visualPlaybackRef.current = res.playback ?? target;
                    }
                } catch (e) {
                    const message = e instanceof Error ? e.message : String(e);
                    notify({ message, kind: "error" });
                }
            })();
        }
    }, [deck, flushScratchSeek, notify]);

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

        // Keep chunk resolution stable; changing tempo should not force waveform refetch.
        const secondsPerPixel = 1 / PIXELS_PER_SECOND;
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
            const segmentSeconds = FALLBACK_SEGMENT_SECONDS;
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
    }, [analysis, trackPath, trackDuration, size.width, notify]);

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
                    const renderRate = playbackRate;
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
                        const barStarts = getBarStarts(beatgrid);
                        const barStartKeySet = new Set(
                            barStarts.map((beat) => Math.round(beat * 1000))
                        );

                        for (const beat of beatgrid.beats) {
                            if (barStartKeySet.has(Math.round(beat * 1000))) {
                                continue;
                            }
                            const x = centerX + ((beat - centerTime) / effectiveRate) * PIXELS_PER_SECOND;
                            if (x < 0 || x > size.width) continue;
                            ctx.strokeStyle = "rgba(255,255,255,0.12)";
                            ctx.beginPath();
                            ctx.moveTo(Math.floor(x) + 0.5, 0);
                            ctx.lineTo(Math.floor(x) + 0.5, size.height);
                            ctx.stroke();
                        }

                        for (const beat of barStarts) {
                            const x = centerX + ((beat - centerTime) / effectiveRate) * PIXELS_PER_SECOND;
                            if (x < 0 || x > size.width) continue;
                            ctx.strokeStyle = "rgba(255,70,70,0.55)";
                            ctx.beginPath();
                            ctx.moveTo(Math.floor(x) + 0.5, 0);
                            ctx.lineTo(Math.floor(x) + 0.5, size.height);
                            ctx.stroke();
                        }
                    }

                    if (
                        loopInPlayback != null &&
                        loopOutPlayback != null &&
                        Number.isFinite(loopInPlayback) &&
                        Number.isFinite(loopOutPlayback) &&
                        loopOutPlayback > loopInPlayback
                    ) {
                        const xIn = centerX + ((loopInPlayback - centerTime) / effectiveRate) * PIXELS_PER_SECOND;
                        const xOut = centerX + ((loopOutPlayback - centerTime) / effectiveRate) * PIXELS_PER_SECOND;
                        const left = Math.max(0, Math.min(xIn, xOut));
                        const right = Math.min(size.width, Math.max(xIn, xOut));

                        if (right > left) {
                            ctx.fillStyle = loopActive
                                ? "rgba(245, 158, 11, 0.45)"
                                : "rgba(252, 211, 77, 0.30)";
                            ctx.fillRect(left, 0, right - left, size.height);
                        }

                        if (xIn >= -2 && xIn <= size.width + 2) {
                            ctx.strokeStyle = "rgba(251,191,36,0.95)";
                            ctx.beginPath();
                            ctx.moveTo(Math.floor(xIn) + 0.5, 0);
                            ctx.lineTo(Math.floor(xIn) + 0.5, size.height);
                            ctx.stroke();
                        }
                        if (xOut >= -2 && xOut <= size.width + 2) {
                            ctx.strokeStyle = "rgba(251,191,36,0.95)";
                            ctx.beginPath();
                            ctx.moveTo(Math.floor(xOut) + 0.5, 0);
                            ctx.lineTo(Math.floor(xOut) + 0.5, size.height);
                            ctx.stroke();
                        }
                    }

                    const cueTime = resolveCuePlayback(cuePlayback, beatgrid);
                    const cueX = centerX + ((cueTime - centerTime) / effectiveRate) * PIXELS_PER_SECOND;
                    if (cueX >= -8 && cueX <= size.width + 8) {
                        ctx.fillStyle = "rgba(255,152,0,0.95)";
                        ctx.beginPath();
                        ctx.moveTo(cueX, 0.5);
                        ctx.lineTo(cueX - 5.5, 7.5);
                        ctx.lineTo(cueX + 5.5, 7.5);
                        ctx.closePath();
                        ctx.fill();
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
    }, [
        analysis,
        beatgrid,
        chunk,
        cuePlayback,
        loopActive,
        loopInPlayback,
        loopOutPlayback,
        playbackRate,
        trackPath,
        trackDuration,
        size.height,
        size.width,
    ]);

    const handleScratchPointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        if (!trackPath) return;

        const duration = trackDuration > 0
            ? trackDuration
            : analysis?.duration ?? 0;
        const startPlayback = clampPlayback(visualPlaybackRef.current, duration);

        scratchRef.current.active = true;
        scratchRef.current.pointerId = e.pointerId;
        scratchRef.current.startX = e.clientX;
        scratchRef.current.startPlayback = startPlayback;
        scratchRef.current.duration = duration;
        scratchRef.current.wasPlaying = Boolean(data.playing);
        scratchRef.current.lastSentTs = 0;
        scratchRef.current.lastSentPlayback = startPlayback;
        setScratching(true);
        visualPlaybackRef.current = startPlayback;

        e.currentTarget.setPointerCapture(e.pointerId);

        if (scratchRef.current.wasPlaying) {
            (async () => {
                try {
                    const res = await invoke<DeckData | null>("pause_deck", { deck });
                    if (res) {
                        setData((prev) => (isSameDeckSnapshot(prev, res) ? prev : res));
                        visualPlaybackRef.current = res.playback ?? startPlayback;
                    }
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    notify({ message, kind: "error" });
                }
            })();
        }
    }, [analysis?.duration, data.playing, deck, notify, trackDuration, trackPath]);

    const handleScratchPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
        const scratch = scratchRef.current;
        if (!scratch.active || scratch.pointerId !== e.pointerId) return;

        const renderRate = playbackRate;
        const effectiveRate = renderRate > 0 ? renderRate : 1e-6;
        const deltaSeconds = ((scratch.startX - e.clientX) / PIXELS_PER_SECOND) * effectiveRate;
        const target = clampPlayback(scratch.startPlayback + deltaSeconds, scratch.duration);

        visualPlaybackRef.current = target;

        const now = performance.now();
        if (
            now - scratch.lastSentTs >= SCRATCH_SEND_INTERVAL_MS ||
            Math.abs(target - scratch.lastSentPlayback) >= SCRATCH_SEND_MIN_DELTA_SECONDS
        ) {
            scratch.lastSentTs = now;
            scratch.lastSentPlayback = target;
            void flushScratchSeek(target);
        }
    }, [flushScratchSeek, playbackRate]);

    return (
        <div className="module-1 h-12 w-full relative overflow-hidden" ref={containerRef}>
            <div className="absolute bg-black/80 size-4 text-xs flex items-center justify-center z-10 text-white/60 pointer-events-none">{deck}</div>
            <div
                className={`touch-none ${trackPath ? (scratching ? "cursor-grabbing" : "cursor-grab") : ""}`}
                style={{ maskImage: "linear-gradient(to right, transparent 0px, black 100px, black calc(100% - 100px), transparent 100%)" }}
                onPointerDown={handleScratchPointerDown}
                onPointerMove={handleScratchPointerMove}
                onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    handleScratchPointerUp(e.pointerId);
                }}
                onPointerCancel={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    handleScratchPointerUp(e.pointerId);
                }}
            >
                <canvas ref={canvasRef} className="h-full w-full block" />
            </div>
            {loading ? (
                <div className="pointer-events-none absolute left-2 top-1 text-[0.62rem] text-white/60">
                </div>
            ) : null}
        </div>
    );
}
