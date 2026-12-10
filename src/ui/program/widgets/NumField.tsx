import { useEffect, useRef, useState } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import { clamp } from "../model/format.ts";

export interface NumFieldProps {
  value: number;
  /** final = true on commit (blur / enter / scrub end) */
  onChange: (v: number, final: boolean) => void;
  min?: number;
  max?: number;
  /** scrub sensitivity: value units per pixel */
  step?: number;
  decimals?: number;
  suffix?: string;
  className?: string;
  title?: string;
  disabled?: boolean;
  /** allow horizontal drag-scrub (default true) */
  scrub?: boolean;
  width?: number;
}

/** Compact numeric field: drag horizontally to scrub (shift = fine), click to type. */
export function NumField(p: NumFieldProps) {
  const [edit, setEdit] = useState<string | null>(null);
  const drag = useRef<{ x: number; v: number; moved: boolean } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dec = p.decimals ?? 2;
  const lo = p.min ?? -Infinity, hi = p.max ?? Infinity;
  const fmt = (v: number) => {
    const s = (Math.round(v * 10 ** dec) / 10 ** dec).toString();
    return s;
  };

  useEffect(() => {
    if (edit !== null) inputRef.current?.select();
  }, [edit !== null]);

  const commit = () => {
    if (edit === null) return;
    const n = Number(edit.replace(",", "."));
    setEdit(null);
    if (Number.isFinite(n)) p.onChange(clamp(n, lo, hi), true);
  };

  if (edit !== null) {
    return (
      <input
        ref={inputRef}
        className={"nv-prog-num editing " + (p.className ?? "")}
        style={{ width: p.width }}
        value={edit}
        autoFocus
        onChange={(e) => setEdit(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          else if (e.key === "Escape") setEdit(null);
          e.stopPropagation();
        }}
      />
    );
  }

  const onDown = (e: RPointerEvent) => {
    if (p.disabled || e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, v: p.value, moved: false };
  };
  const onMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d || p.scrub === false) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 3) return;
    d.moved = true;
    const step = (p.step ?? 0.01) * (e.shiftKey ? 0.1 : 1);
    const v = clamp(Math.round((d.v + dx * step) * 10 ** dec) / 10 ** dec, lo, hi);
    p.onChange(v, false);
  };
  const onUp = (e: RPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) setEdit(fmt(p.value));
    else {
      const step = (p.step ?? 0.01) * (e.shiftKey ? 0.1 : 1);
      p.onChange(clamp(Math.round((d.v + (e.clientX - d.x) * step) * 10 ** dec) / 10 ** dec, lo, hi), true);
    }
  };
  return (
    <span
      className={"nv-prog-num " + (p.disabled ? "disabled " : "") + (p.className ?? "")}
      style={{ width: p.width }}
      title={p.title}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      tabIndex={p.disabled ? -1 : 0}
      onKeyDown={(e) => {
        if (e.key === "Enter") setEdit(fmt(p.value));
      }}
    >
      {fmt(p.value)}
      {p.suffix && <span className="nv-prog-num-suffix">{p.suffix}</span>}
    </span>
  );
}

/** inline text cell: shows text, click to edit, commits on blur/enter */
export function TextField(p: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const [edit, setEdit] = useState<string | null>(null);
  if (edit === null)
    return (
      <span className={"nv-prog-text " + (p.className ?? "")} onClick={() => setEdit(p.value)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setEdit(p.value)}>
        {p.value || <span className="nv-prog-placeholder">{p.placeholder}</span>}
      </span>
    );
  const commit = () => {
    if (edit !== p.value) p.onChange(edit);
    setEdit(null);
  };
  return (
    <input
      className={"nv-prog-text editing " + (p.className ?? "")}
      autoFocus
      value={edit}
      onChange={(e) => setEdit(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        else if (e.key === "Escape") setEdit(null);
        e.stopPropagation();
      }}
    />
  );
}
