/**
 * Cue / preset / group / executor / launcher editing (program module). Everything goes through
 * `useApp.getState().updateShow(fn, label)` with immutable updates; the shell's engine client
 * re-sends cue lists & executors to the engine when the show changes.
 */
import { create } from "zustand";
import { FAMILY_ATTRS, A } from "../core/attributes.ts";
import type { AttrFamily } from "../core/attributes.ts";
import type { Cue, CueList, EffectInstance, ElementValues, Executor, FixtureValues, Group, LauncherCell, Preset, PresetFamily, Show } from "../show/types.ts";
import { createCueList as makeCueList, uid } from "../show/defaults.ts";
import { useApp } from "./store.ts";
import { useLive } from "./engineBridge.ts";
import { pickValues, useProgrammer } from "./programmer.ts";
import { kelvinToRgb, linearToCss, rgbToHex } from "../ui/program/model/color.ts";
import { t } from "../i18n/index.ts";

// ------------------------------------------------------------------ UI-level cue state

interface CueUiState {
  /** cue list shown in the cue list editor / target of GO, Store and Update */
  cuelistId: string | null;
  /** cue loaded into the programmer for editing ("Update" writes back here) */
  editing: { cuelistId: string; cueId: string } | null;
}
export const useCueUi = create<CueUiState>(() => ({ cuelistId: null, editing: null }));

export function selectCueList(id: string | null): void {
  useCueUi.setState({ cuelistId: id });
}

const upd = (fn: (s: Show) => Show, label: string): void => useApp.getState().updateShow(fn, label);
const show = (): Show => useApp.getState().show;

function mapList(s: Show, id: string, fn: (cl: CueList) => CueList): Show {
  return { ...s, cuelists: s.cuelists.map((c) => (c.id === id ? fn(c) : c)) };
}
const sortCues = (cues: Cue[]): Cue[] => cues.slice().sort((a, b) => a.number - b.number);
const round3 = (n: number): number => Math.round(n * 1000) / 1000;

// ------------------------------------------------------------------ numbering

export function nextCueNumber(cl: CueList | undefined): number {
  if (!cl || !cl.cues.length) return 1;
  return Math.floor(cl.cues[cl.cues.length - 1].number) + 1;
}

/** a "nice" number strictly between a and b (b undefined = after a) */
export function numberBetween(a: number, b?: number): number {
  if (b === undefined) return Math.floor(a) + 1;
  for (const step of [1, 0.5, 0.1, 0.01, 0.001]) {
    const c = round3(Math.floor(a / step + 1e-9) * step + step);
    if (c > a && c < b) return c;
  }
  return round3((a + b) / 2);
}

// ------------------------------------------------------------------ cue lists

export function createCueList(name?: string, opts?: { mode?: "sequence" | "chase"; assign?: boolean }): string {
  const n = show().cuelists.length + 1;
  const cl = makeCueList(name ?? t("prog.cl.defaultName", { n }));
  if (opts?.mode) cl.mode = opts.mode;
  upd((s) => ({ ...s, cuelists: s.cuelists.concat(cl) }), "cuelist.create");
  if (opts?.assign !== false) assignExecutorAuto(cl.id);
  if (!useCueUi.getState().cuelistId) selectCueList(cl.id);
  return cl.id;
}

export function deleteCueList(id: string): void {
  upd((s) => ({
    ...s,
    cuelists: s.cuelists.filter((c) => c.id !== id),
    executors: s.executors.filter((e) => e.cuelistId !== id),
    launcher: s.launcher.filter((c) => !(c.action.kind === "cuelist" && c.action.cuelistId === id)),
  }), "cuelist.delete");
  const ui = useCueUi.getState();
  if (ui.cuelistId === id) selectCueList(show().cuelists[0]?.id ?? null);
  if (ui.editing?.cuelistId === id) useCueUi.setState({ editing: null });
}

export function setCueListProps(id: string, patch: Partial<Omit<CueList, "id" | "cues">>): void {
  upd((s) => mapList(s, id, (c) => ({ ...c, ...patch })), "cuelist.edit");
}

