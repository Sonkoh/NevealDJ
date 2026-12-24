/**
 * What is going to happen: like somebody who hears the song for the first time, it follows how the music is built and
 * shares its certainty among the next 16 bar lines: where will the drop fall, and where will the bass leave. One small
 * network gives a score to each line (from how the tension moves and from the length that the part would have if it
 * ended there: 4, 8, 16 bars...) and another one to "later". Learned from real songs whose end is known, by
 * scripts/autoshow/listen-*. A third network tells club music from songs: a ballad has no drops.
 */
import type { Analyzer } from "./analyzer.ts";
import type { Ear } from "./ear.ts";
import { floats } from "./nets.ts";
import { FORE_NET, FORE_SHAPE, STYLE_B, STYLE_M, STYLE_S, STYLE_W } from "./foresightWeights.ts";

export const RAW = 63;
/** bar lines ahead that are considered */
export const LINES = 16;
/** how much of the last belief stays each time */
const KEEP = 0.8;
const HZ = 5, HIST = 256;
export const CONTEXT = 39, PLACE = 25, STYLE = 12;
const clip = (x: number): number => (x < -3 ? -3 : x > 3 ? 3 : x);
const log = (x: number): number => Math.log(1 + Math.max(0, x)) / 3;

/** everything the network needs from the analysis, in one row */
export function pack(a: Analyzer, ear: Ear, fired: boolean, r: Float32Array): void {
  r[0] = a.time; r[1] = a.beatPos; r[2] = a.barOffset; r[3] = a.bpm; r[4] = a.confidence; r[5] = a.drops.full ? 1 : 0; r[6] = a.drops.held; r[7] = a.drops.beating ? 1 : 0;
  r[8] = a.roll.climb; r[9] = a.roll.rate; r[10] = a.roll.steps; r[11] = Math.min(99, a.roll.since); r[12] = fired ? 1 : 0; r[13] = a.bar.certainty;
  r.set(a.raw, 14); r.set(a.features, 19); r.set(ear.sections, 49); r.set(ear.values, 55);
}

/** row columns followed in time: bass, middle, highs, air (dB); loudness, brightness, noise, hits */
const FOLLOW = [14, 16, 17, 18, 19, 30, 31, 32];

export class Foresight {
  /** certainty of a drop, and of the bass leaving, at each of the next bar lines; the last place is "later" */
  readonly drop = new Float32Array(LINES + 1);
  readonly leave = new Float32Array(LINES + 1);
  /** 0..1 this is club music, with build-ups and drops */
  club = 0.5;
  /** beat (of the counter of the analyzer) of the first line ahead */
  first = 0;
  readonly context = new Float32Array(CONTEXT);
  readonly place = new Float32Array((LINES + 1) * PLACE);
  readonly style = new Float32Array(STYLE);
  /** the line where the drop is most likely, in beats of the counter (-1 = none in sight), and how sure it is, 0..1 */
  dropAt = -1;
  dropP = 0;
  /** certainty that a drop falls within the next 4 and 8 bars */
  soon = 0;
  near = 0;
  /** the training script needs no answers */
  mute = false;

  private n = 0;
  private readonly belief = new Float32Array(LINES + 1);
  private readonly next = new Float32Array(LINES + 1);
  private was = 0;
  private rest = 0;
  private heard = 0;
  private readonly h = Array.from({ length: FOLLOW.length }, () => new Float32Array(HIST));
  private readonly ref = new Float32Array(4).fill(-70);
  private state = 0;
  private since = 0;
  private cand = 0;
  /** where in the phrase of 8 bars the changes of this song fall */
  private readonly table = new Float32Array(8);
  private readonly sum = new Float32Array(8);
  private readonly prev = new Float32Array(8);
  private bar = -1e9;
  private count = 0;
  private usual = 1;
  private lastLen = 0;
  private lastAway = 0;
  private drops = 0;
  private lastDrop = -1e6;
  private readonly mean = new Float32Array(STYLE);
  private readonly net = floats(FORE_NET);
  private readonly hid = new Float32Array(FORE_SHAPE.hidden);

  private avg(k: number, from: number, to: number): number {
    let s = 0, c = 0;
    for (let i = from; i < to; i++) { const q = Math.max(1, this.n - i); s += this.h[k][q % HIST]; c++; }
    return s / c;
  }

  private vote(at: number, off: number, w: number): void {
    if (w <= 0) return;
    for (let k = 0; k < 8; k++) this.table[k] *= 1 - 0.08 * w;
    this.table[((Math.round((at - off) / 4) % 8) + 8) % 8] += w;
  }

