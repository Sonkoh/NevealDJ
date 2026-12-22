/**
 * Two more small networks used by the show director:
 *  - PatternNet: a compositional pattern-producing network. Its random weights (one seed = one "species") map the
 *    position of every single light in the room + the state of the music to brightness, colour and aim. It is what
 *    draws the shapes nobody could program or run by hand. Weights can morph towards another seed over time.
 *  - TasteNet: learns online, from the operator's likes / dislikes / skips, which scenes work in which situation.
 */
import { COLOR_MODES, DIMS, FORMS, SCENE_SECTIONS, type Scene } from "./types.ts";

export function half(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  return e === 0 ? s * f * 2 ** -24 : s * (1 + f / 1024) * 2 ** (e - 15);
}

/** numbers packed as float16 in base64 */
export function floats(b64: string): Float32Array {
  const bin = atob(b64), out = new Float32Array(bin.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = half(bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8));
  return out;
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PN_IN = 9;
const H1 = 12, H2 = 10;
/** 0 brightness, 1 hue position, 2 aim x, 3 aim y */
export const PN_OUT = 4;
const PN_SIZE = (PN_IN + 1) * H1 + (H1 + 1) * H2 + (H2 + 1) * PN_OUT;

export class PatternNet {
  readonly out = new Float32Array(PN_OUT);
  readonly in = new Float32Array(PN_IN);
  private w = new Float32Array(PN_SIZE);
  private to = new Float32Array(PN_SIZE);
  private a = new Float32Array(H1);
  private b = new Float32Array(H2);

  private fill(w: Float32Array, seed: number): void {
    const r = mulberry(seed);
    const g = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2831853 * r());
    for (let i = 0; i < PN_SIZE; i++) w[i] = g() * (i < (PN_IN + 1) * H1 ? 1.25 : 0.75);
  }
  /** new species at once */
  seed(seed: number): void {
    this.fill(this.w, seed);
    this.to.set(this.w);
  }
  /** drift towards another species; k = fraction per call */
  target(seed: number): void {
    this.fill(this.to, seed);
  }
  morph(k: number): void {
    for (let i = 0; i < PN_SIZE; i++) this.w[i] += (this.to[i] - this.w[i]) * k;
  }

  run(): void {
    const { w, a, b, out } = this;
    const x = this.in;
    let o = 0;
    for (let i = 0; i < H1; i++) {
      let s = w[o++];
      for (let j = 0; j < PN_IN; j++) s += w[o++] * x[j];
      // mixed activations give waves, rings and edges instead of only soft blobs
      a[i] = i < 6 ? Math.sin(s * 2.2) : i < 9 ? Math.exp(-s * s) * 2 - 1 : Math.tanh(s * 1.5);
    }
    for (let i = 0; i < H2; i++) {
      let s = w[o++];
      for (let j = 0; j < H1; j++) s += w[o++] * a[j];
      b[i] = i < 5 ? Math.sin(s * 1.6) : Math.tanh(s);
    }
    for (let i = 0; i < PN_OUT; i++) {
      let s = w[o++];
      for (let j = 0; j < H2; j++) s += w[o++] * b[j];
      out[i] = Math.tanh(s * 0.8);
    }
  }
}

const T_IN = SCENE_SECTIONS.length + DIMS.length * 2 + FORMS.length + COLOR_MODES.length + 7;
const T_H = 10;
export const TASTE_SIZE = (T_IN + 1) * T_H + T_H + 1;

export class TasteNet {
  readonly w = new Float32Array(TASTE_SIZE);
  /** how many opinions it has learned from (this session) */
  samples = 0;
  private x = new Float32Array(T_IN);
  private h = new Float32Array(T_H);

  constructor(saved?: ArrayLike<number>) {
    const r = mulberry(99);
    for (let i = 0; i < (T_IN + 1) * T_H; i++) this.w[i] = (r() - 0.5) * 0.6;
    if (saved && saved.length === TASTE_SIZE) this.w.set(saved);
  }

  private encode(s: Scene, energy: number): void {
    const x = this.x;
    x.fill(0);
    let o = 0;
    x[o + SCENE_SECTIONS.indexOf(s.section)] = 1; o += SCENE_SECTIONS.length;
    x[o + DIMS.indexOf(s.dim)] = 1; o += DIMS.length;
    x[o + DIMS.indexOf(s.dim2)] = 0.6; o += DIMS.length;
    x[o + FORMS.indexOf(s.form)] = 1; o += FORMS.length;
    x[o + COLOR_MODES.indexOf(s.color)] = 1; o += COLOR_MODES.length;
    x[o++] = Math.log2(s.rate) / 3; x[o++] = s.duty; x[o++] = Math.log2(s.cycle) / 5; x[o++] = s.spread;
    x[o++] = s.lead; x[o++] = s.mirror ? 1 : 0; x[o] = energy;
  }

  /** -1 (disliked) .. 1 (liked) */
  score(s: Scene, energy: number): number {
    this.encode(s, energy);
    const { w, x, h } = this;
    let o = 0, y = w[TASTE_SIZE - 1];
    for (let i = 0; i < T_H; i++) {
      let v = w[o++];
      for (let j = 0; j < T_IN; j++) v += w[o++] * x[j];
      h[i] = Math.tanh(v);
      y += h[i] * w[(T_IN + 1) * T_H + i];
    }
    return Math.tanh(y);
  }

  /** gradient steps towards the opinion */
  learn(s: Scene, energy: number, target: number, steps = 6, lr = 0.12): void {
    this.samples++;
    const { w, x, h } = this;
    const V = (T_IN + 1) * T_H;
    for (let n = 0; n < steps; n++) {
      const y = this.score(s, energy);
      const d = (y - target) * (1 - y * y + 0.05) * lr;
      for (let i = 0; i < T_H; i++) {
        const dh = d * w[V + i] * (1 - h[i] * h[i]);
        w[V + i] -= d * h[i];
        const o = i * (T_IN + 1);
        w[o] -= dh;
        for (let j = 0; j < T_IN; j++) if (x[j] !== 0) w[o + 1 + j] -= dh * x[j];
      }
      w[TASTE_SIZE - 1] -= d;
    }
  }
}
