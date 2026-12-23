/**
 * Who is on and who is off. The same lights, still and in one colour, can say many things only by choosing which of
 * them take part in each step. A figure is a rule (place in the row, step) -> on / off that comes back to its start.
 */
const mod = (x: number, n: number): number => ((x % n) + n) % n;
const hash = (n: number): number => { let t = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); t ^= t >>> 13; t = Math.imul(t, 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };

export const FIGURES = ["oddeven", "halves", "thirds", "blocks", "walk", "bounce", "fill", "empty", "open", "close", "gap", "meet", "edges", "scatter"] as const;
export type Figure = (typeof FIGURES)[number];

/** two lights: questions, answers and agreements (1 = left, 2 = right, 3 = both), eight steps each */
const DUETS = [[1, 2, 1, 2, 1, 2, 1, 3], [1, 1, 2, 2, 1, 1, 2, 3], [1, 3, 2, 3, 1, 3, 2, 3], [3, 1, 3, 2, 3, 1, 3, 2], [1, 2, 3, 3, 2, 1, 3, 3], [1, 1, 1, 2, 2, 2, 2, 1], [1, 2, 2, 1, 2, 1, 1, 2]];

/** is light `i` of `n` on in this step? */
export function lit(fig: Figure, i: number, n: number, step: number, seed = 0): boolean {
  if (n < 2) return true;
  if (n === 2) return ((DUETS[Math.floor(hash(seed + 11) * DUETS.length)][mod(step, 8)] >> i) & 1) === 1;
  const w = Math.max(1, Math.round(n / 4)), places = Math.ceil(n / w), at = Math.floor(i / w);
  const ring = Math.floor(Math.abs(i - (n - 1) / 2) + 0.01), rings = Math.floor((n - 1) / 2 + 0.01) + 1;
  switch (fig) {
    case "oddeven": return mod(i + step, 2) === 0;
    case "halves": return (i < n / 2) === (mod(step, 2) === 0);
    case "thirds": return mod(i - step, 3) === 0;
    case "blocks": return mod(Math.floor(i / 2) + step, 2) === 0;
    // a group goes along the row; and there and back
    case "walk": return at === mod(step, places);
    case "bounce": { const p = mod(step, Math.max(1, places * 2 - 2)); return at === (p < places ? p : places * 2 - 2 - p); }
    // one more each time, or one less
    case "fill": return at <= mod(step, places);
    case "empty": return at >= mod(step, places);
    // from the centre to the ends, and the other way round
    case "open": return ring === mod(step, rings);
    case "close": return ring === rings - 1 - mod(step, rings);
    // everybody but a hole that travels
    case "gap": return at !== mod(step, places);
    // two that start at the ends and cross
    case "meet": { const p = mod(step, places); return at === p || at === places - 1 - p; }
    case "edges": return (ring >= rings / 2) === (mod(step, 2) === 0);
    default: {
      // looks random, but it is the same draw every eight steps; somebody is always on
      const s = seed + mod(step, 8) * 7121;
      return hash(s + i * 389) > 0.62 || i === Math.floor(hash(s + 5) * n);
    }
  }
}

/** share of the lights that each one keeps on: the dark shows prefer the light ones */
const DENSE: Record<Figure, number> = { oddeven: 0.5, halves: 0.5, thirds: 0.33, blocks: 0.5, walk: 0.25, bounce: 0.25, fill: 0.62, empty: 0.62, open: 0.3, close: 0.3, gap: 0.75, meet: 0.5, edges: 0.5, scatter: 0.4 };

/** a figure for this seed. `n` = lights that can take different parts, `dark` = darkness of the show */
export function chooseFigure(seed: number, n: number, dark: number): Figure {
  if (n < 3) return "oddeven";
  let tot = 0;
  const w = (f: Figure): number => (n < 4 && (f === "blocks" || f === "gap" || f === "meet") ? 0 : Math.exp(-(((DENSE[f] - (0.62 - 0.45 * dark)) / 0.28) ** 2)));
  for (const f of FIGURES) tot += w(f);
  let x = hash(seed) * tot;
  for (const f of FIGURES) if ((x -= w(f)) <= 0) return f;
  return "oddeven";
}