export function duplicateCueList(id: string): string | null {
  const src = show().cuelists.find((c) => c.id === id);
  if (!src) return null;
  const cl: CueList = { ...src, id: uid(), name: src.name + " 2", cues: src.cues.map((q) => ({ ...q, id: uid() })) };
  upd((s) => ({ ...s, cuelists: s.cuelists.concat(cl) }), "cuelist.duplicate");
  return cl.id;
}

// ------------------------------------------------------------------ cues

export interface RecordOpts {
  cuelistId?: string | null;
  number?: number;
  mode?: "overwrite" | "merge";
  name?: string;
  fade?: number;
  /** restrict recorded values to these fixtures (default: everything in the programmer) */
  fixtureIds?: string[];
}

function mergeValues(a: FixtureValues, b: FixtureValues): FixtureValues {
  const out: FixtureValues = {};
  for (const f in a) { out[f] = {}; for (const e in a[f]) out[f][Number(e)] = { ...a[f][Number(e)] }; }
  for (const f in b) {
    out[f] ??= {};
    for (const e in b[f]) out[f][Number(e)] = { ...(out[f][Number(e)] ?? {}), ...b[f][Number(e)] };
  }
  return out;
}

function mergeEffects(a: EffectInstance[], b: EffectInstance[]): EffectInstance[] {
  const m = new Map(a.map((e) => [e.id, e]));
  for (const e of b) m.set(e.id, e);
  return [...m.values()];
}

function programmerSnapshot(fixtureIds?: string[]): { values: FixtureValues; effects: EffectInstance[] } {
  const p = useProgrammer.getState();
  const values = pickValues(p.values, null, fixtureIds ? new Set(fixtureIds) : undefined);
  return { values, effects: p.effects.map((e) => structuredClone(e)) };
}

export function programmerIsEmpty(): boolean {
  const p = useProgrammer.getState();
  return Object.keys(p.values).length === 0 && p.effects.length === 0;
}

/** Store the programmer as a cue. Returns the cue list id + cue id, or null if nothing to record. */
export function recordCue(opts: RecordOpts = {}): { cuelistId: string; cueId: string; number: number } | null {
  const snap = programmerSnapshot(opts.fixtureIds);
  if (!Object.keys(snap.values).length && !snap.effects.length) return null;
  let clId = opts.cuelistId ?? useCueUi.getState().cuelistId;
  if (!clId || !show().cuelists.some((c) => c.id === clId)) clId = createCueList();
  const cl = show().cuelists.find((c) => c.id === clId)!;
  const number = round3(opts.number ?? nextCueNumber(cl));
  const existing = cl.cues.find((c) => Math.abs(c.number - number) < 1e-6);
  let cueId: string;
  if (existing) {
    cueId = existing.id;
    const merge = opts.mode === "merge";
    upd((s) => mapList(s, clId!, (c) => ({
      ...c,
      cues: c.cues.map((q) => q.id !== existing.id ? q : {
        ...q,
        name: opts.name ?? q.name,
        fade: opts.fade ?? q.fade,
        values: merge ? mergeValues(q.values, snap.values) : snap.values,
        effects: merge ? mergeEffects(q.effects, snap.effects) : snap.effects,
      }),
    })), merge ? "cue.merge" : "cue.overwrite");
  } else {
    const cue: Cue = {
      id: uid(),
      number,
      name: opts.name ?? "",
      fade: opts.fade ?? 2,
      delay: 0,
      trigger: "manual",
      followTime: 0,
      values: snap.values,
      effects: snap.effects,
    };
    cueId = cue.id;
    upd((s) => mapList(s, clId!, (c) => ({ ...c, cues: sortCues(c.cues.concat(cue)) })), "cue.record");
  }
  if (!useCueUi.getState().cuelistId) selectCueList(clId);
  return { cuelistId: clId, cueId, number };
}

/** merge (or overwrite) the programmer into an existing cue */
export function updateCue(cuelistId: string, cueId: string, mode: "merge" | "overwrite" = "merge"): boolean {
  const snap = programmerSnapshot();
  if (!Object.keys(snap.values).length && !snap.effects.length) return false;
  upd((s) => mapList(s, cuelistId, (c) => ({
    ...c,
    cues: c.cues.map((q) => q.id !== cueId ? q : {
      ...q,
      values: mode === "merge" ? mergeValues(q.values, snap.values) : snap.values,
      effects: mode === "merge" ? mergeEffects(q.effects, snap.effects) : snap.effects,
    }),
  })), "cue.update");
  return true;
}