  /** five times per second */
  hear(r: Float32Array): void {
    const n = ++this.n, beat = r[1], off = r[2], { h, ref, context: c } = this;
    for (let k = 0; k < FOLLOW.length; k++) h[k][n % HIST] = k === 7 ? r[32] + r[33] + r[34] : r[FOLLOW[k]];
    for (let k = 0; k < 4; k++) { const v = this.avg(k, 0, 3); ref[k] = Math.max(v, ref[k] - 0.004); }
    // the part that is running: with bass or without it. It began when the change was heard, not when it was believed
    if (r[5] !== this.state) {
      if (++this.cand > 7) {
        const at = beat - (r[6] * r[3]) / 60, len = Math.min(400, at - this.since);
        if (this.state) this.lastLen = len; else this.lastAway = len;
        if (r[5] && len > 12) { this.drops++; }
        // parts begin on a bar line; the last note of the bass goes on a little after it, and a fill comes a little before
        const x = (at - off) / 4;
        this.state = r[5]; this.since = (r[5] ? Math.round(x) : Math.floor(x + 0.15)) * 4 + off; this.cand = 0;
        if (r[5] && len > 12) this.lastDrop = this.since;
        this.vote(this.since, off, 2);
      }
    } else this.cand = 0;

    // every bar: how different is it from the one before? Songs change every 4, 8 or 16 bars
    const bn = Math.floor((beat - off) / 4);
    if (bn !== this.bar) {
      if (this.count > 3) {
        let d = 0;
        for (let k = 0; k < 8; k++) { const v = this.sum[k] / this.count; d += Math.abs(v - this.prev[k]) / (k < 5 ? 5 : 0.3); this.prev[k] = v; }
        this.usual += (Math.min(d, 3 * this.usual + 1) - this.usual) * 0.15;
        this.vote((bn - 1) * 4 + off, off, Math.max(0, Math.min(1.5, d / (this.usual + 0.3) - 1.2)));
      }
      this.bar = bn; this.count = 0; this.sum.fill(0);
    }
    this.count++;
    for (let k = 0; k < 8; k++) this.sum[k] += r[k < 5 ? 14 + k : 27 + k];

    let o = 0;
    for (let k = 0; k < 8; k++) {
      const dB = k < 4, now = this.avg(k, 0, 5), s = dB ? 6 : 0.25;
      c[o++] = dB ? clip((now - ref[k]) / 10) : now;
      c[o++] = clip((this.avg(k, 0, 10) - this.avg(k, 20, 40)) / s);
      c[o++] = clip((this.avg(k, 0, 20) - this.avg(k, 60, 100)) / s);
    }
    c[o++] = r[8]; c[o++] = r[9] / 8; c[o++] = r[10] / 3; c[o++] = Math.min(1, r[11] / 32);
    c[o++] = r[7]; c[o++] = r[4]; c[o++] = r[13];
    c[o++] = this.state; c[o++] = log(beat - this.since); c[o++] = log(this.lastLen); c[o++] = log(this.lastAway); c[o++] = Math.min(4, this.drops) / 4;
    c[o++] = r[5]; c[o++] = Math.min(4, r[6]) / 4;
    let low = 0; for (let i = 0; i < 4; i++) low = Math.min(low, h[4][Math.max(1, n - i) % HIST] - this.avg(4, 5, 20));
    c[o++] = low;

    // ---- the lines ahead
    const p = this.place.fill(0), bar = Math.ceil((beat - off + 0.4) / 4) * 4 + off;
    this.first = bar;
    let tot = 0.5; for (const v of this.table) tot += v;
    for (let j = 0; j < LINES; j++) {
      const at = bar + j * 4, q = j * PLACE, L = Math.max(1, Math.round((at - this.since) / 4)), D = Math.round((at - this.lastDrop) / 4), known = this.lastDrop > -1e5;
      let i = q;
      p[i++] = L % 2 === 0 ? 1 : 0; p[i++] = L % 4 === 0 ? 1 : 0; p[i++] = L % 8 === 0 ? 1 : 0; p[i++] = L % 16 === 0 ? 1 : 0;
      p[i++] = L === 4 ? 1 : 0; p[i++] = L === 8 ? 1 : 0; p[i++] = L === 16 ? 1 : 0; p[i++] = L === 24 ? 1 : 0; p[i++] = L === 32 ? 1 : 0;
      p[i++] = log(L);
      p[i++] = known && D % 4 === 0 ? 1 : 0; p[i++] = known && D % 8 === 0 ? 1 : 0; p[i++] = known && D % 16 === 0 ? 1 : 0;
      p[i++] = known && D % 32 === 0 ? 1 : 0;
      p[i++] = j === 0 ? 1 : 0; p[i++] = j === 1 ? 1 : 0; p[i++] = j === 2 || j === 3 ? 1 : 0; p[i++] = j > 3 && j < 8 ? 1 : 0;
      p[i++] = log(j); p[i++] = Math.min(4, at - beat) / 4; p[i++] = Math.abs((at - this.since) / 4 - L);
      const g = ((Math.round((at - off) / 4) % 8) + 8) % 8, t = this.table;
      p[i++] = t[g] / tot; p[i++] = (t[g] + t[g ^ 4]) / tot;
    }
    p[LINES * PLACE + PLACE - 1] = 1;

    // ---- the kind of music, over the last half minute. Nothing about the quality of the recording (highs, air, noise)
    const s = this.style, sil = r[48];
    const now = [r[4], r[36], r[37], r[38], r[39], r[41], r[13], Math.min(1, r[32] * 1.5), r[7], r[5], r[42], r[22 - 1]];
    if (sil > 0) for (let k = 0; k < STYLE; k++) this.mean[k] += (now[k] - this.mean[k]) * Math.max(1 / 150, 1 / n);
    s.set(this.mean);
    if (this.mute) return;
    let z = STYLE_B;
    for (let k = 0; k < STYLE; k++) z += (STYLE_W[k] * (s[k] - STYLE_M[k])) / STYLE_S[k];
    // the first seconds say little; and nobody forgets what is playing because the drums rest: it is believed soon and
    // forgotten slowly. After a silence anything may come
    const p1 = 1 / (1 + Math.exp(-z * Math.min(1, n / (12 * HZ))));
    this.rest = sil > 0 ? 0 : this.rest + 1;
    if (this.rest === 2 * HZ) { this.heard = 0; this.club += (0.5 - this.club) * 0.6; }
    if (sil > 0) { this.heard++; this.club += (p1 - this.club) * (p1 > this.club || this.heard < 30 * HZ ? 0.05 : 0.005); }
    this.guess();
    this.believe(beat);
  }

