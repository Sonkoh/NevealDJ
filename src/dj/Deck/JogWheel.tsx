import { useCallback, useEffect, useRef, useState } from "react";
import { useNotify } from "@/notifications/NotificationsContext";
import { useDeckContext } from "./Context";
import { getTrackSourceTempo, getTrackTempo, setTrackTempo, subscribeTrackTempo } from "../shared";

const TEMPO_MIN = 0;
const TEMPO_MAX = 20000;
const DRAG_THRESHOLD_PX = 5;
const TEMPO_STEP_WHEEL = 1;
const TEMPO_STEP_WHEEL_SHIFT = 10;
const TEMPO_STEP_DRAG = 100;

function clampTempo(value: number) {
    return Math.min(Math.max(value, TEMPO_MIN), TEMPO_MAX);
}

function bpmToTempoValue(bpm: number) {
    return clampTempo(Math.round(bpm * 100));
}

function tempoValueToBpm(value: number) {
    return Number((value / 100).toFixed(2));
}

function isValidBpm(value: number | null | undefined): value is number {
    return value != null && Number.isFinite(value) && value >= 0;
}

function splitTempoLabel(value: number) {
    const [integer, decimals = "00"] = (value / 100).toFixed(2).split(".");
    return { integer, decimals };
}

function Wheel() {
    return (
        <div className="col-start-1 row-start-1 size-[110px] rounded-full border-11 border-white mask-conic-from-95% mask-conic-to-95% cursor-grab active:cursor-grabbing" />
    );
}

function Data({ trackPath }: { trackPath: string }) {
    const notify = useNotify();
    const [tempo, setTempo] = useState<number | null>(null);
    const [originalTempo, setOriginalTempo] = useState<number | null>(null);

    const notifyRef = useRef(notify);
    const activeTrackRef = useRef(trackPath);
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
        activeTrackRef.current = trackPath;
        commitInFlightRef.current = false;
        queuedCommitRef.current = null;
        lastCommittedRef.current = null;
        setOriginalTempo(null);
        setTempo(null);

        let cancelled = false;
        const unsubscribe = subscribeTrackTempo(trackPath, (syncedBpm) => {
            if (cancelled) return;
            if (!isValidBpm(syncedBpm)) return;
            const syncedValue = bpmToTempoValue(syncedBpm);
            setTempo(syncedValue);
            lastCommittedRef.current = syncedValue;
        });

        (async () => {
            const [currentBpm, sourceBpm] = await Promise.all([
                getTrackTempo(trackPath).catch(() => null),
                getTrackSourceTempo(trackPath).catch(() => null),
            ]);
            if (cancelled) return;

            const sourceValue = isValidBpm(sourceBpm) ? bpmToTempoValue(sourceBpm) : null;
            const currentValue = isValidBpm(currentBpm) ? bpmToTempoValue(currentBpm) : null;
            const nextValue = currentValue ?? sourceValue;

            setOriginalTempo(nextValue);
            setTempo(nextValue);
            lastCommittedRef.current = nextValue;
        })();

        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, [trackPath]);

    const flushTempoCommit = useCallback(async (nextTempo: number) => {
        const rounded = clampTempo(nextTempo);
        if (lastCommittedRef.current != null && lastCommittedRef.current === rounded) {
            return;
        }

        if (commitInFlightRef.current) {
            queuedCommitRef.current = rounded;
            return;
        }

        commitInFlightRef.current = true;
        const track = activeTrackRef.current;
        try {
            const backendTempo = await setTrackTempo(track, tempoValueToBpm(rounded));
            const committed = backendTempo != null && Number.isFinite(backendTempo) && backendTempo >= 0
                ? bpmToTempoValue(backendTempo)
                : rounded;
            lastCommittedRef.current = committed;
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
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
    }, [handleMouseMove]);

    const handleMouseDown = useCallback((e: React.MouseEvent<HTMLParagraphElement>) => {
        isDraggingRef.current = true;
        startYRef.current = e.clientY;
        accumulatedRef.current = 0;
        window.addEventListener("mousemove", handleMouseMove);
        window.addEventListener("mouseup", handleMouseUp);
    }, [handleMouseMove, handleMouseUp]);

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
        <div className="w-full h-full flex items-center justify-center px-4">
            <div className="flex flex-col items-center">
                <p
                    className="text-white cursor-ns-resize select-none text-sm leading-none flex items-end"
                    onWheel={handleWheel}
                    onMouseDown={handleMouseDown}
                >
                    <span>{tempoLabel.integer}</span>
                    <span className="text-[10px] relative -top-[0.2em]">.{tempoLabel.decimals}</span>
                </p>
                <div className="flex items-center justify-between gap-1">
                    <button
                        className={`text-[9px] text-zinc-400 hover:text-white disabled:opacity-40 disabled:hover:text-zinc-400 ${originalTempo != null && deltaTempo !== 0 ? "cursor-pointer" : ""}`}
                        onClick={handleReset}
                        disabled={originalTempo == null || deltaTempo === 0}
                    >
                        RESET
                    </button>
                    <p className={`${deltaClassName} text-[10px] font-semibold tabular-nums`}>{deltaLabel}</p>
                </div>
            </div>
        </div>
    );
}

export function DeckJogWheel() {
    const { data } = useDeckContext();
    return (
        <div className="rounded-full module-1 shadow size-[110px] relative">
            <div className="absolute size-[110px] z-20">
                {data.track ? <Data trackPath={data.track.path} /> : null}
            </div>
            <div className="absolute size-[110px]">
                <Wheel />
            </div>
        </div>
    );
}
