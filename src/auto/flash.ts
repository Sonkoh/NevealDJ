/**
 * Strobes with every light that can do them, not only with the strobe lamps. A fast strobe is not the whole room blinking:
 * the flash jumps from some lights to others, so that it looks frantic while each lamp, and the room, stay under the limit.
 */
const hash = (n: number): number => { let t = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); t ^= t >>> 13; t = Math.imul(t, 0xc2b2ae35); return ((t ^ (t >>> 16)) >>> 0) / 4294967296; };

export const FLASHES = ["hit", "scatter", "run", "duel", "frame"] as const;
export type FlashKind = (typeof FLASHES)[number];

export interface Burst {
  kind: FlashKind;
  /** wished flashes per beat, counting every group */
  div: number;
  seed: number;
  wash: boolean; pixels: boolean; heads: boolean;
  white: boolean;
  /** what is left of the lights that do not take part */
  rest: number;
}

export interface Moment {
  section: string;
  /** beat of the show, and first beat of the section */
  beat: number; from: number;
  /** 0..1 height of the build-up, and level of the scene fader */
  up: number; heat: number;
  strobe: number;
  /** lights that can play, and which families there are */
  lights: number; wash: boolean; pixels: boolean; heads: boolean;
  seed: number;
}

/** the strobe of this instant, null = none. They close sentences, announce the drop and burn in it: never a constant noise */
export function burstOf(m: Moment): Burst | null {
  if (m.strobe <= 0.02) return null;
  const bar = Math.floor((m.beat - m.from) / 4 + 1e-6), x = m.beat - m.from - bar * 4;
  if (bar < 0) return null;
  const seed = (m.seed | 0) + bar * 53, h = hash(seed), k = hash(seed + 7);
  const make = (kind: FlashKind, div: number, rest: number, all = false): Burst => {
    // a handful of lights: all of them. A big rig: one family burns and the others leave it the stage
    const few = m.lights < 14 || all, one = m.wash && m.pixels ? (hash(seed + 3) < 0.6 ? "wash" : "pixels") : m.wash ? "wash" : "pixels";
    return { kind, div, seed, wash: m.wash && (few || one === "wash"), pixels: m.pixels && (few || one === "pixels"), heads: m.heads && ((few && m.lights < 14) || (!m.wash && !m.pixels)), white: k < 0.55, rest };
  };
  const turn: FlashKind = h < 0.36 ? "scatter" : h < 0.66 ? "run" : h < 0.84 ? "duel" : "frame";
  if (m.section === "drop") {
    // the blow, answered at the end of the sentences; the longest one, before the next turn of the drop
    if (bar === 0) return x < 1.5 ? { ...make("hit", 2, 1, true), white: true } : null;
    const last = bar % 8 === 7, long = last || m.strobe > 0.55 ? 2 : 1;
    if (bar % 4 === 3 && x >= 4 - long) return make(turn, 4, 0.3, last);
    if (bar % 8 === 5 && m.strobe > 0.35 && m.heat > 0.4) return make(turn === "duel" ? "scatter" : turn, 4, 0.45);
    return bar % 2 === 1 && x >= 3.5 && m.strobe > 0.25 ? make("scatter", 4, 0.6) : null;
  }
  if (m.section === "build") {
    // it starts as a hint at the end of the bar and ends up without a pause, faster and faster
    if (m.up < 0.55 - 0.3 * m.strobe) return null;
    if (m.up < 0.62 && x < (bar % 4 === 3 ? 2 : 3)) return null;
    return { ...make(m.up > 0.72 ? "scatter" : "run", m.up > 0.72 ? 4 : m.up > 0.5 ? 2 : 1, 0.5, m.up > 0.72), white: m.up > 0.8 };
  }
  // in a groove only a full stop: one beat every eight bars, half of one every four
  if (m.section === "groove" && m.heat > 0.35 && m.strobe > 0.15) {
    if (bar % 8 === 7 && x >= 3) return make(turn, 4, 0.4);
    if (bar % 4 === 3 && x >= 3.5 && m.strobe > 0.35) return make("duel", 4, 0.6);
  }
  return null;
}

/** in how many groups the lights take turns and how many turns a beat has, so that no light passes `limit` flashes per second */
export function turns(b: Burst, n: number, bps: number, limit: number): { groups: number; div: number } {
  const groups = b.kind === "hit" || n < 2 ? 1 : b.kind === "duel" ? 2 : Math.max(2, Math.min(n, 4, Math.max(3, Math.ceil((b.div * bps) / limit))));
  let div = b.div;
  while (div > 0.25 && (div * bps) / groups > limit) div /= 2;
  return { groups, div };
}

/** is light `i` of `n` (`u` = 0..1 from left to right) flashing at this beat? */
export function flashing(b: Burst, i: number, n: number, u: number, beat: number, bps: number, limit: number): boolean {
  const { groups, div } = turns(b, n, bps, limit), at = beat * div, step = Math.floor(at + 1e-6);
  // one group alone needs black between flashes; when they take turns, the light of one covers the black of the others
  if (groups === 1) return (at - step) / (div * bps) < 0.06;
  let g: number;
  if (b.kind === "duel") g = u < 0.5 ? 0 : 1;
  else if (b.kind === "frame") g = Math.min(groups - 1, Math.floor((1 - Math.abs(u * 2 - 1)) * groups));
  else if (b.kind === "run") g = i % groups;
  // shuffled in blocks, so that every group always has the same number of lights
  else {
    const from = i - (i % 16), to = Math.min(n, from + 16), me = hash(b.seed + i * 389);
    let r = 0;
    for (let j = from; j < to; j++) { const o = hash(b.seed + j * 389); if (o < me || (o === me && j < i)) r++; }
    g = (r + from) % groups;
  }
  return ((step % groups) + groups) % groups === g;
}

/** a big rig does not play whole all the time: every two beats another part of it. 1 = its turn */
export function zoneOf(seed: number, mirror: boolean, u: number, depth: number, beat: number): number {
  const way = Math.floor(hash(seed) * 3), turn = Math.floor(beat / 2) & 1;
  const part = way === 0 && !mirror ? u < 0.5 : way === 1 && depth !== 0 ? depth > 0 : Math.abs(u * 2 - 1) < 0.5;
  return part === (turn === 1) ? 1 : 0;
}
