import Fader from "@/components/Fader";
import { useNotify } from "@/notifications/NotificationsContext";
import { useCallback, useEffect, useRef, useState } from "react";
import { getTrackTempo, setDeckPlaybackRate, setTrackTempo, subscribeTrackTempo } from "../shared";
import { useDeckContext } from "./Context";

const FALLBACK_REFERENCE_TEMPO = 12800;

function bpmToTempoValue(bpm: number) {
    return Math.max(0, Math.round(bpm * 100));
}

function tempoValueToBpm(value: number) {
    return Number((Math.max(0, value) / 100).toFixed(2));
}

function isValidBpm(value: number | null | undefined): value is number {
    return value != null && Number.isFinite(value) && value >= 0;
}

export function DeckPitchFader() {
    const notify = useNotify();
    const { data } = useDeckContext();
    const trackPath = data.track?.path ?? null;

    const [tempoValue, setTempoValue] = useState<number | null>(null);
    const [defaultTempoValue, setDefaultTempoValue] = useState<number | null>(null);

    const activeTrackRef = useRef(trackPath);
    const referenceTempoValueRef = useRef(FALLBACK_REFERENCE_TEMPO);
    const commitInFlightRef = useRef(false);
    const queuedCommitRef = useRef<number | null>(null);
    const lastCommittedRef = useRef<number | null>(null);

    useEffect(() => {
        activeTrackRef.current = trackPath;
        commitInFlightRef.current = false;
        queuedCommitRef.current = null;
        lastCommittedRef.current = null;
        setTempoValue(Math.round(referenceTempoValueRef.current * Math.max(0, data.playback_rate ?? 1)));
        setDefaultTempoValue(null);

        if (!trackPath) return;

        let cancelled = false;
        const unsubscribe = subscribeTrackTempo(trackPath, (syncedBpm) => {
            if (cancelled) return;
            if (!isValidBpm(syncedBpm)) return;
            const syncedValue = bpmToTempoValue(syncedBpm);
            setTempoValue(syncedValue);
            lastCommittedRef.current = syncedValue;
        });

        (async () => {
            const bpm = await getTrackTempo(trackPath).catch(() => null);
            if (cancelled || !isValidBpm(bpm)) return;

            const value = bpmToTempoValue(bpm);
            referenceTempoValueRef.current = value;
            setDefaultTempoValue(value);
            setTempoValue(value);
            lastCommittedRef.current = value;
        })();

        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, [trackPath]);

    useEffect(() => {
        if (trackPath) return;
        const reference = Math.max(1, referenceTempoValueRef.current);
        const deckRate = Math.max(0, data.playback_rate ?? 1);
        setTempoValue(Math.round(reference * deckRate));
    }, [trackPath, data.playback_rate]);

    const flushTempoCommit = useCallback(async (nextValue: number) => {
        const rounded = Math.max(0, Math.round(nextValue));
        if (lastCommittedRef.current != null && lastCommittedRef.current === rounded) {
            return;
        }

        if (commitInFlightRef.current) {
            queuedCommitRef.current = rounded;
            return;
        }

        const track = activeTrackRef.current;
        if (!track) return;

        commitInFlightRef.current = true;
        try {
            const backendTempo = await setTrackTempo(track, tempoValueToBpm(rounded));
            const committed = isValidBpm(backendTempo) ? bpmToTempoValue(backendTempo) : rounded;
            lastCommittedRef.current = committed;
            setTempoValue(committed);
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
    }, [notify]);

    const referenceTempoValue = Math.max(1, defaultTempoValue ?? referenceTempoValueRef.current);
    const maxValue = Math.max(1, referenceTempoValue * 2);
    const centerValue = referenceTempoValue;
    const value = tempoValue ?? centerValue;
    const disabled = false;

    return (
        <div className="module p-1 flex flex-col items-center h-full">
            <div className="flex-1 min-h-0 w-full flex items-center justify-center">
                <Fader
                    min={0}
                    max={maxValue}
                    value={value}
                    onChange={(next) => {
                        const rounded = Math.round(next);
                        setTempoValue(rounded);
                        if (trackPath) {
                            void flushTempoCommit(rounded);
                        } else {
                            const rate = rounded / referenceTempoValue;
                            void setDeckPlaybackRate(data.id, rate).catch((e) => {
                                const message = e instanceof Error ? e.message : String(e);
                                notify({ message, kind: "error" });
                            });
                        }
                    }}
                    disabled={disabled}
                    ticks={11}
                    snapValue={defaultTempoValue ?? undefined}
                    snapToValueZonePx={10}
                    className="max-h-full! h-full! !my-0"
                />
            </div>
            <div className="pt-1 text-[.6em] text-gray-400 leading-none shrink-0">TEMPO</div>
        </div>
    );
}
