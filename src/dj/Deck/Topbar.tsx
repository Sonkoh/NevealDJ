import { useI18n } from "@/i18n"
import { DeckData, formatTime, useDeckContext } from "./Context";
import { useEffect, useRef, useState } from "react";
import { getTrackTempo } from "../shared";
import { invoke } from "@tauri-apps/api/core";
import { useNotify } from "@/notifications/NotificationsContext";

function DeckEjectTrack() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();

    const handleEject = () => {
        (async () => {
            try {
                const res = await invoke<DeckData | null>("eject_deck", { deck: data.id });
                if (res) {
                    setData(res);
                }
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
    };

    return (
        <button onClick={handleEject} className={`bg-[#020409] size-[52px] flex items-center justify-center cursor-pointer enabled:active:bg-[#0e1116] text-white/70 disabled:text-white/30`} disabled={!Boolean(data.track)}>
            <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>
                eject
            </span>
        </button>
    );

}

export function DeckTopBar() {
    const { t } = useI18n();
    const { data } = useDeckContext();
    const noTrack = t("deck.noTrack");
    const duration = data.track?.duration ?? 0;
    const trackPath = data.track?.path ?? null;

    const [clientPlayback, setClientPlayback] = useState(data.playback ?? 0);
    const [analyzedBpm, setAnalyzedBpm] = useState<number | null>(null);
    const [loadingBpm, setLoadingBpm] = useState(false);
    const basePlaybackRef = useRef(data.playback ?? 0);
    const basePlaybackRateRef = useRef(data.playback_rate ?? 1);
    const baseTsRef = useRef(performance.now());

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
            setClientPlayback(Math.min(next, Math.max(0, duration)));
        }, 50);

        return () => window.clearInterval(timer);
    }, [data.playing, duration]);

    useEffect(() => {
        setAnalyzedBpm(null);
        if (!trackPath) {
            setLoadingBpm(false);
            return;
        }

        let cancelled = false;
        setLoadingBpm(true);
        (async () => {
            try {
                const bpm = await getTrackTempo(trackPath);
                if (!cancelled) setAnalyzedBpm(bpm);
            } catch {
                if (!cancelled) setAnalyzedBpm(null);
            } finally {
                if (!cancelled) setLoadingBpm(false);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [trackPath]);

    const remaining = Math.max(0, duration - clientPlayback);
    const playbackText = formatTime(clientPlayback);
    const [playbackMain, playbackDecimals = "00"] = playbackText.split(".");
    const remainingText = formatTime(remaining);
    const [remainingMain, remainingDecimals = "00"] = remainingText.split(".");
    const bpmText =
        analyzedBpm && analyzedBpm > 0 ? analyzedBpm.toFixed(2) : null;
    const [bpmMain = "", bpmDecimals = "00"] = bpmText ? bpmText.split(".") : [];
    return (
        <main className="flex flex-row h-[52px]">
            <div className="module-1 flex px-2 items-center">
                <span className="text-[.8em]">{data.id}</span>
            </div>
            <div className="flex-1 module-1 p-1 flex flex-col justify-between">
                <h1 className="text-[.8em] text-white/90 flex items-center">{data.track?.title ?? noTrack}</h1>
                <div className="grid grid-cols-[1fr_auto_1fr] w-full">
                    <p className="text-white text-[.7em] flex items-center">
                        <span>
                            {data.track
                                ? loadingBpm
                                    ? "... BPM"
                                    : bpmText
                                        ? (
                                            <>
                                                {bpmMain}.<span className="text-[.82em]">{bpmDecimals}</span> BPM
                                            </>
                                        )
                                        : "- BPM"
                                : null}
                        </span>
                    </p>
                    <p className="text-shadow-rose-300 text-md flex items-center">
                        <span>
                            {playbackMain}.<span className="text-[.82em]">{playbackDecimals}</span>
                        </span>
                    </p>
                    <p className="flex gap-1.5 items-end justify-end">
                        <span className="text-white/50 text-sm">
                            -{remainingMain}.<span className="text-[.82em]">{remainingDecimals}</span>
                        </span>
                        <span>{formatTime(duration)}</span>
                    </p>
                </div>
            </div>
            <DeckEjectTrack />
        </main>
    );
}
