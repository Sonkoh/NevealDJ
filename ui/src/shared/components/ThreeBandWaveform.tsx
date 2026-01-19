import React, { useMemo } from "react";

type WaveformBin = {
  min?: number;
  max?: number;
  rms?: number;
  low?: number;
  mid?: number;
  high?: number;
};

type ThreeBandWaveformProps = {
  bins?: WaveformBin[] | null;
  height?: number;
  maxBars?: number;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const resampleBins = (bins: WaveformBin[], targetCount: number) => {
  if (bins.length <= 1 || targetCount <= bins.length) return bins.slice();
  const out: WaveformBin[] = [];
  const lastIndex = bins.length - 1;
  for (let i = 0; i < targetCount; i += 1) {
    const t = (i / (targetCount - 1)) * lastIndex;
    const idx = Math.floor(t);
    const frac = t - idx;
    const a = bins[idx];
    const b = bins[Math.min(idx + 1, lastIndex)];
    out.push({
      min: (a.min ?? 0) + ((b.min ?? 0) - (a.min ?? 0)) * frac,
      max: (a.max ?? 0) + ((b.max ?? 0) - (a.max ?? 0)) * frac,
      rms: (a.rms ?? 0) + ((b.rms ?? 0) - (a.rms ?? 0)) * frac,
      low: (a.low ?? 0) + ((b.low ?? 0) - (a.low ?? 0)) * frac,
      mid: (a.mid ?? 0) + ((b.mid ?? 0) - (a.mid ?? 0)) * frac,
      high: (a.high ?? 0) + ((b.high ?? 0) - (a.high ?? 0)) * frac,
    });
  }
  return out;
};

const bandValue = (bin: WaveformBin, key: "low" | "mid" | "high") =>
  typeof bin[key] === "number" && Number.isFinite(bin[key] as number)
    ? Math.abs(bin[key] as number)
    : 0;

const fallbackAmp = (bin: WaveformBin) =>
  Math.max(Math.abs(bin.min ?? 0), Math.abs(bin.max ?? 0), bin.rms ?? 0);

function ThreeBandWaveform({
  bins,
  height = 140,
  maxBars = 3000,
}: ThreeBandWaveformProps) {
  const view = useMemo(() => {
    if (!bins || bins.length === 0) return null;
    const targetCount = Math.min(
      Math.max(1, maxBars),
      Math.max(bins.length, Math.floor(bins.length * 6)),
    );
    const sampled = resampleBins(bins, targetCount);
    const width = sampled.length || 1;
    const mid = height / 2;
    const pad = 2;
    const usable = mid - pad;
    const maxLow = Math.max(...sampled.map((bin) => bandValue(bin, "low")), 1e-4);
    const maxMid = Math.max(...sampled.map((bin) => bandValue(bin, "mid")), 1e-4);
    const maxHigh = Math.max(...sampled.map((bin) => bandValue(bin, "high")), 1e-4);
    const maxFallback = Math.max(...sampled.map(fallbackAmp), 1e-4);
    const hasBands =
      sampled.some((bin) => typeof bin.low === "number") ||
      sampled.some((bin) => typeof bin.mid === "number") ||
      sampled.some((bin) => typeof bin.high === "number");

    const buildPath = (key: "low" | "mid" | "high") => {
      if (sampled.length === 0) return "";
      const topPoints: string[] = [];
      const bottomPoints: string[] = [];
      const widthSpan = Math.max(sampled.length - 1, 1);
      for (let idx = 0; idx < sampled.length; idx += 1) {
        const bin = sampled[idx];
        const raw = hasBands ? bandValue(bin, key) : fallbackAmp(bin);
        const maxValue = hasBands
          ? key === "low"
            ? maxLow
            : key === "mid"
              ? maxMid
              : maxHigh
          : maxFallback;
        const norm = clamp(raw / maxValue, 0, 1);
        const line = norm * usable;
        const x = sampled.length > 1 ? (idx / (sampled.length - 1)) * widthSpan : 0;
        const y1 = mid - line;
        const y2 = mid + line;
        topPoints.push(`${x.toFixed(2)},${y1.toFixed(2)}`);
        bottomPoints.push(`${x.toFixed(2)},${y2.toFixed(2)}`);
      }
      bottomPoints.reverse();
      return `M ${topPoints.join(" L ")} L ${bottomPoints.join(" L ")} Z`;
    };

    return {
      width: Math.max(sampled.length - 1, 1),
      height,
      hasBands,
      paths: {
        low: buildPath("low"),
        mid: buildPath("mid"),
        high: buildPath("high"),
      },
    };
  }, [bins, height, maxBars]);

  if (!view) return null;

  return (
    <svg
      viewBox={`0 0 ${view.width} ${view.height}`}
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full"
    >
      <path d={view.paths.low} fill="#f59e0b" fillOpacity={0.85} />
      <path d={view.paths.mid} fill="#f8fafc" fillOpacity={0.85} />
      <path d={view.paths.high} fill="#2563eb" fillOpacity={0.75} />
    </svg>
  );
}

export default ThreeBandWaveform;
