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
  bpm?: number | null;
  binDurationSeconds?: number | null;
  beatOffsetSeconds?: number | null;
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

const smoothValues = (values: number[], windowSize: number) => {
  const out = new Array(values.length).fill(0);
  if (!values.length) return out;
  const window = Math.max(1, Math.floor(windowSize));
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= window) {
      sum -= values[i - window];
    }
    const divisor = Math.min(i + 1, window);
    out[i] = sum / divisor;
  }
  return out;
};

const emaValues = (values: number[], windowSize: number) => {
  const out = new Array(values.length).fill(0);
  if (!values.length) return out;
  const window = Math.max(1, Math.floor(windowSize));
  const alpha = 2 / (window + 1);
  let prev = values[0] ?? 0;
  out[0] = prev;
  for (let i = 1; i < values.length; i += 1) {
    prev = values[i] * alpha + prev * (1 - alpha);
    out[i] = prev;
  }
  return out;
};

const buildPeakList = (
  values: number[],
  baselineWindow: number,
  minGap: number,
  thresholdRatio: number,
) => {
  const baseline = emaValues(values, baselineWindow);
  const diff = values.map((v, idx) => Math.max(0, v - baseline[idx]));
  const maxValue = Math.max(...diff, 1e-4);
  const threshold = maxValue * thresholdRatio;
  const peaks: Array<{ index: number; amp: number }> = [];
  let lastIndex = -Infinity;
  let runMax = 0;
  let runIndex = -1;
  for (let i = 0; i < diff.length; i += 1) {
    const value = diff[i];
    if (value >= threshold) {
      if (value > runMax) {
        runMax = value;
        runIndex = i;
      }
      continue;
    }
    if (runIndex >= 0 && runIndex - lastIndex >= minGap) {
      peaks.push({ index: runIndex, amp: clamp(runMax / maxValue, 0, 1) });
      lastIndex = runIndex;
    }
    runMax = 0;
    runIndex = -1;
  }
  if (runIndex >= 0 && runIndex - lastIndex >= minGap) {
    peaks.push({ index: runIndex, amp: clamp(runMax / maxValue, 0, 1) });
  }
  return peaks;
};

const buildPeaksPath = (
  peaks: Array<{ index: number; amp: number }>,
  total: number,
  height: number,
  decaySamples: number,
) => {
  if (!peaks.length || total <= 1) return "";
  const widthSpan = Math.max(total - 1, 1);
  const mid = height / 2;
  const pad = 2;
  const usable = Math.max(1, mid - pad);
  const attack = Math.max(1, Math.floor(decaySamples / 6));
  let path = "";
  for (let idx = 0; idx < peaks.length; idx += 1) {
    const peak = peaks[idx];
    const nextPeak = peaks[idx + 1];
    const amp = clamp(peak.amp, 0, 1);
    const line = amp * usable;
    const startIdx = Math.max(0, peak.index - attack);
    const endIdx = Math.min(
      total - 1,
      nextPeak ? Math.min(nextPeak.index, peak.index + decaySamples) : peak.index + decaySamples,
    );
    const x0 = (startIdx / (total - 1)) * widthSpan;
    const xPeak = (peak.index / (total - 1)) * widthSpan;
    const x1 = (endIdx / (total - 1)) * widthSpan;
    const yTop = mid - line;
    const yBot = mid + line;
    path += `M ${x0.toFixed(2)} ${mid.toFixed(2)} L ${xPeak.toFixed(2)} ${yTop.toFixed(
      2,
    )} L ${x1.toFixed(2)} ${mid.toFixed(2)} L ${xPeak.toFixed(2)} ${yBot.toFixed(2)} Z `;
  }
  return path.trim();
};

