/**
 * The "ear": a small recurrent neural network (dense 40 -> GRU 56 -> heads, ~19k weights) that runs 5 times per
 * second on the analyzer's features and tells what is happening in the music. Trained offline by
 * scripts/autoshow/train.py on labelled synthetic tracks; inference is plain TypeScript.
 */
import { EAR_SHAPE, EAR_WEIGHTS } from "./earWeights.ts";

export type Section = "silence" | "calm" | "groove" | "build" | "drop" | "break";
export const SECTIONS: readonly Section[] = ["silence", "calm", "groove", "build", "drop", "break"];
/** order of `values` */
export const EAR_VALUES = ["tension", "drop", "energy", "robotic", "rhythmic", "melodic", "vocal", "aggressive"] as const;

function half(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
  return e === 0 ? s * f * 2 ** -24 : s * (1 + f / 1024) * 2 ** (e - 15);
}

let shared: Float32Array | null = null;
function weights(): Float32Array {
  if (!shared) {
    const bin = atob(EAR_WEIGHTS);
    shared = new Float32Array(bin.length / 2);
    for (let i = 0; i < shared.length; i++) shared[i] = half(bin.charCodeAt(i * 2) | (bin.charCodeAt(i * 2 + 1) << 8));
  }
  return shared;
}
const sig = (x: number): number => 1 / (1 + Math.exp(-x));

export class Ear {
  /** probability per section */
  readonly sections = new Float32Array(EAR_SHAPE.sections);
  /** see EAR_VALUES, all 0..1 */
  readonly values = new Float32Array(EAR_SHAPE.values);
  private w = weights();
  private h = new Float32Array(EAR_SHAPE.hidden);
  private g = new Float32Array(EAR_SHAPE.hidden * 3);
  private e = new Float32Array(EAR_SHAPE.dense);

  reset(): void {
    this.h.fill(0);
  }

  run(x: Float32Array): void {
    const { features: F, dense: D, hidden: H, sections: S, values: V } = EAR_SHAPE;
    const { w, h, g, e } = this;
    const mu = 0, sd = F, A = 2 * F, a = A + D * F, W = a + D, U = W + 3 * H * D, b = U + 3 * H * H, O = b + 3 * H, o = O + (S + V) * H;
    for (let i = 0; i < D; i++) {
      let s = w[a + i];
      for (let j = 0; j < F; j++) s += (w[A + i * F + j] * (x[j] - w[mu + j])) / w[sd + j];
      e[i] = Math.tanh(s);
    }
    // gates (z, r) then the candidate, which sees the state filtered by r
    for (let i = 0; i < 3 * H; i++) {
      let s = w[b + i];
      for (let j = 0; j < D; j++) s += w[W + i * D + j] * e[j];
      const u = U + i * H;
      if (i < 2 * H) {
        for (let j = 0; j < H; j++) s += w[u + j] * h[j];
        g[i] = sig(s);
      } else {
        for (let j = 0; j < H; j++) s += w[u + j] * h[j] * g[H + j];
        g[i] = Math.tanh(s);
      }
    }
    for (let i = 0; i < H; i++) h[i] += g[i] * (g[2 * H + i] - h[i]);
    let max = -Infinity;
    for (let i = 0; i < S + V; i++) {
      let s = w[o + i];
      for (let j = 0; j < H; j++) s += w[O + i * H + j] * h[j];
      if (i < S) {
        this.sections[i] = s;
        if (s > max) max = s;
      } else this.values[i - S] = sig(s);
    }
    let tot = 0;
    for (let i = 0; i < S; i++) tot += this.sections[i] = Math.exp(this.sections[i] - max);
    for (let i = 0; i < S; i++) this.sections[i] /= tot;
  }
}
