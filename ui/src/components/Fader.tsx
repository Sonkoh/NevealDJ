import { useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

type FaderProps = {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  height?: number;
  disabled?: boolean;
  title?: string;
  ticks?: number;
  className?: string;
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
}: FaderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? max : 1;
  const range = safeMax - safeMin || 1;
  const clamped = clamp(value, safeMin, safeMax);
  const normalized = clamp((clamped - safeMin) / range, 0, 1);

  const updateFromPointer = (clientY: number) => {
    if (disabled) return;
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const relativeY = clamp(clientY - rect.top, 0, rect.height);
    const percent = 1 - relativeY / rect.height;
    const next = safeMin + percent * range;
    onChange(clamp(next, safeMin, safeMax));
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    updateFromPointer(event.clientY);
    const handleMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      updateFromPointer(moveEvent.clientY);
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
      className={`relative flex-1 w-6 my-3 ${disabled ? "cursor-not-allowed opacity-60" : "cursor-grab active:cursor-grabbing"} ${className}`}
      style={{ maxHeight: `${height}px`, height: `${height}px` }}
      onPointerDown={handlePointerDown}
      aria-disabled={disabled}
    >
      <div className="absolute inset-x-1/2 -translate-x-1/2 h-full w-[2px] bg-gray-700" />
      <div className="absolute inset-0 flex flex-col items-center justify-between pointer-events-none">
        {Array.from({ length: ticks }).map((_, idx) => (
          <div key={idx} className="h-px w-6 bg-gray-500" />
        ))}
      </div>
      <div
        className="absolute left-1/2 w-6 h-2 bg-white rounded-xs shadow-lg -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10"
        style={{ top: `${(1 - normalized) * 100}%` }}
        title={title}
      />
    </div>
  );
}

export default Fader;