/** target of the "Update" key: cue being edited, else the live current cue of the selected cue list */
export function updateTarget(): { cuelistId: string; cueId: string } | null {
  const ed = useCueUi.getState().editing;
  if (ed && show().cuelists.find((c) => c.id === ed.cuelistId)?.cues.some((q) => q.id === ed.cueId)) return ed;
  const clId = useCueUi.getState().cuelistId;
  const cl = show().cuelists.find((c) => c.id === clId);
  if (!cl) return null;
  const st = useLive.getState().playbacks.find((p) => p.cuelistId === cl.id);
  const q = st && st.cueIndex >= 0 ? cl.cues[st.cueIndex] : undefined;
  return q ? { cuelistId: cl.id, cueId: q.id } : null;
}

export function deleteCue(cuelistId: string, cueId: string): void {
  upd((s) => mapList(s, cuelistId, (c) => ({ ...c, cues: c.cues.filter((q) => q.id !== cueId) })), "cue.delete");
  const ed = useCueUi.getState().editing;
  if (ed && ed.cueId === cueId) useCueUi.setState({ editing: null });
}

export function setCueProps(cuelistId: string, cueId: string, patch: Partial<Pick<Cue, "name" | "fade" | "delay" | "trigger" | "followTime">>): void {
  upd((s) => mapList(s, cuelistId, (c) => ({ ...c, cues: c.cues.map((q) => (q.id === cueId ? { ...q, ...patch } : q)) })), "cue.edit");
}

/** change a cue number; returns false if the number is taken */
export function setCueNumber(cuelistId: string, cueId: string, number: number): boolean {
  const cl = show().cuelists.find((c) => c.id === cuelistId);
  if (!cl || !(number > 0)) return false;
  const n = round3(number);
  if (cl.cues.some((q) => q.id !== cueId && Math.abs(q.number - n) < 1e-6)) return false;
  upd((s) => mapList(s, cuelistId, (c) => ({ ...c, cues: sortCues(c.cues.map((q) => (q.id === cueId ? { ...q, number: n } : q))) })), "cue.renumber");
  return true;
}

export function renumberCues(cuelistId: string, start = 1, step = 1): void {
  upd((s) => mapList(s, cuelistId, (c) => ({ ...c, cues: c.cues.map((q, i) => ({ ...q, number: round3(start + i * step) })) })), "cue.renumberAll");
}

/** move a cue up/down in the list by giving it a number between its new neighbours */
export function moveCue(cuelistId: string, cueId: string, dir: -1 | 1): void {
  const cl = show().cuelists.find((c) => c.id === cuelistId);
  if (!cl) return;
  const i = cl.cues.findIndex((q) => q.id === cueId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= cl.cues.length) return;
  const others = cl.cues.filter((q) => q.id !== cueId);
  // insert position in `others`
  const pos = dir < 0 ? j : j;
  const before = others[pos - 1]?.number ?? 0;
  const after = others[pos]?.number;
  let n = numberBetween(before, after);
  if (after !== undefined && !(n > before && n < after)) n = round3((before + after) / 2);
  setCueNumber(cuelistId, cueId, n);
}

/** insert an empty-programmer cue number between selected cue and next (used by "insert" in the editor) */
export function insertNumberAfter(cl: CueList, cueId: string | null): number {
  if (!cueId) return nextCueNumber(cl);
  const i = cl.cues.findIndex((q) => q.id === cueId);
  if (i < 0) return nextCueNumber(cl);
  return numberBetween(cl.cues[i].number, cl.cues[i + 1]?.number);
}

