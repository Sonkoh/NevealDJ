/**
 * What PARs and washes play while others lead. They cannot move, so a PAR that is always on says nothing: its whole
 * language is when it is on, which ones are, and how each hit dies. Between one thing and the next there is silence.
 */
import { lit } from "./figure.ts";

const TAU = Math.PI * 2;
const mod = (x: number, n: number): number => ((x % n) + n) % n;
const hash = (n: number): number => { let t = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); t ^= t >>> 13; t = Math.imul(t, 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };

export const PLAYS = ["rest", "offbeat", "backbeat", "walk", "accent", "double", "reply", "swap", "wave", "bounce", "bloom", "stack", "snake", "pairs", "hocket", "heart", "crumbs"] as const;
export type Play = (typeof PLAYS)[number];

const MENU: Record<string, readonly Play[]> = {
  soft: ["swap", "wave", "wave", "rest"],
  groove: ["offbeat", "bounce", "backbeat", "hocket", "walk", "heart", "accent", "pairs", "reply", "bloom", "swap", "stack", "double", "snake"],
  build: ["stack", "walk", "pairs", "bounce", "double", "bloom"],
  drop: ["hocket", "bloom", "double", "pairs", "snake", "bounce", "crumbs", "heart", "stack"],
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
    // a ball that goes and comes back, one light per half beat
    case "bounce": {
      if (n < 2) return tail(q, 3);
      const turn = Math.max(1, 2 * n - 2), at = (s: number): number => { const m = mod(s, turn); return m < n ? m : turn - m; }, s = Math.floor(beat * 2), x = mod(beat * 2, 1);
      return at(s) === i ? 1 - 0.3 * x : n > 2 && at(s - 1) === i ? 0.45 * tail(x, 2.5) : 0;
    }
    // it opens from the centre to the edges on every beat; every other bar it closes
    case "bloom": { const c = n > 1 ? Math.abs((2 * i) / (n - 1) - 1) : 0, x = q - (mod(beat, 8) < 4 ? c : 1 - c) * 0.6; return x < 0 ? 0 : tail(x, 6); }
    // one more on each half beat, and all of them out together
    case "stack": { const k = Math.floor(bar * 2); return k >= 6 ? 0 : k >= Math.floor((i * 6) / n) ? 1 - 0.4 * mod(beat * 2, 1) : 0; }
    // blocks that slide, with the hole that separates them
    case "snake": { const g = Math.min(4, Math.max(2, n)), m = mod(i - Math.floor(beat * 2), g); return m === g - 1 ? 0 : 1 - 0.3 * mod(beat * 2, 1); }
    // the two ends, the next two... inwards, one pair per beat
    case "pairs": { const m = Math.max(2, Math.ceil(n / 2)), p = Math.min(i, n - 1 - i); return (n < 3 ? i : p) === mod(Math.floor(beat), m) ? tail(q, 1.8) : 0; }
    // each light owns its sixteenths: together they play a rhythm that nobody plays alone
    case "hocket": {
      const s = Math.floor(beat * 4), at = mod(s, 16), sound = at % 4 === 0 || hash(seed * 5 + at) < 0.5;
      return sound && Math.floor(hash(seed * 7 + (at >> 1)) * n * 0.9999) % Math.max(2, Math.min(n, 5)) === i % Math.max(2, Math.min(n, 5)) ? tail(mod(beat * 4, 1), 0.9) : at === 0 || at === 12 ? tail(mod(beat * 4, 1), 1.2) : 0;
    }
    // two blows and a silence
    case "heart": { const x = mod(beat, 2); return x < 0.5 ? tail(x, 5) : x < 1 ? 0.8 * tail(x - 0.5, 6) : 0; }
    // loose lights, others on each half beat; the same ones every two bars
    case "crumbs": { const s = mod(Math.floor(beat * 2), 16), g = Math.min(3, Math.max(2, n)); return mod(Math.floor(hash(seed + Math.floor(s / g) * 31) * g) + s, g) === mod(i * (g === 3 ? 2 : 1) + Math.floor(i / g), g) ? tail(mod(beat * 2, 1), 1.5) : 0; }
    // the two halves breathe against each other, down to nothing
    case "swap": return Math.max(0, Math.cos(TAU * (beat / 16 + (lit("halves", i, n, 0) ? 0 : 0.5)))) ** 1.3;
    default: return Math.max(0, Math.cos(TAU * (beat / 16 - i / Math.max(2, n)))) ** 1.5;
  }
}

/** which colour of the song light `i` wears: 0 its own, 1 the other one. The figures that slide or answer are told in two colours */
export function playTint(play: Play, i: number, n: number, beat: number): 0 | 1 {
  switch (play) {
    case "snake": { const g = Math.min(4, Math.max(2, n)); return mod(i - Math.floor(beat * 2), g) === 0 ? 1 : 0; }
    case "pairs": case "backbeat": return (Math.floor(beat) >> 1) & 1 ? 1 : 0;
    case "heart": return mod(beat, 2) >= 0.5 ? 1 : 0;
    case "hocket": return (i & 1) as 0 | 1;
    case "bounce": return mod(beat, 8) >= 4 ? 1 : 0;
    default: return 0;
  }
}
