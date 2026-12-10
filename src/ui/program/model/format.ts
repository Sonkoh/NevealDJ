import { ATTRS } from "../../../core/attributes.ts";
import type { AttrMeta } from "../../../core/attributes.ts";

export const META: AttrMeta[] = ATTRS.slice().sort((a, b) => a.id - b.id);

/** user-facing number for an attribute value (percent attrs x100) */
export function toDisplay(attr: number, v: number): number {
  return META[attr]?.unit === "%" ? v * 100 : v;
}
export function fromDisplay(attr: number, d: number): number {
  return META[attr]?.unit === "%" ? d / 100 : d;
}

export function formatAttr(attr: number, v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const m = META[attr];
  if (!m) return v.toFixed(2);
  switch (m.unit) {
    case "%": return Math.round(v * 100) + "%";
    case "°": return v.toFixed(1) + "°";
    case "Hz": return v <= 0 ? "0 Hz" : v.toFixed(1) + " Hz";
    case "K": return v <= 0 ? "—" : Math.round(v) + " K";
    case "rps": return v.toFixed(2) + " rps";
    case "x": return v.toFixed(2) + "x";
    case "#": return String(Math.round(v));
    default: return v.toFixed(2);
  }
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function fmtTime(s: number): string {
  if (!Number.isFinite(s)) return "0";
  return (Math.round(s * 100) / 100).toString();
}

export function fmtCueNum(n: number): string {
  return (Math.round(n * 1000) / 1000).toString();
}
