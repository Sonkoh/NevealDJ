import { useRef } from "react";
import type { PointerEvent as RPointerEvent, ReactNode, WheelEvent as RWheelEvent } from "react";
import { useProgrammer } from "../../../app/programmer.ts";
import { useT } from "../../../i18n/index.ts";
import { useAttrDisplay } from "../hooks.ts";
import { META, clamp, formatAttr, fromDisplay, toDisplay } from "../model/format.ts";
import { NumField } from "./NumField.tsx";

export interface AttrRowProps {
  attr: number;
  label?: string;
  /** slider range override (attribute units) */
  min?: number;
  max?: number;
  /** extra controls on the right (quick buttons) */
  children?: ReactNode;
  /** hide when the selection does not support the attribute (default true) */
  hideUnsupported?: boolean;
  /** centre-zero bar (signed attributes) */
  bipolar?: boolean;
}

/**
 * One attribute: label · active dot · slider (drag = absolute; with FAN on, or shift, drag is relative)
 * · value with unit (drag to scrub / click to type) · release.
 */
export function AttrRow(p: AttrRowProps) {
  const t = useT();
  const d = useAttrDisplay(p.attr);
  const fan = useProgrammer((s) => s.fan);
  const m = META[p.attr];
  const min = p.min ?? m.min, max = p.max ?? m.max;
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pos: number; rel: boolean } | null>(null);
  if (!d.supported && p.hideUnsupported !== false) return null;
  const prog = useProgrammer.getState();
  const bipolar = p.bipolar ?? min < 0;
  const range = max - min || 1;

  const posOf = (e: { clientX: number }) => {
    const r = trackRef.current!.getBoundingClientRect();
    return clamp((e.clientX - r.left) / r.width, 0, 1);
  };
  const onDown = (e: RPointerEvent) => {
    if (e.button !== 0 || !d.supported) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const pos = posOf(e);
    const rel = fan || e.shiftKey;
    drag.current = { pos, rel };
    if (!rel) prog.setAttr(p.attr, min + pos * range);
  };
  const onMove = (e: RPointerEvent) => {
    const dr = drag.current;
    if (!dr) return;
    const pos = posOf(e);
    if (dr.rel) {
      const dd = (pos - dr.pos) * range * (e.shiftKey ? 0.1 : 1);
      dr.pos = pos;
      if (dd) prog.nudge(p.attr, dd);
    } else {
      dr.pos = pos;
      prog.setAttr(p.attr, min + pos * range);
    }
  };
  const onUp = () => { drag.current = null; };
  const onWheel = (e: RWheelEvent) => {
    if (!d.supported) return;
    const step = (m.discrete ? 1 : range / (e.shiftKey ? 1000 : 100)) * (e.deltaY > 0 ? -1 : 1);
    prog.nudge(p.attr, step);
  };

  const v = d.value ?? m.def;
  const pos = clamp((v - min) / range, 0, 1);
  const zero = clamp((0 - min) / range, 0, 1);
  const fillStyle = bipolar
    ? { left: Math.min(pos, zero) * 100 + "%", width: Math.abs(pos - zero) * 100 + "%" }
    : { left: 0, width: pos * 100 + "%" };

  return (
    <div className={"nv-prog-attr fam-" + m.family + (d.active ? " active" : "") + (!d.supported ? " unsupported" : "")}>
      <span className="nv-prog-attr-dot" title={d.active ? t("prog.attr.active") : ""} />
      <span className="nv-prog-attr-label" title={t(m.label)}>{p.label ?? t(m.label)}</span>
      <div
        ref={trackRef}
        className={"nv-prog-attr-track" + (fan ? " fan" : "")}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
        onDoubleClick={() => prog.setAttr(p.attr, m.def)}
        title={t("prog.attr.trackHint")}
      >
        <div className="nv-prog-attr-fill" style={fillStyle} />
        <div className="nv-prog-attr-thumb" style={{ left: pos * 100 + "%" }} />
      </div>
      <NumField
        className={"nv-prog-attr-value" + (d.mixed ? " mixed" : "")}
        value={toDisplay(p.attr, v)}
        decimals={m.unit === "%" || m.unit === "K" || m.discrete ? 0 : m.unit === "rps" || m.unit === "x" ? 2 : 1}
        step={(toDisplay(p.attr, max) - toDisplay(p.attr, min)) / 300}
        min={toDisplay(p.attr, Math.min(min, m.min))}
        max={toDisplay(p.attr, Math.max(max, m.max))}
        suffix={m.unit === "#" ? "" : m.unit === "rps" ? " rps" : m.unit}
        title={formatAttr(p.attr, v) + (d.mixed ? " · " + t("prog.attr.mixed") : "")}
        onChange={(nv) => prog.setAttr(p.attr, fromDisplay(p.attr, nv))}
        width={64}
      />
      {p.children}
      <button className="nv-prog-attr-rel" disabled={!d.active} onClick={() => prog.releaseAttrs([p.attr])} title={t("prog.attr.release")}>
        ×
      </button>
    </div>
  );
}
