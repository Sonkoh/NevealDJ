import { useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

type FaderProps = {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  height?: number|string;
  disabled?: boolean;
  title?: string;
  ticks?: number;
  className?: string;
  orientation?: "vertical" | "horizontal";
  progressive?: boolean;
  style?: any
  handleSize?: number
  snapToMinZonePx?: number;
  snapValue?: number;
  snapToValueZonePx?: number;
  showHandle?: boolean;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function Fader({
  value,
  onChange,
  min = 0,
  max = 1,
  height = 50,
  disabled = false,
  title,
  ticks = 3,
  className = "",
  orientation = "vertical",
  progressive = false,
  style={},
  handleSize= 2,
  snapToMinZonePx = 0,
  snapValue,
  snapToValueZonePx = 0,
  showHandle = true,
}: FaderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? max : 1;
  const range = safeMax - safeMin || 1;
  const clamped = clamp(value, safeMin, safeMax);
  const normalized = clamp((clamped - safeMin) / range, 0, 1);

  const updateFromPointer = (clientPos: number) => {
    if (disabled) return;
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const relative = orientation === "horizontal"
      ? clamp(clientPos - rect.left, 0, rect.width)
      : clamp(clientPos - rect.top, 0, rect.height);
    const percent = orientation === "horizontal"
      ? relative / rect.width
      : 1 - relative / rect.height;

    if (snapToMinZonePx > 0) {
      const distanceToMinPx = orientation === "horizontal"
        ? relative
        : rect.height - relative;
      if (distanceToMinPx <= snapToMinZonePx) {
        onChange(safeMin);
        return;
      }
    }

    if (
      snapToValueZonePx > 0 &&
      snapValue != null &&
      Number.isFinite(snapValue)
    ) {
      const snapCandidate = clamp(snapValue, safeMin, safeMax);
      const snapNormalized = clamp((snapCandidate - safeMin) / range, 0, 1);
      const snapRelative = orientation === "horizontal"
        ? snapNormalized * rect.width
        : (1 - snapNormalized) * rect.height;
      if (Math.abs(relative - snapRelative) <= snapToValueZonePx) {
        onChange(snapCandidate);
        return;
      }
    }

    const next = safeMin + percent * range;
    onChange(clamp(next, safeMin, safeMax));
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    updateFromPointer(orientation === "horizontal" ? event.clientX : event.clientY);
    const handleMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      updateFromPointer(orientation === "horizontal" ? moveEvent.clientX : moveEvent.clientY);
    };
    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  };

  return (
    <div
      ref={trackRef}
      className={`relative flex-1 ${orientation === "horizontal" ? "h-6 my-3" : "w-6 my-3"} ${disabled ? "cursor-not-allowed opacity-60" : "cursor-grab active:cursor-grabbing"} ${className}`}
      style={
        orientation === "horizontal"
          ? {...{ maxWidth: `${height}px`, width: `${height}px` }, ...style}
          : {...{ maxHeight: `${height}px`, height: `${height}px` }, ...style}
      }
      onPointerDown={handlePointerDown}
      aria-disabled={disabled}
    >
      {orientation === "horizontal" ? (
        <>
          <div className="absolute w-1 w-2"></div>
          <div className="absolute inset-y-1/2 -translate-y-1/2 w-full h-[2px] bg-gray-700" />
          <div className="absolute inset-0 flex items-center justify-between pointer-events-none px-1">
            {Array.from({ length: ticks }).map((_, idx) => (
              <div key={idx} className="w-px h-4 bg-gray-500" />
            ))}
          </div>
          {showHandle ? (
            <div
              className={`absolute top-1/2 h-6 w-2 bg-white rounded-xs shadow-lg -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10`}
              style={{ left: `${normalized * 100}%` }}
              title={title}
            />
          ) : null}
        </>
      ) : (
        <>
          <div className="absolute inset-x-1/2 -translate-x-1/2 h-full w-[2px] bg-gray-700" />
          <div className="absolute inset-0 flex flex-col items-center justify-between pointer-events-none">
            {Array.from({ length: ticks }).map((_, idx) => {
              return (progressive ? (
                <div key={idx} className="h-px bg-gray-500" style={{ width: `${(14 * (ticks - idx) / ticks) + 2}px` }} />
              ) : (
                <div key={idx} className="h-px w-6 bg-gray-500" />
              ))
            })}
          </div>
          {showHandle ? (
            <div
              className={`absolute left-1/2 w-6 h-1.5 bg-white rounded-xs shadow-lg -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10 fader-tumb`}
              style={{ top: `${(1 - normalized) * 100}%` }}
              title={title}
            />
          ) : null}
        </>
      )}
    </div>
  );
}

export default Fader;
