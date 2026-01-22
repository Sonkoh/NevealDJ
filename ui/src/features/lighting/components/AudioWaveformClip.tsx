import React from "react";
import ThreeBandWaveform from "../../../shared/components/ThreeBandWaveform";

type WaveBin = {
  min: number;
  max: number;
  rms: number;
  low?: number;
  mid?: number;
  high?: number;
};

type AudioWaveformClipProps = {
  bins?: WaveBin[] | null;
  title?: string | null;
  bpm?: number | null;
  binDurationSeconds?: number | null;
  beatOffsetSeconds?: number | null;
};

const AudioWaveformClip = ({
  bins,
  title,
  bpm,
  binDurationSeconds,
  beatOffsetSeconds,
}: AudioWaveformClipProps) => {
  const waveformDisabled = false;
  const hasWaveform = !waveformDisabled && !!bins && bins.length > 0;

  return (
    <div className="relative h-full w-full overflow-hidden rounded-sm">
      {hasWaveform ? (
        <ThreeBandWaveform
          bins={bins}
          height={140}
          maxBars={12000}
          bpm={bpm ?? null}
          binDurationSeconds={binDurationSeconds ?? null}
          beatOffsetSeconds={beatOffsetSeconds ?? null}
        />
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

export default React.memo(AudioWaveformClip);
