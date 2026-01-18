import React, { useMemo } from "react";

type WaveBin = {
  min: number;
  max: number;
  rms: number;
};

type AudioWaveformClipProps = {
  bins?: WaveBin[] | null;
  title?: string | null;
  bpm?: number | null;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const binAmp = (bin: WaveBin) => Math.max(Math.abs(bin.min), Math.abs(bin.max), bin.rms);

const AudioWaveformClip = ({ bins, title, bpm }: AudioWaveformClipProps) => {
  const waveformDisabled = false;
  const view = useMemo(() => {
    if (waveformDisabled) return null;
    if (!bins || bins.length === 0) return null;
    const maxBars = 3000;
    const step = Math.max(1, Math.ceil(bins.length / maxBars));
    const sampled: WaveBin[] = [];
    for (let i = 0; i < bins.length; i += step) {
      sampled.push(bins[i]);
    }
    const width = sampled.length || 1;
    const height = 140;
    const mid = height / 2;
    const pad = 2;
    const usable = mid - pad;
    const maxAmp = Math.max(...sampled.map(binAmp), 1e-4);
    let d = "";
    sampled.forEach((bin, idx) => {
      const amp = binAmp(bin);
      const norm = clamp(amp / maxAmp, 0, 1);
      const line = norm * usable;
      const x = idx + 0.5;
      const y1 = mid - line;
      const y2 = mid + line;
      d += `M${x.toFixed(2)} ${y1.toFixed(2)} L${x.toFixed(2)} ${y2.toFixed(2)} `;
    });
    return { width, height, d };
  }, [bins]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-sm bg-[#0b0f16] border border-white/10">
      {view ? (
        <svg
          viewBox={`0 0 ${view.width} ${view.height}`}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
        >
          <path d={view.d} stroke="#7dd3fc" strokeWidth="1" fill="none" strokeLinecap="round" />
        </svg>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-[10px] text-gray-500">
          {waveformDisabled ? "Waveform disabled" : "No waveform"}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between px-2 py-1 text-[10px] text-gray-300 bg-black/40">
        <span className="truncate">{title || "Audio Clip"}</span>
        {typeof bpm === "number" && Number.isFinite(bpm) ? (
          <span>{bpm.toFixed(1)} BPM</span>
        ) : null}
      </div>
    </div>
  );
};

export default AudioWaveformClip;
