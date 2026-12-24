/** sound: ring of samples, spectra and the pictures that Claude reads */
export const RATE = 22050;
const N = 1024, HOP = 441, BANDS = 72, LOW = 35, HIGH = 10500;
const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
const edge = Float32Array.from({ length: BANDS + 1 }, (_, i) => (LOW * (HIGH / LOW) ** (i / BANDS) * N) / RATE);
const cos = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N)), sin = Float32Array.from({ length: N / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / N));
const re = new Float32Array(N), im = new Float32Array(N);
function fft() {
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
  for (let s = 2; s <= N; s <<= 1) for (let i = 0, h = s >> 1, k = N / s; i < N; i += s) for (let j = 0; j < h; j++) {
    const a = i + j, b = a + h, c = cos[j * k], d = sin[j * k], x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c;
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
}
/** history of columns, 50 per second: {t, bands (dB), low, mid, high, all (dB)} */
export class Ear {
  cols = []; tail = new Float32Array(N); fill = 0; last = 0;
  /** `at` = when the last sample was played */
  push(pcm, at) {
    // a hole in the music (pause, reload) starts again
    if (at - this.last > 1500) { this.tail.fill(0); this.fill = 0; }
    this.last = at;
    for (let i = 0; i < pcm.length; i++) {
      this.tail[N - HOP + this.fill++] = pcm[i] / 32768;
      if (this.fill < HOP) continue;
      this.fill = 0;
      this.column(at - ((pcm.length - i) / RATE) * 1000);
      this.tail.copyWithin(0, HOP);
    }
    while (this.cols.length > 50 * 92) this.cols.shift();
  }
  column(t) {
    for (let i = 0; i < N; i++) { re[i] = this.tail[i] * win[i]; im[i] = 0; }
    fft();
    const bands = new Float32Array(BANDS), e = [0, 0, 0];
    for (let k = 1; k < N / 2; k++) { const p = ((re[k] * re[k] + im[k] * im[k]) * 16) / (N * N), f = (k * RATE) / N; re[k] = p; e[f < 150 ? 0 : f < 2500 ? 1 : 2] += p; }
    for (let b = 0; b < BANDS; b++) { let m = 0; for (let k = Math.max(1, Math.floor(edge[b])); k <= Math.min(N / 2 - 1, Math.max(edge[b], edge[b + 1] - 0.001)); k++) m = Math.max(m, re[k]); bands[b] = 10 * Math.log10(m + 1e-10); }
    const d = (v) => 10 * Math.log10(v + 1e-10);
    this.cols.push({ t, bands, low: d(e[0]), mid: d(e[1]), high: d(e[2]), all: d(e[0] + e[1] + e[2]) });
  }
  between(a, b) { return this.cols.filter((c) => c.t >= a && c.t <= b); }
}
const heat = (v) => { const k = Math.max(0, Math.min(1, v)); return [255 * Math.min(1, k * 1.9), 255 * Math.max(0, k * 1.7 - 0.55), 255 * (k < 0.5 ? k * 1.1 : Math.max(0, 1.1 - k) + Math.max(0, k * 5 - 4))]; };
export function spectrogram(g, cols, t0, t1, x, y, w, h) {
  const im2 = g.createImageData(Math.max(1, Math.round(w)), Math.round(h)), W = im2.width, H = im2.height;
  let j = 0;
  for (let i = 0; i < W; i++) {
    const t = t0 + ((i + 0.5) / W) * (t1 - t0);
    while (j < cols.length - 1 && cols[j].t < t) j++;
    const c = cols[j], ok = c && Math.abs(c.t - t) < 120;
    for (let q = 0; q < H; q++) {
      const v = ok ? (c.bands[Math.min(BANDS - 1, Math.floor(((H - 1 - q) / H) * BANDS))] + 72) / 62 : 0, p = heat(v), o = (q * W + i) * 4;
      im2.data[o] = p[0]; im2.data[o + 1] = p[1]; im2.data[o + 2] = p[2]; im2.data[o + 3] = 255;
    }
  }
  g.putImageData(im2, Math.round(x), Math.round(y));
}
