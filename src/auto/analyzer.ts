/**
 * Real-time music analysis (causal, allocation free per frame). Feed mono PCM with `push`; every 10 ms it
 * updates loudness, 24 log bands, onsets (spectral flux against a frequency max-filtered past frame), tempo
 * (autocorrelation comb), beat phase (pulse-train correlation driving a PLL) and the bar position. Every 200 ms
 * it fills `features`, the gain-independent vector read by the neural network (see ear.ts).
 *
 * Rhythm descriptors follow the MIR literature: pulse clarity = salience of the periodicity in the onset
 * autocorrelation, event density per band, syncopation = onset energy on weak sixteenths, repetition =
 * similarity between bar-long sixteenth patterns, tightness = how close onsets fall to the grid.
 */
import { DropFinder } from "./drops.ts";
import { Roll } from "./roll.ts";
import { Downbeat, TONES } from "./downbeat.ts";

export const FRAME_HZ = 100;
export const FEATURE_EVERY = 20;
export const FEATURES = 30;
export const BANDS = 24;

const ENV = 1024;
const MASK = ENV - 1;
/** how present the drums must be to move a firm grid */
const DRUMS = 0.4;
/** what a firm grid needs to change: votes for another tempo, votes for another phase; without drums a vote is worth less */
const TEMPO_VOTES = 10, PHASE_VOTES = 30, NO_DRUMS = 0.25;
const GROUPS = [30, 140, 500, 2500, 7000, 16000];
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const wrap = (x: number): number => x - Math.round(x);

class FFT {
  readonly n: number;
  private cos: Float32Array;
  private sin: Float32Array;
  private rev: Uint32Array;
  readonly re: Float32Array;
  readonly im: Float32Array;
  constructor(n: number) {
    this.n = n;
    this.cos = new Float32Array(n / 2);
    this.sin = new Float32Array(n / 2);
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n);
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    const bits = Math.log2(n);
    this.rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.re = new Float32Array(n);
    this.im = new Float32Array(n);
  }
  run(): void {
    const { n, re, im, rev, cos, sin } = this;
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        const a = re[i]; re[i] = re[j]; re[j] = a;
        const b = im[i]; im[i] = im[j]; im[j] = b;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const p = i + k, q = p + half;
          const xr = re[q] * cos[t] - im[q] * sin[t];
          const xi = re[q] * sin[t] + im[q] * cos[t];
          re[q] = re[p] - xr; im[q] = im[p] - xi;
          re[p] += xr; im[p] += xi;
        }
      }
    }
  }
}

export class Analyzer {
  readonly rate: number;
  private hop: number;
  private fft: FFT;
  private win: Float32Array;
  private ring: Float32Array;
  private ringPos = 0;
  private fill = 0;
  private bandLo = new Int32Array(BANDS);
  private bandHi = new Int32Array(BANDS);
  private groupLo = new Int32Array(5);
  private groupHi = new Int32Array(5);
  private pitch: Int8Array;

  /** frames processed */
  frame = 0;
  /** short loudness 0..1 relative to the loudest recent passage */
  level = 0;
  /** raw input level in dBFS */
  db = -100;
  clip = 0;
  /** microphone / line input: only there can the level be wrong (loud masters look clipped too) */
  analog = false;
  /** true while the input is (nearly) silent */
  silent = true;
  readonly bands = new Float32Array(BANDS);
  /** bass, low-mid, mid, high, air: 0..1 relative to each one's recent maximum */
  readonly groups = new Float32Array(5);
  /** the same groups in dB, just as they come in */
  readonly raw = new Float32Array(5).fill(-100);
  /** decaying onset envelopes (kick, snare, hat) for direct visual reaction */
  readonly hits = new Float32Array(3);
  /** rolls that double their speed: a drop is coming */
  readonly roll = new Roll();
  /** the drops of the music, recognised as they come */
  readonly drops = new DropFinder();
  /** set for one frame when an onset fires (kick, snare, hat) */
  readonly fired = new Uint8Array(3);
  readonly chroma = new Float32Array(12);
  bpm = 124;
  /** running beat position (integer part = beat counter) */
  beatPos = 0;
  /** 0..1 confidence of the beat grid */
  confidence = 0;
  clarity = 0;
  repetition = 0;
  tightness = 0.5;
  syncopation = 0;
  /** beat index (mod 4) of the bar's first beat */
  /** in half beats the bar may also start between two counted beats: then the counter itself moves */
  barOffset = 0;
  readonly bar = new Downbeat();
  /** spectrum of the lowest notes (45 - 330 Hz), the bass line */
  readonly bass = new Float32Array(TONES);
  readonly features = new Float32Array(FEATURES);
  /** true for the frame in which `features` was refreshed */
  featuresReady = false;
  /** centre of the tempo prior */
  tempoPrior = 124;

