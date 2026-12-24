/**
 * Neveal Debug: stages for testing, made with the building assistant (the same proposals that the user gets). The
 * same number always gives the same stage. They have no DMX output.
 */
import { applyToShow, specFromProfile } from "../app/planner.ts";
import { rng } from "../auto/synth.ts";
import { BUILTIN_PROFILES } from "../core/profile/builtin.ts";
import { parseOfl } from "../core/profile/ofl.ts";
import { propose } from "../planner/layout.ts";
import type { FixtureSpec, PlanGoal, PlanItem, PlannerDoc, Proposal } from "../planner/types.ts";
import { createEmptyShow } from "../show/defaults.ts";
import type { Show, StageObjectType } from "../show/types.ts";

export const SIZES = ["mini", "pequeño", "mediano", "grande", "festival"] as const;
export type Size = (typeof SIZES)[number];
type Range = [number, number];
interface Kit { w: Range; d: Range; h: Range; goals: PlanGoal[]; walls: number; hang: number; lights: Partial<Record<string, Range>>; deck: Range; speakers: Range; screen: number }
const KITS: Record<Size, Kit> = {
  mini: { w: [5, 7.5], d: [5, 7], h: [2.8, 3.4], goals: ["party"], walls: 1, hang: 0.5, deck: [0, 0], speakers: [2, 2], screen: 0,
    lights: { "beam-7r": [2, 4], "par-rgbw": [4, 6], "pixel-bar-12": [0, 2] } },
  pequeño: { w: [8, 12], d: [8, 11], h: [3.4, 4.5], goals: ["party", "concert"], walls: 1, hang: 0.6, deck: [2, 6], speakers: [2, 4], screen: 0.3,
    lights: { "beam-7r": [4, 6], "wash-zoom": [0, 4], "par-rgbw": [4, 8], "pixel-bar-12": [2, 4], strobe: [0, 1], hazer: [1, 1] } },
  mediano: { w: [14, 20], d: [14, 20], h: [5.5, 7], goals: ["concert", "party"], walls: 0.7, hang: 0.5, deck: [12, 20], speakers: [2, 4], screen: 0.5,
    lights: { "beam-7r": [8, 14], spot: [0, 6], "wash-zoom": [6, 10], "par-rgbw": [0, 8], "pixel-bar-12": [4, 8], strobe: [2, 4], "blinder-2": [2, 4], hazer: [1, 2] } },
  grande: { w: [24, 32], d: [24, 32], h: [8, 11], goals: ["concert"], walls: 0.4, hang: 0.3, deck: [30, 50], speakers: [4, 6], screen: 0.7,
    lights: { "beam-7r": [16, 28], spot: [6, 12], "wash-zoom": [12, 20], "pixel-bar-12": [8, 16], strobe: [4, 8], "blinder-2": [4, 8], "laser-rgb": [0, 3], hazer: [2, 2] } },
  festival: { w: [38, 50], d: [36, 46], h: [12, 16], goals: ["concert"], walls: 0, hang: 0, deck: [70, 110], speakers: [6, 8], screen: 0.8,
    lights: { "beam-7r": [40, 64], spot: [12, 24], "wash-zoom": [24, 40], "pixel-bar-12": [16, 32], strobe: [8, 16], "blinder-2": [8, 16], "laser-rgb": [0, 4], hazer: [2, 4] } },
};
const NAMES: Record<string, string> = { "beam-7r": "Beam 7R", spot: "Spot", "wash-zoom": "Wash", "par-rgbw": "PAR LED", "pixel-bar-12": "Barra LED", strobe: "Estrobo", "blinder-2": "Cegadora", "laser-rgb": "Láser", hazer: "Hazer" };
const MIRROR = ["beam-7r", "spot", "wash-zoom", "par-rgbw", "pixel-bar-12", "blinder-2", "strobe"];
/** a proposal with one of these does not look right, or cannot be built */
const BAD = ["lowRig", "obstacle", "tooTall", "laser", "noFloor", "lowRoom"];

export interface TestStage { show: Show; size: Size; seed: number; lights: number; template: string; score: number; room: { w: number; d: number; h: number } }

