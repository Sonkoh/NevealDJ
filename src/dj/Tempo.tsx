import { useNotify } from "@/notifications/NotificationsContext";
import { memo, useEffect, useState } from "react";
import { enqueueTempoTask, getTempoQueueToken, getTrackTempo } from "./shared";

type TempoProps = {
    trackPath: string | null;
};

export { bumpTempoQueueToken } from "./shared";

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
        enqueueTempoTask(async (token) => {
            if (cancelled || token !== getTempoQueueToken()) {
                if (!cancelled) setLoading(false);
                return;
            }
            try {
                const res = await getTrackTempo(trackPath);
                if (!cancelled && token === getTempoQueueToken()) {
                    setTempo(res);
                }
            } catch (e) {
                if (!cancelled && token === getTempoQueueToken()) {
                    const message = e instanceof Error ? e.message : String(e);
                    notify({ message, kind: "error" });
                }
            } finally {
                if (!cancelled && token === getTempoQueueToken()) {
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
