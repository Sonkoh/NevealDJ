import { useNotify } from "@/notifications/NotificationsContext";
import { DeckData, useDeckContext } from "./Context";
import { invoke } from "@/tauri/invoke";
import { useCallback, useEffect, useRef } from "react";
import { DeckSlipButton } from "./VinylButtons";
import { useI18n } from "@/i18n";

function DeckButtonsPlayPause() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();

    const onClick = () => {
        (async () => {
            try {
                const res = await invoke<DeckData>(!data.playing ? "play_deck" : "pause_deck", { deck: data.id });
                setData((prev) => res ?? prev);
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
    }

    var BUTTON_STYLES = data.track ?
        (
            !data.playing ?
                "border-green-400/70 active:border-green cursor-pointer active:bg-[#020409]!"
                :
                "border-red-400/70 active:border-red-400 cursor-pointer active:bg-[#020409]!"
        )
        :
        "border-white/20";

    var SPAN_STYLES = data.track ?
        (
            !data.playing ? "text-green-400" : "text-red-400"
        )
        :
        "text-white/30"


    return (
        <main className="px-px pb-px">
            <button
                disabled={!data.track}
                className={`w-full bg-module text-[.6em] flex items-center justify-center h-6 border-t-2 ${BUTTON_STYLES}`} onClick={onClick}>
                <span className={`material-symbols-outlined text-[2em]! ${SPAN_STYLES}`} style={{ fontVariationSettings: "'FILL' 1" }}>{data.playing ? "pause" : "play_arrow"}</span>
            </button>
        </main>
    );
}

function DeckButtonsCue() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();
    const { t } = useI18n();
    const pressStartedAtRef = useRef(0);
    const pressedRef = useRef(false);
    const releasingRef = useRef(false);

    const cuePress = useCallback(() => {
        if (!data.track) return;
        if (pressedRef.current) return;
        pressedRef.current = true;
        pressStartedAtRef.current = performance.now();

        (async () => {
            try {
                const res = await invoke<DeckData | null>("cue_deck_press", { deck: data.id });
                if (res) {
                    setData(res);
                }
            } catch (e) {
                pressedRef.current = false;
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
    }, [data.id, data.track, notify, setData]);

    const cueRelease = useCallback(() => {
        if (!pressedRef.current || releasingRef.current) return;
        pressedRef.current = false;
        releasingRef.current = true;
        const heldMs = Math.max(0, Math.round(performance.now() - pressStartedAtRef.current));

        (async () => {
            try {
                const res = await invoke<DeckData | null>("cue_deck_release", {
                    deck: data.id,
                    heldMs,
                });
                if (res) {
                    setData(res);
                }
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            } finally {
                releasingRef.current = false;
            }
        })();
    }, [data.id, notify, setData]);

    useEffect(() => {
        const onWindowMouseUp = () => {
            cueRelease();
        };
        const onWindowBlur = () => {
            cueRelease();
        };
        window.addEventListener("mouseup", onWindowMouseUp);
        window.addEventListener("blur", onWindowBlur);
        return () => {
            window.removeEventListener("mouseup", onWindowMouseUp);
            window.removeEventListener("blur", onWindowBlur);
        };
    }, [cueRelease]);

    const enabled = Boolean(data.track);
    const buttonStyles = enabled
        ? (data.cue_previewing
            ? "border-amber-500/80 text-amber-500 active:border-amber-500 cursor-pointer active:bg-[#020409]!"
            : "border-white/70 active:border-white cursor-pointer active:bg-[#020409]!")
        : "border-white/20 text-white/30";

    return (
        <main className="px-px pb-px">
            <button
                disabled={!enabled}
                className={`w-full bg-module text-[.6em] flex items-center justify-center h-6 border-t-2 ${buttonStyles}`}
                onMouseDown={(e) => {
                    if (e.button !== 0) return;
                    e.preventDefault();
                    cuePress();
                }}
                onMouseUp={() => {
                    cueRelease();
                }}
                onKeyDown={(e) => {
                    if (e.repeat) return;
                    if (e.key !== " " && e.key !== "Enter") return;
                    e.preventDefault();
                    cuePress();
                }}
                onKeyUp={(e) => {
                    if (e.key !== " " && e.key !== "Enter") return;
                    e.preventDefault();
                    cueRelease();
                }}
                onBlur={() => {
                    cueRelease();
                }}
            >
                {t("deck.cue")}
            </button>
        </main>
    );
}

function DeckButtonsSync() {
    const { t } = useI18n();
    return (
        <main className="px-px pb-px">
            <button className="w-full bg-module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                {t("deck.sync")}
            </button>
        </main>
    );
}

export function DeckButtons() {
    return (
        <div className="flex flex-col gap-1 w-20 h-full">
            <DeckButtonsPlayPause />
            <DeckButtonsCue />
            <DeckSlipButton />
            <DeckButtonsSync />
        </div>
    );
}