  private peak = 1e-3;
  private groupMax = new Float32Array(5).fill(-60);
  private levelMax = -60;
  private prev = new Float32Array(BANDS * 3);
  private env = new Float32Array(ENV);
  private envBeat = new Float32Array(ENV);
  private ac = new Float32Array(800);
  private fluxMean = new Float32Array(3).fill(0.05);
  private last = new Int32Array(3).fill(-100);
  private rateEma = new Float32Array(3);
  private rateSlow = new Float32Array(3);
  private tempoVotes = 0;
  private tempoCand = 0;
  private phaseMiss = 0;
  private chromaSlow = new Float32Array(12);
  private chromaBeat = new Float32Array(12);
  private lastBeat = 0;
  /** half beat that is running; `halfReady` marks the frame in which the one before it ended */
  lastHalf = 0;
  halfReady = false;
  /** beats heard with a sure grid: the tempo of a known song is not dropped in a passage without drums */
  private settled = 0;
  /** 0..1: drums are carrying the pulse. A firm grid moves for them, and hardly for a melody in a break */
  private drums = 0;
  private quietTime = 0;
  private pattern = new Float32Array(48 * 5);
  private patternBar = 0;
  private patternPos = -1;
  // slow statistics
  private fast = new Float32Array(8);
  private slow = new Float32Array(8);
  private trend = new Float32Array(8);
  private flatness = 0;
  private centroid = 0;
  private fluxAvg = 0;
  private noBass = 0;
  private calm = 0;
  private harm = 0;
  private crest = 0;
  private powerAvg = 1e-9;
  private now8 = new Float32Array(8);