/** load a cue's values into the programmer. tracked = include values tracked from previous cues */
export function loadCueIntoProgrammer(cuelistId: string, cueId: string, tracked = false): void {
  const cl = show().cuelists.find((c) => c.id === cuelistId);
  if (!cl) return;
  const i = cl.cues.findIndex((q) => q.id === cueId);
  if (i < 0) return;
  let values: FixtureValues = {};
  let effects: EffectInstance[] = [];
  for (let k = tracked ? 0 : i; k <= i; k++) {
    values = mergeValues(values, cl.cues[k].values);
    effects = mergeEffects(effects, cl.cues[k].effects);
    const rel = cl.cues[k].releases;
    if (rel && k < i) for (const fid in rel) {
      const fx = values[fid];
      if (!fx) continue;
      for (const e in fx) for (const a of rel[fid]) delete fx[Number(e)][a];
    }
  }
  useProgrammer.getState().loadValues(values, effects.map((e) => structuredClone(e)), "replace");
  useCueUi.setState({ editing: { cuelistId, cueId }, cuelistId });
}

// ------------------------------------------------------------------ presets

const PRESET_ATTRS: Record<PresetFamily, number[] | null> = {
  intensity: FAMILY_ATTRS.intensity,
  color: FAMILY_ATTRS.color,
  position: FAMILY_ATTRS.position,
  beam: FAMILY_ATTRS.beam,
  gobo: FAMILY_ATTRS.gobo,
  fx: FAMILY_ATTRS.fx,
  all: null,
};

export function presetAttrs(f: PresetFamily): number[] | null {
  return PRESET_ATTRS[f];
}

function sameEv(a: ElementValues, b: ElementValues): boolean {
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    const bv = b[Number(k)];
    if (bv === undefined || Math.abs(bv - a[Number(k)]) > 1e-4) return false;
  }
  return true;
}

function swatchOf(ev: ElementValues | undefined): string | undefined {
  if (!ev) return undefined;
  if (ev[A.ColorR] !== undefined) return linearToCss(ev[A.ColorR] ?? 0, ev[A.ColorG] ?? 0, ev[A.ColorB] ?? 0);
  if (ev[A.CTC]) { const c = kelvinToRgb(ev[A.CTC]); return rgbToHex(c[0], c[1], c[2]); }
  return undefined;
}

function buildPresetData(family: PresetFamily, mode: "auto" | "universal" | "perFixture", fixtureIds?: string[]): Pick<Preset, "universal" | "perFixture" | "swatch"> | null {
  const attrs = PRESET_ATTRS[family];
  const sel = fixtureIds ?? useApp.getState().selection.fixtures;
  const pv = useProgrammer.getState().values;
  const ids = sel.length ? sel.filter((id) => pv[id]) : Object.keys(pv);
  const vals = pickValues(pv, attrs ? new Set(attrs) : null, new Set(ids));
  const evs: ElementValues[] = [];
  for (const f in vals) for (const e in vals[f]) evs.push(vals[f][Number(e)]);
  if (!evs.length) return null;
  let uni = mode === "universal";
  if (mode === "auto") uni = evs.every((ev) => sameEv(ev, evs[0]));
  if (uni) {
    // union of all element values (first value wins)
    const u: ElementValues = {};
    for (const ev of evs) for (const k in ev) if (u[Number(k)] === undefined) u[Number(k)] = ev[Number(k)];
    return { universal: u, swatch: swatchOf(u) };
  }
  return { perFixture: vals, swatch: swatchOf(evs[0]) };
}

export function recordPreset(family: PresetFamily, opts: { name?: string; mode?: "auto" | "universal" | "perFixture"; fixtureIds?: string[] } = {}): string | null {
  const data = buildPresetData(family, opts.mode ?? "auto", opts.fixtureIds);
  if (!data) return null;
  const n = show().presets.filter((p) => p.family === family).length + 1;
  const p: Preset = { id: uid(), name: opts.name ?? t("prog.preset.defaultName", { fam: t("prog.fam." + family), n }), family, ...data };
  upd((s) => ({ ...s, presets: s.presets.concat(p) }), "preset.record");
  return p.id;
}

export function updatePreset(id: string, mode: "auto" | "universal" | "perFixture" = "auto"): boolean {
  const p = show().presets.find((x) => x.id === id);
  if (!p) return false;
  const data = buildPresetData(p.family, mode);
  if (!data) return false;
  upd((s) => ({ ...s, presets: s.presets.map((x) => (x.id === id ? { id: x.id, name: x.name, family: x.family, ...data, swatch: data.swatch ?? x.swatch } : x)) }), "preset.update");
  return true;
}

