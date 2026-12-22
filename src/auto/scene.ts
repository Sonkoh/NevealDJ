/** Scene invention, variation and memory (the "presets" the program creates and repeats). */
import { COLOR_MODES, DIMS, FORMS, HUMAN_COLORS, HUMAN_DIMS, HUMAN_FORMS, MAX_SCENES, type AutoParams, type Scene, type SceneSection } from "./types.ts";
import type { TasteNet } from "./nets.ts";

type Rng = () => number;
/** up to here (inhumanity) the show tells one clear idea at a time; above, everything may happen at once */
export const CLEAR = 0.9;
//                solid breathe pulse chase center altern spark spectr plane sphere neural
const DIM_W: Record<SceneSection, number[]> = {
  calm: [2, 4, 0, 0.3, 0.3, 0, 0.5, 0.6, 1.5, 1.5, 3],
  break: [1.5, 4, 0, 0.3, 0.6, 0, 1, 1, 1.5, 1.5, 3],
  groove: [0.3, 0.3, 3, 3, 2, 2, 1, 2, 2.5, 2, 2],
  build: [0, 0.3, 1.5, 3, 3, 2, 2.5, 1.5, 2.5, 3, 1.5],
  drop: [0.1, 0, 3, 3, 2, 3, 2, 2.5, 3, 3, 2.5],
};
//                fan cross sky sweep circle wave focus vortex lattice orbit neural
const FORM_W: Record<SceneSection, number[]> = {
  calm: [2, 1, 1.5, 1.5, 1, 1, 1.5, 1, 0.5, 1.5, 2],
  break: [2, 1, 2, 1.5, 1, 1.5, 2, 1.5, 0.5, 1.5, 2],
  groove: [2, 1.5, 1, 2, 2, 2, 1.5, 1.5, 2, 1, 1.5],
  build: [1, 1, 3, 1, 1, 2, 3, 2, 1.5, 1.5, 1],
  drop: [3, 2.5, 1.5, 1.5, 2, 2, 1.5, 3, 3, 2.5, 2.5],
};
const COL_W: Record<SceneSection, number[]> = {
  calm: [3, 1.5, 0, 2, 1.5, 2.5], break: [3, 1.5, 0, 2, 1.5, 2.5], groove: [2, 3, 2, 1.5, 2, 2], build: [3, 1, 1, 1, 2, 1.5], drop: [1.5, 3, 3, 1.5, 2.5, 2.5],
};

function pick(w: number[], humanCount: number, h: number, r: Rng): number {
  const f = (i: number) => (i < humanCount ? 1.15 - h * 0.95 : h * h * 1.9);
  let tot = 0;
  for (let i = 0; i < w.length; i++) tot += w[i] * f(i);
  let x = r() * tot;
  for (let i = 0; i < w.length; i++) if ((x -= w[i] * f(i)) <= 0) return i;
  return 0;
}
const of = <T,>(a: readonly T[], r: Rng): T => a[Math.min(a.length - 1, Math.floor(r() * a.length))];

/** does the right half of this scene mirror the left one? the control decides live, each scene keeps its own luck */
export function isMirror(seed: number, symmetry: number): boolean {
  return (Math.imul(seed ^ 0x2545f491, 0x9e3779b1) >>> 0) / 4294967296 < symmetry * 1.0001;
}

export function inventScene(section: SceneSection, p: AutoParams, r: Rng): Scene {
  // the strange patterns are the spice of the show, not its bread: only the top of the control brings many
  const h = p.inhuman > 0.5 ? 0.2 + 0.8 * ((p.inhuman - 0.5) * 2) ** 2 : p.inhuman * 0.4;
  const rates: Record<SceneSection, number[]> = {
    calm: [0.125, 0.25], break: [0.125, 0.25, 0.5], groove: h > 0.6 ? [1, 1, 2, 2, 4] : [0.5, 1, 1, 2], build: [1, 1, 2], drop: h > 0.6 ? [1, 2, 2, 4, 4] : [1, 1, 2],
  };
  const cycles: Record<SceneSection, number[]> = { calm: [32, 64], break: [16, 32, 64], groove: [8, 16, 16], build: [16, 32], drop: h > 0.6 ? [4, 8, 8, 16] : [8, 16] };
  const seed = Math.floor(r() * 2 ** 31);
  return {
    id: Math.floor(r() * 2 ** 32).toString(36) + Math.floor(r() * 2 ** 20).toString(36),
    section,
    seed,
    dim: DIMS[pick(DIM_W[section], HUMAN_DIMS, h, r)],
    dim2: DIMS[pick(DIM_W[section], HUMAN_DIMS, h, r)],
    rate: of(rates[section], r),
    duty: section === "calm" || section === "break" ? 0.6 + r() * 0.4 : 0.2 + r() * 0.6,
    form: FORMS[pick(FORM_W[section], HUMAN_FORMS, h, r)],
    cycle: of(cycles[section], r),
    // tight in a build-up, wide open in a drop: the contrast makes it look huge
    spread: section === "build" ? 0.2 + r() * 0.35 : section === "drop" ? 0.6 + r() * 0.4 : 0.25 + r() * 0.75,
    color: COLOR_MODES[pick(COL_W[section], HUMAN_COLORS, h, r)],
    lead: r(),
    mirror: isMirror(seed, p.symmetry),
    gobo: r() < (section === "drop" ? 0.15 : 0.45) ? 1 + Math.floor(r() * 6) : 0,
    zoom: section === "calm" || section === "break" ? 0.3 + r() * 0.7 : r() * 0.6,
    used: 0,
  };
}