  constructor(rate: number) {
    this.rate = rate;
    this.hop = Math.round(rate / FRAME_HZ);
    const n = rate >= 80000 ? 4096 : rate <= 24000 ? 1024 : 2048;
    this.fft = new FFT(n);
    this.win = new Float32Array(n);
    for (let i = 0; i < n; i++) this.win[i] = (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)) * (2 / n) * 2;
    this.ring = new Float32Array(n);
    const bin = (hz: number) => Math.min(n / 2, Math.max(1, Math.round((hz * n) / rate)));
    for (let b = 0; b < BANDS; b++) {
      this.bandLo[b] = bin(35 * Math.pow(15000 / 35, b / BANDS));
      this.bandHi[b] = Math.max(this.bandLo[b] + 1, bin(35 * Math.pow(15000 / 35, (b + 1) / BANDS)));
    }
    for (let g = 0; g < 5; g++) {
      this.groupLo[g] = bin(GROUPS[g]);
      this.groupHi[g] = Math.max(this.groupLo[g] + 1, bin(GROUPS[g + 1]));
    }
    this.pitch = new Int8Array(n / 2).fill(-1);
    for (let i = 1; i < n / 2; i++) {
      const hz = (i * rate) / n;
      if (hz > 250 && hz < 3000) this.pitch[i] = (((Math.round(12 * Math.log2(hz / 440)) % 12) + 12) % 12);
    }
  }

  /** seconds of audio analysed */
  get time(): number {
    return this.frame / FRAME_HZ;
  }

  push(x: Float32Array, onFrame?: () => void): void {
    const n = this.ring.length;
    for (let i = 0; i < x.length; i++) {
      const v = x[i];
      this.ring[this.ringPos] = v === v ? v : 0;
      this.ringPos = (this.ringPos + 1) % n;
      if (++this.fill >= this.hop) {
        this.fill = 0;
        this.step();
        onFrame?.();
      }
    }
  }

  private step(): void {
    const { fft, win, ring } = this;
    const n = ring.length;
    let sum = 0, pk = 0, flat = 0, cut = false;
    for (let i = 0; i < n; i++) {
      const v = ring[(this.ringPos + i) % n];
      fft.re[i] = v * win[i];
      fft.im[i] = 0;
      if (i >= n - this.hop * 2) {
        sum += v * v;
        const a = v < 0 ? -v : v;
        if (a > pk) pk = a;
        flat = a > 0.99 ? flat + 1 : 0;
        if (flat > 4) cut = true; // a flat top: the input really is overloaded
      }
    }
    fft.run();
    const rms = Math.sqrt(sum / (this.hop * 2));
    this.db = 20 * Math.log10(rms + 1e-6);
    this.clip = cut && this.analog ? 1 : this.clip * 0.99;
    this.silent = this.db < -62;
    // automatic gain: fast up, very slow down (keeps break / drop contrast)
    this.peak = rms > this.peak ? this.peak + (rms - this.peak) * 0.05 : Math.max(1e-3, this.peak * 0.99985);
    const gain = 0.25 / this.peak;

    // ---- spectrum summaries
    const half = n / 2;
    let tot = 1e-12, cen = 0, logs = 0, cnt = 0;
    const chroma = this.chroma;
    for (let c = 0; c < 12; c++) chroma[c] *= 0.92;
    for (let i = 1; i < half; i++) {
      const p = fft.re[i] * fft.re[i] + fft.im[i] * fft.im[i];
      fft.re[i] = p;
      tot += p;
    }
    let cw = 1e-12;
    for (let i = 4; i < half; i++) {
      const p = fft.re[i];
      const m = Math.sqrt(p);
      cen += m * Math.log2(i);
      cw += m;
      if (i > 20) { logs += Math.log(p + 1e-14); cnt++; }
      const k = this.pitch[i];
      if (k >= 0) chroma[k] += m;
    }
    for (let i = 0; i < TONES; i++) {
      // bins are wider than a semitone down there: interpolate
      const x = (45 * Math.pow(2, (i * 2.87) / TONES) * n) / this.rate, k = Math.floor(x), f = x - k;
      this.bass[i] += (Math.sqrt(fft.re[k] * (1 - f) + fft.re[k + 1] * f) - this.bass[i]) * 0.25;
    }
    let hiTot = 1e-12;
    for (let i = 21; i < half; i++) hiTot += fft.re[i];
    this.centroid = clamp01((cen / cw - 2) / (Math.log2(half) - 3));
    this.flatness = this.silent ? 0 : clamp01(Math.exp(logs / cnt) / (hiTot / cnt) * 2.2);

    // ---- group levels (dB relative to a slowly falling maximum)
    const lvDb = 10 * Math.log10(tot * gain * gain + 1e-9);
    this.levelMax = Math.max(lvDb, this.levelMax - 0.0012);
    const lv = this.silent ? 0 : clamp01(1 + (lvDb - this.levelMax) / 30);
    this.level += (lv - this.level) * (lv > this.level ? 0.5 : 0.12);
    for (let g = 0; g < 5; g++) {
      let e = 1e-12;
      for (let i = this.groupLo[g]; i < this.groupHi[g]; i++) e += fft.re[i];
      this.raw[g] = 10 * Math.log10(e + 1e-10);
      const d = 10 * Math.log10(e * gain * gain + 1e-9);
      this.groupMax[g] = Math.max(d, this.groupMax[g] - 0.0015, this.levelMax - 34);
      const v = this.silent ? 0 : clamp01(1 + (d - this.groupMax[g]) / 28);
      this.groups[g] += (v - this.groups[g]) * (v > this.groups[g] ? 0.6 : 0.15);
    }

    // ---- onsets: positive change against the max-filtered frame two hops ago (vibrato robust)
    const f3 = this.frame % 3;
    const cur = f3 * BANDS;
    const past = ((f3 + 1) % 3) * BANDS;
    let low = 0, mid = 0, high = 0;
    for (let b = 0; b < BANDS; b++) {
      let e = 0;
      for (let i = this.bandLo[b]; i < this.bandHi[b]; i++) e += fft.re[i];
      const m = Math.log10(1 + 60 * Math.sqrt(e) * gain);
      this.prev[cur + b] = m;
      this.bands[b] = clamp01(m / 1.6);
      const p = Math.max(this.prev[past + b], b > 0 ? this.prev[past + b - 1] : 0, b < BANDS - 1 ? this.prev[past + b + 1] : 0);
      const d = m - p;
      if (d > 0) {
        if (b < 6) low += d;
        else if (b < 16) mid += d;
        else high += d;
      }
    }
    low /= 3; mid /= 5; high /= 4;
    this.onset(0, low, 9);
    this.onset(1, mid, 7);
    this.onset(2, high, 5);
    const k = this.frame & MASK;
    this.env[k] = low + 0.7 * mid + 0.4 * high;
    this.envBeat[k] = 1.6 * low + 0.6 * mid + 0.15 * high;
    this.fluxAvg += (this.env[k] - this.fluxAvg) * 0.01;
    this.drums = this.drums * 0.9967 + (this.fired[0] && this.groups[0] > 0.6 ? 0.18 * (1 - this.drums) : 0);
    // after a real silence another song may start: nothing is taken for granted
    this.quietTime = this.silent ? this.quietTime + 0.01 : 0;
    if (this.quietTime > 1.5) this.settled = 0;

    // ---- slow statistics used by the features
    const power = rms * rms;
    this.powerAvg += (power - this.powerAvg) * 0.01;
    this.crest += (clamp01(Math.log10((pk * pk + 1e-12) / (this.powerAvg + 1e-12)) / 2) - this.crest) * 0.02;
    this.noBass = this.groups[0] < 0.55 ? this.noBass + 0.01 : Math.max(0, this.noBass - 0.12);
    this.calm = this.level < 0.7 ? this.calm + 0.01 : Math.max(0, this.calm - 0.05);
    const st = this.now8;
    st[0] = this.level; st[1] = this.groups[0]; st[2] = this.groups[2]; st[3] = this.groups[3];
    st[4] = this.centroid; st[5] = this.flatness; st[6] = Math.min(1, this.env[k]); st[7] = this.groups[4];
    for (let i = 0; i < 8; i++) {
      this.fast[i] += (st[i] - this.fast[i]) * 0.03;
      this.slow[i] += (st[i] - this.slow[i]) * 0.0033;
      this.trend[i] += (this.fast[i] - this.trend[i]) * 0.0013;
    }

    this.frame++;
    this.beatPos += this.bpm / 60 / FRAME_HZ;
    if (this.frame % 25 === 0 && this.frame > 300) this.tempo();
    if (this.frame % 10 === 0 && this.frame > 250) this.phase();
    this.grid(low, mid, high);
    this.roll.frame(mid + high, this.groups[0], this.beatPos, this.bpm);
    this.drops.frame(this.raw, this.db, this.fired[0] > 0, this.beatPos - this.barOffset, this.roll.climb);
    const beat = Math.floor(this.beatPos);
    if (beat !== this.lastBeat) {
      this.lastBeat = beat;
      this.onBeat(beat);
    }
    this.bar.frame(chroma, this.bass, this.bands, low, mid, high, this.beatPos * 2);
    const slot = Math.floor(this.beatPos * 2);
    this.halfReady = slot !== this.lastHalf;
    if (this.halfReady) {
      this.lastHalf = slot;
      this.bar.close(slot - 1, this.silent);
      this.alignBar();
    }
    this.featuresReady = this.frame % FEATURE_EVERY === 0;
    if (this.featuresReady) this.makeFeatures();
  }

  private onset(i: number, v: number, refractory: number): void {
    const thr = this.fluxMean[i] * 1.7 + 0.07;
    this.fluxMean[i] += (v - this.fluxMean[i]) * 0.012;
    const fire = !this.silent && v > thr && this.frame - this.last[i] >= refractory;
    this.fired[i] = fire ? 1 : 0;
    if (fire) {
      this.last[i] = this.frame;
      this.hits[i] = Math.max(this.hits[i], clamp01(0.55 + (v - thr) * 0.8));
      if (this.confidence > 0.25) {
        const s = this.beatPos * 4;
        const err = Math.abs(wrap(s)) * (60 / this.bpm / 4);
        this.tightness += (clamp01(1 - err / 0.03) - this.tightness) * 0.02;
      }
    } else this.hits[i] *= i === 0 ? 0.9 : 0.86;
    this.rateEma[i] += ((fire ? FRAME_HZ : 0) - this.rateEma[i]) * 0.008;
    this.rateSlow[i] += (this.rateEma[i] - this.rateSlow[i]) * 0.0015;
  }

  private acAt(lag: number): number {
    const i = Math.floor(lag);
    const f = lag - i;
    return i + 1 < this.ac.length ? this.ac[i] * (1 - f) + this.ac[i + 1] * f : 0;
  }

  private combScore(bpm: number): number {
    const L = 6000 / bpm;
    const o = Math.log2(bpm / this.tempoPrior) / 0.55;
    const s = this.acAt(L) + 0.9 * this.acAt(2 * L) + 0.35 * this.acAt(3 * L) + 0.9 * this.acAt(4 * L) + 0.5 * this.acAt(8 * L) - 0.45 * this.acAt(1.5 * L) - 0.25 * this.acAt(2.5 * L);
    return s * Math.exp(-0.5 * o * o);
  }

  private tempo(): void {
    const N = Math.min(ENV, this.frame);
    const env = this.env;
    let mean = 0;
    for (let i = 0; i < N; i++) mean += env[(this.frame - 1 - i) & MASK];
    mean /= N;
    const maxLag = Math.min(this.ac.length, N - 200);
    let zero = 1e-9;
    for (let i = 0; i < N; i++) { const v = env[(this.frame - 1 - i) & MASK] - mean; zero += v * v; }
    zero /= N;
    this.ac.fill(0);
    for (let lag = 25; lag < maxLag; lag++) {
      let s = 0;
      const M = N - lag;
      for (let i = 0; i < M; i++) s += (env[(this.frame - 1 - i) & MASK] - mean) * (env[(this.frame - 1 - i - lag) & MASK] - mean);
      this.ac[lag] = s / M / zero;
    }
    let best = 0, bs = -1;
    for (let b = 68; b <= 186; b += 0.5) {
      const s = this.combScore(b);
      if (s > bs) { bs = s; best = b; }
    }
    for (let d = -0.5, b0 = best; d <= 0.5; d += 0.05) {
      const s = this.combScore(b0 + d);
      if (s > bs) { bs = s; best = b0 + d; }
    }
    const L = 6000 / best;
    const clear = this.silent ? 0 : clamp01(Math.max(this.acAt(L), this.acAt(2 * L), this.acAt(4 * L)) * 1.35);
    this.clarity += (clear - this.clarity) * 0.15;
    if (clear < 0.16) return; // no usable pulse: keep the current grid running
    const ratio = best / this.bpm, firm = this.settled >= 24;
    const free = firm && this.drums < DRUMS;
    if (Math.abs(ratio - 1) < 0.02) {
      if (free) { this.tempoVotes = 0; return; }
      this.bpm += (best - this.bpm) * (this.settled < 8 || this.confidence > 0.4 ? 0.12 : 0.015);
      this.tempoVotes = 0;
      return;
    }
    // a different tempo must win consistently before the grid moves
    if (Math.abs(best / (this.tempoCand || 1) - 1) < 0.02) this.tempoVotes += free ? NO_DRUMS : 1;
    else this.tempoVotes = free ? NO_DRUMS : 1;
    this.tempoCand = best;
    const octave = Math.abs(ratio - 2) < 0.05 || Math.abs(ratio - 0.5) < 0.02;
    const need = this.confidence < 0.3 && this.settled < 8 ? 4 : firm ? (octave ? 60 : TEMPO_VOTES) : octave ? 40 : this.confidence < 0.3 ? 24 : 14;
    if (this.tempoVotes >= need && bs > this.combScore(this.bpm) * 1.12) {
      this.bpm = best;
      this.tempoVotes = 0;
      this.confidence *= 0.4;
      this.settled = Math.min(this.settled, 12);
      this.phaseMiss = 99;
    }
  }

  private phase(): void {
    const P = 6000 / this.bpm;
    const env = this.envBeat;
    const steps = Math.floor(P);
    let best = 0, bs = 0, mean = 0;
    for (let phi = 0; phi < steps; phi++) {
      let s = 0, w = 1;
      for (let k = 0; k < 12; k++) {
        const x = phi + k * P;
        if (x > this.frame - 2 || x > ENV - 3) break;
        const i = Math.round(x);
        const at = (this.frame - 1 - i) & MASK;
        s += w * (env[at] + 0.5 * (env[(at + 1) & MASK] + env[(at - 1) & MASK]));
        w *= 0.9;
      }
      mean += s;
      if (s > bs) { bs = s; best = phi; }
    }
    mean /= steps;
    const contrast = this.silent ? 0 : clamp01((bs / (mean + 1e-6) - 1.6) / 3);
    this.confidence += (contrast * clamp01(this.clarity * 1.8) - this.confidence) * 0.06;
    if (contrast < 0.12) return;
    const free = this.settled >= 24 && this.drums < DRUMS;
    // the flux peak trails the attack by about 18 ms (half of the analysis window)
    const phase = (best + 1.8) / P;
    // only the grid of half beats is decided here; which one is the beat, in downbeat.ts
    const err = wrap((phase - this.beatPos) * 2) / 2;
    // without drums the melody pulls the beat around: a grid that was firm hardly listens to it
    const sure = contrast > 0.3 || this.settled < 8;
    if (Math.abs(err) < 0.12) {
      this.phaseMiss = 0;
      this.beatPos += err * (free ? 0.015 : sure ? 0.12 : 0.03);
      this.bpm += err * this.bpm * (free ? 0 : sure ? 0.0015 : 0.0002);
    } else if ((this.phaseMiss += (sure ? 1 : 0.2) * (free ? NO_DRUMS : 1)) > (this.settled >= 24 ? PHASE_VOTES : this.confidence < 0.25 ? 6 : 16)) {
      this.beatPos += err;
      this.phaseMiss = 0;
    }
  }

  /** sixteenth-note patterns: repetition between bars and syncopation */
  private grid(low: number, mid: number, high: number): void {
    const pos = Math.floor((this.beatPos + 0.125) * 4);
    if (pos !== this.patternPos) {
      const bar = Math.floor(pos / 16);
      if (bar !== this.patternBar) {
        this.closeBar();
        this.patternBar = bar;
        const o = (((bar % 5) + 5) % 5) * 48;
        for (let i = 0; i < 48; i++) this.pattern[o + i] = 0;
      }
      this.patternPos = pos;
    }
    const o = (((this.patternBar % 5) + 5) % 5) * 48 + (((pos % 16) + 16) % 16) * 3;
    this.pattern[o] = Math.max(this.pattern[o], low);
    this.pattern[o + 1] = Math.max(this.pattern[o + 1], mid);
    this.pattern[o + 2] = Math.max(this.pattern[o + 2], high);
  }

  private closeBar(): void {
    const at = (b: number) => (((b % 5) + 5) % 5) * 48;
    const a = at(this.patternBar);
    let best = 0;
    for (const back of [1, 2, 4]) {
      const b = at(this.patternBar - back);
      let ab = 0, aa = 1e-6, bb = 1e-6, ma = 0, mb = 0;
      for (let i = 0; i < 48; i++) { ma += this.pattern[a + i]; mb += this.pattern[b + i]; }
      ma /= 48; mb /= 48;
      for (let i = 0; i < 48; i++) {
        const x = this.pattern[a + i] - ma, y = this.pattern[b + i] - mb;
        ab += x * y; aa += x * x; bb += y * y;
      }
      best = Math.max(best, ab / Math.sqrt(aa * bb));
    }
    this.repetition += (clamp01(best) - this.repetition) * 0.35;
    let strong = 1e-6, weak = 0;
    for (let i = 0; i < 16; i++) {
      const v = this.pattern[a + i * 3] * 1.3 + this.pattern[a + i * 3 + 1];
      if (i % 4 === 0) strong += v;
      else if (i % 4 !== 2) weak += v * 0.9;
      else weak += v * 0.35;
    }
    this.syncopation += (clamp01(weak / (strong + weak) * 1.5) - this.syncopation) * 0.3;
  }

  private onBeat(beat: number): void {
    // how much the harmony moves from beat to beat
    const c = this.chroma, p = this.chromaBeat;
    let nc = 1e-6, np = 1e-6, dot = 0;
    for (let i = 0; i < 12; i++) { nc += c[i] * c[i]; np += p[i] * p[i]; dot += c[i] * p[i]; }
    const change = clamp01(1 - dot / Math.sqrt(nc * np));
    for (let i = 0; i < 12; i++) p[i] = c[i];
    this.harm += (change - this.harm) * 0.15;
    this.settled = this.silent ? Math.max(0, this.settled - 2) : this.confidence > 0.35 ? Math.min(48, this.settled + 1) : Math.max(0, this.settled - 0.5);
  }

  /** beats are counted from the "1": when it falls between two of them, the count moves half a beat */
  private alignBar(): void {
    if (this.bar.offset & 1) {
      this.beatPos += 0.5;
      this.lastHalf++;
      this.bar.shift();
    }
    this.barOffset = this.bar.offset >> 1;
  }

  /** the operator (or the memory of the song) says where the "1" is */
  setBar(beat: number, hold: number): void {
    this.bar.mark(Math.round(beat * 2), hold);
    this.alignBar();
  }

  /** a section boundary was heard at the current beat: the bar (and phrase) restarts here */
  markBoundary(): number {
    const b = Math.round(this.beatPos);
    this.bar.mark(b * 2);
    this.barOffset = this.bar.offset >> 1;
    return b;
  }

  private makeFeatures(): void {
    const f = this.features;
    const { fast, slow, trend, groups } = this;
    const sil = this.silent ? 0 : 1;
    const d = (i: number, k = 2.5): number => Math.max(-1, Math.min(1, (fast[i] - slow[i]) * k));
    let cm = 1e-6, cs = 0, sh = 0;
    for (let i = 0; i < 12; i++) {
      this.chromaSlow[i] += (this.chroma[i] - this.chromaSlow[i]) * 0.05;
      cm = Math.max(cm, this.chromaSlow[i]);
      cs += this.chromaSlow[i];
    }
    for (let i = 0; i < 12; i++) sh = Math.max(sh, Math.abs(this.chroma[i] - this.chromaSlow[i]));
    f[0] = this.level;
    f[1] = groups[0]; f[2] = groups[1]; f[3] = groups[2]; f[4] = groups[3]; f[5] = groups[4];
    f[6] = d(0); f[7] = d(1); f[8] = d(3); f[9] = d(4, 5); f[10] = d(5, 4);
    f[11] = this.centroid;
    f[12] = this.flatness;
    f[13] = clamp01(this.rateEma[0] / 6);
    f[14] = clamp01(this.rateEma[1] / 10);
    f[15] = clamp01(this.rateEma[2] / 14);
    f[16] = clamp01(this.fluxAvg * 3);
    f[17] = this.clarity;
    f[18] = this.repetition;
    f[19] = this.tightness;
    f[20] = this.syncopation;
    f[21] = sil * clamp01(((cm * 12) / (cs + 1e-6) - 1) / 3);
    f[22] = clamp01(this.harm * 2.5);
    f[23] = this.crest;
    f[24] = clamp01(this.noBass / 12);
    f[25] = clamp01(this.calm / 20);
    f[26] = Math.max(-1, Math.min(1, (this.rateEma[1] + this.rateEma[2] - this.rateSlow[1] - this.rateSlow[2]) / 8));
    f[27] = Math.max(-1, Math.min(1, (fast[4] - trend[4]) * 5));
    f[28] = Math.max(-1, Math.min(1, (fast[0] - trend[0]) * 2.5));
    f[29] = sil;
  }

  /** -1 minor .. +1 major, from the slow chroma (Krumhansl-like template correlation) */
  mode(): number {
    const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
    const MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
    let bM = -1, bm = -1, mean = 0;
    for (let i = 0; i < 12; i++) mean += this.chromaSlow[i] / 12;
    let nn = 1e-6;
    for (let i = 0; i < 12; i++) nn += (this.chromaSlow[i] - mean) ** 2;
    for (let r = 0; r < 12; r++) {
      let a = 0, b = 0;
      for (let i = 0; i < 12; i++) {
        const v = this.chromaSlow[(i + r) % 12] - mean;
        a += v * (MAJ[i] - 3.48); b += v * (MIN[i] - 3.71);
      }
      bM = Math.max(bM, a / Math.sqrt(nn * 19)); bm = Math.max(bm, b / Math.sqrt(nn * 16.5));
    }
    return Math.max(-1, Math.min(1, (bM - bm) * 4));
  }
}
