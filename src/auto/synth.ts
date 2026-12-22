/**
 * Synthetic music with exact labels, used to train and test the "ear" network. Not meant to sound good: it
 * reproduces the cues that matter (kick / bass presence, risers, snare rolls, gaps, drops, pads, voice-like
 * formants, humanised timing...) with random sounds, mixes, tempos and song forms for several genres.
 */
export const LABELS = 9; // section + 8 values
export const SECTIONS = ["silence", "calm", "groove", "build", "drop", "break"] as const;
/** label columns: section, tension, drop, energy, robotic, rhythmic, melodic, vocal, aggressive */
export interface Track { rate: number; pcm: Float32Array; labels: Float32Array; steps: number; bpm: number; genre: string; drops: number[]; /** starts of the short holes in the drums asked with `breath` */ breaths: number[]; /** claps that sound alone */ claps: number[]; firstBeat: number }
export const STEP = 0.2;

export type Rng = () => number;
export function rng(seed: number): Rng {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const GENRES = ["techno", "house", "festival", "dnb", "urban", "live", "ambient"] as const;
type Genre = (typeof GENRES)[number];
type Sec = "intro" | "groove" | "break" | "build" | "drop" | "outro" | "silence" | "ambient";
const RATE = 32000;

export function makeTrack(seed: number, opts: { genre?: Genre; rate?: number; breath?: { bars: number; steps: number; /** the claps go on alone, on every beat */ claps?: boolean } } = {}): Track {
  const r = rng(seed);
  const R = (a: number, b: number) => a + (b - a) * r();
  const P = (p: number) => r() < p;
  const genre = opts.genre ?? GENRES[Math.floor(r() * GENRES.length)];
  const fs = opts.rate ?? RATE;
  const bpm = { techno: R(124, 145), house: R(116, 129), festival: R(124, 132), dnb: R(168, 178), urban: R(86, 102), live: R(84, 150), ambient: R(70, 110) }[genre];
  const human = genre === "live" ? R(0.4, 1) : genre === "ambient" ? R(0.3, 1) : genre === "house" || genre === "urban" ? R(0, 0.35) : R(0, 0.12);
  const beat = 60 / bpm;
  const bar = beat * 4;

  // ---------------------------------------------------------------- form
  const form: { s: Sec; bars: number }[] = [];
  const pick = (l: number[]) => l[Math.floor(r() * l.length)];
  if (genre === "ambient") {
    form.push({ s: "ambient", bars: pick([16, 24, 32]) });
    if (P(0.4)) form.push({ s: "groove", bars: 8 }, { s: "ambient", bars: 16 });
  } else {
    if (P(0.75)) form.push({ s: "intro", bars: pick([4, 8, 8, 16]) });
    const cycles = P(0.5) ? 2 : 1;
    for (let c = 0; c < cycles; c++) {
      form.push({ s: "groove", bars: pick(genre === "techno" ? [16, 16, 32] : [8, 8, 16]) });
      if (P(0.85)) form.push({ s: "break", bars: pick([4, 8, 8, 16]) });
      if (P(0.9)) form.push({ s: "build", bars: pick(genre === "live" ? [2, 4] : [4, 8, 8, 16]) });
      form.push({ s: "drop", bars: pick([8, 16, 16]) });
    }
    if (P(0.5)) form.push({ s: "outro", bars: pick([4, 8]) });
  }
  const lead = R(0, 1.5);
  if (P(0.35)) form.push({ s: "silence", bars: 2 });
  let T = lead;
  const secs = form.map((f) => { const o = { ...f, t0: T, t1: T + f.bars * bar }; T = o.t1; return o; });
  T = Math.min(T, 190);
  const N = Math.floor(T * fs);
  const drums = new Float32Array(N), tonal = new Float32Array(N), bassB = new Float32Array(N), noise = new Float32Array(N);

  // ---------------------------------------------------------------- one-shots
  const shot = (len: number, f: (t: number, i: number) => number) => { const a = new Float32Array(Math.floor(len * fs)); for (let i = 0; i < a.length; i++) a[i] = f(i / fs, i); return a; };
  const kf = R(42, 60), kd = R(5, 13), kc = R(0, 0.5), kdist = R(1, 4);
  let ph = 0;
  const kick = shot(0.35, (t) => { ph += (2 * Math.PI * (kf + R(150, 151) * Math.exp(-t * 45))) / fs; return Math.tanh(kdist * Math.sin(ph) * Math.exp(-t * kd)) * Math.min(1, t * 2000) + kc * (r() - 0.5) * Math.exp(-t * 300); });
  const sf = R(160, 230), sd = R(12, 25), sn = R(0.4, 0.9);
  let hp = 0;
  const snare = shot(0.25, (t) => { const n = r() * 2 - 1; const h = n - hp; hp = n; return (sn * h * 0.7 + (1 - sn) * Math.sin(2 * Math.PI * sf * t)) * Math.exp(-t * sd) * Math.min(1, t * 1500); });
  const hat = (dec: number) => { let a = 0, b = 0; return shot(Math.min(0.3, 4 / dec), (t) => { const n = r() * 2 - 1; const h = n - a; a = n; const h2 = h - b; b = h; return h2 * 0.5 * Math.exp(-t * dec); }); };
  const hc = hat(R(40, 90)), ho = hat(R(10, 20));
  const tf = R(90, 400);
  const tom = shot(0.2, (t) => Math.sin(2 * Math.PI * tf * t * (1 + 0.3 * Math.exp(-t * 20))) * Math.exp(-t * R(17.9, 18)) * Math.min(1, t * 1500));
  const add = (buf: Float32Array, s: Float32Array, t: number, g: number) => {
    const o = Math.floor((t + human * 0.018 * (r() + r() - 1)) * fs);
    for (let i = Math.max(0, -o); i < s.length && o + i < N; i++) buf[o + i] += s[i] * g;
  };

  // ---------------------------------------------------------------- patterns (16 steps)
  const rnd16 = (p: number) => Array.from({ length: 16 }, () => (P(p) ? R(0.4, 1) : 0));
  const four = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  const kp = genre === "dnb" ? [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0] : genre === "urban" ? (P(0.6) ? four : [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0]) : genre === "live" ? (P(0.5) ? [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, P(0.5) ? 1 : 0, 0, 0, 0, 0, 0] : [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0]) : four;
  const sp = genre === "urban" ? [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0] : [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
  const offHat = [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0];
  const hatDense = Array.from({ length: 16 }, (_, i) => (i % 2 ? R(0.2, 0.6) : R(0.5, 1)));
  const perc = rnd16(R(0.1, 0.4));
  const variation = human * 0.5 + (P(0.3) ? R(0, 0.3) : 0);
  const useSnare = genre !== "techno" || P(0.5);
  const drumG = R(0.6, 1), hatG = R(0.12, 0.4), percG = R(0, 0.45);
  const bassPat = genre === "techno" || genre === "house" ? (P(0.5) ? offHat : rnd16(0.45)) : rnd16(0.4);
  const root = 36 + Math.floor(R(0, 12));
  const minor = P(0.6);
  const prog = minor ? [0, -4, 3, -2] : [0, 5, -3, -5];
  const chordBars = pick([1, 2, 4]);
  const third = minor ? 3 : 4;
  const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
  const dist = genre === "festival" || genre === "dnb" ? R(2, 9) : genre === "techno" ? R(1, 6) : genre === "live" ? R(0.8, 6) : R(0.7, 2);
  const melo = genre === "techno" ? R(0, 0.45) : R(0.3, 1);
  const hasVocal = P(genre === "live" || genre === "urban" ? 0.85 : genre === "house" || genre === "festival" ? 0.5 : 0.12);
  const padBright = R(0.03, 0.25);
  const gap = P(0.65) ? pick([1, 2, 2, 4]) : 0;
  const rollOn = P(0.75), riserOn = P(0.8);

  const labels = new Float32Array(Math.ceil(T / STEP) * LABELS);
  const drops: number[] = [], breaths: number[] = [], claps: number[] = [];

  for (let si = 0; si < secs.length; si++) {
    const { s, bars, t0, t1 } = secs[si];
    if (t0 >= T) break;
    const next = secs[si + 1]?.s;
    if (s === "drop") drops.push(t0);
    const toDrop = next === "drop";
    const full = s === "drop";
    const introStage = R(0.3, 0.7);
    const gapT = s === "build" && gap ? gap * beat : 0;
    const vocalHere = hasVocal && (s === "break" || (s === "groove" && P(0.6)) || (full && P(genre === "live" ? 0.9 : 0.3)) || (s === "build" && P(0.4)));
    const meloHere = s === "break" ? Math.max(0.5, melo) : s === "ambient" ? 0.9 : full ? melo : s === "groove" ? (P(0.6) ? melo * 0.6 : 0) : s === "build" ? melo * 0.7 : s === "intro" || s === "outro" ? (P(0.4) ? 0.3 : 0) : 0;
    const hasKick = s === "groove" || full || ((s === "intro" || s === "outro") && P(0.8)) || (s === "break" && P(0.08));
    const buildKick = s === "build" && P(0.6);
    const hasBass = (s === "groove" && P(0.92)) || full;
    for (let b = 0; b < bars; b++) {
      const fill = (b + 1) % 8 === 0 && P(0.6);
      for (let k = 0; k < 16; k++) {
        const t = t0 + b * bar + k * (beat / 4);
        if (t > t1 - gapT - 0.01 || t > T) continue;
        if (opts.breath && (s === "groove" || full) && (b + 1) % opts.breath.bars === 0 && k >= 16 - opts.breath.steps) {
          if (k === 16 - opts.breath.steps) breaths.push(t);
          if (opts.breath.claps && k % 4 === 0) { add(drums, snare, t, drumG); claps.push(t); }
          continue;
        }
        const q = (b + k / 16) / bars;
        const skip = () => P(variation * 0.25);
        const g = drumG * (full ? 1 : s === "groove" ? 0.9 : 0.75) * (1 - human * 0.4 * r());
        if (hasKick && kp[k] && !skip() && !(fill && k > 11 && P(0.7))) add(drums, kick, t, g);
        if (buildKick && k % 4 === 0 && q < 0.75) add(drums, kick, t, g * 0.7);
        if (useSnare && (s === "groove" || full) && sp[k] && !skip()) add(drums, snare, t, g * 0.75);
        if ((s === "groove" || full || (hasKick && b / bars > introStage)) && hatG > 0) {
          if (offHat[k] && !skip()) add(drums, ho, t, hatG * g);
          if ((full || genre === "dnb" || genre === "techno") && !skip()) add(drums, hc, t, hatG * g * hatDense[k]);
        }
        if ((s === "groove" || full) && perc[k] && !skip()) add(drums, tom, t, percG * perc[k]);
        if (variation > 0.2 && (s === "groove" || full) && P(variation * 0.15)) add(drums, snare, t, 0.3);
        if (s === "build" && rollOn) {
          const div = q < 0.5 ? 4 : q < 0.75 ? 2 : 1;
          if (k % div === 0) add(drums, snare, t, (0.25 + 0.6 * q) * drumG);
          if (q > 0.87) add(drums, snare, t + beat / 8, (0.25 + 0.6 * q) * drumG);
        }
        if (hasBass && bassPat[k] && !skip()) {
          const cr = prog[Math.floor(b / chordBars) % 4];
          const f0 = hz(root + cr - (root + cr > 40 ? 12 : 0));
          const o = Math.floor(t * fs), len = Math.floor(beat * 0.24 * fs * (P(0.2) ? 2 : 1));
          const gg = (full ? 0.55 : 0.4) * bassPat[k];
          let lp = 0;
          for (let i = 0; i < len && o + i < N; i++) {
            const x = (i * f0) / fs, saw = 2 * (x - Math.floor(x)) - 1;
            const raw = Math.tanh((full ? dist : 1) * (Math.sin(2 * Math.PI * x) * 0.7 + saw * 0.4));
            lp += (raw - lp) * (full ? 0.35 : 0.12);
            bassB[o + i] += lp * gg * Math.min(1, i / 80, (len - i) / 200);
          }
        }
      }
    }
    // ---- pads, lead, voice, risers (rendered per section)
    const i0 = Math.floor(t0 * fs), i1 = Math.min(N, Math.floor((t1 - gapT) * fs));
    const leadPat = rnd16(R(0.3, 0.7)), leadDeg = Array.from({ length: 16 }, () => pick([0, third, 7, 12, 10]));
    const slowPad = s === "ambient" || s === "break";
    let lp1 = 0, lp2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0, rl = 0, vph = 0, vn = 0;
    const vowel = pick([0, 1, 2]);
    const F = [[700, 1200], [350, 2200], [450, 850]][vowel];
    const bw = 90;
    const res = (fc: number) => { const rr = Math.exp((-Math.PI * bw) / fs); return [2 * rr * Math.cos((2 * Math.PI * fc) / fs), -rr * rr, 1 - rr] as const; };
    const [a1, a2, ag] = res(F[0]), [b1, b2, bg] = res(F[1]);
    const riser = s === "build" && riserOn, riserG = R(0.12, 0.4);
    const syl = R(2.5, 5), vf = hz(root + 24 + pick([0, 7, 12]));
    for (let i = i0; i < i1; i++) {
      const t = i / fs, lt = Math.max(0, t - t0), q = lt / (t1 - t0);
      let x = 0;
      if (meloHere > 0) {
        const cr = prog[Math.floor(lt / bar / chordBars) % 4];
        const f0 = hz(root + 24 + cr);
        const saw = (f: number) => { const p = t * f; return 2 * (p - Math.floor(p)) - 1; };
        const pad = (saw(f0) + saw(f0 * 1.004) + saw(f0 * Math.pow(2, third / 12)) + saw(f0 * Math.pow(2, 7 / 12))) * 0.12;
        const cut = padBright * (s === "build" ? 1 + 3 * q : full ? 2.2 : 1);
        lp1 += (pad - lp1) * Math.min(0.9, cut);
        x += lp1 * meloHere * (slowPad ? 0.9 : 0.55);
        const k = Math.floor((lt / beat) * 4) % 16;
        if (leadPat[k] && !(s === "ambient" && k % 4)) {
          const np = (lt / beat) * 4 - Math.floor((lt / beat) * 4);
          const v = saw(hz(root + 36 + cr + leadDeg[k])) * Math.exp(-np * (slowPad ? 1.5 : 3)) * Math.min(1, np * 40);
          const v2 = full ? Math.tanh(v * dist) : v;
          lp2 += (v2 - lp2) * (full ? 0.6 : 0.3);
          x += lp2 * meloHere * (full ? 0.3 : 0.22) * leadPat[k];
        }
      }
      if (vocalHere) {
        const ph0 = lt * syl, on = Math.sin(lt * 0.9 + 1) > -0.4 ? 1 : 0;
        const amp = on * Math.pow(Math.max(0, Math.sin(Math.PI * (ph0 - Math.floor(ph0)))), 0.7);
        vph += (vf * (1 + 0.012 * Math.sin(lt * 34) + 0.08 * Math.sin(Math.floor(ph0) * 12.9))) / fs;
        vn = 2 * (vph - Math.floor(vph)) - 1 + (r() - 0.5) * 0.2;
        const e = vn * amp;
        const y = ag * e * 6 + a1 * y1 + a2 * y2; y2 = y1; y1 = y;
        const z = bg * e * 4 + b1 * z1 + b2 * z2; z2 = z1; z1 = z;
        x += (y + z) * 0.35;
      }
      tonal[i] += x;
      if (riser) {
        const n = r() * 2 - 1;
        rl += (n - rl) * (0.05 + 0.85 * q * q);
        noise[i] += (rl * (0.4 + 0.6 * q) + 0.3 * Math.sin(2 * Math.PI * t * 0 + 2 * Math.PI * (200 * lt + (900 * lt * lt) / (t1 - t0))) * q) * riserG * q * 1.6;
      }
    }
    if (full && P(0.6)) for (let i = i0; i < Math.min(N, i0 + 1.6 * fs); i++) noise[i] += (r() - 0.5) * 0.7 * Math.exp(-(i - i0) / fs * 2.4);

    // ---------------------------------------------------------------- labels
    const nD = (genre === "techno" || genre === "dnb" ? 0.75 : 0.6) + perc.filter((v) => v).length * 0.03 * Math.min(1, percG * 3);
    for (let st = Math.floor(t0 / STEP); st < Math.min(labels.length / LABELS, Math.ceil(t1 / STEP)); st++) {
      const t = st * STEP + STEP * 0.5;
      if (t < t0 || t >= t1) continue;
      const q = (t - t0) / (t1 - t0);
      const o = st * LABELS;
      const beats = hasKick ? 1 : s === "build" ? 0.55 : 0;
      const sec = s === "silence" ? 0 : s === "ambient" || ((s === "intro" || s === "outro") && !hasKick) ? 1 : s === "intro" || s === "groove" || s === "outro" ? 2 : s === "build" ? 3 : s === "drop" ? 4 : 5;
      labels[o] = sec;
      labels[o + 1] = s === "build" ? 0.4 + 0.6 * q : s === "break" ? 0.2 + (next === "build" || toDrop ? 0.2 * q : 0) : s === "groove" ? 0.12 : s === "drop" ? 0.05 : 0.05;
      labels[o + 2] = toDrop && t1 - t < 4 && s !== "groove" ? 1 : 0;
      labels[o + 3] = s === "silence" ? 0 : s === "ambient" ? 0.15 : s === "intro" || s === "outro" ? 0.4 : s === "groove" ? 0.6 : s === "break" ? 0.28 : s === "build" ? 0.4 + 0.35 * q : 0.9 + 0.1 * Math.min(1, dist / 5);
      labels[o + 4] = s === "silence" ? 0 : (1 - human) * (1 - variation) * (beats > 0 ? 1 : 0.35);
      labels[o + 5] = s === "silence" ? 0 : Math.min(1, beats * nD * (s === "intro" || s === "outro" ? 0.7 : 1) * 1.15);
      labels[o + 6] = Math.min(1, meloHere * (hasKick ? 0.85 : 1.05));
      labels[o + 7] = vocalHere ? 1 : 0;
      labels[o + 8] = full ? Math.min(1, dist / 7) : s === "groove" ? Math.min(0.5, dist / 16) + (kdist > 3 ? 0.1 : 0) : s === "build" ? 0.3 * q : 0;
    }
  }

  // ---------------------------------------------------------------- mix: sidechain, room, tone, limiter, noise
  const pcm = new Float32Array(N);
  const sc = P(0.6) ? R(0.2, 0.8) : 0, hiG = R(0.5, 1.5), loG = R(0.6, 1.4), verb = R(0, 0.25), dl = Math.floor(R(0.03, 0.08) * fs);
  const drive = R(0.7, 2.6), floor = Math.pow(10, R(-75, -45) / 20), out = Math.pow(10, R(-24, -1) / 20);
  let duck = 0, lo = 0;
  for (let i = 0; i < N; i++) {
    duck = Math.max(Math.min(1, Math.abs(drums[i]) * 1.5), duck * (1 - 6 / fs));
    let x = drums[i] * 0.8 + (bassB[i] + tonal[i]) * (1 - sc * duck) + noise[i];
    lo += (x - lo) * 0.045;
    x = lo * loG + (x - lo) * hiG;
    if (i > dl) x += pcm[i - dl] * verb;
    pcm[i] = Math.tanh(x * drive) / Math.max(1, drive * 0.7);
  }
  for (let i = 0; i < N; i++) pcm[i] = pcm[i] * out + (r() - 0.5) * floor * out;
  return { rate: fs, pcm, labels, steps: labels.length / LABELS, bpm, genre, drops, breaths, claps, firstBeat: lead };
}
