/**
 * PROGRAMMER (program module). Authoritative on the main thread; the engine worker receives deltas.
 *
 *   values: fixtureId -> element (0 = master, 1.. pixels) -> attr -> value (real units, see ATTRS)
 *   effects: programmer effects (full list sent with `prog.effects` on change)
 *
 * Actions resolve which elements/attributes exist from the live PatchLayout (profile mode channels),
 * respect the ordered selection (`useApp.selection.fixtures`) and the pixel sub-selection, support
 * relative adjust (`nudge`) with FAN spreading, colour, aim-at-point (viz.aimAngles), home, release,
 * presets and highlight. The full programmer is re-sent whenever the engine is re-patched.
 */
import { create } from "zustand";
import { A, ATTRS, ATTR_DEFAULTS, FAMILY_ATTRS, L_STRIDE } from "../core/attributes.ts";
import type { AttrFamily } from "../core/attributes.ts";
import type { LayoutFixture, PatchLayout } from "../core/layout.ts";
import type { EffectInstance, ElementValues, FixtureValues, Preset, Vec3 } from "../show/types.ts";
import { sendToEngine, useLive } from "./engineBridge.ts";
import { getViz, onVizEvent } from "./vizBridge.ts";
import { useApp } from "./store.ts";
import { useSubSel } from "./selection.ts";
import { fixtureCaps, hasBit } from "../ui/program/model/caps.ts";
import type { FixtureCaps } from "../ui/program/model/caps.ts";

export type FanShape = "linear" | "center" | "v";

export interface Target {
  fixtureId: string;
  lf: LayoutFixture;
  /** fixture-relative element */
  element: number;
  /** global element index */
  elem: number;
  /** position in the fan order (fixtures, or elements when a single fixture is selected) */
  index: number;
  count: number;
  /** 0..1 normalized position in the order */
  t: number;
}

export interface ValueCtx extends Target {
  /** current value (programmer, else live output, else default) */
  current: number;
  /** fan factor for this target (1 when fan is off) */
  fan: number;
}

/** absolute value, or per-target function (return null to skip that target) */
export type AttrValue = number | ((c: ValueCtx) => number | null);

export interface TargetOpts {
  /** fixture ids (ordered) instead of the current selection */
  fixtureIds?: string[];
  /** fixture-relative elements instead of the pixel sub-selection (null = all) */
  elements?: number[] | null;
}

export interface ProgrammerState {
  values: FixtureValues;
  effects: EffectInstance[];
  fan: boolean;
  fanShape: FanShape;
  /** programmer fade (s) */
  fade: number;
  highlight: boolean;
  aim: boolean;

  setAttr(attr: number, value: AttrValue, opts?: TargetOpts): void;
  setAttrs(entries: [number, AttrValue][], opts?: TargetOpts): void;
  nudge(attr: number, delta: number, opts?: TargetOpts): void;
  setColor(rgbLinear: [number, number, number], opts?: TargetOpts): void;
  aimAt(point: Vec3, opts?: TargetOpts): void;
  home(families?: AttrFamily[], opts?: TargetOpts): void;
  release(families?: AttrFamily[] | null, opts?: TargetOpts): void;
  releaseAttrs(attrs: number[], opts?: TargetOpts): void;
  clear(): void;
  applyPreset(preset: Preset, opts?: TargetOpts): void;
  loadValues(values: FixtureValues, effects: EffectInstance[], mode: "replace" | "merge"): void;
  addEffect(e: EffectInstance): void;
  updateEffect(id: string, fn: (e: EffectInstance) => EffectInstance): void;
  removeEffect(id: string): void;
  /** take fixtures (default: the selection) out of the running effects, or of one; an effect left with none ends */
  releaseEffects(id?: string, fixtureIds?: string[]): void;
  setEffects(effects: EffectInstance[]): void;
  setFan(on: boolean, shape?: FanShape): void;
  setFade(seconds: number): void;
  setHighlight(on: boolean): void;
  setAim(on: boolean): void;
}

const META = ATTRS.slice().sort((a, b) => a.id - b.id);

