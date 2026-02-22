import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useNotify } from "@/notifications/NotificationsContext";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import type { DeckData } from "./Deck/Context";

const PIXELS_PER_SECOND = 100;
const POLL_INTERVAL_MS = 250;
const BYTES_PER_BLOCK = 7;
const FALLBACK_SEGMENT_SECONDS = 16;
const SCRATCH_SEND_INTERVAL_MS = 16;
const SCRATCH_SEND_MIN_DELTA_SECONDS = 0.02;
const MAX_POLL_REANCHOR_DRIFT_SECONDS = 3;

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
    track: null,
};

function isSameDeckSnapshot(a: DeckData, b: DeckData) {
    return (
        a.id === b.id &&
        a.playing === b.playing &&
        a.playback_rate === b.playback_rate &&
        a.vinyl === b.vinyl &&
        a.slip === b.slip &&
        (a.cue_playback ?? null) === (b.cue_playback ?? null) &&
        a.cue_previewing === b.cue_previewing &&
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
    const dataSnapshotRef = useRef<DeckData>({ ...EMPTY_DECK, id: deck });
    const lastAuthoritativeSyncTsRef = useRef(0);
    const trackPath = data.track?.path ?? null;
    const trackDuration = data.track?.duration ?? 0;
    const cuePlayback = data.cue_playback ?? null;

    useEffect(() => {
        dataSnapshotRef.current = data;
    }, [data]);

    const isModeOnlyChange = useCallback((previous: DeckData, next: DeckData) => {
        return (
            previous.id === next.id &&
            previous.playing === next.playing &&
            Math.abs((previous.playback_rate ?? 0) - (next.playback_rate ?? 0)) <= 1e-6 &&
            (previous.track?.path ?? null) === (next.track?.path ?? null) &&
            (previous.track?.duration ?? 0) === (next.track?.duration ?? 0) &&
            (previous.track?.bpm ?? 0) === (next.track?.bpm ?? 0) &&
            (
                previous.vinyl !== next.vinyl ||
                previous.slip !== next.slip ||
                (previous.cue_playback ?? null) !== (next.cue_playback ?? null) ||
                previous.cue_previewing !== next.cue_previewing
            )
        );
    }, []);

    const applyDeckSnapshotToTransport = useCallback((
        snapshot: DeckData,
        options?: { authoritative?: boolean }
    ) => {
        const authoritative = Boolean(options?.authoritative);
        const now = performance.now();
        if (authoritative) {
            lastAuthoritativeSyncTsRef.current = now;
        }
        const prev = transportRef.current;
        const nextPlayback = snapshot.playback ?? 0;
        const nextPlaybackRate = snapshot.playback_rate ?? prev.playbackRate ?? 1;
        const nextPlaying = Boolean(snapshot.playing);
        const nextTrackPath = snapshot.track?.path ?? null;
        const prevTrackPath = trackPathRef.current;
        const trackChanged = prevTrackPath !== nextTrackPath;
        trackPathRef.current = nextTrackPath;

        if (trackChanged || prev.playing !== nextPlaying) {
            transportRef.current = {
                playback: nextPlayback,
                playbackRate: nextPlaybackRate,
                playing: nextPlaying,
                duration: snapshot.track?.duration ?? 0,
                syncTs: now,
            };
        } else if (!nextPlaying) {
            transportRef.current = {
                playback: nextPlayback,
                playbackRate: nextPlaybackRate,
                playing: false,
                duration: snapshot.track?.duration ?? 0,
                syncTs: now,
            };
        } else if (authoritative) {
            // Backend event snapshots (seek/play/pause/rate) are authoritative.
            transportRef.current = {
                playback: nextPlayback,
                playbackRate: nextPlaybackRate,
                playing: true,
                duration: snapshot.track?.duration ?? 0,
                syncTs: now,
            };
        } else {
            const predictedNow = prev.playback + (now - prev.syncTs) / 1000 * prev.playbackRate;
            const drift = Math.abs(nextPlayback - predictedNow);
            const staleBackJump = nextPlayback + 0.2 < predictedNow;
            const playbackRateChanged = Math.abs(nextPlaybackRate - prev.playbackRate) > 1e-6;
            const outlierDrift = drift > MAX_POLL_REANCHOR_DRIFT_SECONDS;

            // Ignore stale state-only events (e.g. vinyl/slip toggle) while playing.
            // Re-anchor if tempo/rate changed, or when backend position is clearly authoritative.
            if (playbackRateChanged) {
                transportRef.current = {
                    playback: predictedNow,
                    playbackRate: nextPlaybackRate,
                    playing: true,
                    duration: snapshot.track?.duration ?? 0,
                    syncTs: now,
                };
            } else if (!staleBackJump && !outlierDrift && drift > 0.35) {
                transportRef.current = {
                    playback: nextPlayback,
                    playbackRate: nextPlaybackRate,
                    playing: true,
                    duration: snapshot.track?.duration ?? 0,
                    syncTs: now,
                };
            }
        }

        if (!nextPlaying) {
            visualPlaybackRef.current = nextPlayback;
        }
    }, []);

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
                const now = performance.now();
                transportRef.current = {
                    playback: res.playback ?? target,
                    playbackRate: res.playback_rate ?? transportRef.current.playbackRate ?? 1,
                    playing: scratchRef.current.active ? false : Boolean(res.playing),
                    duration: res.track?.duration ?? transportRef.current.duration ?? 0,
                    syncTs: now,
                };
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
                        transportRef.current = {
                            playback: res.playback ?? target,
                            playbackRate: res.playback_rate ?? transportRef.current.playbackRate ?? 1,
                            playing: Boolean(res.playing),
                            duration: res.track?.duration ?? transportRef.current.duration ?? 0,
                            syncTs: performance.now(),
                        };
                    }
                } catch (e) {
                    const message = e instanceof Error ? e.message : String(e);
                    notify({ message, kind: "error" });
                }
            })();
        }
    }, [deck, flushScratchSeek, notify]);

    useEffect(() => {
        let cancelled = false;
        const fetchDeck = async () => {
            const requestStartedAt = performance.now();
            try {
                const next = await invoke<DeckData | null>("get_deck", { id: deck });
                if (!next || cancelled) return;
                if (requestStartedAt < lastAuthoritativeSyncTsRef.current) {
                    return;
                }
                const previous = dataSnapshotRef.current;
                const modeOnlyChange = isModeOnlyChange(previous, next);
                setData((prev) => (isSameDeckSnapshot(prev, next) ? prev : next));
                dataSnapshotRef.current = next;

                if (scratchRef.current.active) {
                    return;
                }
                if (modeOnlyChange) {
                    return;
                }
                applyDeckSnapshotToTransport(next);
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
            const previous = dataSnapshotRef.current;
            const modeOnlyChange = isModeOnlyChange(previous, payload);
            setData((prev) => (isSameDeckSnapshot(prev, payload) ? prev : payload));
            dataSnapshotRef.current = payload;
            if (scratchRef.current.active) return;
            if (modeOnlyChange) return;
            applyDeckSnapshotToTransport(payload, { authoritative: true });
        }).then((stop) => {
            unlisten = stop;
        });

        return () => {
            cancelled = true;
            window.clearInterval(timer);
            if (unlisten) unlisten();
            scratchRef.current.active = false;
        };
    }, [applyDeckSnapshotToTransport, deck, isModeOnlyChange, notify]);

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
    }, [analysis, beatgrid, chunk, cuePlayback, trackPath, trackDuration, size.height, size.width]);

    const handleScratchPointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        if (!trackPath) return;

        const duration = trackDuration > 0
            ? trackDuration
            : analysis?.duration ?? transportRef.current.duration ?? 0;
        const startPlayback = clampPlayback(visualPlaybackRef.current, duration);

        scratchRef.current.active = true;
        scratchRef.current.pointerId = e.pointerId;
        scratchRef.current.startX = e.clientX;
        scratchRef.current.startPlayback = startPlayback;
        scratchRef.current.duration = duration;
        scratchRef.current.wasPlaying = transportRef.current.playing;
        scratchRef.current.lastSentTs = 0;
        scratchRef.current.lastSentPlayback = startPlayback;
        setScratching(true);

        transportRef.current = {
            playback: startPlayback,
            playbackRate: transportRef.current.playbackRate,
            playing: false,
            duration,
            syncTs: performance.now(),
        };
        visualPlaybackRef.current = startPlayback;

        e.currentTarget.setPointerCapture(e.pointerId);

        if (scratchRef.current.wasPlaying) {
            (async () => {
                try {
                    const res = await invoke<DeckData | null>("pause_deck", { deck });
                    if (res) {
                        setData((prev) => (isSameDeckSnapshot(prev, res) ? prev : res));
                        transportRef.current = {
                            playback: res.playback ?? startPlayback,
                            playbackRate: res.playback_rate ?? transportRef.current.playbackRate ?? 1,
                            playing: false,
                            duration: res.track?.duration ?? duration,
                            syncTs: performance.now(),
                        };
                        visualPlaybackRef.current = res.playback ?? startPlayback;
                    }
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    notify({ message, kind: "error" });
                }
            })();
        }
    }, [analysis?.duration, deck, notify, trackDuration, trackPath]);

    const handleScratchPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
        const scratch = scratchRef.current;
        if (!scratch.active || scratch.pointerId !== e.pointerId) return;

        const renderRate = Math.max(0, transportRef.current.playbackRate);
        const effectiveRate = renderRate > 0 ? renderRate : 1e-6;
        const deltaSeconds = ((scratch.startX - e.clientX) / PIXELS_PER_SECOND) * effectiveRate;
        const target = clampPlayback(scratch.startPlayback + deltaSeconds, scratch.duration);

        visualPlaybackRef.current = target;
        transportRef.current = {
            playback: target,
            playbackRate: transportRef.current.playbackRate,
            playing: false,
            duration: scratch.duration,
            syncTs: performance.now(),
        };

        const now = performance.now();
        if (
            now - scratch.lastSentTs >= SCRATCH_SEND_INTERVAL_MS ||
            Math.abs(target - scratch.lastSentPlayback) >= SCRATCH_SEND_MIN_DELTA_SECONDS
        ) {
            scratch.lastSentTs = now;
            scratch.lastSentPlayback = target;
            void flushScratchSeek(target);
        }
    }, [flushScratchSeek]);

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
