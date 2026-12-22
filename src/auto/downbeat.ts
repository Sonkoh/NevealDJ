/**
 * Finds the "1". The beat tracker only knows the grid of half beats; this decides which of the 8 half beats of the
 * bar each one is. Every half beat gives clues (kick, snare, hats, changes of harmony, of bass note and of the whole
 * sound), kept by position in three memories, from a few bars to several minutes; a small network (barWeights.ts, see
 * scripts/autoshow/train_bar.py) turns them into the probability of each position. Music almost never changes in the
 * middle of a bar, so the places where drums or bass come and go weigh the most and are remembered the longest.
 */
import { BANDS } from "./analyzer.ts";
import { BAR_HIDDEN, BAR_NET } from "./barWeights.ts";
import { floats } from "./nets.ts";

export const TONES = 24;
export const CLUES = 18;
const MEMS = 3;
export const BAR_INPUTS = CLUES * 8 * MEMS;
const DIM = 12 + TONES;
const KEEP = 32;
/** clues are read this many half beats late: they compare before and after */
const LAG = 8;
const DECAY = [0.993, 0.965, 0.9985];
const GAIN = [8 * 0.007, 8 * 0.035, 8 * 0.006];
const mod = (x: number, n: number): number => ((x % n) + n) % n;
const clip = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);

/** weights of the inputs (per hidden unit), biases, output */
const NET = BAR_NET ? floats(BAR_NET) : null;

export class Downbeat {
  /** half beat (mod 8) where the bar starts */
  offset = 0;
  /** probability of the chosen position */
  certainty = 0;
  /** half beats during which the choice of the operator (or of the memory) cannot be moved */
  held = 0;
  readonly probs = new Float32Array(8).fill(1 / 8);
  readonly acc = new Float32Array(BAR_INPUTS);
  readonly clue = new Float32Array(CLUES);
  /** mean sound of the half beat that just ended (for the song memory) */
  readonly lastTone = new Float32Array(DIM);
  readonly lastBand = new Float32Array(BANDS);
  private mean = new Float32Array(DIM + BANDS);
  private n = 0;
  private tone = new Float32Array(DIM * KEEP);
  private band = new Float32Array(BANDS * KEEP);
  private on = new Float32Array(4 * KEEP);
  private onAvg = new Float32Array(4).fill(0.1);
  private novAvg = new Float32Array(5).fill(0.05);
  private count = 0;
  private votes = 0;
  private stay = 0;
  private cand = -1;

  /** every 10 ms; `pos` = running position in half beats */
  frame(chroma: Float32Array, bass: Float32Array, bands: Float32Array, low: number, mid: number, high: number, pos: number): void {
    const a = this.mean;
    for (let i = 0; i < 12; i++) a[i] += chroma[i];
    for (let i = 0; i < TONES; i++) a[12 + i] += bass[i];
    for (let i = 0; i < BANDS; i++) a[DIM + i] += bands[i];
    this.n++;
    const near = Math.round(pos);
    if (Math.abs(pos - near) < 0.3) {
      const o = mod(near, KEEP) * 4, w = this.on, both = Math.min(low, mid * 1.5);
      if (low > w[o]) w[o] = low;
      if (mid > w[o + 1]) w[o + 1] = mid;
      if (high > w[o + 2]) w[o + 2] = high;
      if (both > w[o + 3]) w[o + 3] = both;
    }
  }

  /** distance between the `span` half beats from b and the ones before b. kind 0 harmony, 1 bass, 2 everything */
  private change(b: number, span: number, kind: number): number {
    const all = kind === 2, src = all ? this.band : this.tone, D = all ? BANDS : DIM, i0 = kind === 1 ? 12 : 0, i1 = kind === 0 ? 12 : D;
    let ab = 0, aa = 1e-9, bb = 1e-9, l1 = 0;
    for (let i = i0; i < i1; i++) {
      let x = 0, y = 0;
      for (let k = 0; k < span; k++) { x += src[mod(b + k, KEEP) * D + i]; y += src[mod(b - 1 - k, KEEP) * D + i]; }
      ab += x * y; aa += x * x; bb += y * y; l1 += Math.abs(x - y);
    }
    return all ? l1 / BANDS / span : 1 - ab / Math.sqrt(aa * bb);
  }

  /** the count moved half a beat: every position is now one more */
  shift(): void {
    this.offset = (this.offset + 1) & 7;
    const move = (a: Float32Array, size: number, from: number, len: number): void => {
      const part = a.slice(from, from + size * len);
      for (let j = 0; j < len; j++) a.set(part.subarray(j * size, (j + 1) * size), from + ((j + 1) % len) * size);
    };
    for (let m = 0; m < MEMS; m++) move(this.acc, CLUES, m * CLUES * 8, 8);
    move(this.tone, DIM, 0, KEEP);
    move(this.band, BANDS, 0, KEEP);
    move(this.on, 4, 0, KEEP);
  }

  /** change of loudness of some bands over a bar: after minus before */
  private level(b: number, i0: number, i1: number): number {
    let s = 0;
    for (let i = i0; i < i1; i++) for (let k = 0; k < 8; k++) s += this.band[mod(b + k, KEEP) * BANDS + i] - this.band[mod(b - 1 - k, KEEP) * BANDS + i];
    return s / 8 / (i1 - i0);
  }

  private novelty(i: number, v: number): number {
    const r = v / (this.novAvg[i] + 0.004);
    this.novAvg[i] += (v - this.novAvg[i]) * 0.02;
    return clip(r - 1, -1, 5);
  }