// ------------------------------------------------------------------ helpers

function layout(): PatchLayout | null {
  return useLive.getState().layout;
}

export function fanFactor(shape: FanShape, t: number, count: number): number {
  if (count <= 1) return 1;
  switch (shape) {
    case "linear": return t;
    case "center": return 2 * t - 1;
    case "v": return Math.abs(2 * t - 1);
  }
}

export function clampAttr(attr: number, v: number, lf?: LayoutFixture): number {
  const m = META[attr];
  if (!m) return v;
  let lo = m.min, hi = m.max;
  if (lf) {
    if (attr === A.Pan && lf.profile.physical.panRange > 0) { hi = lf.profile.physical.panRange / 2; lo = -hi; }
    else if (attr === A.Tilt && lf.profile.physical.tiltRange > 0) { hi = lf.profile.physical.tiltRange / 2; lo = -hi; }
  }
  let r = v < lo ? lo : v > hi ? hi : v;
  if (m.discrete) r = Math.round(r);
  return r;
}

/** value of attr on a fixture element: programmer, else live merged output, else default */
export function currentValue(fixtureId: string, element: number, attr: number, values: FixtureValues = useProgrammer.getState().values): number {
  const v = values[fixtureId]?.[element]?.[attr];
  if (v !== undefined) return v;
  const live = useLive.getState();
  const lf = live.layout?.byId.get(fixtureId);
  if (live.logical && lf) {
    const i = (lf.elementBase + element) * L_STRIDE + attr;
    if (i < live.logical.length) return live.logical[i];
  }
  return ATTR_DEFAULTS[attr];
}

/** resolve programmer targets for an attribute */
export function getTargets(attr: number, opts?: TargetOpts): Target[] {
  const lay = layout();
  if (!lay) return [];
  const ids = opts?.fixtureIds ?? useApp.getState().selection.fixtures;
  const sub = opts && "elements" in opts ? opts.elements ?? null : useSubSel.getState().elements;
  const out: Target[] = [];
  const perFixture: number[] = [];
  for (const id of ids) {
    const lf = lay.byId.get(id);
    if (!lf) continue;
    const caps = fixtureCaps(lf);
    if (!hasBit(caps.mask, attr)) continue;
    const start = out.length;
    if (attr === A.Dimmer && !sub && lf.elementCount > 1 && hasBit(caps.elemMask[0], attr)) {
      // codec: pixel intensity = master x pixel dimmer -> "all elements" means the master
      out.push(mk(id, lf, 0));
    } else if (sub && lf.elementCount > 1) {
      for (const el of sub) if (el < lf.elementCount && hasBit(caps.elemMask[el], attr)) out.push(mk(id, lf, el));
      // pixel sub-selection on a fixture whose attr only exists on the master: keep master
      if (out.length === start && hasBit(caps.elemMask[0], attr)) out.push(mk(id, lf, 0));
    } else {
      for (let el = 0; el < lf.elementCount; el++) if (hasBit(caps.elemMask[el], attr)) out.push(mk(id, lf, el));
    }
    if (out.length > start) perFixture.push(start);
  }
  // order: fixtures; when a single fixture has many targets, its elements
  if (perFixture.length === 1 && out.length > 1) {
    for (let i = 0; i < out.length; i++) { out[i].index = i; out[i].count = out.length; out[i].t = i / (out.length - 1); }
  } else {
    const n = perFixture.length;
    for (let f = 0; f < n; f++) {
      const end = f + 1 < n ? perFixture[f + 1] : out.length;
      for (let i = perFixture[f]; i < end; i++) { out[i].index = f; out[i].count = n; out[i].t = n > 1 ? f / (n - 1) : 0; }
    }
  }
  return out;
}

function mk(fixtureId: string, lf: LayoutFixture, element: number): Target {
  return { fixtureId, lf, element, elem: lf.elementBase + element, index: 0, count: 1, t: 0 };
}

interface Write { fid: string; el: number; attr: number; v: number }

