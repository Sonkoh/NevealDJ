/**
 * Fixture selection helpers (program module). The ordered selection itself lives in the core
 * store (`useApp.selection.fixtures`, order = selection order used by fans/effects); this file adds
 * console-style helpers (groups, odd/even, MA "Next" stepping, FID range expressions) and the
 * pixel-element sub-selection.
 */
import { create } from "zustand";
import { useApp } from "./store.ts";
import type { Fixture } from "../show/types.ts";

export type SelectMode = "replace" | "add" | "toggle" | "remove";

interface SubSelState {
  /** fixture-relative element indices to program (null = all elements of each fixture) */
  elements: number[] | null;
  /** MA-style step-through: the selection being stepped and the current index */
  stepBase: string[] | null;
  stepIndex: number;
  /** last fixture clicked in the sheet (shift range anchor) */
  anchor: string | null;
}

export const useSubSel = create<SubSelState>(() => ({ elements: null, stepBase: null, stepIndex: -1, anchor: null }));

const cur = (): string[] => useApp.getState().selection.fixtures;
const set = (ids: string[]): void => useApp.getState().setSelection({ fixtures: ids });

export function sortedFixtures(): Fixture[] {
  return useApp.getState().show.fixtures.slice().sort((a, b) => a.fid - b.fid);
}

export function selectFixtures(ids: string[], mode: SelectMode = "replace"): void {
  const now = cur();
  let next: string[];
  switch (mode) {
    case "replace":
      next = dedupe(ids);
      break;
    case "add": {
      const s = new Set(now);
      next = now.concat(ids.filter((id) => !s.has(id) && (s.add(id), true)));
      break;
    }
    case "remove": {
      const r = new Set(ids);
      next = now.filter((id) => !r.has(id));
      break;
    }
    case "toggle": {
      const s = new Set(now);
      const rm = new Set(ids.filter((id) => s.has(id)));
      next = now.filter((id) => !rm.has(id)).concat(ids.filter((id) => !s.has(id)));
      break;
    }
  }
  useSubSel.setState({ stepBase: null, stepIndex: -1 });
  set(next);
}

function dedupe(ids: string[]): string[] {
  const s = new Set<string>();
  const out: string[] = [];
  for (const id of ids) if (!s.has(id)) { s.add(id); out.push(id); }
  return out;
}

export function selectGroup(groupId: string, mode: SelectMode = "replace"): void {
  const g = useApp.getState().show.groups.find((x) => x.id === groupId);
  if (!g) return;
  const exist = new Set(useApp.getState().show.fixtures.map((f) => f.id));
  selectFixtures(g.fixtureIds.filter((id) => exist.has(id)), mode);
}

export function selectAll(): void {
  const base = useSubSel.getState().stepBase;
  if (base) {
    // MA: "All" while stepping restores the stepped selection
    useSubSel.setState({ stepBase: null, stepIndex: -1 });
    set(base);
    return;
  }
  selectFixtures(sortedFixtures().map((f) => f.id));
}

export function selectNone(): void {
  useSubSel.setState({ stepBase: null, stepIndex: -1, elements: null });
  set([]);
}

export function invertSelection(): void {
  const s = new Set(cur());
  selectFixtures(sortedFixtures().map((f) => f.id).filter((id) => !s.has(id)));
}

/** keep odd / even positions of the current selection (1-based, as consoles do) */
export function selectOddEven(which: "odd" | "even"): void {
  const now = cur().length ? cur() : sortedFixtures().map((f) => f.id);
  selectFixtures(now.filter((_, i) => (which === "odd" ? i % 2 === 0 : i % 2 === 1)));
}

/** step through the selection one fixture at a time (MA Next / Prev). */
export function stepSelection(dir: 1 | -1 | 0): void {
  const st = useSubSel.getState();
  let base = st.stepBase;
  let idx = st.stepIndex;
  const now = cur();
  const stillStepping = base && idx >= 0 && now.length === 1 && now[0] === base[idx];
  if (!stillStepping || !base) {
    base = now.length > 1 ? now.slice() : sortedFixtures().map((f) => f.id);
    if (now.length === 1) {
      const i = base.indexOf(now[0]);
      idx = i >= 0 ? i : -1;
    } else idx = -1;
    if (dir === 0) idx = -1;
  }
  if (!base.length) return;
  if (dir === 0) idx = 0;
  else idx = idx < 0 ? (dir > 0 ? 0 : base.length - 1) : (idx + dir + base.length) % base.length;
  useSubSel.setState({ stepBase: base, stepIndex: idx });
  set([base[idx]]);
}