export function setPresetProps(id: string, patch: Partial<Pick<Preset, "name" | "swatch">>): void {
  upd((s) => ({ ...s, presets: s.presets.map((x) => (x.id === id ? { ...x, ...patch } : x)) }), "preset.edit");
}

export function deletePreset(id: string): void {
  upd((s) => ({
    ...s,
    presets: s.presets.filter((x) => x.id !== id),
    launcher: s.launcher.filter((c) => !(c.action.kind === "preset" && c.action.presetId === id)),
  }), "preset.delete");
}

export function presetFamilyOf(f: AttrFamily): PresetFamily {
  return f === "control" || f === "media" ? "all" : f;
}

// ------------------------------------------------------------------ groups

export function recordGroup(name?: string, fixtureIds?: string[]): string | null {
  const ids = fixtureIds ?? useApp.getState().selection.fixtures;
  if (!ids.length) return null;
  const n = show().groups.length + 1;
  const g: Group = { id: uid(), name: name ?? t("prog.group.defaultName", { n }), fixtureIds: ids.slice() };
  upd((s) => ({ ...s, groups: s.groups.concat(g) }), "group.record");
  return g.id;
}

export function setGroupProps(id: string, patch: Partial<Omit<Group, "id">>): void {
  upd((s) => ({ ...s, groups: s.groups.map((g) => (g.id === id ? { ...g, ...patch } : g)) }), "group.edit");
}

export function deleteGroup(id: string): void {
  upd((s) => ({ ...s, groups: s.groups.filter((g) => g.id !== id) }), "group.delete");
}

export function moveGroup(id: string, toIndex: number): void {
  upd((s) => {
    const gs = s.groups.slice();
    const i = gs.findIndex((g) => g.id === id);
    if (i < 0) return s;
    const [g] = gs.splice(i, 1);
    gs.splice(Math.max(0, Math.min(gs.length, toIndex)), 0, g);
    return { ...s, groups: gs };
  }, "group.move");
}

// ------------------------------------------------------------------ executors

export function assignExecutor(cuelistId: string, page: number, slot: number): void {
  const ex: Executor = { id: uid(), page, slot, cuelistId, faderFn: "master", buttons: ["go", "back", "flash", "off"] };
  upd((s) => ({ ...s, executors: s.executors.filter((e) => !(e.page === page && e.slot === slot)).concat(ex) }), "executor.assign");
}

export function assignExecutorAuto(cuelistId: string, slotsPerPage = 10): void {
  const ex = show().executors;
  if (ex.some((e) => e.cuelistId === cuelistId)) return;
  for (let page = 1; page < 100; page++) for (let slot = 1; slot <= slotsPerPage; slot++) {
    if (!ex.some((e) => e.page === page && e.slot === slot)) { assignExecutor(cuelistId, page, slot); return; }
  }
}

export function removeExecutor(id: string): void {
  upd((s) => ({ ...s, executors: s.executors.filter((e) => e.id !== id) }), "executor.remove");
}

export function setExecutorProps(id: string, patch: Partial<Omit<Executor, "id">>): void {
  upd((s) => ({ ...s, executors: s.executors.map((e) => (e.id === id ? { ...e, ...patch } : e)) }), "executor.edit");
}

// ------------------------------------------------------------------ launcher

export function setLauncherCell(row: number, col: number, cell: Omit<LauncherCell, "row" | "col"> | null): void {
  upd((s) => {
    const rest = s.launcher.filter((c) => !(c.row === row && c.col === col));
    return { ...s, launcher: cell ? rest.concat({ ...cell, row, col }) : rest };
  }, cell ? "launcher.set" : "launcher.clear");
}

export function moveLauncherCell(from: { row: number; col: number }, to: { row: number; col: number }, copy = false): void {
  upd((s) => {
    const src = s.launcher.find((c) => c.row === from.row && c.col === from.col);
    if (!src) return s;
    const dst = s.launcher.find((c) => c.row === to.row && c.col === to.col);
    let rest = s.launcher.filter((c) => c !== src && c !== dst);
    rest = rest.concat({ ...src, row: to.row, col: to.col });
    if (copy) rest = rest.concat(src);
    else if (dst) rest = rest.concat({ ...dst, row: from.row, col: from.col });
    return { ...s, launcher: rest };
  }, "launcher.move");
}