const ThreeBandWaveform = React.memo(function ThreeBandWaveform({
  bins,
  height = 140,
  maxBars = 3000,
  bpm,
  binDurationSeconds,
  beatOffsetSeconds,
}: ThreeBandWaveformProps) {
  const view = useMemo(() => {
    if (!bins || bins.length === 0) return null;
    const targetCount = Math.min(Math.max(1, maxBars), bins.length);
    const sampled = resampleBins(bins, targetCount);
    const width = sampled.length || 1;
    const mid = height / 2;
    const pad = 2;
    const usable = Math.max(1, mid - pad);
    const hasBands =
      sampled.some((bin) => typeof bin.low === "number") ||
      sampled.some((bin) => typeof bin.high === "number");

    const smoothWindowLow = 1;
    const smoothWindowHigh = 1;
    const baselineLowWindow = Math.max(6, Math.floor(sampled.length / 70));
    const baselineHighWindow = Math.max(6, Math.floor(sampled.length / 60));
    const minGap = Math.max(2, Math.floor(sampled.length / 200));
    const thresholdRatio = 0.1;

    const rawLow = smoothValues(sampled.map((bin) => bandValue(bin, "low")), smoothWindowLow);
    const rawHigh = smoothValues(sampled.map((bin) => bandValue(bin, "high")), smoothWindowHigh);
    const rawFallback = smoothValues(sampled.map(fallbackAmp), smoothWindowHigh);

    const maxLow = Math.max(...rawLow, 1e-4);
    const maxHigh = Math.max(...rawHigh, 1e-4);
    const maxFallback = Math.max(...rawFallback, 1e-4);

    const canUseBeatGrid =
      typeof bpm === "number" &&
      Number.isFinite(bpm) &&
      bpm > 0 &&
      typeof binDurationSeconds === "number" &&
      Number.isFinite(binDurationSeconds) &&
      binDurationSeconds > 0;

    let lowPeaks: Array<{ index: number; amp: number }> = [];
    let highPeaks: Array<{ index: number; amp: number }> = [];
    let midPeaks: Array<{ index: number; amp: number }> = [];
    let fallbackPeaks: Array<{ index: number; amp: number }> = [];
    let decaySamplesLow = Math.max(3, Math.floor(sampled.length / 360));
    let decaySamplesHigh = Math.max(3, Math.floor(sampled.length / 340));
    let decaySamplesMid = Math.max(2, Math.floor(sampled.length / 420));

    if (canUseBeatGrid) {
      const beatSeconds = 60 / bpm;
      const totalBins = bins.length;
      const resampledSpan = Math.max(1, sampled.length - 1);
      const sourceSpan = Math.max(1, totalBins - 1);
      const effectiveBinDurationSeconds =
        binDurationSeconds * (sourceSpan / resampledSpan);
      const binsPerBeat = Math.max(1, beatSeconds / effectiveBinDurationSeconds);
      const offsetBins = (beatOffsetSeconds ?? 0) / effectiveBinDurationSeconds;
      const halfWindow = Math.max(1, Math.floor(binsPerBeat * 0.3));
      const maxBeat = Math.ceil((sampled.length - offsetBins) / binsPerBeat);
      decaySamplesLow = Math.max(2, Math.floor(binsPerBeat * 0.9));
      decaySamplesHigh = Math.max(2, Math.floor(binsPerBeat * 0.7));
      decaySamplesMid = Math.max(2, Math.floor(binsPerBeat * 0.45));
      for (let beat = 0; beat < maxBeat; beat += 1) {
        const center = offsetBins + beat * binsPerBeat;
        if (center < -halfWindow || center > sampled.length - 1 + halfWindow) continue;
        const start = Math.max(0, Math.floor(center - halfWindow));
        const end = Math.min(sampled.length - 1, Math.ceil(center + halfWindow));
        let lowPeak = 0;
        let highPeak = 0;
        let fallbackPeak = 0;
        for (let i = start; i <= end; i += 1) {
          lowPeak = Math.max(lowPeak, rawLow[i] ?? 0);
          highPeak = Math.max(highPeak, rawHigh[i] ?? 0);
          fallbackPeak = Math.max(fallbackPeak, rawFallback[i] ?? 0);
        }
        lowPeaks.push({
          index: center,
          amp: clamp(lowPeak / maxLow, 0, 1),
        });
        highPeaks.push({
          index: center,
          amp: clamp(highPeak / maxHigh, 0, 1),
        });
        midPeaks.push({
          index: center,
          amp: clamp(fallbackPeak / maxFallback, 0, 1),
        });
        fallbackPeaks.push({
          index: center,
          amp: clamp(fallbackPeak / maxFallback, 0, 1),
        });
      }
    } else {
      lowPeaks = buildPeakList(rawLow, baselineLowWindow, minGap, thresholdRatio);
      highPeaks = buildPeakList(rawHigh, baselineHighWindow, minGap, thresholdRatio);
      midPeaks = buildPeakList(rawFallback, baselineHighWindow, minGap, thresholdRatio);
      fallbackPeaks = buildPeakList(rawFallback, baselineHighWindow, minGap, thresholdRatio);
    }

    return {
      width: Math.max(sampled.length - 1, 1),
      height,
      hasBands,
      paths: {
        low: buildPeaksPath(
          hasBands ? lowPeaks : fallbackPeaks,
          sampled.length,
          height,
          decaySamplesLow,
        ),
        mid: buildPeaksPath(
          hasBands ? midPeaks : fallbackPeaks,
          sampled.length,
          height,
          decaySamplesMid,
        ),
        high: buildPeaksPath(
          hasBands ? highPeaks : fallbackPeaks,
          sampled.length,
          height,
          decaySamplesHigh,
        ),
      },
    };
  }, [bins, height, maxBars, bpm, binDurationSeconds, beatOffsetSeconds]);

  if (!view) return null;

  return (
    <svg
      viewBox={`0 0 ${view.width} ${view.height}`}
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full"
    >
      <path d={view.paths.low} fill="#f59e0b" fillOpacity={0.95} />
      <path d={view.paths.high} fill="#2563eb" fillOpacity={0.85} />
    </svg>
  );
});

export default ThreeBandWaveform;
