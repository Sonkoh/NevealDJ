import { useRef, type CSSProperties } from "react";
import type { EditPhase } from "./NumberField.tsx";

export interface FaderProps {
  value: number; // min..max
  onChange: (v: number, phase: EditPhase) => void;
  min?: number;
  max?: number;
  orientation?: "vertical" | "horizontal";
  /** length in px (height when vertical, width when horizontal); omit to fill */
  length?: number | string;
  thickness?: number;
  color?: string;
  /** value reset on double click */
  resetValue?: number;
  disabled?: boolean;
  className?: string;
  tip?: string;
  /** show value label */
  showValue?: boolean;
  format?: (v: number) => string;
}

/**
 * Slider / fader. Click jumps to position, drag moves, Shift = fine (x0.1 relative), double-click resets,
 * wheel steps 1%.
 */
export function Fader({ value, onChange, min = 0, max = 1, orientation = "horizontal", length, thickness, color, resetValue, disabled, className, tip, showValue, format }: FaderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ lastPos: number; v: number; fine: boolean } | null>(null);
  const vert = orientation === "vertical";
  const range = max - min || 1;
  const frac = Math.min(1, Math.max(0, (value - min) / range));

  const posToValue = (clientX: number, clientY: number): number => {
    const r = ref.current!.getBoundingClientRect();
    const f = vert ? 1 - (clientY - r.top) / r.height : (clientX - r.left) / r.width;
    return min + Math.min(1, Math.max(0, f)) * range;
  };

  const onDown = (e: React.PointerEvent) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const v = e.shiftKey ? value : posToValue(e.clientX, e.clientY);
    drag.current = { lastPos: vert ? e.clientY : e.clientX, v, fine: e.shiftKey };
    if (!e.shiftKey) onChange(v, "live");
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const pos = vert ? e.clientY : e.clientX;
    if (e.shiftKey) {
      const r = ref.current!.getBoundingClientRect();
      const len = vert ? r.height : r.width;
      const delta = ((pos - d.lastPos) / len) * range * 0.1 * (vert ? -1 : 1);
      d.v = Math.min(max, Math.max(min, d.v + delta));
    } else {
      d.v = posToValue(e.clientX, e.clientY);
    }
    d.lastPos = pos;
    onChange(d.v, "live");
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d) onChange(d.v, "commit");
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
  };
  const onWheel = (e: React.WheelEvent) => {
    if (disabled) return;
    const dir = e.deltaY < 0 ? 1 : -1;
    onChange(Math.min(max, Math.max(min, value + dir * range * (e.shiftKey ? 0.001 : 0.01))), "commit");
  };

  const style: CSSProperties = {};
  if (vert) {
    style.height = length ?? "100%";
    if (thickness) style.width = thickness;
  } else {
    style.width = length ?? "100%";
    if (thickness) style.height = thickness;
  }
  if (color) (style as Record<string, string>)["--fader-color"] = color;
  const pct = frac * 100 + "%";
  return (
    <div
      ref={ref}
      className={["nv-fader", vert ? "is-vert" : "is-horiz", disabled ? "is-disabled" : "", className ?? ""].filter(Boolean).join(" ")}
      style={style}
      data-tip={tip}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onDoubleClick={() => resetValue != null && onChange(resetValue, "commit")}
      onWheel={onWheel}
      role="slider"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <div className="nv-fader-track">
        <div className="nv-fader-fill" style={vert ? { height: pct } : { width: pct }} />
      </div>
      <div className="nv-fader-thumb" style={vert ? { bottom: pct } : { left: pct }} />
      {showValue && <div className="nv-fader-value">{format ? format(value) : Math.round(frac * 100) + "%"}</div>}
    </div>
  );
}

/** horizontal slider with a label + value, for settings */
export function SliderRow({ label, value, onChange, min = 0, max = 1, format, resetValue }: { label: string; value: number; onChange: (v: number, phase: EditPhase) => void; min?: number; max?: number; format?: (v: number) => string; resetValue?: number }) {
  return (
    <div className="nv-sliderrow">
      <span className="nv-sliderrow-label">{label}</span>
      <Fader value={value} onChange={onChange} min={min} max={max} resetValue={resetValue} thickness={18} />
      <span className="nv-sliderrow-value">{format ? format(value) : Math.round(((value - min) / (max - min || 1)) * 100) + "%"}</span>
    </div>
  );
}
