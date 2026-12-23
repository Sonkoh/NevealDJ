/**
 * Finds the drops while the music plays, in two steps like the published detectors (Yadati et al., ISMIR 2014): first
 * the places where a drop may be, which are those where the bass comes back after some seconds away, measured against
 * the level of the song itself; then a small classifier that says if it is one. It looks again up to five times during
 * the next second: a clear one is told at once, a doubtful one has to prove itself.
 * Trained with real dance music by scripts/autoshow/drops-*.
 */
import { DROP_MEAN, DROP_STD, DROP_W } from "./dropWeights.ts";

/** steps per second */
const HZ = 50;
/** the bass is there when it is this close (dB) to its usual level; seconds without it before it can come back */
const NEAR = 4, AWAY = 4;
/** steps after the bass comes back in which it is judged, and how sure it has to be in each */
export const LOOK = [0, 8, 18, 35, 60];
const SURE = [0.97, 0.85, 0.8, 0.65, 0.5];
const HIST = 1500;
export const DROP_FEATURES = 20;

/** level that rises fast and falls very slowly */
function follow(x: number, m: number, down: number): number {
  return x > m ? Math.min(x, m + 0.6) : m - down;
}

export class DropFinder {
  /** true for the frame in which a drop is recognised */
  fired = false;
  /** seconds since the bass came back, when `fired` */
  age = 0;
  /** the bass is playing at its usual level, and for how long (s) it has been so or not */
  full = false;
  held = 0;
  /** drums mark the pulse: more than one strong beat per second lately */
  beating = false;
  /** features of the last look, for the training script */
  readonly x = new Float32Array(DROP_FEATURES);
  look = -1;
  /** when `fired`: there was hardly any bass before in this song */
  first = false;
  /** never decides: the training script needs all the looks */
  training = false;

  private odd = false;
  private n = 0;
  /** history of: bass, loudness (1 = held for half a second), raw loudness, highs, kicks, roll, bass there */
  private readonly h = Array.from({ length: 7 }, () => new Float32Array(HIST));
  private readonly ref = new Float32Array(4).fill(-60);
  private kick = 0;
  private heard = 0;
  private pulse = 0;
  private turned = 0;
  /** bass, middle and highs: lately, and usually when the bass is there */
  private readonly now = new Float32Array(3).fill(-60);
  private readonly usual = new Float32Array(3).fill(-60);
  private away = 0;
  private low = 0;
  private busy = 0;
  private start = -1;
  private before = -1e9;
  private readonly at = new Float32Array(9);

  private top(k: number, len: number, end = this.n): number {
    let m = -99;
    for (let i = Math.max(0, end - len + 1); i <= end; i++) m = Math.max(m, this.h[k][i % HIST]);
    return m;
  }
  private mean(k: number, len: number, end: number, floor = -99): number {
    let s = 0, c = 0;
    for (let i = Math.max(0, end - len + 1); i <= end; i++, c++) s += Math.max(floor, this.h[k][i % HIST]);
    return s / Math.max(1, c);
  }

