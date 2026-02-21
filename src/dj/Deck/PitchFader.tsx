import Fader from "@/components/Fader";
import { useNotify } from "@/notifications/NotificationsContext";
import { useCallback, useEffect, useRef, useState } from "react";
import { getTrackTempo, setTrackTempo, subscribeTrackTempo } from "../shared";
import { useDeckContext } from "./Context";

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
    const commitInFlightRef = useRef(false);
    const queuedCommitRef = useRef<number | null>(null);
    const lastCommittedRef = useRef<number | null>(null);

    useEffect(() => {
        activeTrackRef.current = trackPath;
        commitInFlightRef.current = false;
        queuedCommitRef.current = null;
        lastCommittedRef.current = null;
        setTempoValue(null);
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
            setDefaultTempoValue(value);
            setTempoValue(value);
            lastCommittedRef.current = value;
        })();

        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, [trackPath]);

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

    const maxValue = defaultTempoValue != null ? Math.max(1, defaultTempoValue * 2) : 1;
    const value = tempoValue ?? defaultTempoValue ?? 0;
    const disabled = !trackPath || defaultTempoValue == null;

    return (
        <div className="module p-1 flex flex-col items-center">
            <div className="flex-1">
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
                    className="max-h-full! h-full!"
                />
            </div>
            <div>
                <b className="text-[.6em] text-gray-400">TEMPO</b>
            </div>
        </div>
    );
}
