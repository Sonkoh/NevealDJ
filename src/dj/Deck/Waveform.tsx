import { useNotify } from "@/notifications/NotificationsContext";
import { invoke } from "@tauri-apps/api/core";
import { DeckData, useDeckContext } from "./Context";
import { useCallback, useRef, type MouseEvent } from "react";

import { Waveform } from "../Waveform";

export function DeckWaveform() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();
    const trackPath = data.track?.path ?? null;
    const duration = Math.max(0, data.track?.duration ?? 0);

    const seekInFlightRef = useRef(false);
    const queuedSeekRef = useRef<number | null>(null);

    const playback = Math.max(0, data.playback ?? 0);
    const progress = duration > 0 ? Math.min(Math.max(playback / duration, 0), 1) : 0;
    const progressPct = progress * 100;
    const cuePlayback = data.cue_playback;
    const loopIn = data.loop_in_playback;
    const loopOut = data.loop_out_playback;
    const loopActive = data.loop_active;

    const cuePct = duration > 0 && cuePlayback != null
        ? Math.min(Math.max((cuePlayback / duration) * 100, 0), 100)
        : null;
    const hasLoop = (
        duration > 0 &&
        loopIn != null &&
        loopOut != null &&
        Number.isFinite(loopIn) &&
        Number.isFinite(loopOut) &&
        loopOut > loopIn
    );
    const loopInPct = hasLoop ? Math.min(Math.max((loopIn! / duration) * 100, 0), 100) : null;
    const loopOutPct = hasLoop ? Math.min(Math.max((loopOut! / duration) * 100, 0), 100) : null;
    const loopLeftPct = hasLoop ? Math.min(loopInPct!, loopOutPct!) : null;
    const loopWidthPct = hasLoop ? Math.max(Math.abs(loopOutPct! - loopInPct!), 0) : null;

    const flushSeek = useCallback(async (target: number) => {
        if (seekInFlightRef.current) {
            queuedSeekRef.current = target;
            return;
        }

        seekInFlightRef.current = true;
        try {
            const res = await invoke<DeckData | null>("seek_deck", {
                deck: data.id,
                playback: target,
            });
            if (!res) return;

            setData((prev) => res ?? prev);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            notify({ message, kind: "error" });
        } finally {
            seekInFlightRef.current = false;
            const queued = queuedSeekRef.current;
            queuedSeekRef.current = null;
            if (queued != null && Math.abs(queued - target) > 1e-6) {
                void flushSeek(queued);
            }
        }
    }, [data.id, notify, setData]);

    const handleSeekClick = useCallback((e: MouseEvent<HTMLDivElement>) => {
        if (!trackPath || duration <= 0) return;

        const rect = e.currentTarget.getBoundingClientRect();
        if (rect.width <= 0) return;

        const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
        const target = ratio * duration;

        void flushSeek(target);
    }, [duration, flushSeek, trackPath]);

    const handleSeekMove = useCallback((e: MouseEvent<HTMLDivElement>) => {
        if ((e.buttons & 1) !== 1) return;
        handleSeekClick(e);
    }, [handleSeekClick]);

    return (
        <div
            className={`module-1 h-6 w-full relative ${trackPath ? "cursor-pointer" : ""}`}
            onMouseDown={handleSeekClick}
            onMouseMove={handleSeekMove}
        >
            <Waveform trackPath={trackPath} detail="detailed" />
            {trackPath ? (
                <>
                    <div
                        className="absolute inset-y-0 left-0 bg-black/50 pointer-events-none"
                        style={{ width: `${progressPct}%` }}
                    />
                    {hasLoop && loopLeftPct != null && loopWidthPct != null ? (
                        <>
                            <div
                                className={`absolute inset-y-0 pointer-events-none ${loopActive ? "bg-amber-500/45" : "bg-amber-300/30"}`}
                                style={{
                                    left: `${loopLeftPct}%`,
                                    width: `${loopWidthPct}%`,
                                }}
                            />
                            <div
                                className="absolute inset-y-0 w-px bg-amber-300/95 pointer-events-none -translate-x-1/2"
                                style={{ left: `${loopInPct}%` }}
                            />
                            <div
                                className="absolute inset-y-0 w-px bg-amber-300/95 pointer-events-none -translate-x-1/2"
                                style={{ left: `${loopOutPct}%` }}
                            />
                        </>
                    ) : null}
                    {cuePct != null ? (
                        <>
                            <div
                                className="absolute inset-y-0 w-px bg-amber-400/85 pointer-events-none -translate-x-1/2"
                                style={{ left: `${cuePct}%` }}
                            />
                            <div
                                className="absolute top-0 pointer-events-none -translate-x-1/2"
                                style={{ left: `${cuePct}%` }}
                            >
                                <div className="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-t-[5px] border-t-amber-400" />
                            </div>
                        </>
                    ) : null}
                    <div
                        className="absolute inset-y-0 pointer-events-none"
                        style={{ left: `${progressPct}%` }}
                    >
                        <div className="relative -left-px h-full w-px bg-white/95 shadow-[10px_0_10px_rgba(125,211,252,0.9)]" />
                    </div>
                </>
            ) : null}
        </div>
    );
}