  /** the half beat `slot` just ended. Returns true when the bar moved */
  close(slot: number, silent: boolean): boolean {
    const s = mod(slot, KEEP), a = this.mean, f = Math.max(1, this.n);
    let c = 1e-9, b = 1e-9;
    for (let i = 0; i < 12; i++) c += a[i] * a[i];
    for (let i = 12; i < DIM; i++) b += a[i] * a[i];
    for (let i = 0; i < DIM; i++) this.tone[s * DIM + i] = a[i] / Math.sqrt(i < 12 ? c : b);
    for (let i = 0; i < BANDS; i++) this.band[s * BANDS + i] = a[DIM + i] / f;
    this.lastTone.set(this.tone.subarray(s * DIM, (s + 1) * DIM));
    this.lastBand.set(this.band.subarray(s * BANDS, (s + 1) * BANDS));
    a.fill(0);
    this.n = 0;
    const next = mod(slot + 2, KEEP) * 4;
    for (let i = 0; i < 4; i++) this.on[next + i] = 0;
    this.count++;
    const acc = this.acc;
    for (let m = 0; m < MEMS; m++) for (let i = 0; i < CLUES * 8; i++) acc[m * CLUES * 8 + i] *= DECAY[m];
    if (silent || this.count < KEEP) return false;
    const at = slot - LAG + 1, o = mod(at, KEEP) * 4, q = this.clue;
    for (let i = 0; i < 4; i++) {
      q[i] = clip(this.on[o + i] / (this.onAvg[i] + 0.02) - 1, -1, 3);
      this.onAvg[i] += (this.on[o + i] - this.onAvg[i]) * 0.03;
    }
    q[4] = this.novelty(0, this.change(at, 2, 0));
    q[5] = this.novelty(1, this.change(at, 2, 1));
    q[6] = this.novelty(2, this.change(at, 2, 2));
    q[7] = this.novelty(3, this.change(at, 8, 0) + this.change(at, 8, 1));
    q[8] = this.novelty(4, this.change(at, 8, 2));
    for (let i = 0; i < 4; i++) q[9 + i] = Math.max(0, q[5 + i]) ** 2 * 0.3;
    // in and out of drums and bass, in absolute terms: nothing happens most of the time
    const lo = this.level(at, 0, 5), hi = this.level(at, 14, BANDS), md = this.level(at, 5, 14);
    q[13] = clip(Math.abs(lo) * 6 - 0.4, 0, 3) ** 2 * 0.4;
    q[14] = clip(Math.abs(hi) * 6 - 0.4, 0, 3) ** 2 * 0.4;
    q[15] = clip(Math.abs(md) * 6 - 0.4, 0, 3) ** 2 * 0.4;
    // kicks: the first one after a rest, or the first one missing
    let before = 0, after = 0;
    for (let k = 0; k < 8; k++) { if (this.on[mod(at - 1 - k, KEEP) * 4] > this.onAvg[0] * 0.8) before++; if (this.on[mod(at + k, KEEP) * 4] > this.onAvg[0] * 0.8) after++; }
    q[16] = q[0] > 0 && before === 0 && after > 1 ? 3 : 0;
    q[17] = Math.max(0, lo) * 4 + (after === 0 && before > 2 ? 2 : 0);
    const p = mod(at, 8);
    for (let m = 0; m < MEMS; m++) for (let i = 0; i < CLUES; i++) acc[(m * 8 + p) * CLUES + i] += q[i] * GAIN[m];
    return this.choose();
  }

  private choose(): boolean {
    const { acc, probs } = this, H = BAR_HIDDEN;
    if (!NET) return false;
    let sum = 0, best = 0, top = -1e9;
    for (let h = 0; h < 8; h++) {
      let z = 0;
      for (let u = 0, w = 0; u < H; u++) {
        let x = NET[BAR_INPUTS * H + u];
        for (let m = 0; m < MEMS; m++) for (let j = 0; j < 8; j++) {
          const o = (m * 8 + ((h + j) & 7)) * CLUES;
          for (let i = 0; i < CLUES; i++) x += acc[o + i] * NET[w++];
        }
        z += Math.tanh(x) * NET[BAR_INPUTS * H + H + u];
      }
      probs[h] = z;
      if (z > top) { top = z; best = h; }
    }
    for (let h = 0; h < 8; h++) sum += probs[h] = Math.exp(probs[h] - top);
    for (let h = 0; h < 8; h++) probs[h] /= sum;
    this.certainty = probs[this.offset];
    if (this.held > 0) { this.held--; return false; }
    // the first answer comes soon; later it takes more to move the bar
    const first = this.count < KEEP + 16;
        // the longer a place has held, the more proof it takes to leave it
    this.stay = this.certainty > 0.45 ? Math.min(128, this.stay + 1) : Math.max(0, this.stay - 1);
    const firm = this.stay / 128;
    if (best === this.offset || probs[best] < (first ? 0.3 : 0.5 + 0.3 * firm) || probs[best] < probs[this.offset] * 2.5) { this.votes = 0; return false; }
    if (best !== this.cand) { this.cand = best; this.votes = 0; }
    if (++this.votes < (first ? 2 : 6 + 10 * firm)) return false;
    this.votes = 0;
    this.stay = 0;
    this.offset = best;
    return true;
  }

  /** the bar starts at this half beat for sure; the memories turn so that they agree from now on */
  mark(slot: number, hold = 0): void {
    const to = mod(slot, 8), turn = mod(to - this.offset, 8);
    if (turn) {
      const old = this.acc.slice();
      for (let m = 0; m < MEMS; m++) for (let j = 0; j < 8; j++) for (let i = 0; i < CLUES; i++) this.acc[(m * 8 + ((j + turn) & 7)) * CLUES + i] = old[(m * 8 + j) * CLUES + i];
    }
    this.offset = to;
    this.held = Math.max(this.held, hold);
    this.votes = 0;
  }
}
