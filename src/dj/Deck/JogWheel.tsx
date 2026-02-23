import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type CSSProperties,
    type PointerEvent as ReactPointerEvent,
} from "react";
import { invoke } from "@/tauri/invoke";
import { useNotify } from "@/notifications/NotificationsContext";
import { useDeckContext, type DeckData } from "./Context";
import { getTrackSourceTempo, setDeckPlaybackRate } from "../shared";
import { useI18n } from "@/i18n";

const TEMPO_MIN = 0;
const TEMPO_MAX = 20000;
const DRAG_THRESHOLD_PX = 5;
const TEMPO_STEP_WHEEL = 1;
const TEMPO_STEP_WHEEL_SHIFT = 10;
const TEMPO_STEP_DRAG = 100;
const DEFAULT_BAR_SECONDS = 2;

const SCRATCH_SECONDS_PER_DEG = 0.0025;
const SCRATCH_SEND_INTERVAL_MS = 16;
const SCRATCH_SEND_MIN_DELTA_SECONDS = 0.005;

type TrackAnalysisMeta = {
    hash: string;
    status: "ready" | "analyzing";
};

type BeatGrid = {
    beats: number[];
    downbeats: number[];
};

function clampTempo(value: number) {
    return Math.min(Math.max(value, TEMPO_MIN), TEMPO_MAX);
}

function clampPlayback(playback: number, duration: number) {
    const safe = Number.isFinite(playback) ? playback : 0;
    if (Number.isFinite(duration) && duration > 0) {
        return Math.min(Math.max(safe, 0), duration);
    }
    return Math.max(safe, 0);
}

function bpmToTempoValue(bpm: number) {
    return clampTempo(Math.round(bpm * 100));
}

function isValidBpm(value: number | null | undefined): value is number {
    return value != null && Number.isFinite(value) && value >= 0;
}

function splitTempoLabel(value: number) {
    const [integer, decimals = "00"] = (value / 100).toFixed(2).split(".");
    return { integer, decimals };
}

function getBarStarts(grid: BeatGrid) {
    if (Array.isArray(grid.downbeats) && grid.downbeats.length > 0) {
        return grid.downbeats;
    }
    if (Array.isArray(grid.beats) && grid.beats.length > 0) {
        return grid.beats.filter((_, index) => index % 4 === 0);
    }
    return [];
}

function resolveWheelAngle(playback: number, barStarts: number[] | null, fallbackBarSeconds: number) {
    if (!Number.isFinite(playback) || playback < 0) return 0;
    const safeFallback = Number.isFinite(fallbackBarSeconds) && fallbackBarSeconds > 1e-4
        ? fallbackBarSeconds
        : DEFAULT_BAR_SECONDS;

    if (!barStarts || barStarts.length === 0) {
        const phase = (playback / safeFallback) % 1;
        return phase * 360;
    }

    const first = barStarts[0];
    if (playback < first) {
        return 0;
    }

    let low = 0;
    let high = barStarts.length - 1;
    while (low < high) {
        const mid = Math.floor((low + high + 1) / 2);
        if (barStarts[mid] <= playback) {
            low = mid;
        } else {
            high = mid - 1;
        }
    }

    const start = barStarts[low];
    const next = barStarts[low + 1];
    let barSeconds = Number.isFinite(next) ? next - start : safeFallback;
    if (!Number.isFinite(barSeconds) || barSeconds <= 1e-4) {
        barSeconds = safeFallback;
    }

    const phase = ((playback - start) / barSeconds) % 1;
    const normalized = phase < 0 ? phase + 1 : phase;
    return normalized * 360;
}

function normalizeAngleDelta(next: number, prev: number) {
    let delta = next - prev;
    while (delta > 180) delta -= 360;
    while (delta < -180) delta += 360;
    return delta;
}

function pointerPolar(target: HTMLElement, clientX: number, clientY: number) {
    const rect = target.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    return {
        angleDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
    };
}

