// @ts-nocheck -- node script
/** node scripts/autoshow/dataset.ts <firstSeed> <count> <outFile> : features + labels of synthetic tracks (float32) */
import { writeFileSync } from "node:fs";
import { Analyzer, FEATURES } from "../../src/auto/analyzer.ts";
import { LABELS, makeTrack } from "../../src/auto/synth.ts";

const [first, count, out] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const parts: Float32Array[] = [];
let tempoOk = 0, tempoN = 0, phaseErr = 0;
for (let s = first; s < first + count; s++) {
  const tr = makeTrack(s);
  const an = new Analyzer(tr.rate);
  // the show type tells the analyzer which tempo to expect; half of the tracks train without that hint
  if (s % 2) an.tempoPrior = { techno: 132, house: 123, festival: 128, dnb: 173, urban: 94, live: 118, ambient: 95 }[tr.genre] ?? 124;
  const rows = new Float32Array(1 + tr.steps * (FEATURES + LABELS));
  let n = 0, ok = 0, oct = 0, seen = 0, pe = 0, pn = 0;
  an.push(tr.pcm, () => {
    if (an.featuresReady && n < tr.steps) {
      const o = 1 + n * (FEATURES + LABELS);
      rows.set(an.features, o);
      rows.set(tr.labels.subarray(n * LABELS, (n + 1) * LABELS), o + FEATURES);
      n++;
      if (an.time > 15 && [2, 4].includes(tr.labels[(n - 1) * LABELS])) {
        seen++;
        const q = an.bpm / tr.bpm;
        if (Math.abs(q - 1) < 0.02) {
          ok++;
          const b = (an.time - tr.firstBeat) / (60 / tr.bpm), e = b - an.beatPos;
          pe += Math.abs(e - Math.round(e)) * (60000 / tr.bpm); pn++;
        } else if (Math.abs(q - 2) < 0.04 || Math.abs(q - 0.5) < 0.01) oct++;
      }
    }
  });
  rows[0] = n;
  parts.push(rows.subarray(0, 1 + n * (FEATURES + LABELS)));
  if (seen > 20) { tempoN++; if (ok / seen > 0.7) { tempoOk++; phaseErr += pe / pn; } }
  if (process.argv[5]) console.log(s, tr.genre, tr.bpm.toFixed(1), "ok", (ok / seen).toFixed(2), "oct", (oct / seen).toFixed(2), "phase ms", (pe / pn).toFixed(0), "conf", an.confidence.toFixed(2), "last", an.bpm.toFixed(1));
}
const total = parts.reduce((a, p) => a + p.length, 0);
const all = new Float32Array(total);
let o = 0;
for (const p of parts) { all.set(p, o); o += p.length; }
writeFileSync(out, Buffer.from(all.buffer));
console.log(`tracks ${count} tempo ${tempoOk}/${tempoN} phase ${(phaseErr / tempoOk).toFixed(0)} ms`);