function applyWrites(values: FixtureValues, writes: Write[]): FixtureValues {
  if (!writes.length) return values;
  const out: FixtureValues = { ...values };
  const fCopied = new Set<string>();
  const eCopied = new Set<string>();
  for (const w of writes) {
    if (!fCopied.has(w.fid)) { out[w.fid] = { ...(out[w.fid] ?? {}) }; fCopied.add(w.fid); }
    const fx = out[w.fid];
    const ek = w.fid + "|" + w.el;
    if (!eCopied.has(ek)) { fx[w.el] = { ...(fx[w.el] ?? {}) }; eCopied.add(ek); }
    fx[w.el][w.attr] = w.v;
  }
  return out;
}

function removeAttrs(values: FixtureValues, fid: string, elements: number[] | null, attrs: Set<number> | null): FixtureValues {
  const fx = values[fid];
  if (!fx) return values;
  const nf: Record<number, ElementValues> = {};
  let changed = false;
  for (const k in fx) {
    const el = Number(k);
    if (elements && !elements.includes(el)) { nf[el] = fx[el]; continue; }
    if (!attrs) { changed = true; continue; }
    const ev: ElementValues = {};
    let n = 0;
    for (const ak in fx[el]) {
      const a = Number(ak);
      if (attrs.has(a)) { changed = true; continue; }
      ev[a] = fx[el][a];
      n++;
    }
    if (n) nf[el] = ev;
  }
  if (!changed) return values;
  const out = { ...values };
  if (Object.keys(nf).length) out[fid] = nf;
  else delete out[fid];
  return out;
}

function sendSets(writes: Write[], lay: PatchLayout): void {
  // group by attr
  const byAttr = new Map<number, Write[]>();
  for (const w of writes) {
    let l = byAttr.get(w.attr);
    if (!l) byAttr.set(w.attr, (l = []));
    l.push(w);
  }
  for (const [attr, l] of byAttr) {
    const elems = new Int32Array(l.length);
    const vals = new Float32Array(l.length);
    for (let i = 0; i < l.length; i++) {
      const lf = lay.byId.get(l[i].fid);
      elems[i] = lf ? lf.elementBase + l[i].el : -1;
      vals[i] = l[i].v;
    }
    sendToEngine({ t: "prog.set", elems, attr, values: vals });
  }
}

function sendEffects(effects: EffectInstance[]): void {
  sendToEngine({ t: "prog.effects", effects });
}

function highlightElems(): Int32Array {
  const lay = layout();
  if (!lay) return new Int32Array(0);
  const sub = useSubSel.getState().elements;
  const out: number[] = [];
  for (const id of useApp.getState().selection.fixtures) {
    const lf = lay.byId.get(id);
    if (!lf) continue;
    if (sub && lf.elementCount > 1) {
      out.push(lf.elementBase);
      for (const el of sub) if (el > 0 && el < lf.elementCount) out.push(lf.elementBase + el);
    } else for (let el = 0; el < lf.elementCount; el++) out.push(lf.elementBase + el);
  }
  return Int32Array.from(out);
}

function syncHighlight(): void {
  sendToEngine({ t: "highlight", elems: useProgrammer.getState().highlight ? highlightElems() : new Int32Array(0) });
}

// ------------------------------------------------------------------ store

