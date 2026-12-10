import { useRef } from "react";
import type { CSSProperties, PointerEvent as RPointerEvent, WheelEvent as RWheelEvent } from "react";
import { clamp } from "../model/format.ts";

export interface FaderProps {
  /** 0..1 */
  value: number;
  /** v = new absolute value (0..1), delta = change since last call */
  onChange: (v: number, delta: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  vertical?: boolean;
  color?: string;
  className?: string;
  style?: CSSProperties;
  /** jump to pointer on press (default true); false = grab & drag relative */
  jump?: boolean;
  title?: string;
  /** show a secondary marker (e.g. live output) */
  marker?: number | null;
}

/** Console-style fader. Shift = fine. Wheel = small steps. Double-click = full/zero toggle. */
export function Fader(p: FaderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ last: number; pos: number } | null>(null);

  const posFromEvent = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return p.vertical ? clamp(1 - (e.clientY - r.top) / r.height, 0, 1) : clamp((e.clientX - r.left) / r.width, 0, 1);
  };

  const onDown = (e: RPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    p.onStart?.();
    const pos = posFromEvent(e);
    if (p.jump !== false && !e.shiftKey) {
      const v = pos;
      p.onChange(v, v - p.value);
      drag.current = { last: v, pos };
    } else drag.current = { last: p.value, pos };
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const pos = posFromEvent(e);
    const dp = (pos - d.pos) * (e.shiftKey ? 0.1 : 1);
    d.pos = pos;
    const v = clamp(d.last + dp, 0, 1);
    if (v !== d.last) {
      const delta = v - d.last;
      d.last = v;
      p.onChange(v, delta);
    }
  };
  const onUp = () => {
    if (!drag.current) return;
    drag.current = null;
    p.onEnd?.();
  };
  const onWheel = (e: RWheelEvent) => {
    const step = (e.shiftKey ? 0.002 : 0.02) * (e.deltaY > 0 ? -1 : 1);
    const v = clamp(p.value + step, 0, 1);
    p.onChange(v, v - p.value);
  };

  const pct = clamp(p.value, 0, 1) * 100;
  const fill: CSSProperties = p.vertical ? { height: pct + "%" } : { width: pct + "%" };
  const thumb: CSSProperties = p.vertical ? { bottom: pct + "%" } : { left: pct + "%" };
  return (
    <div
      ref={ref}
      className={"nv-prog-fader " + (p.vertical ? "v " : "h ") + (p.className ?? "")}
      style={{ ...p.style, ["--fader-color" as string]: p.color ?? "var(--accent)" }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onWheel={onWheel}
      onDoubleClick={() => { const v = p.value > 0.5 ? 0 : 1; p.onChange(v, v - p.value); }}
      title={p.title}
    >
      <div className="nv-prog-fader-fill" style={fill} />
      {p.marker != null && <div className="nv-prog-fader-marker" style={p.vertical ? { bottom: clamp(p.marker, 0, 1) * 100 + "%" } : { left: clamp(p.marker, 0, 1) * 100 + "%" }} />}
      <div className="nv-prog-fader-thumb" style={thumb} />
    </div>
  );
}
