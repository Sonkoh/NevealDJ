import { useI18n } from "@/i18n";
import { useNotify } from "@/notifications/NotificationsContext";
import { invoke } from "@tauri-apps/api/core";
import { memo, useEffect, useRef, useState } from "react";

type WaveformProps = {
    trackPath: string | null;
    showLoading?: boolean;
};

interface WaveformData {
    peaks: number[];
    rms: number[];
    duration: number;
}

const Waveform = memo(function Waveform({ trackPath, showLoading = true }: WaveformProps) {
    const notify = useNotify();
    const [loading, setLoading] = useState<boolean>(false);
    const [waveform, setWaveform] = useState<WaveformData | null>(null);

    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });
    const { t } = useI18n();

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
        setLoading(true);
        (async () => {
            try {
                const res = await invoke<WaveformData | null>("get_waveform", { path: trackPath });
                if (!cancelled) {
                    setWaveform(res);
                }
            } catch (e) {
                if (!cancelled) {
                    const message = e instanceof Error ? e.message : String(e);
                    notify({ message, kind: "error" });
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [trackPath]);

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
        const step = points / size.width;
        const peakScale = 0.65;
        const rmsScale = 0.45;
        const gamma = 1.6;

        for (let x = 0; x < size.width; x += 1) {
            const index = Math.min(points - 1, Math.floor(x * step));
            const rawPeak = waveform.peaks[index] ?? 0;
            const rawRms = waveform.rms[index] ?? 0;
            const peak = Math.min(1, Math.pow(rawPeak, gamma) * peakScale);
            const rms = Math.min(1, Math.pow(rawRms, gamma) * rmsScale);

            const peakY = baseline - peak * maxHeight;
            const rmsTop = baseline - rms * maxHeight;
            const xPos = x + 0.5;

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
    }, [waveform, size.height, size.width]);

    return (
        <div ref={containerRef} className="w-full h-full relative">
            {!trackPath ? "" : loading ? (
                showLoading ? (
                    <span className="absolute inset-0 flex items-center justify-center text-[0.6em] text-white/60">
                        {t("common.loading")}
                    </span>
                ) : ""
            ) : (
                <canvas ref={canvasRef} className="h-full w-full block" />
            )}
        </div>
    );
});

export default Waveform;
