import { useEffect, useRef, useState, type CSSProperties } from "react";

export type EditPhase = "live" | "commit";

export interface NumberFieldProps {
  /** null = mixed values (multi-selection) */
  value: number | null;
  /** live = while scrubbing (do not push history), commit = final value */
  onChange: (v: number, phase: EditPhase) => void;
  step?: number;
  min?: number;
  max?: number;
  precision?: number;
  unit?: string;
  /** small leading label inside the field (e.g. X / Y / Z), also the scrub handle */
  label?: string;
  labelColor?: string;
  disabled?: boolean;
  width?: number | string;
  className?: string;
  tip?: string;
  /** integer field */
  int?: boolean;
}

function clamp(v: number, min?: number, max?: number): number {
  if (min != null && v < min) v = min;
  if (max != null && v > max) v = max;
  return v;
}

/** safe arithmetic expression parser for typed values ("2*3", "1.5+0.25") */
export function parseNum(s: string): number | null {
  const src = s.replace(/,/g, ".").replace(/[^0-9+\-*/().eE]/g, "");
  if (!src) return null;
  let i = 0;
  const peek = () => src[i];
  const expr = (): number => {
    let v = term();
    while (peek() === "+" || peek() === "-") v = src[i++] === "+" ? v + term() : v - term();
    return v;
  };
  const term = (): number => {
    let v = factor();
    while (peek() === "*" || peek() === "/") v = src[i++] === "*" ? v * factor() : v / factor();
    return v;
  };
  const factor = (): number => {
    if (peek() === "-") { i++; return -factor(); }
    if (peek() === "+") { i++; return factor(); }
    if (peek() === "(") { i++; const v = expr(); if (peek() === ")") i++; return v; }
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (!m) throw new Error("nan");
    i += m[0].length;
    return parseFloat(m[0]);
  };
  try {
    const v = expr();
    return i === src.length && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Numeric field: drag horizontally to scrub (Shift = fine, Ctrl = coarse), click to type,
 * arrow keys step, wheel while focused steps, Enter/blur commits, Esc cancels. Accepts simple maths.
 */
export function NumberField({ value, onChange, step = 0.1, min, max, precision, unit, label, labelColor, disabled, width, className, tip, int }: NumberFieldProps) {
  const prec = precision ?? (int ? 0 : step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; start: number; moved: boolean; acc: number; id: number } | null>(null);
  const [scrubbing, setScrubbing] = useState(false);

  const fmt = (v: number | null) => (v == null ? "—" : (int ? Math.round(v) : v).toFixed(prec));

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const finishEdit = (commit: boolean) => {
    if (commit) {
      const v = parseNum(text);
      if (v != null) {
        let nv = clamp(v, min, max);
        if (int) nv = Math.round(nv);
        if (nv !== value) onChange(nv, "commit");
      }
    }
    setEditing(false);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || editing || e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, start: value ?? 0, moved: false, acc: 0, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 3) return;
    if (!d.moved) {
      d.moved = true;
      setScrubbing(true);
    }
    d.x = e.clientX;
    const mul = e.shiftKey ? 0.1 : e.ctrlKey || e.metaKey ? 10 : 1;
    d.acc += dx * step * mul;
    let nv = clamp(d.start + d.acc, min, max);
    nv = int ? Math.round(nv) : Number(nv.toFixed(Math.max(prec, 3)));
    onChange(nv, "live");
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    if (!d) return;
    if (d.moved) {
      setScrubbing(false);
      let nv = clamp(d.start + d.acc, min, max);
      nv = int ? Math.round(nv) : Number(nv.toFixed(Math.max(prec, 3)));
      onChange(nv, "commit");
    } else {
      setText(value == null ? "" : fmt(value));
      setEditing(true);
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === "Enter") finishEdit(true);
    else if (e.key === "Escape") finishEdit(false);
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const mul = e.shiftKey ? 0.1 : e.ctrlKey ? 10 : 1;
      const cur = parseNum(text) ?? value ?? 0;
      let nv = clamp(cur + (e.key === "ArrowUp" ? 1 : -1) * step * mul, min, max);
      if (int) nv = Math.round(nv);
      setText(nv.toFixed(prec));
      onChange(nv, "commit");
    }
  };

  const style: CSSProperties | undefined = width != null ? { width } : undefined;
  const cls = ["nv-num", disabled ? "is-disabled" : "", scrubbing ? "is-scrubbing" : "", value == null ? "is-mixed" : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <div
      className={cls}
      style={style}
      data-tip={tip}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {label && (
        <span className="nv-num-label" style={labelColor ? { color: labelColor } : undefined}>
          {label}
        </span>
      )}
      {editing ? (
        <input
          ref={inputRef}
          className="nv-num-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => finishEdit(true)}
          onKeyDown={onKey}
          onPointerDown={(e) => e.stopPropagation()}
        />
      ) : (
        <span className="nv-num-value">
          {fmt(value)}
          {unit && value != null && <span className="nv-num-unit">{unit}</span>}
        </span>
      )}
    </div>
  );
}

/** three NumberFields X/Y/Z */
export function Vec3Field({ value, onChange, step = 0.05, precision, unit, disabled, labels = ["X", "Y", "Z"] }: { value: (number | null)[]; onChange: (axis: 0 | 1 | 2, v: number, phase: EditPhase) => void; step?: number; precision?: number; unit?: string; disabled?: boolean; labels?: string[] }) {
  const colors = ["#ff6b6b", "#5fdc7a", "#5aa9ff"];
  return (
    <div className="nv-vec3">
      {[0, 1, 2].map((i) => (
        <NumberField
          key={i}
          label={labels[i]}
          labelColor={colors[i]}
          value={value[i] ?? null}
          step={step}
          precision={precision}
          unit={unit}
          disabled={disabled}
          onChange={(v, ph) => onChange(i as 0 | 1 | 2, v, ph)}
        />
      ))}
    </div>
  );
}