function Wheel({
    angleDeg,
    hasTrack,
    tempoValue,
    baseBpm,
    playbackRate,
    deckId,
    playback,
    playing,
    trackDuration,
    onDeckSnapshot,
}: {
    angleDeg: number;
    hasTrack: boolean;
    tempoValue: number | null;
    baseBpm: number;
    playbackRate: number;
    deckId: number;
    playback: number;
    playing: boolean;
    trackDuration: number;
    onDeckSnapshot: (snapshot: DeckData) => void;
}) {
    const notify = useNotify();

    const [interactionMode, setInteractionMode] = useState<"none" | "scratch">("none");
    const currentTempoBpm = tempoValue != null
        ? Math.max(0, tempoValue / 100)
        : Math.max(0, baseBpm) * Math.max(0, playbackRate);
    const targetMaskPercent = hasTrack
        ? 90 + (Math.min(Math.max(currentTempoBpm, 0), 200) / 200) * 8
        : 100;
    const [delayedMaskTarget, setDelayedMaskTarget] = useState(targetMaskPercent);
    const [animatedMaskPercent, setAnimatedMaskPercent] = useState(targetMaskPercent);

    const unloadDelayTimerRef = useRef<number | null>(null);
    const hadTrackRef = useRef(hasTrack);
    const animatedMaskRef = useRef(targetMaskPercent);
    const rafRef = useRef<number | null>(null);
    const playingRef = useRef(playing);
    const playbackRef = useRef(playback);
    const trackDurationRef = useRef(trackDuration);
    const seekInFlightRef = useRef(false);
    const queuedSeekRef = useRef<number | null>(null);
    const scratchRef = useRef({
        active: false,
        pointerId: -1,
        lastAngle: 0,
        playback: 0,
        duration: 0,
        wasPlaying: false,
        pausePending: false,
        lastSentTs: 0,
        lastSentPlayback: 0,
    });

    const applySnapshot = useCallback((snapshot: DeckData | null | undefined) => {
        if (!snapshot) return;
        playbackRef.current = Math.max(0, snapshot.playback ?? 0);
        playingRef.current = Boolean(snapshot.playing);
        trackDurationRef.current = snapshot.track?.duration ?? trackDurationRef.current;
        onDeckSnapshot(snapshot);
    }, [onDeckSnapshot]);

    const flushScratchSeek = useCallback(async (nextPlayback: number) => {
        const duration = scratchRef.current.duration;
        const target = clampPlayback(nextPlayback, duration);
        if (seekInFlightRef.current) {
            queuedSeekRef.current = target;
            return;
        }

        seekInFlightRef.current = true;
        try {
            const res = await invoke<DeckData | null>("seek_deck", {
                deck: deckId,
                playback: target,
            });
            applySnapshot(res);
            if (res) {
                scratchRef.current.playback = Math.max(0, res.playback ?? target);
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
    }, [applySnapshot, deckId, notify]);

    const stopScratchInteraction = useCallback(() => {
        const scratch = scratchRef.current;
        if (!scratch.active) return;

        const wasPlaying = scratch.wasPlaying;
        scratch.active = false;
        scratch.pointerId = -1;
        setInteractionMode("none");

        const finalPlayback = clampPlayback(scratch.playback, scratch.duration);
        playbackRef.current = finalPlayback;

        (async () => {
            try {
                // Prevent seek->auto-play races while pause_deck is still applying.
                while (scratchRef.current.pausePending) {
                    await new Promise((resolve) => window.setTimeout(resolve, 4));
                }

                await flushScratchSeek(finalPlayback);

                while (seekInFlightRef.current || queuedSeekRef.current != null) {
                    await new Promise((resolve) => window.setTimeout(resolve, 4));
                }

                if (wasPlaying) {
                    const res = await invoke<DeckData | null>("play_deck", { deck: deckId });
                    applySnapshot(res);
                }
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
    }, [applySnapshot, deckId, flushScratchSeek, notify]);

    useEffect(() => {
        playingRef.current = playing;
    }, [playing]);

    useEffect(() => {
        playbackRef.current = Math.max(0, playback);
    }, [playback]);

    useEffect(() => {
        trackDurationRef.current = trackDuration;
    }, [trackDuration]);

    useEffect(() => {
        if (unloadDelayTimerRef.current != null) {
            window.clearTimeout(unloadDelayTimerRef.current);
            unloadDelayTimerRef.current = null;
        }

        const hadTrack = hadTrackRef.current;
        hadTrackRef.current = hasTrack;

        if (hadTrack && !hasTrack) {
            unloadDelayTimerRef.current = window.setTimeout(() => {
                setDelayedMaskTarget(100);
                unloadDelayTimerRef.current = null;
            }, 1000);
            return;
        }

        setDelayedMaskTarget(targetMaskPercent);
    }, [hasTrack, targetMaskPercent]);

    useEffect(() => {
        const start = animatedMaskRef.current;
        const end = delayedMaskTarget;
        const delta = end - start;

        if (Math.abs(delta) < 1e-4) {
            animatedMaskRef.current = end;
            setAnimatedMaskPercent(end);
            return;
        }

        if (rafRef.current != null) {
            window.cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }

        const durationMs = 1000;
        const startedAt = performance.now();
        const tick = (now: number) => {
            const elapsed = now - startedAt;
            const t = Math.min(Math.max(elapsed / durationMs, 0), 1);
            const eased = t * (2 - t);
            const next = start + delta * eased;
            animatedMaskRef.current = next;
            setAnimatedMaskPercent(next);

            if (t < 1) {
                rafRef.current = window.requestAnimationFrame(tick);
            } else {
                rafRef.current = null;
            }
        };

        rafRef.current = window.requestAnimationFrame(tick);

        return () => {
            if (rafRef.current != null) {
                window.cancelAnimationFrame(rafRef.current);
                rafRef.current = null;
            }
        };
    }, [delayedMaskTarget]);

    useEffect(() => {
        if (hasTrack) return;
        stopScratchInteraction();
    }, [hasTrack, stopScratchInteraction]);

    useEffect(() => {
        return () => {
            if (unloadDelayTimerRef.current != null) {
                window.clearTimeout(unloadDelayTimerRef.current);
                unloadDelayTimerRef.current = null;
            }
            stopScratchInteraction();
        };
    }, [stopScratchInteraction]);

    const handlePointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        if (!hasTrack) return;
        if (scratchRef.current.active) return;

        const polar = pointerPolar(e.currentTarget, e.clientX, e.clientY);
        if (!Number.isFinite(polar.angleDeg)) return;

        const duration = trackDurationRef.current > 0 ? trackDurationRef.current : 0;
        const startPlayback = clampPlayback(playbackRef.current, duration);
        scratchRef.current.active = true;
        scratchRef.current.pointerId = e.pointerId;
        scratchRef.current.lastAngle = polar.angleDeg;
        scratchRef.current.playback = startPlayback;
        scratchRef.current.duration = duration;
        scratchRef.current.wasPlaying = playingRef.current;
        scratchRef.current.pausePending = scratchRef.current.wasPlaying;
        scratchRef.current.lastSentTs = 0;
        scratchRef.current.lastSentPlayback = startPlayback;
        setInteractionMode("scratch");
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();

        if (scratchRef.current.wasPlaying) {
            (async () => {
                try {
                    const res = await invoke<DeckData | null>("pause_deck", { deck: deckId });
                    applySnapshot(res);
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    notify({ message, kind: "error" });
                } finally {
                    scratchRef.current.pausePending = false;
                }
            })();
        } else {
            scratchRef.current.pausePending = false;
        }
    }, [applySnapshot, deckId, hasTrack, notify]);

    const handlePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
        const now = performance.now();
        if (scratchRef.current.active && scratchRef.current.pointerId === e.pointerId) {
            const polar = pointerPolar(e.currentTarget, e.clientX, e.clientY);
            if (scratchRef.current.pausePending) {
                scratchRef.current.lastAngle = polar.angleDeg;
                return;
            }
            const deltaAngle = normalizeAngleDelta(polar.angleDeg, scratchRef.current.lastAngle);
            scratchRef.current.lastAngle = polar.angleDeg;

            const nextPlayback = clampPlayback(
                scratchRef.current.playback + deltaAngle * SCRATCH_SECONDS_PER_DEG,
                scratchRef.current.duration
            );
            scratchRef.current.playback = nextPlayback;
            playbackRef.current = nextPlayback;

            if (
                now - scratchRef.current.lastSentTs >= SCRATCH_SEND_INTERVAL_MS ||
                Math.abs(nextPlayback - scratchRef.current.lastSentPlayback) >= SCRATCH_SEND_MIN_DELTA_SECONDS
            ) {
                scratchRef.current.lastSentTs = now;
                scratchRef.current.lastSentPlayback = nextPlayback;
                void flushScratchSeek(nextPlayback);
            }
            e.preventDefault();
        }
    }, [flushScratchSeek]);

    const handlePointerUp = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
        }

        if (scratchRef.current.active && scratchRef.current.pointerId === e.pointerId) {
            stopScratchInteraction();
        }
    }, [stopScratchInteraction]);

    const handlePointerCancel = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
        }

        if (scratchRef.current.active && scratchRef.current.pointerId === e.pointerId) {
            stopScratchInteraction();
        }
    }, [stopScratchInteraction]);

    const maskToPosition = `${animatedMaskPercent.toFixed(2)}%`;
    const wheelStyle: CSSProperties = {
        transform: `rotate(${angleDeg}deg)`,
    };
    const wheelMaskStyle: CSSProperties & {
        "--tw-mask-conic-to-position"?: string;
        "--tw-mask-conic-from-position"?: string;
    } = {
        "--tw-mask-conic-to-position": maskToPosition,
        "--tw-mask-conic-from-position": maskToPosition,
    };

    const cursorClass = interactionMode === "scratch" ? "cursor-grabbing" : "cursor-grab";

    return (
        <div
            style={wheelStyle}
            className={`size-[110px] touch-none ${cursorClass}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onContextMenu={(e) => e.preventDefault()}
        >
            <div
                style={wheelMaskStyle}
                className="size-[110px] rounded-full border-10 border-white mask-conic-from-95% mask-conic-to-95%"
            />
        </div>
    );
}

function Data({
    onDragStateChange,
    onTempoValueChange,
}: {
    onDragStateChange: (dragging: boolean) => void;
    onTempoValueChange: (tempoValue: number | null) => void;
}) {
    const notify = useNotify();
    const { t } = useI18n();
    const { data } = useDeckContext();
    const trackPath = data.track?.path ?? null;

    const [tempo, setTempo] = useState<number | null>(null);
    const [originalTempo, setOriginalTempo] = useState<number | null>(null);

    const notifyRef = useRef(notify);
    const activeDeckRef = useRef(data.id);
    const referenceTempoRef = useRef<number | null>(null);
    const commitInFlightRef = useRef(false);
    const queuedCommitRef = useRef<number | null>(null);
    const lastCommittedRef = useRef<number | null>(null);

    const isDraggingRef = useRef(false);
    const startYRef = useRef(0);
    const accumulatedRef = useRef(0);

    useEffect(() => {
        notifyRef.current = notify;
    }, [notify]);

    useEffect(() => {
        activeDeckRef.current = data.id;
    }, [data.id]);

    useEffect(() => {
        commitInFlightRef.current = false;
        queuedCommitRef.current = null;
        lastCommittedRef.current = null;
        setOriginalTempo(null);
        setTempo(null);

        if (!trackPath) {
            referenceTempoRef.current = null;
            return;
        }

        let cancelled = false;
        (async () => {
            const sourceBpm = await getTrackSourceTempo(trackPath).catch(() => null);
            if (cancelled) return;

            const sourceValue = isValidBpm(sourceBpm) ? bpmToTempoValue(sourceBpm) : null;
            if (sourceValue == null) {
                referenceTempoRef.current = null;
                setOriginalTempo(null);
                setTempo(null);
                lastCommittedRef.current = null;
                return;
            }

            referenceTempoRef.current = sourceValue;
            setOriginalTempo(sourceValue);
            const applied = clampTempo(Math.round(sourceValue * Math.max(0, data.playback_rate ?? 1)));
            setTempo(applied);
            lastCommittedRef.current = applied;
        })();

        return () => {
            cancelled = true;
        };
    }, [trackPath]);

    useEffect(() => {
        if (originalTempo == null) return;
        const applied = clampTempo(Math.round(originalTempo * Math.max(0, data.playback_rate ?? 1)));
        setTempo(applied);
        lastCommittedRef.current = applied;
    }, [data.playback_rate, originalTempo]);

    useEffect(() => {
        onTempoValueChange(tempo);
    }, [onTempoValueChange, tempo]);

    const flushTempoCommit = useCallback(async (nextTempo: number) => {
        const rounded = clampTempo(nextTempo);
        if (lastCommittedRef.current != null && lastCommittedRef.current === rounded) {
            return;
        }

        if (commitInFlightRef.current) {
            queuedCommitRef.current = rounded;
            return;
        }

        const deck = activeDeckRef.current;
        const referenceTempo = referenceTempoRef.current;
        if (referenceTempo == null || referenceTempo <= 0) return;

        commitInFlightRef.current = true;
        try {
            const rate = rounded / referenceTempo;
            await setDeckPlaybackRate(deck, rate);
            lastCommittedRef.current = rounded;
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            notifyRef.current({ message, kind: "error" });
        } finally {
            commitInFlightRef.current = false;
            const queued = queuedCommitRef.current;
            queuedCommitRef.current = null;
            if (queued != null && queued !== rounded) {
                void flushTempoCommit(queued);
            }
        }
    }, []);

    const applyTempoDelta = useCallback((delta: number) => {
        setTempo((prev) => {
            if (prev == null) {
                return prev;
            }
            const next = clampTempo(prev + delta);
            void flushTempoCommit(next);
            return next;
        });
    }, [flushTempoCommit]);

    const handleWheel = useCallback((e: React.WheelEvent<HTMLParagraphElement>) => {
        e.preventDefault();
        const step = e.shiftKey ? TEMPO_STEP_WHEEL_SHIFT : TEMPO_STEP_WHEEL;
        applyTempoDelta(e.deltaY < 0 ? step : -step);
    }, [applyTempoDelta]);

    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (!isDraggingRef.current) return;

        const delta = startYRef.current - e.clientY;
        accumulatedRef.current += delta;

        if (Math.abs(accumulatedRef.current) >= DRAG_THRESHOLD_PX) {
            const direction = accumulatedRef.current > 0 ? 1 : -1;
            applyTempoDelta(direction * TEMPO_STEP_DRAG);
            accumulatedRef.current = 0;
            startYRef.current = e.clientY;
        }
    }, [applyTempoDelta]);

    const handleMouseUp = useCallback(() => {
        isDraggingRef.current = false;
        accumulatedRef.current = 0;
        onDragStateChange(false);
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
    }, [handleMouseMove, onDragStateChange]);

    const handleMouseDown = useCallback((e: React.MouseEvent<HTMLParagraphElement>) => {
        e.preventDefault();
        isDraggingRef.current = true;
        onDragStateChange(true);
        startYRef.current = e.clientY;
        accumulatedRef.current = 0;
        window.addEventListener("mousemove", handleMouseMove);
        window.addEventListener("mouseup", handleMouseUp);
    }, [handleMouseMove, handleMouseUp, onDragStateChange]);

    useEffect(() => {
        return () => {
            handleMouseUp();
        };
    }, [handleMouseUp]);

    const tempoLabel = tempo == null ? { integer: "--", decimals: "--" } : splitTempoLabel(tempo);
    const deltaTempo = originalTempo == null || tempo == null ? null : tempo - originalTempo;
    const deltaBpm = deltaTempo == null ? null : deltaTempo / 100;
    const deltaLabel = deltaBpm == null
        ? "--.--"
        : `${deltaBpm > 0 ? "+" : ""}${deltaBpm.toFixed(2)}`;
    const deltaClassName = deltaBpm == null || deltaBpm === 0
        ? "text-zinc-400"
        : deltaBpm > 0
            ? "text-green-500/70"
            : "text-red-500/70";

    const handleReset = useCallback(() => {
        if (originalTempo == null) return;
        setTempo(originalTempo);
        void flushTempoCommit(originalTempo);
    }, [originalTempo, flushTempoCommit]);

    return (
        <div className="w-full h-full flex items-center justify-center px-4 pointer-events-none">
            <div className="flex flex-col items-center">
                <p
                    className="mb-px text-white cursor-ns-resize select-none text-sm leading-none flex items-end pointer-events-auto"
                    onWheel={handleWheel}
                    onMouseDown={handleMouseDown}
                >
                    <span>{tempoLabel.integer}</span>
                    <span className="text-[10px] relative -top-[0.2em]">.{tempoLabel.decimals}</span>
                </p>
                <div className="flex items-center justify-between gap-1">
                    <button
                        className={`text-[9px] text-zinc-400 disabled:opacity-40 disabled:hover:text-zinc-200 pointer-events-auto ${originalTempo != null && deltaTempo !== 0 ? "cursor-pointer hover:text-white" : ""}`}
                        onClick={handleReset}
                        disabled={originalTempo == null || deltaTempo === 0}
                    >
                        {t("deck.reset")}
                    </button>
                    <p className={`${deltaClassName} text-[10px] font-semibold tabular-nums`}>{deltaLabel}</p>
                </div>
            </div>
        </div>
    );
}

export function DeckJogWheel() {
    const { data, setData } = useDeckContext();
    const [tempoDragging, setTempoDragging] = useState(false);
    const [barStarts, setBarStarts] = useState<number[] | null>(null);
    const [tempoValue, setTempoValue] = useState<number | null>(null);
    const [sourceTempoBpm, setSourceTempoBpm] = useState<number | null>(null);
    const trackPath = data.track?.path ?? null;
    const trackBpm = data.track?.bpm ?? 0;
    const baseBpm = sourceTempoBpm ?? (isValidBpm(trackBpm) ? trackBpm : 0);
    const fallbackBarSeconds = baseBpm > 0 ? 240 / baseBpm : DEFAULT_BAR_SECONDS;
    const angleDeg = resolveWheelAngle(Math.max(0, data.playback ?? 0), barStarts, fallbackBarSeconds);

    useEffect(() => {
        setBarStarts(null);
        if (!trackPath) return;

        let cancelled = false;
        let retryTimer: number | null = null;

        const fetchBeatgrid = async () => {
            try {
                const meta = await invoke<TrackAnalysisMeta>("analyze_track", { path: trackPath });
                if (cancelled) return;
                if (meta.status !== "ready") {
                    retryTimer = window.setTimeout(fetchBeatgrid, 400);
                    return;
                }

                const grid = await invoke<BeatGrid>("get_beatgrid", { hash: meta.hash });
                if (cancelled) return;
                const starts = getBarStarts(grid);
                setBarStarts(starts.length > 0 ? starts : null);
            } catch {
                if (cancelled) return;
                setBarStarts(null);
            }
        };

        void fetchBeatgrid();

        return () => {
            cancelled = true;
            if (retryTimer != null) {
                window.clearTimeout(retryTimer);
            }
        };
    }, [trackPath]);

    useEffect(() => {
        setSourceTempoBpm(null);
        if (!trackPath) return;

        let cancelled = false;
        (async () => {
            const bpm = await getTrackSourceTempo(trackPath).catch(() => null);
            if (cancelled) return;
            setSourceTempoBpm(isValidBpm(bpm) ? bpm : null);
        })();

        return () => {
            cancelled = true;
        };
    }, [trackPath]);

    useEffect(() => {
        if (!trackPath) {
            setTempoValue(null);
        }
    }, [trackPath]);

    return (
        <>
            {tempoDragging ? (
                <div
                    className="fixed inset-0 z-[9999] cursor-ns-resize select-none"
                    onMouseDown={(e) => e.preventDefault()}
                    onWheel={(e) => e.preventDefault()}
                    onContextMenu={(e) => e.preventDefault()}
                />
            ) : null}
            <div className="rounded-full module-1 shadow size-[110px] relative">
                <div className="absolute size-[80px] top-[15px] left-[15px] z-20">
                    {data.track ? <Data onDragStateChange={setTempoDragging} onTempoValueChange={setTempoValue} /> : null}
                </div>
                <div className="absolute size-[110px]">
                    <Wheel
                        angleDeg={angleDeg}
                        hasTrack={Boolean(trackPath)}
                        tempoValue={tempoValue}
                        baseBpm={baseBpm}
                        playbackRate={data.playback_rate ?? 1}
                        deckId={data.id}
                        playback={Math.max(0, data.playback ?? 0)}
                        playing={Boolean(data.playing)}
                        trackDuration={Math.max(0, data.track?.duration ?? 0)}
                        onDeckSnapshot={(snapshot) => setData(snapshot)}
                    />
                </div>
                <div className="absolute size-[80px] top-[15px] left-[15px] flex items-center justify-center pointer-events-none">
                    <div
                        className={`border size-20 rounded-full transition-colors duration-500 ${data.vinyl ? "border-rose-500" : "border-blue-500"}`}
                    />
                </div>
            </div>
        </>
    );
}