export const useProgrammer = create<ProgrammerState>((set, get) => ({
  values: {},
  effects: [],
  fan: false,
  fanShape: "center",
  fade: 0,
  highlight: false,
  aim: false,

  setAttr(attr, value, opts) {
    get().setAttrs([[attr, value]], opts);
  },

  setAttrs(entries, opts) {
    const lay = layout();
    if (!lay) return;
    const st = get();
    const writes: Write[] = [];
    for (const [attr, value] of entries) {
      const tg = getTargets(attr, opts);
      for (const t of tg) {
        let v: number | null;
        if (typeof value === "number") v = value;
        else v = value({ ...t, current: currentValue(t.fixtureId, t.element, attr, st.values), fan: st.fan ? fanFactor(st.fanShape, t.t, t.count) : 1 });
        if (v === null || !Number.isFinite(v)) continue;
        writes.push({ fid: t.fixtureId, el: t.element, attr, v: clampAttr(attr, v, t.lf) });
      }
    }
    if (!writes.length) return;
    addDimmerFills(writes, st.values, lay);
    set({ values: applyWrites(st.values, writes) });
    sendSets(writes, lay);
  },

  nudge(attr, delta, opts) {
    get().setAttr(attr, (c) => c.current + delta * c.fan, opts);
  },

  setColor(rgb, opts) {
    get().setAttrs([[A.ColorR, rgb[0]], [A.ColorG, rgb[1]], [A.ColorB, rgb[2]], [A.ColorWheel, 0]], opts);
  },

  aimAt(point, opts) {
    const viz = getViz();
    if (!viz) return;
    const st = get();
    const cache = new Map<string, { pan: number; tilt: number } | null>();
    const angles = (c: ValueCtx) => {
      let r = cache.get(c.fixtureId + "|" + c.element);
      if (r === undefined) {
        const cp = currentValue(c.fixtureId, c.element, A.Pan, st.values);
        const ct = currentValue(c.fixtureId, c.element, A.Tilt, st.values);
        r = viz.aimAngles(c.fixtureId, point, cp, ct);
        cache.set(c.fixtureId + "|" + c.element, r);
      }
      return r;
    };
    get().setAttrs([
      [A.Pan, (c) => angles(c)?.pan ?? null],
      [A.Tilt, (c) => angles(c)?.tilt ?? null],
    ], opts);
  },

  home(families, opts) {
    const fams = families ?? (["intensity", "color", "position", "beam", "gobo", "fx", "control", "media"] as AttrFamily[]);
    const entries: [number, AttrValue][] = [];
    for (const f of fams) for (const a of FAMILY_ATTRS[f]) entries.push([a, ATTR_DEFAULTS[a]]);
    get().setAttrs(entries, opts);
  },

  release(families, opts) {
    const attrs = families ? families.flatMap((f) => FAMILY_ATTRS[f]) : [];
    get().releaseAttrs(attrs, opts);
  },

  releaseAttrs(attrs, opts) {
    const lay = layout();
    const ids = opts?.fixtureIds ?? useApp.getState().selection.fixtures;
    const sub = opts && "elements" in opts ? opts.elements ?? null : useSubSel.getState().elements;
    const aset = attrs.length ? new Set(attrs) : null;
    let values = get().values;
    const elems: number[] = [];
    for (const id of ids) {
      const lf = lay?.byId.get(id);
      const els = sub && lf && lf.elementCount > 1 ? [0, ...sub] : null;
      values = removeAttrs(values, id, els, aset);
      if (lf) {
        if (els) for (const el of els) { if (el < lf.elementCount) elems.push(lf.elementBase + el); }
        else for (let el = 0; el < lf.elementCount; el++) elems.push(lf.elementBase + el);
      }
    }
    if (values !== get().values) set({ values });
    if (elems.length) sendToEngine({ t: "prog.release", elems: Int32Array.from(elems), attrs });
  },

  clear() {
    set({ values: {}, effects: [] });
    sendToEngine({ t: "prog.clear" });
    sendEffects([]);
  },

  applyPreset(preset, opts) {
    const lay = layout();
    if (!lay) return;
    const ids = opts?.fixtureIds ?? useApp.getState().selection.fixtures;
    const sub = opts && "elements" in opts ? opts.elements ?? null : useSubSel.getState().elements;
    const writes: Write[] = [];
    for (const id of ids) {
      const lf = lay.byId.get(id);
      if (!lf) continue;
      const caps = fixtureCaps(lf);
      const pf = preset.perFixture?.[id];
      if (pf) {
        for (const ek in pf) {
          const el = Number(ek);
          if (el >= lf.elementCount) continue;
          for (const ak in pf[el]) writes.push({ fid: id, el, attr: Number(ak), v: pf[el][Number(ak)] });
          addWheelReset(writes, id, el, pf[el], caps);
        }
      } else if (preset.universal) {
        const u = preset.universal;
        const els: number[] = [];
        if (sub && lf.elementCount > 1) { els.push(0, ...sub.filter((e) => e < lf.elementCount)); }
        else for (let el = 0; el < lf.elementCount; el++) els.push(el);
        for (const el of els) {
          const m = caps.elemMask[el];
          for (const ak in u) {
            const a = Number(ak);
            if (hasBit(m, a)) writes.push({ fid: id, el, attr: a, v: clampAttr(a, u[a], lf) });
          }
          addWheelReset(writes, id, el, u, caps);
        }
      }
    }
    if (!writes.length) return;
    set({ values: applyWrites(get().values, writes) });
    const delta: FixtureValues = applyWrites({}, writes);
    sendToEngine({ t: "prog.setMany", values: delta });
  },

  loadValues(values, effects, mode) {
    if (mode === "replace") {
      set({ values: clone(values), effects: effects.map((e) => ({ ...e })) });
      sendToEngine({ t: "prog.clear" });
      sendToEngine({ t: "prog.setMany", values });
      sendEffects(get().effects);
      return;
    }
    const writes: Write[] = [];
    for (const fid in values) for (const ek in values[fid]) for (const ak in values[fid][Number(ek)]) {
      writes.push({ fid, el: Number(ek), attr: Number(ak), v: values[fid][Number(ek)][Number(ak)] });
    }
    const byId = new Map(get().effects.map((e) => [e.id, e]));
    for (const e of effects) byId.set(e.id, e);
    set({ values: applyWrites(get().values, writes), effects: [...byId.values()] });
    sendToEngine({ t: "prog.setMany", values });
    sendEffects(get().effects);
  },

  addEffect(e) {
    const effects = get().effects.concat(e);
    set({ effects });
    sendEffects(effects);
  },
  updateEffect(id, fn) {
    const effects = get().effects.map((e) => (e.id === id ? fn(e) : e));
    set({ effects });
    sendEffects(effects);
  },
  removeEffect(id) {
    const effects = get().effects.filter((e) => e.id !== id);
    set({ effects });
    sendEffects(effects);
  },
  releaseEffects(id, fixtureIds) {
    const out = new Set(fixtureIds ?? useApp.getState().selection.fixtures), before = get().effects;
    const hit = (e: EffectInstance) => (id === undefined || e.id === id) && e.fixtureIds.some((f) => out.has(f));
    if (!before.some(hit)) return;
    const effects = before.map((e) => (hit(e) ? { ...e, fixtureIds: e.fixtureIds.filter((f) => !out.has(f)) } : e)).filter((e, i) => e === before[i] || e.fixtureIds.length > 0);
    set({ effects });
    sendEffects(effects);
  },
  setEffects(effects) {
    set({ effects });
    sendEffects(effects);
  },

  setFan(on, shape) {
    set({ fan: on, fanShape: shape ?? get().fanShape });
  },
  setFade(seconds) {
    const s = Math.max(0, seconds);
    set({ fade: s });
    sendToEngine({ t: "prog.fade", seconds: s });
  },
  setHighlight(on) {
    set({ highlight: on });
    syncHighlight();
  },
  setAim(on) {
    set({ aim: on });
    getViz()?.setAimMode(on);
  },
}));