  /** what it believed a moment ago still counts; and a song that is not club music has no drops */
  private believe(beat: number): void {
    const b = this.belief, z = this.drop, k = Math.round((this.first - this.was) / 4);
    let top = -1e9, sum = 0;
    for (let j = 0; j <= LINES; j++) {
      const now = Math.log(z[j] + 1e-4), old = j === LINES ? b[LINES] : j + k >= 0 && j + k < LINES ? b[j + k] : now;
      this.next[j] = this.n < 3 ? now : KEEP * old + (1 - KEEP) * now;
      top = Math.max(top, this.next[j]);
    }
    b.set(this.next);
    this.was = this.first;
    for (let j = 0; j <= LINES; j++) sum += z[j] = Math.exp(b[j] - top);
    let best = 0, soon = 0, near = 0;
    const club = Math.max(0, Math.min(1, (this.club - 0.15) * 4));
    for (let j = 0; j <= LINES; j++) {
      z[j] /= sum;
      if (j === LINES) break;
      if (z[j] > z[best]) best = j;
      if (j < 4) soon += z[j];
      if (j < 8) near += z[j];
    }
    // neighbours are not the same place, but the double of a phrase is the usual doubt: the first of both is the one to wait for
    this.dropP = z[best] * club;
    this.dropAt = 1 - z[LINES] > 0.35 && club > 0 ? this.first + best * 4 : -1;
    if (this.dropAt >= 0 && this.dropAt - beat < 0) this.dropAt = -1;
    this.soon = soon * club; this.near = near * club;
  }

  /** the network: (context + place) -> hidden -> score of the drop, score of the bass leaving */
  private guess(): void {
    const { net: w, hid, context: c, place: p } = this, H = FORE_SHAPE.hidden, I = CONTEXT + PLACE, A = 2 * I, a = A + H * I, O = a + H, o = O + 2 * H;
    const base = new Float32Array(H);
    for (let i = 0; i < H; i++) { let s = w[a + i]; for (let k = 0; k < CONTEXT; k++) s += (w[A + i * I + k] * (c[k] - w[k])) / w[I + k]; base[i] = s; }
    let topD = -1e9, topL = -1e9;
    for (let j = 0; j <= LINES; j++) {
      for (let i = 0; i < H; i++) { let s = base[i]; for (let k = 0; k < PLACE; k++) { const q = CONTEXT + k; s += (w[A + i * I + q] * (p[j * PLACE + k] - w[q])) / w[I + q]; } hid[i] = Math.tanh(s); }
      let d = w[o], l = w[o + 1];
      for (let i = 0; i < H; i++) { d += w[O + i] * hid[i]; l += w[O + H + i] * hid[i]; }
      this.drop[j] = d; this.leave[j] = l; topD = Math.max(topD, d); topL = Math.max(topL, l);
    }
    let sd = 0, sl = 0;
    for (let j = 0; j <= LINES; j++) { sd += this.drop[j] = Math.exp(this.drop[j] - topD); sl += this.leave[j] = Math.exp(this.leave[j] - topL); }
    for (let j = 0; j <= LINES; j++) { this.drop[j] /= sd; this.leave[j] /= sl; }
  }
}
