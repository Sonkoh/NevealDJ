import { useNotify } from "@/notifications/NotificationsContext";
import { invoke } from "@tauri-apps/api/core";
import { DeckData, useDeckContext } from "./Context";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";

import { Waveform } from "../Waveform";

export function DeckWaveform() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();
    const trackPath = data.track?.path ?? null;
    const duration = Math.max(0, data.track?.duration ?? 0);

    const [clientPlayback, setClientPlayback] = useState(data.playback ?? 0);
    const basePlaybackRef = useRef(data.playback ?? 0);
    const basePlaybackRateRef = useRef(data.playback_rate ?? 1);
    const baseTsRef = useRef(performance.now());
    const seekInFlightRef = useRef(false);
    const queuedSeekRef = useRef<number | null>(null);

    useEffect(() => {
        basePlaybackRef.current = data.playback ?? 0;
        basePlaybackRateRef.current = data.playback_rate ?? 1;
        baseTsRef.current = performance.now();
        if (!data.playing) {
            setClientPlayback(data.playback ?? 0);
        }
    }, [data.playback, data.playback_rate, data.playing, data.track?.path]);

    useEffect(() => {
        if (!data.playing) return;
        const timer = window.setInterval(() => {
            const elapsed = (performance.now() - baseTsRef.current) / 1000;
            const next = basePlaybackRef.current + elapsed * basePlaybackRateRef.current;
            setClientPlayback(Math.min(Math.max(0, next), duration));
        }, 33);

        return () => window.clearInterval(timer);
    }, [data.playing, duration]);

    const progress =
        duration > 0 ? Math.min(Math.max(clientPlayback / duration, 0), 1) : 0;
    const progressPct = progress * 100;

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
            const committed = res.playback ?? target;
            basePlaybackRef.current = committed;
            basePlaybackRateRef.current = res.playback_rate ?? basePlaybackRateRef.current;
            baseTsRef.current = performance.now();
            if (!res.playing) {
                setClientPlayback(committed);
            }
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

        setClientPlayback(target);
        basePlaybackRef.current = target;
        baseTsRef.current = performance.now();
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
