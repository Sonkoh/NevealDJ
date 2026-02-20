import { useNotify } from "@/notifications/NotificationsContext";
import { invoke } from "@tauri-apps/api/core";
import { memo, useEffect, useState } from "react";

type TempoProps = {
    trackPath: string | null;
};

let tempoQueue: Promise<void> = Promise.resolve();
let tempoQueueToken = 0;

export function bumpTempoQueueToken() {
    tempoQueueToken += 1;
}

function enqueueTempo(task: (token: number) => Promise<void>) {
    const token = tempoQueueToken;
    tempoQueue = tempoQueue.then(() => task(token)).catch(() => {});
}

function formatTempo(value: number | null) {
    if (value == null || !Number.isFinite(value) || value <= 0) return "-";
    return value.toFixed(2);
}

export const Tempo = memo(function Tempo({ trackPath }: TempoProps) {
    const notify = useNotify();
    const [loading, setLoading] = useState(false);
    const [tempo, setTempo] = useState<number | null>(null);

    useEffect(() => {
        setTempo(null);
        if (!trackPath) {
            setLoading(false);
            return;
        }

        let cancelled = false;
        setLoading(true);
        enqueueTempo(async (token) => {
            if (cancelled || token !== tempoQueueToken) {
                if (!cancelled) setLoading(false);
                return;
            }
            try {
                const res = await invoke<number | null>("get_track_tempo", { path: trackPath });
                if (!cancelled && token === tempoQueueToken) {
                    setTempo(res);
                }
            } catch (e) {
                if (!cancelled && token === tempoQueueToken) {
                    const message = e instanceof Error ? e.message : String(e);
                    notify({ message, kind: "error" });
                }
            } finally {
                if (!cancelled && token === tempoQueueToken) {
                    setLoading(false);
                }
            }
        });

        return () => {
            cancelled = true;
        };
    }, [trackPath, notify]);

    return loading ? "..." : formatTempo(tempo);
});