/** a variation of a known scene: `amount` 0 = identical .. 1 = only the general idea survives */
export function varyScene(s: Scene, p: AutoParams, amount: number, r: Rng): Scene {
  if (amount < 0.02) return s;
  const fresh = inventScene(s.section, p, r);
  const c = { ...s, id: s.id, pinned: s.pinned };
  const mix = c as unknown as Record<string, unknown>, from = fresh as unknown as Record<string, unknown>;
  for (const k of ["dim2", "rate", "form", "cycle", "color", "lead", "gobo", "seed"]) if (r() < amount * 0.45) mix[k] = from[k];
  for (const k of ["duty", "spread", "zoom"]) mix[k] = (s as unknown as Record<string, number>)[k] * (1 - amount * 0.5) + (fresh as unknown as Record<string, number>)[k] * amount * 0.5;
  c.mirror = isMirror(c.seed, p.symmetry);
  return c;
}

/** the same idea with ONE thing changed: where it points, what draws the rhythm, the colour or the size */
export function evolveScene(s: Scene, p: AutoParams, r: Rng): Scene {
  const fresh = inventScene(s.section, p, r), c = { ...s };
  const what = Math.floor(r() * (p.inhuman > CLEAR ? 4 : 3));
  if (what === 0) c.form = fresh.form;
  else if (what === 1) c.color = fresh.color;
  else if (what === 3) c.dim2 = fresh.dim2;
  else { c.lead = 1 - s.lead; c.rate = s.rate >= 2 ? s.rate / 2 : s.rate * 2; }
  return c;
}

export class Repertoire {
  scenes: Scene[] = [];
  /** ids of the last scenes on stage, newest first */
  recent: string[] = [];
  /** set when `scenes` changed and must be saved */
  dirty = false;

  /** next scene for a situation. repeat 0 = always improvised, 1 = the same scene every time */
  next(section: SceneSection, p: AutoParams, energy: number, taste: TasteNet, r: Rng): { scene: Scene; recalled: boolean } {
    const known = this.scenes.filter((s) => s.section === section);
    const rep = p.repeat;
    const recall = known.length > 0 && rep > 0.03 && (rep > 0.97 || r() < rep * Math.min(1, 0.5 + known.length * 0.2 + rep * 0.3));
    if (recall) {
      const last = this.recent[0];
      let best = known[0], bs = -Infinity;
      for (const s of known) {
        const v = taste.score(s, energy) * 1.2 + (s.pinned ? 1 : 0) + Math.min(5, s.used ?? 0) * 0.3 * rep + r() * (1 - rep) * 2 - (s.id === last ? (1 - rep) * 2 : 0);
        if (v > bs) { bs = v; best = s; }
      }
      this.touch(best);
      return { scene: varyScene(best, p, rep > 0.97 ? 0 : (1 - rep) * 0.7, r), recalled: true };
    }
    // imagine several and keep the one the taste network prefers
    let scene = inventScene(section, p, r), bs = taste.score(scene, energy) + r() * 0.3;
    for (let i = 0; i < 7; i++) {
      const c = inventScene(section, p, r);
      const v = taste.score(c, energy) + r() * 0.3;
      if (v > bs) { bs = v; scene = c; }
    }
    if (rep > 0.03) this.remember(scene);
    this.touch(scene);
    return { scene, recalled: false };
  }

  remember(s: Scene): void {
    if (this.scenes.some((k) => k.id === s.id)) return;
    this.scenes.push(s);
    const same = this.scenes.filter((k) => k.section === s.section && !k.pinned);
    if (same.length > 6 || this.scenes.length > MAX_SCENES) {
      const pool = (same.length > 6 ? same : this.scenes.filter((k) => !k.pinned)).filter((k) => k !== s);
      const drop = pool.sort((a, b) => (a.used ?? 0) - (b.used ?? 0))[0] ?? s;
      this.scenes = this.scenes.filter((k) => k !== drop);
    }
    this.dirty = true;
  }

  private touch(s: Scene): void {
    s.used = (s.used ?? 0) + 1;
    this.recent.unshift(s.id);
    if (this.recent.length > 8) this.recent.pop();
  }

  /** 0 = always the same scene, 1 = all different */
  variety(): number {
    return this.recent.length < 2 ? 1 : (new Set(this.recent).size - 1) / (this.recent.length - 1);
  }
}
