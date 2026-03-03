import { invoke } from "@/tauri/invoke";
import { useNotify } from "@/notifications/NotificationsContext";
import { useCallback, useState } from "react";
import { DeckData, useDeckContext } from "./Context";
import { useI18n } from "@/i18n";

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

function formatLoopBeats(beats: number) {
    const safe = Number.isFinite(beats) && beats > 0 ? beats : 4;
    if (safe >= 1) {
        if (Math.abs(Math.round(safe) - safe) < 1e-6) {
            return String(Math.round(safe));
        }
        return safe.toFixed(2).replace(/\.?0+$/, "");
    }
    const denom = Math.round(1 / safe);
    return `1/${Math.max(1, denom)}`;
}

export function DeckLoopPanel() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();
    const { t } = useI18n();
    const [settingCueIn, setSettingCueIn] = useState(false);
    const [busy, setBusy] = useState(false);

    const setCueIn = useCallback(() => {
        if (settingCueIn || busy) return;
        const trackPath = data.track?.path;
        if (!trackPath) return;

        setSettingCueIn(true);
        (async () => {
            try {
                let targetCue = Math.max(0, data.playback ?? 0);
                const duration = Math.max(0, data.track?.duration ?? 0);
                if (duration > 0) {
                    targetCue = Math.min(targetCue, duration);
                }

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
    }, [busy, data.id, data.playback, data.track?.duration, data.track?.path, notify, setData, settingCueIn]);

    const invokeLoopCommand = useCallback((command: string, payload?: Record<string, unknown>) => {
        if (busy) return;
        if (!data.track) return;

        setBusy(true);
        (async () => {
            try {
                const res = await invoke<DeckData | null>(command, {
                    deck: data.id,
                    ...(payload ?? {}),
                });
                if (res) {
                    setData(res);
                }
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            } finally {
                setBusy(false);
            }
        })();
    }, [busy, data.id, data.track, notify, setData]);

    const hasSavedLoop = data.loop_in_playback != null && data.loop_out_playback != null && data.loop_out_playback > data.loop_in_playback;
    const loopSizeLabel = formatLoopBeats(data.loop_size_beats ?? 4);

    const inEnabled = Boolean(data.track) && !settingCueIn && !busy;
    const outEnabled = Boolean(data.track) && !busy;
    const reloopEnabled = Boolean(data.track) && hasSavedLoop && !data.loop_active && !busy;
    const sizeEnabled = Boolean(data.track) && !busy;
    const arrowsEnabled = Boolean(data.track) && !busy;
    const inClass = inEnabled
        ? "bg-module text-[.6em] py-0.5 cursor-pointer active:bg-[#020409]! text-amber-500"
        : "bg-module text-[.6em] py-0.5 text-white/35 cursor-pointer";
    const outClass = outEnabled
        ? `bg-module text-[.6em] py-0.5 cursor-pointer active:bg-[#020409]! ${data.loop_active ? "text-amber-500" : "text-white"}`
        : "bg-module text-[.6em] py-0.5 text-white/35 cursor-pointer";
    const reloopClass = reloopEnabled
        ? "bg-module py-0.5 text-[.6em] text-center cursor-pointer active:bg-[#020409]! text-amber-500"
        : "bg-module py-0.5 text-[.6em] text-center text-white/35 cursor-pointer";
    const sizeClass = sizeEnabled
        ? `bg-module flex flex-1 cursor-pointer active:bg-[#020409]! ${data.loop_active ? "text-amber-500" : "text-white"}`
        : "bg-module flex flex-1 text-white/35 cursor-pointer";
    const arrowClass = arrowsEnabled
        ? "bg-module cursor-pointer active:bg-[#020409]! flex h-7"
        : "bg-module flex h-7 text-white/35 cursor-pointer";

    return (
        <main className="flex flex-col p-px w-20 h-full">
            <main className="grid grid-cols-2">
                <button className={inClass} onClick={setCueIn} disabled={!inEnabled}>{t("deck.loop.in")}</button>
                <button
                    className={outClass}
                    onClick={() => invokeLoopCommand("toggle_deck_loop_out")}
                    disabled={!outEnabled}
                >
                    {t("deck.loop.out")}
                </button>
            </main>
            <button
                className={reloopClass}
                onClick={() => invokeLoopCommand("reloop_deck")}
                disabled={!reloopEnabled}
            >
                {t("deck.loop.reloop")}
            </button>
            <button
                className={sizeClass}
                onClick={() => invokeLoopCommand("toggle_deck_auto_loop")}
                disabled={!sizeEnabled}
            >
                <b className="text-[.8em] m-auto">{loopSizeLabel}</b>
            </button>
            <main className="grid grid-cols-2">
                <button
                    className={arrowClass}
                    onClick={() => invokeLoopCommand("scale_deck_loop_size", { direction: -1 })}
                    disabled={!arrowsEnabled}
                >
                    <span className="material-symbols-outlined text-[1em]! m-auto">keyboard_arrow_left</span>
                </button>
                <button
                    className={arrowClass}
                    onClick={() => invokeLoopCommand("scale_deck_loop_size", { direction: 1 })}
                    disabled={!arrowsEnabled}
                >
                    <span className="material-symbols-outlined text-[1em]! m-auto">keyboard_arrow_right</span>
                </button>
            </main>
        </main>
    );
}

