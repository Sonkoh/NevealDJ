/**
 * Memory of the music. Every half beat leaves a 32 bit print (notes, bass and colour of the sound: independent of the
 * tempo and of the volume) and what was happening. The prints of everything heard so far are compared with the
 * present all the time, along diagonals: when one follows the same path for some bars, the program knows where in the
 * song it is, and therefore what comes next. The song that is playing for the first time is searched too: its second
 * build-up usually ends like the first one.
 */
import { BANDS } from "./analyzer.ts";
import { TONES } from "./downbeat.ts";

export interface Tape { id: string; bits: Int32Array; what: Uint8Array; bar: Uint8Array; heard: number; at: number }
/** something that happens in a song, in half beats from its start. `to` = end of a hole */
export interface Happening { kind: "drop" | "break" | "hole"; at: number; to: number }
interface Entry { id: string; start: number; len: number; heard: number; at: number; events: Happening[] | null }

/** about 30 hours of music at 125 bpm */
export const MEMORY_MAX = 450000;
/** `what`: bits 0-2 section, 3 kick, 4-7 bass level */
export const KICK = 8;
const KEEP = 0.97;
const MIN_TAPE = 128;
const MAX_TAPE = 2600;
/** the last 32 beats of the running song are too close to teach anything */
const NEAR = 64;
const DROP = 4, BUILD = 3, BREAK = 5;
const mod = (x: number, n: number): number => ((x % n) + n) % n;

export class SongMemory {
  private bits = new Int32Array(4096);
  private what = new Uint8Array(4096);
  private bar = new Uint8Array(4096);
  private score = new Float32Array(4096);
  private used = 0;
  readonly tapes: Entry[] = [];
  /** the song being learned */
  private rec: Entry | null = null;
  private avg = new Float32Array(BANDS / 2);
  private warm = 0;
  private weak = 0;
  private sureN = 0;
  private otherN = 0;
  /** place in the memory that is sounding now; -1 = unknown music */
  at = -1;
  /** only one place fits: what comes next can be trusted */
  sure = false;
  /** the place is in the song that is still being learned */
  own = false;
  onSave: (t: Tape) => void = () => {};
  onForget: (ids: string[]) => void = () => {};

  /** half beats remembered */
  get size(): number { return this.used; }
  get known(): Entry | null { return this.at < 0 ? null : this.tapeAt(this.at); }

  private tapeAt(i: number): Entry | null {
    return this.tapes.find((t) => i >= t.start && i < t.start + t.len) ?? null;
  }

  private grow(n: number): void {
    if (n <= this.bits.length) return;
    const size = Math.min(MEMORY_MAX + MAX_TAPE, Math.max(n, this.bits.length * 2));
    const g = <T extends Int32Array | Uint8Array | Float32Array>(a: T, b: T): T => { b.set(a as never); return b; };
    this.bits = g(this.bits, new Int32Array(size)); this.what = g(this.what, new Uint8Array(size));
    this.bar = g(this.bar, new Uint8Array(size)); this.score = g(this.score, new Float32Array(size));
  }

  /** a song from the disk */
  add(t: Tape): void {
    const len = Math.min(t.bits.length, t.what.length, t.bar.length);
    if (len < MIN_TAPE || this.rec || this.tapes.some((k) => k.id === t.id) || this.used + len > MEMORY_MAX) return;
    this.grow(this.used + len);
    this.bits.set(t.bits.subarray(0, len), this.used); this.what.set(t.what.subarray(0, len), this.used); this.bar.set(t.bar.subarray(0, len), this.used);
    this.tapes.push({ id: t.id, start: this.used, len, heard: t.heard, at: t.at, events: null });
    this.used += len;
  }

  clear(): void {
    this.tapes.length = 0;
    this.used = 0;
    this.rec = null;
    this.lose();
    this.onForget([]);
  }

  /** what the memory announced did not happen */
  doubt(): void { this.sure = false; this.sureN = -16; }

  private lose(): void { this.at = -1; this.sure = false; this.own = false; this.weak = this.sureN = this.otherN = 0; }

  /** the print of half a beat: what is stronger than its neighbours. `tone` = 12 notes + the bass line */
  print(tone: Float32Array, band: Float32Array): number {
    let v = 0, m = 0;
    for (let i = 0; i < 12; i++) m += tone[i] / 12;
    for (let i = 0; i < 12; i++) if (tone[i] > m) v |= 1 << i;
    m = 0;
    for (let i = 0; i < TONES; i++) m += tone[12 + i] / 8;
    for (let i = 0; i < 8; i++) if (tone[12 + i * 3] + tone[13 + i * 3] + tone[14 + i * 3] > m) v |= 1 << (12 + i);
    const k = 1 / Math.min(32, ++this.warm);
    for (let i = 0; i < BANDS / 2; i++) {
      const x = band[i * 2] + band[i * 2 + 1];
      this.avg[i] += (x - this.avg[i]) * k;
      if (x > this.avg[i]) v |= 1 << (20 + i);
    }
    return v;
  }

