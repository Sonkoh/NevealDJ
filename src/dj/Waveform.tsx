import { useNotify } from "@/notifications/NotificationsContext";
import { invoke } from "@tauri-apps/api/core";
import { memo, useEffect, useRef, useState } from "react";

export type WaveformProps = {
    trackPath: string | null;
    maxPoints?: number;
    detail?: "compact" | "detailed";
};

export interface WaveformData {
    peaks: number[];
    rms: number[];
    duration: number;
}

const waveformCache = new Map<string, WaveformData | null>();
const waveformPending = new Map<string, Promise<WaveformData | null>>();
let waveformQueueToken = 0;

export function bumpWaveformQueueToken() {
    waveformQueueToken += 1;
}

function waveformCacheKey(trackPath: string, maxPoints?: number) {
    return `${trackPath}::${maxPoints ?? 0}`;
}

async function getWaveformData(trackPath: string, maxPoints?: number) {
    const key = waveformCacheKey(trackPath, maxPoints);
    if (waveformCache.has(key)) {
        return waveformCache.get(key) ?? null;
    }

    const pending = waveformPending.get(key);
    if (pending) {
        return pending;
    }

    const request = invoke<WaveformData | null>("get_waveform", {
        path: trackPath,
        maxPoints,
    })
        .then((res) => {
            waveformCache.set(key, res);
            waveformPending.delete(key);
            return res;
        })
        .catch((err) => {
            waveformPending.delete(key);
            throw err;
        });

    waveformPending.set(key, request);
    return request;
}

export const Waveform = memo(function Waveform({ trackPath, maxPoints, detail = "compact" }: WaveformProps) {
    const notify = useNotify();
    const [loading, setLoading] = useState(false);
    const [waveform, setWaveform] = useState<WaveformData | null>(null);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;
        const observer = new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (!rect) return;
            setSize({
                width: Math.max(0, Math.floor(rect.width)),
                height: Math.max(0, Math.floor(rect.height)),
            });
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        setWaveform(null);
        if (!trackPath) {
            setLoading(false);
            return;
        }
        let cancelled = false;
        const token = waveformQueueToken;
        setLoading(true);
        (async () => {
            try {
                const res = await getWaveformData(trackPath, maxPoints);
                if (!cancelled && token === waveformQueueToken) {
                    setWaveform(res);
                }
            } catch (e) {
                if (!cancelled && token === waveformQueueToken) {
                    const message = e instanceof Error ? e.message : String(e);
                    notify({ message, kind: "error" });
                }
            } finally {
                if (!cancelled && token === waveformQueueToken) {
                    setLoading(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [trackPath, maxPoints, notify]);

    useEffect(() => {
        if (!waveform) return;
        if (!canvasRef.current) return;
        if (size.width === 0 || size.height === 0) return;
        const canvas = canvasRef.current;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(1, Math.floor(size.width * dpr));
        canvas.height = Math.max(1, Math.floor(size.height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size.width, size.height);

        const points = Math.min(waveform.peaks.length, waveform.rms.length);
        if (points === 0) return;

        const baseline = size.height - 1;
        const maxHeight = Math.max(1, size.height - 1);
        const columnWidth = detail === "detailed" ? 1 : 2;
        const columns = Math.max(1, Math.floor(size.width / columnWidth));
        const step = points / columns;
        const peakScale = 0.65;
        const rmsScale = 0.45;
        const gamma = 1.6;

        for (let col = 0; col < columns; col += 1) {
            const index = Math.min(points - 1, Math.floor(col * step));
            const rawPeak = waveform.peaks[index] ?? 0;
            const rawRms = waveform.rms[index] ?? 0;
            const peak = Math.min(1, Math.pow(rawPeak, gamma) * peakScale);
            const rms = Math.min(1, Math.pow(rawRms, gamma) * rmsScale);

            const peakY = baseline - peak * maxHeight;
            const rmsTop = baseline - rms * maxHeight;
            const xPos = col * columnWidth + 0.5;

            ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
            ctx.beginPath();
            ctx.moveTo(xPos, baseline);
            ctx.lineTo(xPos, peakY);
            ctx.stroke();

            ctx.strokeStyle = "rgba(255, 159, 10, 0.9)";
            ctx.beginPath();
            ctx.moveTo(xPos, baseline);
            ctx.lineTo(xPos, rmsTop);
            ctx.stroke();
        }
    }, [waveform, size.height, size.width, detail]);
    return (
        <div ref={containerRef} className="w-full h-full relative">
            {!trackPath ? "" : loading ? (
                <span className="absolute inset-0 flex items-center justify-center text-[0.6em] text-white/60">
                    Loading...
                </span>
            ) : !waveform ? (
                ""
            ) : (
                <canvas ref={canvasRef} className="h-full w-full block" />
            )}
        </div>
    );
});
