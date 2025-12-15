import { useMemo, useRef, useEffect } from "react";

type WaveformBin = {
    min: number;
    max: number;
    rms: number;
    low: number;
    mid: number;
    high: number;
};

type WaveformData = {
    bins: WaveformBin[];
    binDurationSeconds?: number;
};

type WaveformProps = {
    waveform?: WaveformData | null;
    progressRatio: number;
    onSeek?: (ratio: number) => void;
};

const VIEWBOX_HEIGHT = 100;
const SMOOTH_WAVEFORM = true;
const SMOOTH_ALPHA = 0.35;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const binAmp = (bin: WaveformBin) => Math.max(Math.abs(bin.min), Math.abs(bin.max), bin.rms);

function Waveform({ waveform, progressRatio, onSeek }: WaveformProps) {
    const bins = waveform?.bins ?? [];
    const prevSmoothedRef = useRef<WaveformBin[]>([]);
    useEffect(() => {
        prevSmoothedRef.current = [];
    }, [waveform]);
    const smoothedBins = useMemo(() => {
        if (!SMOOTH_WAVEFORM) {
            return bins;
        }
        const prev = prevSmoothedRef.current;
        const out: WaveformBin[] = bins.map((bin, idx) => {
            const p = prev[idx];
            if (!p) {
                return { ...bin };
            }
            const blend = (a: number, b: number) => a * (1 - SMOOTH_ALPHA) + b * SMOOTH_ALPHA;
            return {
                min: blend(p.min, bin.min),
                max: blend(p.max, bin.max),
                rms: blend(p.rms, bin.rms),
                low: blend(p.low, bin.low),
                mid: blend(p.mid, bin.mid),
                high: blend(p.high, bin.high),
            };
        });
        prevSmoothedRef.current = out;
        return out;
    }, [bins]);
    const displayBins = SMOOTH_WAVEFORM ? smoothedBins : bins;
    const binCount = displayBins.length;
    const pointerPosition = `${clamp(progressRatio, 0, 1) * 100}%`;

    const stats = bins.reduce(
        (acc, bin) => {
            const amp = binAmp(bin);
            acc.maxAmp = Math.max(acc.maxAmp, amp);
            if (amp > 0) {
                acc.minAmp = Math.min(acc.minAmp, amp);
            }
            acc.bandMax.low = Math.max(acc.bandMax.low, bin.low);
            acc.bandMax.mid = Math.max(acc.bandMax.mid, bin.mid);
            acc.bandMax.high = Math.max(acc.bandMax.high, bin.high);
            if (bin.low > 0) acc.bandMin.low = Math.min(acc.bandMin.low, bin.low);
            if (bin.mid > 0) acc.bandMin.mid = Math.min(acc.bandMin.mid, bin.mid);
            if (bin.high > 0) acc.bandMin.high = Math.min(acc.bandMin.high, bin.high);
            return acc;
        },
        {
            maxAmp: 0,
            minAmp: Number.POSITIVE_INFINITY,
            bandMax: { low: 0.0001, mid: 0.0001, high: 0.0001 },
            bandMin: { low: Number.POSITIVE_INFINITY, mid: Number.POSITIVE_INFINITY, high: Number.POSITIVE_INFINITY },
        },
    );
    const ampRange = Math.max(stats.maxAmp - (isFinite(stats.minAmp) ? stats.minAmp : 0), 0.0001);
    const intensityCurve = (() => {
        if (binCount === 0) return "";
        const windowSize = Math.max(5, Math.floor(binCount * 0.01));
        const half = Math.floor(windowSize / 2);
        const values: number[] = [];
        for (let i = 0; i < binCount; i++) {
            let sum = 0;
            let count = 0;
            for (let j = i - half; j <= i + half; j++) {
                if (j >= 0 && j < binCount) {
                    const ampNorm =
                        Math.max(binAmp(bins[j]) - (isFinite(stats.minAmp) ? stats.minAmp : 0), 0) / ampRange;
                    sum += ampNorm;
                    count += 1;
                }
            }
            const avg = count > 0 ? sum / count : 0;
            values.push(avg);
        }
        return values
            .map((val, idx) => {
                const x = idx;
                const y = VIEWBOX_HEIGHT - clamp(Math.pow(val, 0.6), 0, 1) * VIEWBOX_HEIGHT;
                return `${x},${y.toFixed(2)}`;
            })
            .join(" ");
    })();

    const handlePointer = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!onSeek) return;
        const rect = (event.currentTarget as HTMLDivElement).getBoundingClientRect();
        const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
        onSeek(ratio);
    };

    return (
        <div
            className="relative w-full h-6 overflow-hidden cursor-pointer select-none bg-[#060b13]"
            onPointerDown={handlePointer}
            onPointerMove={(e) => {
                if (e.buttons === 1) handlePointer(e);
            }}
        >
            {binCount === 0 ? (
                <div className="flex h-full items-center justify-center text-[.7em] text-gray-500 m-auto">
                    Analizando waveform...
                </div>
            ) : (
                <>
                    <div className="absolute inset-0 bg-gradient-to-b from-[#0c1a2b] via-[#0a1321] to-[#050910]" />
                    <svg
                        viewBox={`0 0 ${Math.max(binCount, 1)} ${VIEWBOX_HEIGHT}`}
                        preserveAspectRatio="none"
                        className="relative w-full h-5 mt-1"
                        role="img"
                        aria-label="Waveform preview"
                    >
                        {(() => {
                            const width = Math.max(binCount, 1);
                            const binRects = (SMOOTH_WAVEFORM ? smoothedBins : bins).map((bin, idx) => {
                                const normAmp =
                                    Math.max(binAmp(bin) - (isFinite(stats.minAmp) ? stats.minAmp : 0), 0) /
                                    ampRange;
                                const easedAmp = Math.pow(clamp(normAmp, 0, 1), 0.6);
                                const baseAmp = easedAmp * VIEWBOX_HEIGHT;

                                const lowNorm =
                                    Math.max(
                                        bin.low - (isFinite(stats.bandMin.low) ? stats.bandMin.low : 0),
                                        0,
                                    ) / stats.bandMax.low;
                                const midNorm =
                                    Math.max(
                                        bin.mid - (isFinite(stats.bandMin.mid) ? stats.bandMin.mid : 0),
                                        0,
                                    ) / stats.bandMax.mid;
                                const highNorm =
                                    Math.max(
                                        bin.high - (isFinite(stats.bandMin.high) ? stats.bandMin.high : 0),
                                        0,
                                    ) / stats.bandMax.high;

                                const lowHeight = Math.max(
                                    VIEWBOX_HEIGHT * 0.05,
                                    baseAmp * 0.25 + clamp(lowNorm, 0, 1) * VIEWBOX_HEIGHT * 0.55,
                                );
                                const midHeight =
                                    clamp(midNorm, 0, 1) * VIEWBOX_HEIGHT * 0.35 +
                                    easedAmp * VIEWBOX_HEIGHT * 0.2 +
                                    VIEWBOX_HEIGHT * 0.05;
                                const highHeight =
                                    clamp(highNorm, 0, 1) * VIEWBOX_HEIGHT * 0.25 +
                                    easedAmp * VIEWBOX_HEIGHT * 0.12 +
                                    VIEWBOX_HEIGHT * 0.04;

                                const x = idx;
                                const lowY = VIEWBOX_HEIGHT - lowHeight;
                                const midY = VIEWBOX_HEIGHT - midHeight;
                                const highY = VIEWBOX_HEIGHT - highHeight;
                                return (
                                    <g key={idx} className="shadow-[0_0_10px_rgba(255,255,255,0.7)]">
                                        <rect
                                            x={x}
                                            y={lowY}
                                            width={1}
                                            height={lowHeight}
                                            fill="#0ea5e9"
                                            opacity={0.85}
                                        />
                                        <rect
                                            x={x}
                                            y={midY}
                                            width={1}
                                            height={midHeight}
                                            fill="#fbbf24"
                                            opacity={0.8}
                                        />
                                        <rect
                                            x={x}
                                            y={highY}
                                            width={1}
                                            height={highHeight}
                                            fill="#f43f5e"
                                            opacity={0.75}
                                        />
                                    </g>
                                );
                            });

                            return (
                                <>
                                    {intensityCurve && (
                                        <path
                                            d={`M0 ${VIEWBOX_HEIGHT} L${intensityCurve} L${Math.max(
                                                binCount,
                                                1,
                                            )} ${VIEWBOX_HEIGHT} Z`}
                                            fill="#a855f7"
                                            fillOpacity={0.35}
                                            stroke="#a855f7"
                                            strokeWidth={0.6}
                                            style={{ mixBlendMode: "screen" }}
                                        />
                                    )}
                                    {binRects}
                                </>
                            );
                        })()}
                    </svg>
                    <div
                        className="absolute inset-y-0 w-px bg-white/80 shadow-[0_0_10px_rgba(255,255,255,0.7)]"
                        style={{ left: pointerPosition, transform: "translateX(-1px)" }}
                    />
                </>
            )}
        </div>
    );
}

export default Waveform;
