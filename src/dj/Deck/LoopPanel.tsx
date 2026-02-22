import { invoke } from "@tauri-apps/api/core";
import { useNotify } from "@/notifications/NotificationsContext";
import { useCallback, useEffect, useRef, useState } from "react";
import { DeckData, useDeckContext } from "./Context";

type TrackAnalysisMeta = {
    hash: string;
    status: "ready" | "analyzing";
};

type BeatGrid = {
    beats: number[];
};

function snapPlaybackToNearestBeat(playback: number, beats: number[]) {
    if (!Number.isFinite(playback) || playback < 0) return 0;
    if (beats.length === 0) return playback;

    let low = 0;
    let high = beats.length - 1;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (beats[mid] < playback) {
            low = mid + 1;
        } else {
            high = mid;
        }
    }

    const next = beats[low];
    const prev = low > 0 ? beats[low - 1] : next;
    return Math.abs(next - playback) < Math.abs(playback - prev) ? next : prev;
}

export function DeckLoopPanel() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();
    const [settingCueIn, setSettingCueIn] = useState(false);
    const basePlaybackRef = useRef(data.playback ?? 0);
    const baseRateRef = useRef(data.playback_rate ?? 1);
    const baseTsRef = useRef(performance.now());

    useEffect(() => {
        basePlaybackRef.current = data.playback ?? 0;
        baseRateRef.current = data.playback_rate ?? 1;
        baseTsRef.current = performance.now();
    }, [data.playback, data.playback_rate, data.playing, data.track?.path]);

    const getEstimatedPlaybackNow = useCallback(() => {
        const base = Math.max(0, basePlaybackRef.current);
        if (!data.playing) {
            return base;
        }

        const elapsed = (performance.now() - baseTsRef.current) / 1000;
        const rate = Math.max(0, baseRateRef.current);
        const duration = Math.max(0, data.track?.duration ?? 0);
        const predicted = base + elapsed * rate;

        if (duration > 0) {
            return Math.min(Math.max(predicted, 0), duration);
        }
        return Math.max(predicted, 0);
    }, [data.playing, data.track?.duration]);

    const setCueIn = useCallback(() => {
        if (settingCueIn) return;
        const trackPath = data.track?.path;
        if (!trackPath) return;

        setSettingCueIn(true);
        (async () => {
            try {
                let targetCue = getEstimatedPlaybackNow();

                try {
                    const meta = await invoke<TrackAnalysisMeta>("analyze_track", { path: trackPath });
                    if (meta.status === "ready") {
                        const grid = await invoke<BeatGrid>("get_beatgrid", { hash: meta.hash });
                        targetCue = snapPlaybackToNearestBeat(targetCue, grid.beats ?? []);
                    }
                } catch {
                    // fallback: use current playback when beatgrid is unavailable
                }

                const res = await invoke<DeckData | null>("set_deck_cue", {
                    deck: data.id,
                    playback: targetCue,
                });
                if (res) {
                    setData(res);
                }
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            } finally {
                setSettingCueIn(false);
            }
        })();
    }, [data.id, data.track?.path, getEstimatedPlaybackNow, notify, setData, settingCueIn]);

    const inEnabled = Boolean(data.track) && !settingCueIn;
    const inClass = inEnabled
        ? "module text-[.6em] py-0.5 cursor-pointer active:bg-[#020409]! text-amber-500"
        : "module text-[.6em] py-0.5 text-white/35 cursor-not-allowed";

    return (
        <main className="flex flex-col p-px w-20 h-full">
            <main className="grid grid-cols-2">
                <button className={inClass} onClick={setCueIn} disabled={!inEnabled}>IN</button>
                <button className="module text-[.6em] py-0.5 cursor-pointer active:bg-[#020409]!">OUT</button>
            </main>
            <div className="module py-0.5 text-[.6em] text-center cursor-pointer active:bg-[#020409]!">
                RELOOP
            </div>
            <div className="module flex flex-1 cursor-pointer active:bg-[#020409]!">
                <b className="text-[.8em] m-auto">4</b>
            </div>
            <main className="grid grid-cols-2">
                <button className="module cursor-pointer active:bg-[#020409]! flex h-7">
                    <span className="material-symbols-outlined text-[1em]! m-auto">keyboard_arrow_left</span>
                </button>
                <button className="module cursor-pointer active:bg-[#020409]! flex h-7">
                    <span className="material-symbols-outlined text-[1em]! m-auto">keyboard_arrow_right</span>
                </button>
            </main>
        </main>
    );
}
