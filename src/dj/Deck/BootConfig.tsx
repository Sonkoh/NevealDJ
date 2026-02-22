import { invoke } from "@tauri-apps/api/core";
import { useNotify } from "@/notifications/NotificationsContext";
import { DeckData, useDeckContext } from "./Context";
import Fader from "@/components/Fader";
import { useCallback, useEffect, useRef, useState } from "react";

const FADE_MAX_SECONDS = 5;
const FADE_SCALE = 100;
const FADE_MAX_VALUE = FADE_MAX_SECONDS * FADE_SCALE;

function clampFadeValue(value: number) {
    if (!Number.isFinite(value)) return 0;
    return Math.min(Math.max(Math.round(value), 0), FADE_MAX_VALUE);
}

function fadeValueToSeconds(value: number) {
    return clampFadeValue(value) / FADE_SCALE;
}

function fadeSecondsToValue(seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) return 0;
    return clampFadeValue(Math.round(seconds * FADE_SCALE));
}


function FadeInTransition() {
    return <FadeTransition kind="in" />;
}

function FadeOutTransition() {
    return <FadeTransition kind="out" />;
}

function FadeTransition({ kind }: { kind: "in" | "out" }) {
    const notify = useNotify();
    const { data, setData } = useDeckContext();
    const command = kind === "in" ? "set_deck_fade_in" : "set_deck_fade_out";
    const targetSeconds = kind === "in" ? data.fade_in_seconds : data.fade_out_seconds;

    const [value, setValue] = useState(() => fadeSecondsToValue(targetSeconds));
    const activeDeckRef = useRef(data.id);
    const commitInFlightRef = useRef(false);
    const queuedCommitRef = useRef<number | null>(null);

    useEffect(() => {
        activeDeckRef.current = data.id;
    }, [data.id]);

    useEffect(() => {
        setValue(fadeSecondsToValue(targetSeconds));
    }, [targetSeconds]);

    const flushCommit = useCallback(async (nextValue: number) => {
        const rounded = clampFadeValue(nextValue);

        if (commitInFlightRef.current) {
            queuedCommitRef.current = rounded;
            return;
        }

        commitInFlightRef.current = true;
        try {
            const res = await invoke<DeckData | null>(command, {
                deck: activeDeckRef.current,
                seconds: fadeValueToSeconds(rounded),
            });
            if (res) {
                setData(res);
            }
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            notify({ message, kind: "error" });
        } finally {
            commitInFlightRef.current = false;
            const queued = queuedCommitRef.current;
            queuedCommitRef.current = null;
            if (queued != null && queued !== rounded) {
                void flushCommit(queued);
            }
        }
    }, [command, notify, setData]);

    const mirrored = kind === "out";
    const iconClass = mirrored ? "text-white/70 -scale-x-100" : "text-white/70";
    const secondsLabel = (value / FADE_SCALE).toFixed(2);

    return (
        <div className="w-10 h-full">
            <div className="module flex flex-col items-center gap-1 h-full">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18"
                    viewBox="0 0 24 24" fill="none" className={iconClass}>
                    <path d="M6 15L18 9"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round" />
                </svg>

                <div className="flex-1">
                    <Fader
                        className="my-0! h-full! max-h-full!"
                        value={value}
                        onChange={(next) => {
                            const rounded = clampFadeValue(next);
                            setValue(rounded);
                            void flushCommit(rounded);
                        }}
                        max={FADE_MAX_VALUE}
                        ticks={5}
                        progressive
                    />
                </div>

                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18"
                    viewBox="0 0 24 24" fill="none" className={iconClass}>
                    <path d="M6 15H11.5V9H18"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round" />
                </svg>
                <div className="leading-none text-center">
                    <div className="text-[9px] text-white/70 mb-1">{secondsLabel}s</div>
                </div>
            </div>
        </div>
    );
}

export function DeckBootConfig() {
    return (
        <main className="flex p-px gap-px h-[114px]">
            <FadeInTransition />
            <FadeOutTransition />
        </main>
    );
}
