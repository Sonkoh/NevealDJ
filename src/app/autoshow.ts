/**
 * Autoshow <-> app: manual controls and scenes live in `show.autoshow` (saved with the file, outside undo); the
 * worker does the work and reports its state here.
 */
import type { Venue } from "../auto/renderer.ts";
import { addStageObjects, makeStageObject } from "./sceneOps.ts";
import { objectSize } from "./stageCatalog.ts";
import { create } from "zustand";
import { applyShowType, normalizeDoc, type AutoParams, type AutoReport, type AutoshowDoc, type Knob, type Scene, type ShowType, type Suggestion } from "../auto/types.ts";
import type { Show, StageObject } from "../show/types.ts";
import { onAuto, sendToEngine } from "./engineBridge.ts";
import { useApp } from "./store.ts";
import { getProfiles } from "./profiles.ts";
import { laserRoom } from "../auto/rig.ts";
import { m34Compose } from "../viz/math.ts";

export const useAuto = create<{ report: AutoReport | null; running: boolean }>(() => ({ report: null, running: false }));

const cache = new WeakMap<object, AutoshowDoc>();
let fallback: AutoshowDoc | null = null;
export function autoDoc(s: Show): AutoshowDoc {
  if (!s.autoshow) return (fallback ??= normalizeDoc(null));
  let d = cache.get(s.autoshow);
  if (!d) {
    d = normalizeDoc(s.autoshow);
    // keep references stable so that nothing is sent twice
    if (s.autoshow.scenes?.length === d.scenes.length) d.scenes = s.autoshow.scenes;
    cache.set(s.autoshow, d);
  }
  return d;
}
export const useAutoDoc = (): AutoshowDoc => useApp((s) => autoDoc(s.show));

/** scenes the worker already knows (anything else in the store comes from a file) */
let known: Scene[] | null = null;

function update(fn: (d: AutoshowDoc) => AutoshowDoc): void {
  useApp.getState().updateShow((s) => {
    const autoshow = fn(autoDoc(s));
    cache.set(autoshow, autoshow); // already clean: keeps references (nothing is sent twice)
    return { ...s, autoshow };
  }, "autoshow", { history: false });
}

export function setParams(patch: Partial<AutoParams>): void {
  update((d) => ({ ...d, params: { ...d.params, ...patch } }));
}
/** a control moved by hand: with AUTO on, it is taken from it */
export function setKnob(k: Knob, v: number): void {
  update((d) => ({ ...d, params: { ...d.params, [k]: v, ...(d.params.auto && !d.params.mine.includes(k) ? { mine: [...d.params.mine, k] } : {}) } }));
}
export function chooseType(type: ShowType): void {
  update((d) => ({ ...d, params: applyShowType(d.params, type) }));
}
export function setScenes(fn: (s: Scene[]) => Scene[]): void {
  update((d) => {
    const scenes = fn(d.scenes);
    known = scenes;
    sendToEngine({ t: "auto.scenes", scenes });
    return { ...d, scenes };
  });
}
export function forgetEverything(): void {
  update((d) => {
    known = [];
    sendToEngine({ t: "auto.load", scenes: [] });
    return { params: d.params, scenes: known };
  });
}
export function answer(s: Suggestion, accepted: boolean): void {
  if (accepted && s.change) setParams(s.change);
  sendToEngine({ t: "auto.answer", id: s.id, accepted });
  useAuto.setState((st) => (st.report ? { report: { ...st.report, suggestions: st.report.suggestions.filter((k) => k.id !== s.id) } } : st));
}
export function runShow(on: boolean): void {
  sendToEngine({ t: "auto.run", on });
  // cue effects go back to the manual tempo
  if (!on) sendToEngine({ t: "tempo", bpm: useApp.getState().show.settings.bpm });
  useAuto.setState({ running: on });
}

type Area = NonNullable<Venue["area"]>;
/** the frame of the light show, if the operator placed one */
export function showArea(stage: StageObject[]): Area | undefined {
  const o = stage.find((x) => x.type === "area");
  if (!o) return undefined;
  const k = o.transform.scale ?? [1, 1, 1], [x, y, z] = o.transform.position, n = (v: unknown, s: number): number => Math.max(0.5, (Number(v) || 1) * Math.abs(s));
  return { x, y, z, w: n(o.params.w, k[0]), h: n(o.params.h, k[1]), d: n(o.params.d, k[2]), yaw: o.transform.rotation[1] };
}