/**
 * Multi-element fixtures: output = master dimmer x pixel dimmer. When only the master is set, open the
 * pixels (1) and when only pixels are set, open the master - unless the programmer already holds a value.
 */
function addDimmerFills(writes: Write[], values: FixtureValues, lay: PatchLayout): void {
  const touched = new Map<string, Set<number>>();
  for (const w of writes) {
    if (w.attr !== A.Dimmer) continue;
    let s = touched.get(w.fid);
    if (!s) touched.set(w.fid, (s = new Set()));
    s.add(w.el);
  }
  for (const [fid, els] of touched) {
    const lf = lay.byId.get(fid);
    if (!lf || lf.elementCount < 2) continue;
    const caps = fixtureCaps(lf);
    const has = (el: number) => values[fid]?.[el]?.[A.Dimmer] !== undefined || els.has(el);
    if (els.has(0) && els.size === 1) {
      for (let el = 1; el < lf.elementCount; el++) if (hasBit(caps.elemMask[el], A.Dimmer) && !has(el)) writes.push({ fid, el, attr: A.Dimmer, v: 1 });
    } else if (!els.has(0) && hasBit(caps.elemMask[0], A.Dimmer) && !has(0)) {
      writes.push({ fid, el: 0, attr: A.Dimmer, v: 1 });
    }
  }
}

