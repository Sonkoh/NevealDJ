/**
 * What PARs and washes play while others lead. They cannot move, so a PAR that is always on says nothing: its whole
 * language is when it is on, which ones are, and how each hit dies. Between one thing and the next there is silence.
 */
import { lit } from "./figure.ts";

const TAU = Math.PI * 2;
const mod = (x: number, n: number): number => ((x % n) + n) % n;
const hash = (n: number): number => { let t = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); t ^= t >>> 13; t = Math.imul(t, 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };

export const PLAYS = ["rest", "offbeat", "backbeat", "walk", "accent", "double", "reply", "swap", "wave"] as const;
export type Play = (typeof PLAYS)[number];

const MENU: Record<string, readonly Play[]> = {
  soft: ["swap", "wave", "wave", "rest"],
  groove: ["offbeat", "backbeat", "walk", "accent", "reply", "swap", "double"],
  build: ["accent", "walk", "double"],
  drop: ["offbeat", "backbeat", "double", "walk", "double"],
  // the show asks for darkness: only a word from time to time
  spare: ["reply", "accent", "rest", "reply"],
};

/** a way of playing for this phrase, never the same one twice in a row. `voice`: they carry the show, so they cannot rest */
export function choosePlay(seed: number, phrase: number, menu: keyof typeof MENU, voice: boolean): Play {
  const list = MENU[menu].filter((p) => !voice || (p !== "rest" && p !== "reply"));
  // the list is read from a random place with a step: neighbours in time are different
  return list[mod(Math.floor(hash(seed) * list.length) + phrase, list.length)];
}

/** level 0..1 of light `i` of `n`. `beat` counts from the first beat of the bar */
export function playLevel(play: Play, i: number, n: number, beat: number, seed: number): number {
  const q = mod(beat, 1), bar = mod(beat, 4), tail = (x: number, k: number): number => (x < 0 ? 0 : Math.exp(-x * k));
  switch (play) {
    case "rest": return 0;
    // between the kicks, odd and even take turns
    case "offbeat": return q < 0.5 ? 0 : lit("oddeven", i, n, Math.floor(beat), seed) ? tail(q - 0.5, 4) * Math.min(1, (1 - q) * 8) : 0;
    // two and four, everybody
    case "backbeat": { const x = mod(beat - 1, 2); return x < 0.9 ? tail(x, 3.2) * Math.min(1, (0.9 - x) * 5) : 0; }
    // one after another, each one leaves a trail; it comes back the other way
    case "walk": {
      const at = mod(beat / 4, 2) < 1 ? mod(beat / 4, 1) * n : (1 - mod(beat / 4, 1)) * n, back = mod(beat / 4, 2) >= 1;
      const d = back ? i + 1 - at : at - i;
      return d < 0 ? 0 : tail(d, 1.1) * (d > 3 ? Math.max(0, 4 - d) : 1);
    }
    // the one of the bar and a long fall; the fourth bar counts the four beats
    case "accent": return mod(beat, 16) >= 12 ? (lit("fill", i, n, Math.floor(bar), seed) ? tail(q, 2.5) : 0) : bar < 2 ? tail(bar, 1.8) * Math.min(1, 2 - bar) : 0;
    // two bars of quick steps, two bars of nothing
    case "double": return mod(beat, 16) >= 8 ? 0 : lit(hash(seed + 3) < 0.5 ? "bounce" : "blocks", i, n, Math.floor(beat * 2), seed) ? tail(mod(beat * 2, 1), 1.6) : 0;
    // silent, and a run at the end of the phrase
    case "reply": { const x = mod(beat, 16) - 14; return x < 0 ? 0 : Math.floor(x * 0.5 * n) === i || Math.floor(x * 0.5 * n) === i + 1 ? 1 : 0; }
    // the two halves breathe against each other, down to nothing
    case "swap": return Math.max(0, Math.cos(TAU * (beat / 16 + (lit("halves", i, n, 0) ? 0 : 0.5)))) ** 1.3;
    default: return Math.max(0, Math.cos(TAU * (beat / 16 - i / Math.max(2, n)))) ** 1.5;
  }
}
