/**
 * Autoshow <-> app: manual controls and scenes live in `show.autoshow` (saved with the file, outside undo); the
 * worker does the work and reports its state here.
 */
import { create } from "zustand";
import { applyShowType, normalizeDoc, type AutoParams, type AutoReport, type AutoshowDoc, type Scene, type ShowType, type Suggestion } from "../auto/types.ts";
import type { Show, StageObject } from "../show/types.ts";
import { onAuto, sendToEngine } from "./engineBridge.ts";
import { useApp } from "./store.ts";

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

/** where the performer and the audience are, from the stage objects of the show */
export function findVenue(stage: StageObject[], fixtures: Show["fixtures"]): { stage: [number, number, number]; crowd: [number, number, number] } | null {
  const mid = (types: string[]): [number, number, number] | null => {
    const l = stage.filter((o) => types.includes(o.type));
    return l.length ? [0, 1, 2].map((i) => l.reduce((a, o) => a + o.transform.position[i], 0) / l.length) as [number, number, number] : null;
  };
  const deck = stage.find((o) => o.type === "deck");
  const deckTop = deck ? deck.transform.position[1] + Number(deck.params.h ?? 0) : 0;
  const act = mid(["dj-booth"]) ?? (deck ? [deck.transform.position[0], deckTop, deck.transform.position[2]] as [number, number, number] : null);
  const crowd = mid(["crowd"]);
  if (!act && !crowd) return null;
  const x = fixtures.length ? fixtures.reduce((a, f) => a + f.transform.position[0], 0) / fixtures.length : 0;
  const s: [number, number, number] = act ? [act[0], Math.max(act[1], deckTop) + 1.5, act[2]] : [x, 1.6, crowd![2] - 12];
  return { stage: s, crowd: crowd ? [crowd[0], 1.7, crowd[2]] : [s[0], 1.7, s[2] + 12] };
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
      const v = findVenue(s.stage, s.fixtures);
      if (v) sendToEngine({ t: "auto.venue", ...v });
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
