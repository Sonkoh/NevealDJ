import { useCallback, useEffect, useRef, useState } from "react";
import { useNotify } from "@/notifications/NotificationsContext";
import { useDeckContext } from "./Context";
import { getTrackSourceTempo, setDeckPlaybackRate } from "../shared";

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

function isValidBpm(value: number | null | undefined): value is number {
    return value != null && Number.isFinite(value) && value >= 0;
}

function splitTempoLabel(value: number) {
    const [integer, decimals = "00"] = (value / 100).toFixed(2).split(".");
    return { integer, decimals };
}

function Wheel() {
    return (
        <div className="col-start-1 row-start-1 size-[110px] rounded-full border-10 border-white mask-conic-from-95% mask-conic-to-95% cursor-grab active:cursor-grabbing" />
    );
}

function Data({ onDragStateChange }: { onDragStateChange: (dragging: boolean) => void }) {
    const notify = useNotify();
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
    }, [trackPath, data.playback_rate]);

    useEffect(() => {
        if (originalTempo == null) return;
        const applied = clampTempo(Math.round(originalTempo * Math.max(0, data.playback_rate ?? 1)));
        setTempo(applied);
        lastCommittedRef.current = applied;
    }, [data.playback_rate, originalTempo]);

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
        <div className="w-full h-full flex items-center justify-center px-4">
            <div className="flex flex-col items-center">
                <p
                    className="mb-px text-white cursor-ns-resize select-none text-sm leading-none flex items-end"
                    onWheel={handleWheel}
                    onMouseDown={handleMouseDown}
                >
                    <span>{tempoLabel.integer}</span>
                    <span className="text-[10px] relative -top-[0.2em]">.{tempoLabel.decimals}</span>
                </p>
                <div className="flex items-center justify-between gap-1">
                    <button
                        className={`text-[9px] text-zinc-400 disabled:opacity-40 disabled:hover:text-zinc-200 ${originalTempo != null && deltaTempo !== 0 ? "cursor-pointer hover:text-white" : ""}`}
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
    const [tempoDragging, setTempoDragging] = useState(false);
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
            <div className="absolute size-[110px] z-20">
                {data.track ? <Data onDragStateChange={setTempoDragging} /> : null}
            </div>
            <div className="absolute size-[110px]">
                <Wheel />
            </div>
            <div className="absolute size-[110px] flex items-center justify-center">
                <div className={`border size-20 rounded-full transition-colors duration-1000 ${data.vinyl ? "border-rose-500" : "border-blue-500"}`} />
            </div>
            </div>
        </>
    );
}
