import Fader from "@/components/Fader";
import { useNotify } from "@/notifications/NotificationsContext";
import { useCallback, useEffect, useRef, useState } from "react";
import { getTrackSourceTempo, setDeckPlaybackRate } from "../shared";
import { useDeckContext } from "./Context";
import { useI18n } from "@/i18n";

const FALLBACK_REFERENCE_TEMPO = 12800;

function bpmToTempoValue(bpm: number) {
    return Math.max(0, Math.round(bpm * 100));
}

function isValidBpm(value: number | null | undefined): value is number {
    return value != null && Number.isFinite(value) && value >= 0;
}

export function DeckPitchFader() {
    const notify = useNotify();
    const { data } = useDeckContext();
    const { t } = useI18n();
    const trackPath = data.track?.path ?? null;

    const [tempoValue, setTempoValue] = useState<number | null>(null);
    const [defaultTempoValue, setDefaultTempoValue] = useState<number | null>(null);

    const activeDeckRef = useRef(data.id);
    const referenceTempoValueRef = useRef(FALLBACK_REFERENCE_TEMPO);
    const commitInFlightRef = useRef(false);
    const queuedCommitRef = useRef<number | null>(null);
    const lastCommittedRef = useRef<number | null>(null);

    useEffect(() => {
        activeDeckRef.current = data.id;
    }, [data.id]);

    useEffect(() => {
        commitInFlightRef.current = false;
        queuedCommitRef.current = null;
        lastCommittedRef.current = null;

        if (!trackPath) {
            setDefaultTempoValue(null);
            const value = Math.round(referenceTempoValueRef.current * Math.max(0, data.playback_rate ?? 1));
            setTempoValue(value);
            lastCommittedRef.current = value;
            return;
        }

        let cancelled = false;
        (async () => {
            const bpm = await getTrackSourceTempo(trackPath).catch(() => null);
            if (cancelled || !isValidBpm(bpm)) return;

            const value = bpmToTempoValue(bpm);
            referenceTempoValueRef.current = value;
            setDefaultTempoValue(value);
            const applied = Math.round(value * Math.max(0, data.playback_rate ?? 1));
            setTempoValue(applied);
            lastCommittedRef.current = applied;
        })();

        return () => {
            cancelled = true;
        };
    }, [trackPath, data.playback_rate]);

    useEffect(() => {
        const reference = Math.max(1, defaultTempoValue ?? referenceTempoValueRef.current);
        const deckRate = Math.max(0, data.playback_rate ?? 1);
        const applied = Math.round(reference * deckRate);
        setTempoValue(applied);
        lastCommittedRef.current = applied;
    }, [data.playback_rate, defaultTempoValue]);

    const flushTempoCommit = useCallback(async (nextValue: number) => {
        const rounded = Math.max(0, Math.round(nextValue));
        if (lastCommittedRef.current != null && lastCommittedRef.current === rounded) {
            return;
        }

        if (commitInFlightRef.current) {
            queuedCommitRef.current = rounded;
            return;
        }

        const deck = activeDeckRef.current;
        const referenceTempo = Math.max(1, defaultTempoValue ?? referenceTempoValueRef.current);

        commitInFlightRef.current = true;
        try {
            const rate = rounded / referenceTempo;
            await setDeckPlaybackRate(deck, rate);
            lastCommittedRef.current = rounded;
            setTempoValue(rounded);
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            notify({ message, kind: "error" });
        } finally {
            commitInFlightRef.current = false;
            const queued = queuedCommitRef.current;
            queuedCommitRef.current = null;
            if (queued != null && queued !== rounded) {
                void flushTempoCommit(queued);
            }
        }
    }, [defaultTempoValue, notify]);

    const referenceTempoValue = Math.max(1, defaultTempoValue ?? referenceTempoValueRef.current);
    const maxValue = Math.max(1, referenceTempoValue * 2);
    const centerValue = referenceTempoValue;
    const value = tempoValue ?? centerValue;
    const disabled = false;

    return (
        <div className="module-1 px-1 py-2 flex flex-col items-center h-full gap-1">
            <div className="flex-1 min-h-0 w-full flex items-center justify-center py-1">
                <Fader
                    min={0}
                    max={maxValue}
                    value={value}
                    onChange={(next) => {
                        const rounded = Math.round(next);
                        setTempoValue(rounded);
                        void flushTempoCommit(rounded);
                    }}
                    disabled={disabled}
                    ticks={11}
                    snapValue={defaultTempoValue ?? undefined}
                    snapToValueZonePx={10}
                    className="max-h-full! h-full! !my-0"
                />
            </div>
            <div className="pt-1 text-[.6em] text-gray-400 font-bold leading-none shrink-0">{t("deck.tempo")}</div>
        </div>
    );
}