  /** every 10 ms. `raw` = level of the five groups in dB, `beat` = position inside the bar */
  frame(raw: Float32Array, db: number, kick: boolean, beat: number, climb: number): void {
    this.fired = false;
    this.look = -1;
    if (kick) this.kick = 1;
    this.odd = !this.odd;
    if (this.odd) return;
    const { h, ref } = this, n = ++this.n, i = n % HIST;
    this.busy -= n >= HIST ? h[6][i] : 0;
    h[2][i] = db; h[3][i] = raw[4]; h[4][i] = this.kick; h[5][i] = climb;
    this.pulse += (h[4][i] - this.pulse) / (2.5 * HZ);
    this.beating = this.pulse * HZ > 1;
    this.kick = 0;
    // peaks of half a second: the kick and the bass between two kicks count the same
    const mid = this.h[1];
    h[0][i] = raw[0]; mid[i] = raw[2];
    const B = this.top(0, 25), A = this.top(2, 25), M = this.top(1, 25), H = this.top(3, 25);
    // another song, or another volume: the level is learned again
    const down = this.low > 75 * HZ ? 0.002 : 0.0005;
    ref[0] = follow(B, ref[0], down); ref[1] = follow(A, ref[1], down); ref[2] = follow(M, ref[2], down); ref[3] = follow(H, ref[3], down);
    // the volume was turned down: the whole sound falls by the same amount, while in a break it is the bass that goes
    const { now, usual } = this, bands = [B, M, H];
    let least = 99, most = -99;
    for (let k = 0; k < 3; k++) {
      now[k] += (bands[k] - now[k]) / HZ;
      const lost = usual[k] - now[k];
      least = Math.min(least, lost); most = Math.max(most, lost);
    }
    this.turned = B <= ref[0] - NEAR && this.beating && least > 2.5 && most - least < 3 ? this.turned + 1 : 0;
    if (this.turned > 1.5 * HZ) {
      const lost = usual[0] - now[0];
      for (let k = 0; k < 4; k++) ref[k] -= lost;
      for (let k = 0; k < 3; k++) usual[k] -= lost;
      this.turned = this.away = 0;
    }
    const on = B > ref[0] - NEAR;
    h[6][i] = on ? 1 : 0;
    this.busy += h[6][i];
    if (on) {
      this.heard++;
      for (let k = 0; k < 3; k++) usual[k] += (now[k] - usual[k]) / Math.min(this.heard, 10 * HZ);
    }
    else if (this.low > 150 * HZ) this.heard = 0;
    this.low = on ? 0 : this.low + 1;
    this.held = on === this.full ? this.held + 1 / HZ : 0;
    this.full = on;
    if (on) {
      if (this.away >= AWAY * HZ && this.start < 0) this.open(beat);
      this.away = 0;
    } else this.away++;
    if (this.start < 0) return;
    const d = n - this.start, k = LOOK.indexOf(d);
    if (k < 0) return;
    this.describe(B, A, M, H);
    this.look = k;
    let s = DROP_W[k * (DROP_FEATURES + 1) + DROP_FEATURES];
    for (let j = 0; j < DROP_FEATURES; j++) s += (DROP_W[k * (DROP_FEATURES + 1) + j] * (this.x[j] - DROP_MEAN[k * DROP_FEATURES + j])) / DROP_STD[k * DROP_FEATURES + j];
    if (!this.training && 1 / (1 + Math.exp(-s)) > SURE[k]) { this.fired = true; this.age = d / HZ; }
    if (this.fired || k === LOOK.length - 1) { this.before = this.start; this.start = -1; }
  }

  /** how far down the music went in the last moments, in dB */
  private hole(): number {
    let m = 0;
    for (let i = Math.max(1, this.n - 20); i <= this.n; i++) m = Math.min(m, this.h[2][i % HIST]);
    return m - this.ref[1];
  }

  /** the bass is back: what there was before it */
  private open(beat: number): void {
    const n = this.n, q = Math.max(0, n - 5), { at, ref } = this;
    this.start = n;
    this.first = this.heard < 6 * HZ;
    let kicks = 0;
    for (let i = Math.max(1, q - 200); i <= q; i++) kicks += this.h[4][i % HIST];
    const pre = this.mean(2, 100, q, -60), was = this.mean(2, 100, Math.max(1, q - 250), -60);
    at[0] = Math.min(4, Math.log(this.away / HZ));
    at[1] = (pre - ref[1]) / 8;
    at[2] = (this.mean(3, 100, q, -70) - ref[3]) / 10;
    at[3] = this.mean(0, 150, q, -60);
    at[4] = this.hole() / 15;
    at[5] = (pre - was) / 6;
    at[6] = kicks / 8;
    at[7] = this.top(5, 200);
    at[8] = Math.cos((2 * Math.PI * beat) / 4);
  }

  private describe(B: number, A: number, M: number, H: number): void {
    const { x, at, ref, n, start } = this;
    let kicks = 0;
    for (let i = Math.max(1, start - 6); i <= n; i++) kicks += this.h[4][i % HIST];
    x[0] = at[0]; x[1] = (this.top(0, n - start + 1) - ref[0]) / 6; x[2] = (A - ref[1]) / 6; x[3] = (M - ref[2]) / 6; x[4] = (H - ref[3]) / 8;
    x[5] = at[1]; x[6] = at[2]; x[7] = (B - at[3]) / 12; x[8] = at[4]; x[9] = at[5]; x[10] = kicks / 3; x[11] = at[6]; x[12] = at[7]; x[13] = at[8];
    x[14] = Math.min(60, (start - this.before) / HZ) / 30; x[15] = this.busy / Math.min(HIST, n);
    x[16] = Math.min(0, x[1]) * Math.min(0, x[2]); x[17] = x[2] * x[2]; x[18] = Math.max(0, -x[4] - 1); x[19] = x[1] * x[1];
  }
}
