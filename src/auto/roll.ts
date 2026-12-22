/**
 * Speed of a roll. Most build-ups repeat a clap or a snare that doubles its speed (every beat, every half, every
 * quarter...) until the drop. The onset detector goes blind on fast rolls (they become a wall of noise), so here the
 * rhythm of the noise itself is measured: how much of it pulses 1, 2, 4 and 8 times per beat in the last two beats.
 */
const RATES = [1, 2, 4, 8];
const N = 256;

export class Roll {
  /** hits per beat now: 0 (nothing clear), 1, 2, 4, 8 */
  rate = 0;
  /** beats since the last time it doubled (big = never) */
  since = 999;
  /** times it has doubled in this climb */
  steps = 0;
  /** 0..1 how clear the climb is */
  climb = 0;
  private ring = new Float32Array(N);
  private at = 0;
  private cand = 0;
  private candN = 0;
  private last = 0;
  private low = 0;
  private slowest = 0;

  reset(): void { this.rate = this.steps = this.climb = this.cand = this.candN = this.low = this.slowest = 0; this.since = 999; this.ring.fill(0); }

  /** every analysis frame (100 Hz): noise rise from the middle to the top, bass level, beat counter, tempo */
  frame(v: number, bass: number, beat: number, bpm: number): void {
    this.ring[this.at] = v;
    this.at = (this.at + 1) % N;
    if (this.at % 5) return;
    const beats = Math.max(0, Math.min(1, beat - this.last));
    this.last = beat;
    this.since += beats;
    this.low += (bass - this.low) * 0.08;
    const per = 6000 / bpm, len = Math.min(N, Math.round(per * 2));
    let dc = 1e-6;
    for (let i = 0; i < len; i++) dc += this.ring[(this.at - 1 - i + N * 2) % N];
    let rate = 0;
    if (dc / len > 0.012) for (const r of RATES) {
      let re = 0, im = 0;
      const w = (2 * Math.PI * r) / per;
      for (let i = 0; i < len; i++) { const x = this.ring[(this.at - 1 - i + N * 2) % N]; re += x * Math.cos(w * i); im += x * Math.sin(w * i); }
      if (Math.hypot(re, im) / dc > (r === 8 ? 0.22 : 0.34)) { rate = r; break; }
    }
    if (rate === this.cand) this.candN++; else { this.cand = rate; this.candN = 1; }
    // a bar of real groove (bass on every beat and a slow pulse) ends the climb
    if (this.candN === 8 && rate !== this.rate) {
      if (rate > this.rate && this.rate > 0) { this.steps++; this.since = 0; if (!this.slowest) this.slowest = this.rate; }
      else if (rate > 0 && rate < this.rate) { this.steps = 0; this.slowest = rate; this.since = 999; }
      if (rate > 0) this.rate = rate;
    }
    if (rate === 0 && this.candN > 60) { this.rate = 0; this.steps = 0; this.since = 999; }
    if (this.since > 40) this.steps = 0;
    const want = this.steps === 0 ? 0 : Math.min(1, (this.steps * 0.3 + (this.rate >= 4 ? 0.3 : 0) + (this.rate >= 8 ? 0.2 : 0)) * (this.low > 0.62 ? 0.5 : 1));
    this.climb += (want - this.climb) * 0.3;
  }
}
