import React, { useMemo } from "react";
import AutomatizationClips, { type AutomationPoint } from "./AutomatizationClips";

type LightingAudioClipInspectorProps = {
  t: (key: string, fallback?: string) => string;
  points: AutomationPoint[] | null;
  onChangePoints: (points: AutomationPoint[]) => void;
  loopCount: number;
  onLoopCountChange: (next: number) => void;
};

const buildPath = (points: AutomationPoint[], width: number, height: number, pad: number) => {
  if (!points.length) return "";
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const toX = (x: number) => pad + x * (width - pad * 2);
  const toY = (y: number) => pad + (1 - y) * (height - pad * 2);
  return sorted
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${toX(pt.x)} ${toY(pt.y)}`)
    .join(" ");
};

function LightingAudioClipInspector({
  t,
  points,
  onChangePoints,
  loopCount,
  onLoopCountChange,
}: LightingAudioClipInspectorProps) {
  const loopMax = 8;
  const segmentWidth = 240;
  const segmentHeight = 120;
  const loopPath = useMemo(() => {
    if (!points?.length) return "";
    return buildPath(points, segmentWidth, segmentHeight, 6);
  }, [points]);

  return (
    <main className="grid grid-rows-[28px_1fr] h-full overflow-hidden">
      <div className="module flex justify-between items-center px-1 min-h-7">
        <p className="text-sm text-gray-400 font-bold">{t("lighting.inspectorTitle")}</p>
      </div>
      <div className="module-1 h-full min-h-0 flex flex-col gap-2 p-2">
        {points ? (
          <div className="relative h-[200px]">
            <AutomatizationClips value={points} onChange={onChangePoints} />
          </div>
        ) : null}
        <div className="module-1 grid grid-rows-[26px_1fr] min-h-[120px]">
          <div className="module flex items-center justify-between px-2">
            <span className="text-xs text-gray-300 font-semibold">Loop</span>
            <div className="flex items-center gap-1">
              <span className="text-xs text-gray-300 w-6 text-center">{loopCount}</span>
              <button
                type="button"
                className="h-6 w-6 rounded border border-gray-700 bg-gray-900 text-gray-300 hover:bg-gray-800"
                onClick={() => onLoopCountChange(Math.max(0, loopCount - 1))}
                aria-label="Decrease loop"
              >
                –
              </button>
              <button
                type="button"
                className="h-6 w-6 rounded border border-gray-700 bg-gray-900 text-gray-300 hover:bg-gray-800"
                onClick={() => onLoopCountChange(Math.min(loopMax, loopCount + 1))}
                aria-label="Increase loop"
              >
                +
              </button>
            </div>
          </div>
          <div className="relative overflow-hidden">
            {loopPath && loopCount > 0 ? (
              <div className="absolute inset-0 flex items-center px-2 overflow-hidden">
                <svg
                  viewBox={`0 0 ${segmentWidth * (loopCount + 1)} ${segmentHeight}`}
                  className="h-full w-full"
                >
                  {Array.from({ length: loopCount + 1 }).map((_, idx) => (
                    <g
                      key={idx}
                      transform={`translate(${idx * segmentWidth} 0)`}
                      opacity={idx === 0 ? 0.9 : 0.35}
                    >
                      <rect
                        x={0}
                        y={0}
                        width={segmentWidth}
                        height={segmentHeight}
                        fill="transparent"
                      />
                      <path d={loopPath} stroke="#e5e7eb" strokeWidth="2" fill="none" strokeLinecap="butt" />
                    </g>
                  ))}
                </svg>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-gray-500">
                0
              </div>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

export default LightingAudioClipInspector;