/** where the performer and the audience are, from the stage objects of the show; inside the frame when there is one */
export function findVenue(stage: StageObject[], fixtures: Show["fixtures"]): Venue | null {
  type P = [number, number, number];
  const mid = (types: string[]): P | null => {
    const l = stage.filter((o) => types.includes(o.type));
    return l.length ? [0, 1, 2].map((i) => l.reduce((a, o) => a + o.transform.position[i], 0) / l.length) as P : null;
  };
  const deck = stage.find((o) => o.type === "deck");
  const deckTop = deck ? deck.transform.position[1] + Number(deck.params.h ?? 0) : 0;
  const act = mid(["dj-booth"]) ?? (deck ? [deck.transform.position[0], deckTop, deck.transform.position[2]] as P : null);
  const crowd = mid(["crowd"]), area = showArea(stage);
  if (!act && !crowd && !area) return null;
  const yaw = ((area?.yaw ?? 0) * Math.PI) / 180, c = Math.cos(yaw), si = Math.sin(yaw);
  /** a point of the frame: k = 0 its back .. 1 its front */
  const at = (a: Area, k: number, y: number): P => [a.x + si * (k - 0.5) * a.d, a.y + Math.min(y, a.h * 0.8), a.z + c * (k - 0.5) * a.d];
  const inside = (p: P): boolean => {
    if (!area) return true;
    const dx = p[0] - area.x, dz = p[2] - area.z;
    return Math.abs(c * dx - si * dz) <= area.w / 2 && Math.abs(si * dx + c * dz) <= area.d / 2;
  };
  const x = fixtures.length ? fixtures.reduce((a, f) => a + f.transform.position[0], 0) / fixtures.length : 0;
  let s: P = act ? [act[0], Math.max(act[1], deckTop) + 1.5, act[2]] : [x, 1.6, crowd ? crowd[2] - 12 : 0];
  let m: P = crowd ? [crowd[0], 1.7, crowd[2]] : [s[0], 1.7, s[2] + 12];
  if (area && (!act || !inside(s))) s = at(area, 0.15, 1.6);
  if (area && (!crowd || !inside(m))) m = at(area, 0.65, 1.7);
  return { stage: s, crowd: m, ...(area ? { area } : {}) };
}

/** lasers of the show, and how many fixed ones point where they could reach the audience (Autoshow keeps those off) */
export function laserCheck(s: Pick<Show, "stage" | "fixtures" | "profiles">): { count: number; low: number } {
  const profiles = getProfiles(s.profiles), v = findVenue(s.stage, s.fixtures), m = new Float32Array(12);
  let count = 0, low = 0;
  for (const f of s.fixtures) {
    const p = profiles.get(f.profileId);
    if (p?.kind !== "laser") continue;
    count++;
    const [x, y, z] = f.transform.position, [a, b, c] = f.transform.rotation;
    m34Compose(m, 0, x, y, z, a, b, c, 1, 1, 1);
    if (v && !p.movable && laserRoom(x, y, z, m[1], m[5], m[9], v) < 5) low++;
  }
  return { count, low };
}

/** select the frame in Build, creating it around the lights, the stage and the audience the first time */
export function editArea(): void {
  const st = useApp.getState();
  let o = st.show.stage.find((x) => x.type === "area");
  if (!o) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y1 = 2.5;
    const grow = (x: number, y: number, z: number): void => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y1 = Math.max(y1, y); };
    for (const f of st.show.fixtures) grow(...f.transform.position);
    for (const g of st.show.stage) {
      if (g.type === "floor") continue;
      const [w, h, d] = objectSize(g), a = (g.transform.rotation[1] * Math.PI) / 180, [x, y, z] = g.transform.position;
      const ex = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * d) / 2, ez = (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * d) / 2;
      grow(x - ex, y, z - ez); grow(x + ex, y + h, z + ez);
    }
    if (x0 > x1) { x0 = -6; x1 = 6; z0 = -6; z1 = 6; y1 = 5; }
    const r = (v: number): number => Math.round(v * 2) / 2;
    o = makeStageObject("area", [r((x0 + x1) / 2), 0, r((z0 + z1) / 2)], { w: Math.max(3, r(x1 - x0 + 1)), d: Math.max(3, r(z1 - z0 + 1)), h: r(y1 + 0.5) });
    addStageObjects([o]);
  } else st.setSelection({ stage: [o.id], fixtures: [] });
  st.setWorkspace("build");
}

let started = false;
export function startAutoshow(): void {
  if (started) return;
  started = true;
  const send = (s: Show, p: Show | null): void => {
    const d = autoDoc(s), q = p ? autoDoc(p) : null;
    if (!q || d.params !== q.params) sendToEngine({ t: "auto.params", params: d.params });
    if (d.scenes !== known && (!q || d.scenes !== q.scenes)) {
      known = d.scenes;
      sendToEngine({ t: "auto.load", scenes: d.scenes, taste: d.taste });
    }
    if (!p || s.stage !== p.stage || (s.fixtures !== p.fixtures && s.fixtures.length !== p.fixtures.length)) {
      sendToEngine({ t: "auto.venue", venue: findVenue(s.stage, s.fixtures) });
    }
  };
  send(useApp.getState().show, null);
  useApp.subscribe((st, prev) => { if (st.show !== prev.show) send(st.show, prev.show); });
  onAuto((m) => {
    if (m.t === "auto.report") {
      // late reports of a run that was just stopped / started must not flip the button back
      useAuto.setState({ report: m.report });
    } else {
      known = m.scenes;
      update((d) => ({ ...d, scenes: m.scenes, taste: m.taste }));
    }
  });
}