export const selectFirst = (): void => stepSelection(0);
export const selectNext = (): void => stepSelection(1);
export const selectPrev = (): void => stepSelection(-1);

/**
 * Parse a fixture expression: "1 thru 10 + 15 - 3", "1>5", "1..5", "2 a 8" (es), "g 3" not supported.
 * Returns ordered fixture ids, or null if the expression is invalid.
 */
export function parseFidExpression(expr: string, fixtures: Fixture[] = useApp.getState().show.fixtures): string[] | null {
  const src = expr.toLowerCase().replace(/\.\./g, " thru ").replace(/>/g, " thru ").replace(/\+/g, " + ").replace(/(\d)\s*-\s*(\d)/g, "$1 - $2");
  const toks = src.split(/[\s,]+/).filter(Boolean);
  if (!toks.length) return null;
  const byFid = new Map<number, string>();
  for (const f of fixtures) byFid.set(f.fid, f.id);
  const THRU = new Set(["thru", "t", "a", "hasta", "to", "al"]);
  const out: string[] = [];
  const inOut = new Set<string>();
  let op: "+" | "-" = "+";
  let i = 0;
  let any = false;
  while (i < toks.length) {
    const tk = toks[i];
    if (tk === "+" ) { op = "+"; i++; continue; }
    if (tk === "-") { op = "-"; i++; continue; }
    const a = Number(tk);
    if (!Number.isFinite(a)) return null;
    let b = a;
    if (i + 2 < toks.length + 1 && THRU.has(toks[i + 1] ?? "")) {
      const nb = Number(toks[i + 2]);
      if (!Number.isFinite(nb)) return null;
      b = nb;
      i += 3;
    } else i += 1;
    any = true;
    const step = b >= a ? 1 : -1;
    for (let n = a; step > 0 ? n <= b : n >= b; n += step) {
      const id = byFid.get(n);
      if (!id) continue;
      if (op === "+") { if (!inOut.has(id)) { inOut.add(id); out.push(id); } }
      else if (inOut.has(id)) { inOut.delete(id); out.splice(out.indexOf(id), 1); }
      if (Math.abs(b - a) > 100000) break;
    }
    op = "+";
  }
  return any ? out : null;
}

/** select by FID expression. Returns the number of fixtures selected, or -1 if invalid. */
export function selectByExpression(expr: string, mode: SelectMode = "replace"): number {
  const ids = parseFidExpression(expr);
  if (!ids) return -1;
  selectFixtures(ids, mode);
  return ids.length;
}

// ------------------------------------------------------------------ pixel sub-selection

export function setSubElements(elements: number[] | null): void {
  useSubSel.setState({ elements: elements && elements.length ? elements.slice().sort((a, b) => a - b) : null });
}

export function toggleSubElement(el: number, additive: boolean): void {
  const now = useSubSel.getState().elements;
  if (!additive) { setSubElements(now && now.length === 1 && now[0] === el ? null : [el]); return; }
  const s = new Set(now ?? []);
  if (s.has(el)) s.delete(el); else s.add(el);
  setSubElements([...s]);
}

/** step the sub-selected element (pixel) inside 1..count */
export function stepSubElement(dir: 1 | -1, count: number): void {
  if (count <= 1) return;
  const now = useSubSel.getState().elements;
  const curEl = now && now.length === 1 ? now[0] : dir > 0 ? 0 : count;
  let next = curEl + dir;
  if (next < 1) next = count - 1;
  if (next > count - 1) next = 1;
  setSubElements([next]);
}

// selection changes coming from elsewhere (viewport) reset the pixel sub-selection when empty
useApp.subscribe((s, p) => {
  if (s.selection.fixtures !== p.selection.fixtures && s.selection.fixtures.length === 0 && useSubSel.getState().elements) {
    useSubSel.setState({ elements: null });
  }
});