  /** half a beat passed. `barPos` = half beats since the "1"; `learn` = also remember it;
   * `blank` = a short silence: time passes but there is nothing to compare */
  step(print: number, what: number, barPos: number, learn: boolean, blank = false): void {
    const { bits, score, used } = this, G = 1 - KEEP;
    // best path to every place: one step ahead, or a stumble of the beat tracker (two steps, or none)
    let s1 = used > 0 ? score[used - 1] : 0, best = -1, bs = 0, own = -1, os = 0;
    const recFrom = this.rec ? this.rec.start : used, ownTo = used - NEAR;
    for (let i = used - 1; i >= 0; i--) {
      const here = s1, one = i > 0 ? score[i - 1] : 0, two = i > 1 ? score[i - 2] : 0;
      s1 = one;
      let p = one;
      if (here - 0.03 > p) p = here - 0.03;
      if (two - 0.03 > p) p = two - 0.03;
      let x = print ^ bits[i];
      x -= (x >>> 1) & 0x55555555;
      x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
      x = (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
      const v = score[i] = blank ? one : p * KEEP + G * (1 - x / 32);
      if (i < recFrom) { if (v > bs) { bs = v; best = i; } } else if (i < ownTo && v > os) { os = v; own = i; }
    }
    this.follow(best, bs, own, os);
    if (learn && (this.at < 0 || this.own)) this.record(print, what, barPos);
    else if (this.rec) this.finish(this.at >= 0 && !this.own ? 48 : 0);
  }

  /** best score outside the surroundings of `i`, among the same candidates */
  private rival(i: number, from: number, to: number): number {
    let m = 0;
    for (let k = from; k < to; k++) if ((k < i - 6 || k > i + 6) && this.score[k] > m) m = this.score[k];
    return m;
  }

  private follow(best: number, bs: number, own: number, os: number): void {
    const { score } = this;
    if (this.at >= 0) {
      const t = this.tapeAt(this.at);
      let n = this.at + 1;
      for (const k of [this.at, this.at + 2]) if (k < this.used && score[k] > score[n] + 0.02) n = k;
      if (!t || n >= t.start + t.len || (this.own && n >= this.used - NEAR / 2)) { this.lose(); return; }
      this.at = n;
      const v = score[n], top = this.own ? os : bs, to = this.own ? own : best;
      this.weak = v < 0.77 ? this.weak + 1 : 0;
      if (this.weak > 5) { this.lose(); return; }
      // a better place: at once while in doubt, slowly when it was sure
      this.otherN = top > v + (this.sure ? 0.03 : 0.005) ? this.otherN + 1 : 0;
      if (this.otherN > (this.sure ? 8 : 1)) { this.at = to; this.sure = false; this.sureN = 0; this.otherN = 0; }
      if (!this.sure) {
        const lead = score[this.at] - (this.own ? this.rival(this.at, this.rec!.start, this.used - NEAR) : this.rival(this.at, 0, this.rec ? this.rec.start : this.used));
        this.sureN = lead > 0.025 && score[this.at] > 0.82 ? this.sureN + 1 : 0;
        if (this.sureN >= 6) this.sure = true;
      }
      // a song from the memory explains more than the running one
      if (this.own && bs > 0.84) { this.lose(); this.at = best; }
      return;
    }
    if (bs > 0.84) { this.at = best; this.own = false; } else if (os > 0.86) { this.at = own; this.own = true; }
  }

  private record(print: number, what: number, barPos: number): void {
    if (!this.rec) {
      if (this.used > MEMORY_MAX - MAX_TAPE) this.evict();
      this.rec = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36), start: this.used, len: 0, heard: 1, at: Date.now(), events: null };
      this.tapes.push(this.rec);
    }
    this.grow(this.used + 1);
    const i = this.used++;
    this.bits[i] = print; this.what[i] = what; this.bar[i] = barPos; this.score[i] = 0;
    this.rec.len++;
    this.rec.events = null;
    if (this.rec.len >= MAX_TAPE) this.finish();
    else if (this.rec.len % 512 === 0) this.save(this.rec);
  }

  private save(t: Entry): void {
    const a = t.start, b = a + t.len;
    this.onSave({ id: t.id, bits: this.bits.slice(a, b), what: this.what.slice(a, b), bar: this.bar.slice(a, b), heard: t.heard, at: t.at });
  }

  /** the song ended (silence, or it turned out to be known: then its last `cut` half beats are already in memory) */
  finish(cut = 0): void {
    const t = this.rec;
    this.rec = null;
    if (!t) return;
    const saved = t.len >= 512;
    t.len = Math.max(0, t.len - cut);
    this.used = t.start + t.len;
    if (t.len >= MIN_TAPE) { t.events = null; this.save(t); return; }
    this.used = t.start;
    this.tapes.splice(this.tapes.indexOf(t), 1);
    if (saved) this.onForget([t.id]);
  }

  /** silence or another source */
  stop(): void {
    this.finish();
    const t = this.known;
    if (t && !this.own) { t.heard++; t.at = Date.now(); this.save(t); }
    this.lose();
    this.score.fill(0, 0, this.used);
    this.warm = 0;
  }

  /** room for new music: what was heard longest ago goes first */
  private evict(): void {
    const gone: string[] = [];
    while (this.used > MEMORY_MAX - 4 * MAX_TAPE && this.tapes.length) {
      const t = this.tapes.reduce((a, b) => (b.at < a.at ? b : a)), end = t.start + t.len;
      for (const a of [this.bits, this.what, this.bar, this.score]) a.copyWithin(t.start, end, this.used);
      for (const k of this.tapes) if (k.start > t.start) k.start -= t.len;
      this.used -= t.len;
      this.tapes.splice(this.tapes.indexOf(t), 1);
      gone.push(t.id);
    }
    this.lose();
    if (gone.length) this.onForget(gone);
  }

  /** where the "1" was in the known song: half beats since it now, -1 = no opinion */
  barNow(): number {
    const t = this.known;
    if (!t || this.own) return -1;
    const v = new Float32Array(8);
    let n = 0;
    for (let i = Math.max(t.start, this.at - 96); i < Math.min(t.start + t.len, this.at + 160); i++) {
      const w = this.bar[i] & 8 ? 8 : 1;
      v[mod((this.bar[i] & 7) - i, 8)] += w; n += w;
    }
    const b = v.indexOf(Math.max(...v));
    return v[b] > n * 0.6 ? mod(b + this.at, 8) : -1;
  }

  /** the operator corrected the "1": it stays with the song */
  teachBar(barPos: number): void {
    const t = this.known && !this.own ? this.known : this.rec;
    if (!t) return;
    const ref = t === this.rec ? this.used - 1 : this.at;
    for (let i = t.start; i < t.start + t.len; i++) this.bar[i] = mod(barPos + i - ref, 8) | 8;
    if (t !== this.rec) this.save(t);
    t.events = null;
  }

  /** next things in the song: half beats from the end of the one that just sounded */
  next(kind: Happening["kind"], within = 96): { in: number; to: number } | null {
    const t = this.known;
    if (!t) return null;
    if (!t.events || (this.own && t.len % 16 === 0)) t.events = this.study(t);
    const here = this.at - t.start + 1;
    for (const e of t.events) if (e.kind === kind && e.to >= here && e.at - here <= within && (e.at >= here || kind === "hole")) return { in: e.at - here, to: e.to - here };
    return null;
  }

  /** with the whole song in view: where the drums stop, come back and explode */
  private study(t: Entry): Happening[] {
    const { what, bar } = this, a = t.start, out: Happening[] = [];
    const sec = (i: number): number => what[a + i] & 7, kick = (i: number): boolean => (what[a + i] & KICK) !== 0;
    const bass = (i: number): number => what[a + i] >> 4;
    // a hole starts where a kick that never fails is missing
    const usual = (i: number): boolean => i >= 32 && (kick(i - 8) ? 1 : 0) + (kick(i - 16) ? 1 : 0) + (kick(i - 24) ? 1 : 0) + (kick(i - 32) ? 1 : 0) >= 3;
    const holes: [number, number][] = [];
    for (let i = 32; i < t.len; i++) {
      if (!usual(i) || kick(i)) continue;
      let j = i + 1;
      while (j < t.len && !kick(j)) j++;
      if (j < t.len) holes.push([i, j]);
      i = j;
    }
    for (const [i, j] of holes) {
      if (j - i >= 16) out.push({ kind: "break", at: i, to: i });
      else if (j - i >= 2 && j - i <= 8 && sec(i) !== BUILD && sec(i) !== BREAK && bass(i) < bass(j)) out.push({ kind: "hole", at: i, to: j });
    }
    for (let i = 8; i < t.len - 16; i++) {
      if (sec(i) !== DROP || sec(i - 1) === DROP) continue;
      let n = 0, tense = false;
      for (let k = 0; k < 16; k++) if (sec(i + k) === DROP) n++;
      for (let k = Math.max(0, i - 40); k < i; k++) if (sec(k) === BUILD || sec(k) === BREAK) tense = true;
      if (n < 12 || !tense) continue;
      // the network says it a moment later: the drop is where the bass comes back, with a kick, on a "1", after a gap
      let at = -1, top = 0.6;
      for (let k = Math.max(4, i - 14); k <= i + 2; k++) {
        const jump = (Math.min(bass(k), bass(k + 1) + 2) + bass(k + 1) + bass(k + 2) - bass(k - 1) - bass(k - 2) - bass(k - 3)) / 45;
        const v = jump * 2 + (kick(k) ? 0.4 : 0) + ((bar[a + k] & 7) === 0 ? 0.3 : 0) + (!kick(k - 1) && !kick(k - 2) && !kick(k - 3) ? 0.3 : 0);
        if (v > top) { top = v; at = k; }
      }
      if (at >= 0) out.push({ kind: "drop", at, to: at });
      i += 16;
    }
    return out.sort((x, y) => x.at - y.at);
  }
}