function addWheelReset(writes: Write[], fid: string, el: number, src: ElementValues, caps: FixtureCaps): void {
  if (src[A.ColorR] !== undefined && src[A.ColorWheel] === undefined && hasBit(caps.elemMask[el] ?? 0, A.ColorWheel)) {
    writes.push({ fid, el, attr: A.ColorWheel, v: 0 });
  }
}

function clone(v: FixtureValues): FixtureValues {
  const out: FixtureValues = {};
  for (const f in v) {
    out[f] = {};
    for (const e in v[f]) out[f][Number(e)] = { ...v[f][Number(e)] };
  }
  return out;
}

// ------------------------------------------------------------------ queries used by UI / cues

/** programmer values restricted to some attributes / fixtures (for recording presets & cues) */
export function pickValues(values: FixtureValues, attrs: Set<number> | null, fixtureIds?: Set<string>): FixtureValues {
  const out: FixtureValues = {};
  for (const f in values) {
    if (fixtureIds && !fixtureIds.has(f)) continue;
    for (const ek in values[f]) {
      const el = Number(ek);
      for (const ak in values[f][el]) {
        const a = Number(ak);
        if (attrs && !attrs.has(a)) continue;
        ((out[f] ??= {})[el] ??= {})[a] = values[f][el][a];
      }
    }
  }
  return out;
}

/** is attr active in the programmer for any of the fixtures */
export function isActive(values: FixtureValues, fixtureIds: string[], attr: number): boolean {
  for (const id of fixtureIds) {
    const fx = values[id];
    if (!fx) continue;
    for (const ek in fx) if (fx[Number(ek)][attr] !== undefined) return true;
  }
  return false;
}

export function countValues(values: FixtureValues): number {
  let n = 0;
  for (const f in values) for (const e in values[f]) n += Object.keys(values[f][Number(e)]).length;
  return n;
}

// ------------------------------------------------------------------ wiring

// re-send the full programmer when the engine is (re)patched; prune vanished fixtures
let lastLayout: PatchLayout | null = null;
useLive.subscribe((s) => {
  if (s.layout === lastLayout) return;
  lastLayout = s.layout;
  if (!s.layout) return;
  const st = useProgrammer.getState();
  let values = st.values;
  for (const fid in values) if (!s.layout.byId.has(fid)) { values = { ...values }; delete values[fid]; }
  if (values !== st.values) useProgrammer.setState({ values });
  sendToEngine({ t: "prog.clear" });
  if (Object.keys(values).length) sendToEngine({ t: "prog.setMany", values });
  sendEffects(st.effects);
  if (st.fade) sendToEngine({ t: "prog.fade", seconds: st.fade });
  syncHighlight();
});

// highlight follows the selection
useApp.subscribe((s, p) => {
  if (s.selection.fixtures !== p.selection.fixtures && useProgrammer.getState().highlight) syncHighlight();
});
useSubSel.subscribe((s, p) => {
  if (s.elements !== p.elements && useProgrammer.getState().highlight) syncHighlight();
});

// aim tool: coalesce pointer-rate events to one aim per animation frame
let aimPoint: Vec3 | null = null;
let aimRaf = 0;
onVizEvent("onAim", (point) => {
  if (!useProgrammer.getState().aim) return;
  aimPoint = point;
  if (aimRaf) return;
  aimRaf = requestAnimationFrame(() => {
    aimRaf = 0;
    if (aimPoint) useProgrammer.getState().aimAt(aimPoint);
  });
});