export function makeStage(seed: number, size: Size = SIZES[seed % SIZES.length]): TestStage {
  const k = KITS[size];
  let best: { doc: PlannerDoc; p: Proposal; worth: number } | null = null;
  const raws: Record<string, unknown> = {};
  for (let turn = 0; turn < 12; turn++) {
    const r = rng(seed * 97 + turn * 7919 + 13), R = ([a, b]: Range): number => a + (b - a) * r(), N = (q: Range): number => Math.round(R(q)), items: PlanItem[] = [], specs = new Map<string, FixtureSpec>();
    for (const [id, q] of Object.entries(k.lights)) {
      let qty = N(q!);
      // pairs, as they are bought and hung
      if (MIRROR.includes(id) && qty > 1) qty += qty % 2;
      // lasers that would reach the audience spoil a proposal: after some attempts, without them
      if (!qty || (id === "laser-rgb" && turn > 2)) continue;
      const pid = "neveal:" + id;
      raws[pid] = BUILTIN_PROFILES[pid];
      items.push({ id, kind: "fixture", profileId: pid, name: NAMES[id], qty });
      specs.set(id, specFromProfile(parseOfl(pid, BUILTIN_PROFILES[pid])));
    }
    const big = size === "grande" || size === "festival", put = (type: StageObjectType, qty: number, params: Record<string, number | string>): void => { if (qty > 0) items.push({ id: type, kind: "stage", type, qty, params }); };
    put("deck", N(k.deck), { w: 2, d: 1, h: big ? 1.4 : size === "mediano" ? 0.8 : 0.4 });
    put("dj-booth", 1, { w: big ? 3 : 1.8, d: 0.8, h: 1.05 });
    put("person", 1, { h: 1.75 });
    const sp = N(k.speakers); put("speaker", sp + (sp % 2), big ? { w: 1.1, d: 0.9, h: 3.6 } : { w: 0.6, d: 0.6, h: 1.8 });
    if (r() < k.screen) put("screen", 1, big ? { w: 8, h: 4.5 } : { w: 3, h: 1.7 });
    const wall = r() < k.walls, half = (v: number): number => Math.round(v * 2) / 2;
    const doc: PlannerDoc = {
      room: { w: half(R(k.w)), d: half(R(k.d)), h: Math.round(R(k.h) * 10) / 10, walls: { back: wall, left: wall, right: wall, front: false }, features: [], canHang: r() < k.hang },
      items, goal: k.goals[Math.floor(r() * k.goals.length)], priority: r() < 0.6 ? "impact" : "balanced", suggestRig: true, suggestStage: true, showCrowd: true, floorLights: r() < 0.7 ? "auto" : "no",
    };
    const all = propose(doc, specs).filter((p) => !p.warnings.some((w) => BAD.includes(w.key)));
    if (!all.length) continue;
    // the best ones are not always the same drawing: one of those that are nearly as good
    const top = Math.max(...all.map((p) => p.score)), near = all.filter((p) => p.score > top - 0.08), p = near[Math.floor(r() * near.length)];
    const left = Object.values(p.unplaced).reduce((a, b) => a + b, 0) / Math.max(1, p.fixtures.length), worth = p.score - left;
    if (!best || worth > best.worth) best = { doc, p, worth };
    if (!left) break;
  }
  if (!best) throw new Error("El asistente no encontró un escenario que se vea bien con ese número.");
  const { doc, p } = best, base = createEmptyShow(`Prueba ${size} ${seed}`), r = Math.max(doc.room.w, doc.room.d);
  // seen from the audience, with the whole stage in the picture
  const large = r > 20, camera = {
    position: [r * 0.1, large ? doc.room.h * 0.55 : doc.room.h * 0.85, doc.room.d * (large ? 0.3 : 0.5) + (large ? 0 : r * 0.12)] as [number, number, number],
    target: [0, doc.room.h * (large ? 0.4 : 0.42), -doc.room.d * 0.35] as [number, number, number],
  };
  const show = applyToShow({ ...base, planner: doc, settings: { ...base.settings, haze: large ? 0.12 : 0.25, camera } }, p, raws);
  const lights = show.fixtures.filter((f) => !/hazer|smoke/.test(f.profileId)).length;
  return { show, size, seed, lights, template: p.template, score: Math.round(p.score * 100) / 100, room: { w: doc.room.w, d: doc.room.d, h: doc.room.h } };
}
