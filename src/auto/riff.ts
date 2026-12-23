/**
 * Phrases played by the lights. A show made by hand hardly ever runs a pattern without end: it plays a short sentence
 * of two bars, with questions, answers and silences, that says the same as the music, and repeats it like a riff.
 * The sentence is written on top of the accents that the song has been repeating.
 */
import type { SceneSection } from "./types.ts";

export type Gesture = "swell" | "hit" | "ping" | "stutter" | "rest";
/** who: -1 everybody (big hits), else the lights that the figure chooses */
export interface Cell { at: number; len: number; kind: Gesture; who: -1 | 0 | 1 }
export interface Riff { cells: Cell[]; seed: number; section: SceneSection }
/** length of a sentence in beats, and slots per beat of the accents */
export const RIFF = 8;
const Q = 4, SLOTS = RIFF * Q;

/** what the song hits, by quarters of a beat over two bars */
export class Accents {
  readonly acc = new Float32Array(SLOTS);
  private now = new Float32Array(SLOTS);
  private slot = -1;
  reset(): void { this.acc.fill(0); this.now.fill(0); this.slot = -1; }
  /** `beat` counted from the first beat of a bar */
  hear(beat: number, kick: number, snare: number): void {
    const s = (((Math.round(beat * Q) % SLOTS) + SLOTS) % SLOTS);
    this.now[s] = Math.max(this.now[s], kick, snare * 1.1);
    if (s === this.slot) return;
    // the slot that has just finished
    const d = (s + SLOTS - 1) % SLOTS;
    this.acc[d] += (this.now[d] - this.acc[d]) * 0.35;
    this.now[d] = 0;
    this.slot = s;
  }
}

const KINDS: Record<SceneSection, [Gesture, number[], number][]> = {
  calm: [["swell", [4, 3, 4], 5], ["rest", [1, 2], 1]],
  break: [["swell", [3, 4, 2], 5], ["rest", [1, 2], 1.2], ["hit", [2], 0.5]],
  groove: [["swell", [2, 3], 1.2], ["ping", [1.5, 2, 1], 3], ["hit", [1, 2, 1.5], 3], ["stutter", [1], 0.7], ["rest", [0.5, 1, 1], 1.8]],
  build: [["ping", [2, 1], 3], ["hit", [1, 1], 4], ["stutter", [1, 2], 1.5], ["rest", [0.5], 0.8]],
  drop: [["ping", [1.5, 2, 1], 3], ["hit", [1, 2, 1], 4], ["stutter", [1, 0.5], 1.6], ["rest", [0.5, 1], 1.6], ["swell", [2], 0.4]],
};

function sketch(section: SceneSection, r: () => number): Cell[] {
  const cells: Cell[] = [], kinds = KINDS[section];
  let at = 0, side: 0 | 1 = r() < 0.5 ? 0 : 1, last: Gesture | "" = "";
  while (at < RIFF - 0.01) {
    let tot = 0;
    for (const k of kinds) if (k[0] !== last || k[0] === "hit" || k[0] === "swell") tot += k[2];
    let x = r() * tot, kind = kinds[0];
    for (const k of kinds) if (k[0] !== last || k[0] === "hit" || k[0] === "swell") { kind = k; if ((x -= k[2]) <= 0) break; }
    const len = Math.min(RIFF - at, kind[1][Math.floor(r() * kind[1].length)]);
    // questions go from side to side, the answer is for everybody
    const all = kind[0] === "stutter" || (kind[0] === "hit" ? len > 1.2 || r() < 0.35 : kind[0] === "swell" && r() < 0.3);
    cells.push({ at, len, kind: kind[0], who: all ? -1 : side });
    if (!all) side = side ? 0 : 1;
    last = kind[0];
    at += len;
  }
  return cells;
}

/** many sketches, and the one that says best what the song says. `dark` 0..1 = share of silence that fits the show */
export function compose(section: SceneSection, acc: Float32Array, dark: number, r: () => number): Riff {
  let top = 1e-6, best: Cell[] = [], bs = -Infinity;
  for (const v of acc) top = Math.max(top, v);
  const at = (b: number): number => { const s = Math.round(b * Q) % SLOTS; return acc[s] / top; };
  const mean = (c: Cell): number => { let s = 0; const n = Math.max(1, Math.round(c.len * Q)); for (let i = 0; i < n; i++) s += at(c.at + i / Q); return s / n; };
  const calm = section === "calm" || section === "break";
  for (let t = 0; t < 60; t++) {
    const cells = sketch(section, r), kinds = new Set<Gesture>();
    let v = 0, rest = 0, big = 0;
    for (const c of cells) {
      kinds.add(c.kind);
      const m = mean(c);
      // the one of the first bar is not wasted on a silence
      if (c.kind === "rest") { rest += c.len; v += c.len * (0.5 - m * 1.6) - (c.at === 0 ? 1.5 : 0); }
      else if (c.kind === "hit") { v += at(c.at) * 1.5 - 0.4; if (c.who < 0) big++; }
      else if (c.kind === "ping") v += c.len * (m - 0.15) * 1.4;
      else if (c.kind === "stutter") v += c.len * (m - 0.25) * 1.4;
      else v += c.len * (0.45 - m) * (calm ? 0.3 : 0.9);
    }
    v -= Math.abs(rest - (calm ? 1 : 0.8 + 2.6 * dark)) * 0.7;
    if (!calm) v += (big === 1 || big === 2 ? 1 : -0.8) + kinds.size * 0.25;
    if (v > bs) { bs = v; best = cells; }
  }
  return { cells: best, seed: Math.floor(r() * 2 ** 31), section };
}

const ease = (x: number): number => x * x * (3 - 2 * x);

/** the cell that sounds at `t` (beats inside the sentence) */
export function cellAt(riff: Riff, t: number): number {
  const c = riff.cells;
  let i = c.length - 1;
  while (i > 0 && c[i].at > t) i--;
  return i;
}

/** what a sentence says at one moment: how much light, for everybody or for the ones that the figure chooses in this step */
export interface Voice { level: number; all: boolean; step: number; kind: Gesture }

/** `div` = steps per beat of the fast gestures */
export function speak(riff: Riff, t: number, div: number): Voice {
  const at = cellAt(riff, t), c = riff.cells[at], x = t - c.at, q = Math.min(1, x / c.len), k = Math.floor(x * div + 1e-6);
  // everybody together only for the big hits; if not, that would say nothing
  const say = (level: number, all = c.who < 0 && c.kind === "hit", step = at): Voice => ({ level, all, step, kind: c.kind });
  switch (c.kind) {
    case "rest": return say(0);
    case "swell": return say(0.75 * (q < 0.68 ? ease(q / 0.68) ** 1.3 : ease(1 - (q - 0.68) / 0.32)));
    // full for an instant and then it falls, never to be cut before the next thing
    case "hit": return say((x < 0.3 ? 1 : Math.exp(-(x - 0.3) * (2.4 / Math.max(0.7, c.len * 0.6)))) * (q > 0.9 ? (1 - q) * 10 : 1));
    case "ping": return say(0.85, false, at + k);
    default: return say((k & 1) === 0 ? 1 : 0.35);
  }
}
