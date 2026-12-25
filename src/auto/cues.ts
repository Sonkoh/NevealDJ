/**
 * The book of the show: looks designed like a lighting designer would, and the order in which each part of a song plays
 * them. A look says what every team does (who blinks and how, where the beams go, in which colour), so that each team has
 * its own job and never all of them do the same. The scene of the director chooses the sequence; the bars, the chapter.
 */
import type { Rig } from "./rig.ts";
import type { SceneSection } from "./types.ts";

const TAU = Math.PI * 2;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const fract = (x: number): number => x - Math.floor(x);
const hash = (n: number): number => { let x = (n | 0) ^ 0x9e3779b9; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

// ---- teams: the heads are two (narrow beams and the rest, or two rows, or the inside and the outside), washes and LED bars
export const BEAMS = 0, SPOTS = 1, WASH = 2, BARS = 3;
export interface Teams {
  /** team of each fixture, -1 = none (strobes, blinders... have their own rules) */
  of: Int8Array;
  /** place inside the team: order, how many, 0..1 from left to right */
  at: Int16Array; n: Int16Array; u: Float32Array;
}

export function makeTeams(rig: Rig): Teams {
  const fx = rig.fixtures, t: Teams = { of: new Int8Array(fx.length).fill(-1), at: new Int16Array(fx.length), n: new Int16Array(fx.length).fill(1), u: new Float32Array(fx.length).fill(0.5) };
  const heads = fx.map((_, k) => k).filter((k) => fx[k].role === "heads");
  const split = (side: (k: number) => boolean, least: number): boolean => {
    const b = heads.filter(side).length;
    if (b < least || heads.length - b < least) return false;
    for (const k of heads) t.of[k] = side(k) ? SPOTS : BEAMS;
    return true;
  };
  const mid = (v: number[]): number => (Math.min(...v) + Math.max(...v)) / 2;
  if (heads.length) {
    const zoom = mid(heads.map((k) => fx[k].zoomMax)), z = mid(heads.map((k) => fx[k].z)), y = mid(heads.map((k) => fx[k].y)), far = (f: (k: number) => number): boolean => Math.max(...heads.map(f)) - Math.min(...heads.map(f)) > 1.2;
    const ok = (Math.max(...heads.map((k) => fx[k].zoomMax)) > zoom * 1.15 && split((k) => fx[k].zoomMax > zoom, 2))
      || (far((k) => fx[k].z) && split((k) => fx[k].z > z, 3)) || (far((k) => fx[k].y) && split((k) => fx[k].y < y, 3))
      || (heads.length >= 8 && split((k) => Math.abs(fx[k].u * 2 - 1) < 0.5, 3));
    if (!ok) for (const k of heads) t.of[k] = BEAMS;
  }
  fx.forEach((f, k) => { if (f.role === "wash") t.of[k] = WASH; else if (f.role === "pixels") t.of[k] = BARS; });
  for (let g = 0; g < 4; g++) {
    const team = fx.map((_, k) => k).filter((k) => t.of[k] === g).sort((a, b) => fx[a].x - fx[b].x || fx[b].z - fx[a].z || fx[a].y - fx[b].y);
    team.forEach((k, i) => { t.at[k] = i; t.n[k] = team.length; t.u[k] = team.length > 1 ? i / (team.length - 1) : 0.5; });
  }
  return t;
}

// ---- how a team lights up
export type Light =
  | "none" | "on" | "kick" | "offbeat" | "snare" | "one" | "run" | "race" | "fill" | "swap" | "sides" | "gun" | "stutter"
  | "wave" | "glow" | "pair" | "grow" | "lay1" | "lay2" | "lay3";

/**
 * Level of one light. `b` = beats from a "1", `q` = place 0..1 (from the centre to the edge in a mirrored show), `i` of `n`
 * = order, `g` = how far a build-up has got.
 */
export function light(kind: Light, b: number, q: number, i: number, n: number, g: number, seed: number): number {
  const f = fract(b), beat = Math.floor(b);
  switch (kind) {
    case "none": return 0;
    case "on": return 1;
    case "kick": return (1 - f) ** 1.3;
    case "offbeat": return (1 - fract(b + 0.5)) ** 1.5;
    case "snare": return (beat & 1) === 1 ? (1 - f) ** 1.2 : 0;
    case "one": { const x = fract(b / 4) * 4; return x < 0.25 ? 1 : Math.exp(-(x - 0.25) * 1.3); }
    // one light after another: across in two beats, or in one
    case "run": { const x = fract(b / 2 - q * 0.86); return x < 0.42 ? 1 - x / 0.5 : 0; }
    case "race": { const x = fract(b - q * 0.8); return x < 0.45 ? 1 - x / 0.55 : 0; }
    // they add up along the bar and go out together
    case "fill": { const x = fract(b / 4) * 4; return x > 3.75 ? 0 : x / 3.4 >= (i + 0.2) / n ? 1 - 0.35 * fract(b * 2) : 0; }
    case "swap": return ((i + beat) & 1) === 0 ? (1 - f * 0.75) : 0;
    case "sides": return (q < 0.5 ? 0 : 1) === (Math.floor(b / 2) & 1) ? 1 - 0.7 * f : 0;
    // bursts of a different third every sixteenth, the same every two bars
    case "gun": { const s = Math.floor(b * 4); return hash(seed + i * 389 + ((((s % 32) + 32) % 32) + 1) * 7121) > 0.62 ? 1 - 0.5 * fract(b * 4) : 0; }
    // held for three beats, and the fourth one broken in pieces
    case "stutter": { const x = fract(b / 4) * 4; return x < 3 ? 1 - 0.4 * f : (Math.floor(x * 4) & 1) === 0 ? 1 : 0; }
    case "wave": return (0.5 + 0.5 * Math.cos(TAU * (b / 8 - q))) ** 2;
    case "glow": return 0.3 + 0.5 * (0.5 + 0.5 * Math.cos(TAU * (b / 32 + q * 0.4)));
    // in layers, two bars long: burst, black, one team, the next one, everybody in colour, embers, black
    case "lay1": case "lay2": case "lay3": {
      const x = fract(b / 8) * 8, from = kind === "lay1" ? 2 : kind === "lay2" ? 3 : 4;
      return x < 1.5 ? 1 - 0.25 * x : x < from ? 0 : x < 4 ? 1 - 0.3 * f : x < 6 ? 1 - 0.6 * f : x < 7 ? 0.12 * (7 - x) : 0;
    }
    // one pair at a time, soft
    case "pair": { const m = Math.max(1, n), x = fract(b / (8 * Math.min(3, m)) - ((i * 7) % Math.max(1, Math.min(3, m))) / Math.min(3, m)) * Math.min(3, m); return x < 1 ? Math.sin(Math.PI * x) ** 0.8 : 0; }
    // more lights and faster hits as the tension grows
    case "grow": { const r = g > 0.8 ? 4 : g > 0.55 ? 2 : 1; return (hash(seed + i * 53) < 0.25 + 0.85 * g ? 1 : 0) * (1 - fract(b * r)) ** 1.1; }
  }
}

// ---- where a team points: x = -1..1 across the room, v = 0 the edge of the stage .. 0.7 the last rows .. 1 the sky
export type Move =
  | "fan" | "open" | "cross" | "snap" | "sweep" | "nod" | "ripple" | "circle" | "scissors" | "diagonal" | "gather" | "sky" | "floor" | "rise" | "drift";

/** `p` = turns of the movement, `ux` = -1..1 place in the team, `odd` = +1 / -1, `g` = build-up; writes out[0..1] */
export function move(kind: Move, p: number, ux: number, odd: number, g: number, out: number[]): void {
  const s = Math.sin(TAU * p), c = Math.cos(TAU * p), hard = Math.tanh(1.1 * s) / 0.8005;
  // the same swing, twice as fast as the tension grows
  const fast = s + (Math.sin(TAU * 2 * p) - s) * clamp01((g - 0.35) / 0.35);
  let x = ux, v = 0.5;
  switch (kind) {
    case "fan": x = ux * (1.15 + 0.15 * c); v = 0.55 + 0.2 * s; break;
    // the fan breathes: closed on one beat, wide open on the next
    case "open": x = ux * (0.75 + 0.65 * hard); v = 0.6 + 0.28 * hard; break;
    case "cross": x = -ux * 1.3; v = 0.5 + 0.25 * s; break;
    case "snap": x = ux * (0.1 + 1.1 * hard); v = 0.5 + 0.35 * hard; break;
    case "sweep": x = ux * 0.35 + s * 1.05; v = 0.5 + 0.12 * c; break;
    case "nod": v = 0.5 + 0.42 * hard; break;
    case "ripple": v = 0.5 + 0.42 * Math.sin(TAU * (p - Math.abs(ux) * 0.45)); break;
    case "circle": { const a = TAU * (p + ux * 0.25); x = ux * 0.7 + 0.5 * Math.cos(a); v = 0.5 + 0.34 * Math.sin(a); break; }
    case "scissors": x = ux * 0.9 + odd * 0.4 * s; v = 0.5 + odd * 0.36 * hard; break;
    case "diagonal": x = ux * 0.7 + 0.6 * s; v = 0.5 + 0.38 * s; break;
    case "gather": x = ux * 0.12; v = 0.72 + 0.08 * s; break;
    case "sky": x = ux * 1.05 + 0.2 * c; v = 0.84 + 0.14 * s; break;
    case "floor": x = ux * 0.9; v = 0.14 + 0.08 * s; break;
    // from the floor to the sky as the drop comes, closing on the centre
    case "rise": x = ux * (1.1 - 0.75 * g); v = 0.18 + 0.55 * g + (0.12 + 0.13 * g) * fast; break;
    case "drift": x = ux * 0.85 + 0.42 * s; v = 0.48 + 0.3 * Math.cos(TAU * (p * 0.7 + ux * 0.2)); break;
  }
  out[0] = x; out[1] = v;
}

/** the same idea played in another way: a look never does the same in two bars in a row */
const KIN: Partial<Record<Light, readonly Light[]>> = {
  kick: ["kick", "swap", "sides"], swap: ["swap", "sides", "kick"], sides: ["sides", "swap"], offbeat: ["offbeat", "snare"], snare: ["snare", "offbeat"],
  one: ["one", "kick"], run: ["run", "race"], race: ["race", "run"], fill: ["fill", "run"], gun: ["gun", "race"], stutter: ["stutter", "kick"],
};
export const lightIn = (kind: Light, take: number): Light => { const k = KIN[kind]; return k ? k[((take % k.length) + k.length) % k.length] : kind; };
/** and the figures of a long groove turn into a similar one after four bars */
const TURN: Partial<Record<Move, Move>> = { nod: "ripple", ripple: "circle", scissors: "nod", sweep: "diagonal", diagonal: "sweep", circle: "ripple", cross: "scissors", fan: "cross", open: "scissors", sky: "fan" };
export const turned = (job: Job): Job => { const m = TURN[job[1]]; return m ? [job[0], m, m === "sweep" || m === "diagonal" || m === "circle" ? 8 : 4, job[3]] : job; };

/** what a team does: light, movement, beats that a turn of the movement lasts, colour (0 main, 1 second, 2 white) */
export type Job = readonly [Light, Move, number, 0 | 1 | 2];
export interface Look { id: string; jobs: readonly [Job, Job, Job, Job] }
const L = (id: string, a: Job, b: Job, w: Job, p: Job): Look => ({ id, jobs: [a, b, w, p] });

/**
 * Every look by its name. The beats per turn are chosen so that all the figures of a part sweep the air at a similar
 * speed (about 20-45 degrees/s in a groove, 30-65 in a drop): from one look to the next the beams do not seem to change gear.
 * Two or three teams speak and the rest leave room for them; only an impact uses everybody */
export const LOOKS = {
  // intro: elegant, slow, few colours
  dawn: L("dawn", ["pair", "drift", 64, 0], ["none", "fan", 64, 0], ["glow", "drift", 64, 1], ["none", "fan", 64, 0]),
  veil: L("veil", ["none", "sky", 64, 0], ["wave", "drift", 64, 0], ["glow", "fan", 64, 1], ["wave", "fan", 64, 1]),
  lanterns: L("lanterns", ["wave", "sky", 64, 0], ["none", "drift", 64, 0], ["pair", "drift", 64, 1], ["glow", "fan", 64, 1]),
  // breakdown: emotion, wide and soft
  cathedral: L("cathedral", ["glow", "sky", 16, 0], ["pair", "drift", 16, 1], ["none", "fan", 16, 0], ["none", "fan", 16, 0]),
  tide: L("tide", ["wave", "ripple", 16, 0], ["none", "cross", 16, 1], ["glow", "fan", 16, 1], ["none", "fan", 16, 0]),
  halo: L("halo", ["none", "gather", 16, 0], ["wave", "circle", 16, 0], ["pair", "drift", 16, 1], ["wave", "fan", 16, 1]),
  embrace: L("embrace", ["pair", "drift", 16, 0], ["wave", "fan", 16, 1], ["none", "fan", 16, 0], ["glow", "fan", 16, 1]),
  // groove: the kick is danced, with room to breathe
  walk: L("walk", ["swap", "nod", 4, 0], ["none", "cross", 4, 1], ["offbeat", "fan", 16, 1], ["none", "fan", 8, 0]),
  pendulum: L("pendulum", ["kick", "sweep", 8, 0], ["snare", "fan", 4, 1], ["none", "fan", 16, 1], ["run", "fan", 8, 1]),
  dialogue: L("dialogue", ["sides", "scissors", 4, 0], ["snare", "cross", 4, 1], ["none", "fan", 16, 0], ["kick", "fan", 8, 1]),
  river: L("river", ["run", "ripple", 4, 0], ["none", "sky", 4, 1], ["one", "fan", 16, 1], ["race", "fan", 8, 0]),
  orbit: L("orbit", ["none", "sky", 4, 1], ["run", "circle", 8, 0], ["offbeat", "fan", 16, 1], ["swap", "fan", 8, 1]),
  ladder: L("ladder", ["fill", "open", 4, 0], ["offbeat", "cross", 4, 1], ["none", "fan", 16, 0], ["fill", "fan", 8, 0]),
  mirrorball: L("mirrorball", ["none", "cross", 4, 0], ["swap", "diagonal", 8, 0], ["one", "fan", 16, 1], ["run", "fan", 8, 1]),
  // build-up: it starts small and low, and climbs
  ember: L("ember", ["none", "floor", 16, 0], ["grow", "floor", 16, 0], ["glow", "fan", 32, 1], ["none", "fan", 8, 0]),
  spark: L("spark", ["grow", "floor", 16, 0], ["none", "cross", 16, 1], ["none", "fan", 32, 1], ["run", "fan", 8, 1]),
  climb: L("climb", ["grow", "rise", 4, 0], ["kick", "rise", 4, 1], ["none", "fan", 16, 1], ["grow", "fan", 8, 1]),
  pull: L("pull", ["swap", "rise", 4, 0], ["grow", "cross", 4, 1], ["grow", "fan", 16, 1], ["none", "fan", 8, 0]),
  boil: L("boil", ["grow", "rise", 4, 2], ["grow", "scissors", 4, 0], ["grow", "fan", 8, 1], ["grow", "fan", 8, 2]),
  siren: L("siren", ["grow", "gather", 4, 0], ["grow", "scissors", 4, 2], ["kick", "fan", 8, 1], ["grow", "fan", 8, 0]),
  // drop: impacts (everybody, open, white) ...
  bang: L("bang", ["kick", "open", 4, 2], ["kick", "fan", 2, 0], ["kick", "fan", 8, 0], ["kick", "fan", 8, 2]),
  nova: L("nova", ["kick", "sky", 4, 2], ["swap", "open", 4, 2], ["one", "fan", 8, 0], ["race", "fan", 8, 0]),
  quake: L("quake", ["stutter", "nod", 2, 2], ["kick", "snap", 4, 0], ["kick", "fan", 8, 0], ["stutter", "fan", 8, 2]),
  // ... and what comes after them
  jaws: L("jaws", ["kick", "snap", 4, 0], ["offbeat", "cross", 2, 1], ["none", "fan", 8, 1], ["race", "fan", 8, 1]),
  blades: L("blades", ["swap", "scissors", 4, 0], ["none", "sky", 4, 1], ["snare", "fan", 8, 1], ["kick", "fan", 8, 0]),
  storm: L("storm", ["gun", "diagonal", 4, 0], ["kick", "nod", 2, 1], ["none", "fan", 8, 1], ["gun", "fan", 8, 0]),
  hammer: L("hammer", ["kick", "nod", 2, 0], ["none", "sky", 4, 2], ["offbeat", "fan", 8, 1], ["swap", "fan", 8, 1]),
  comet: L("comet", ["race", "sweep", 4, 0], ["snare", "fan", 2, 2], ["none", "fan", 8, 1], ["race", "fan", 8, 1]),
  whirl: L("whirl", ["run", "circle", 4, 0], ["swap", "circle", 4, 1], ["one", "fan", 8, 1], ["none", "fan", 8, 0]),
  serpent: L("serpent", ["kick", "ripple", 2, 0], ["run", "ripple", 2, 1], ["none", "fan", 8, 1], ["run", "fan", 8, 0]),
  crossfire: L("crossfire", ["sides", "cross", 2, 0], ["sides", "diagonal", 4, 1], ["snare", "fan", 8, 2], ["none", "fan", 8, 0]),
  forge: L("forge", ["lay1", "cross", 8, 2], ["lay2", "sky", 8, 2], ["lay3", "fan", 8, 0], ["lay3", "fan", 8, 1]),
  apex: L("apex", ["swap", "open", 4, 0], ["swap", "snap", 4, 1], ["kick", "fan", 8, 1], ["race", "fan", 8, 2]),
} as const satisfies Record<string, Look>;
export type LookId = keyof typeof LOOKS;

/** the sequences: every one is a small story, and every chapter a look */
export const BOOK: Record<SceneSection, readonly (readonly LookId[])[]> = {
  calm: [["dawn", "veil"], ["lanterns", "dawn"], ["veil", "lanterns"]],
  break: [["cathedral", "tide"], ["tide", "halo"], ["halo", "embrace"], ["embrace", "cathedral"]],
  groove: [["walk", "river", "pendulum", "ladder"], ["pendulum", "orbit", "dialogue", "mirrorball"], ["dialogue", "ladder", "river", "walk"], ["orbit", "walk", "mirrorball", "river"], ["river", "dialogue", "ladder", "pendulum"]],
  // three steps: far, near, at the door
  build: [["ember", "climb", "boil"], ["spark", "pull", "siren"], ["ember", "pull", "boil"], ["spark", "climb", "siren"]],
  // impact, answer, development, second wind, end
  drop: [["bang", "forge", "comet", "jaws", "apex"], ["nova", "blades", "forge", "storm", "apex"], ["quake", "forge", "whirl", "hammer", "apex"], ["bang", "storm", "crossfire", "serpent", "apex"], ["nova", "crossfire", "forge", "comet", "apex"], ["quake", "serpent", "blades", "whirl", "apex"]],
};
/** bar in which each chapter of a drop begins; after sixteen it goes on from the second */
const CHAPTERS = [0, 2, 4, 8, 12];

/** which sequence of its part a scene plays: its own one, or the one its seed gives */
export function storyOf(s: { section: SceneSection; seed: number; story?: number }): number {
  const n = BOOK[s.section].length;
  return s.story === undefined ? Math.floor(hash(s.seed * 3 + 11) * n * 0.9999) : s.story % n;
}
/** another sequence for a new scene, when the one it has was played in the last times */
export function freshStory(section: SceneSection, story: number, played: readonly number[]): number {
  const n = BOOK[section].length;
  for (let k = 0; k < n; k++) if (!played.includes((story + k) % n)) return (story + k) % n;
  return story;
}
/** chapter for a bar counted from the beginning of the part; `step` = 0..2 of a build-up */
export function chapterOf(section: SceneSection, seq: readonly LookId[], bar: number, step: number): LookId {
  const b = Math.max(0, bar);
  if (section === "build") return seq[Math.min(seq.length - 1, step)];
  if (section === "drop") {
    const x = b < 16 ? b : 2 + ((b - 16) % 14);
    let i = 0;
    while (i < CHAPTERS.length - 1 && x >= CHAPTERS[i + 1]) i++;
    return seq[i];
  }
  return seq[Math.floor(b / 8) % seq.length];
}
/** step of a build-up from what it has climbed (0..1) and its bars */
export const stepOf = (up: number, bar: number): number => (up > 0.72 ? 2 : up > 0.42 || bar >= 8 ? 1 : 0);
/** 0..1 height of a build-up: its tension, and the time that it lasts */
export const heightOf = (tension: number, bar: number): number => clamp01(Math.max(tension, Math.min(0.6, bar / 20)));
