/** a song with a slow part that still has drums: loud groove, then a ballad (soft kick, snare, sub, pad), then loud again */
export function slowPcm(rate: number, plan: [kind: "slow" | "loud", seconds: number][], bpm = 128, drumsAt = 64): Float32Array {
  const n = plan.reduce((a, [, s]) => a + Math.round(s * rate), 0), out = new Float32Array(n), TAU = Math.PI * 2;
  let seed = 7;
  const noise = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  let o = 0, lp = 0;
  for (const [kind, s] of plan) {
    const len = Math.round(s * rate), beat = 60 / (kind === "loud" ? bpm : drumsAt), loud = kind === "loud";
    for (let i = 0; i < len; i++) {
      const t = i / rate, b = t / beat, k = Math.floor(b), tb = (b - k) * beat, chord = [55, 43.65, 65.4, 49][Math.floor(b / 4) % 4];
      const kickOn = loud || k % 2 === 0, snareOn = k % 2 === 1;
      let x = 0;
      if (kickOn) x += (loud ? 0.9 : 0.4) * Math.sin(TAU * (50 * tb - 3 * Math.exp(-tb * 40))) * Math.exp(-tb * (loud ? 8 : 12));
      if (snareOn) x += (loud ? 0.35 : 0.13) * noise() * Math.exp(-tb * 20);
      x += (loud ? 0.35 : 0.22) * Math.sin(TAU * chord * t) * (loud ? Math.min(1, tb * 8) : 1);
      let pad = 0;
      for (const m of [4, 5, 6]) pad += Math.sin(TAU * chord * m * t) + 0.4 * Math.sin(TAU * chord * m * 2.003 * t);
      x += pad * (loud ? 0.05 : 0.06);
      if (loud) { const h = (b * 2) % 1; x += 0.2 * noise() * Math.exp(-h * beat * 30) + 0.12 * Math.tanh(4 * Math.sin(TAU * chord * 8 * t)) * (Math.floor(b * 4) % 3 ? 1 : 0); }
      lp += (x - lp) * 0.7;
      out[o + i] = Math.tanh(lp) * 0.6;
    }
    o += len;
  }
  return out;
}
