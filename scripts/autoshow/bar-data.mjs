// clues of the bar position with the right answer, from synthetic tracks. usage: node bar-data.mjs from to out.bin
import { writeFileSync } from "node:fs";
import { Analyzer } from "../../src/auto/analyzer.ts";
import { BAR_INPUTS } from "../../src/auto/downbeat.ts";
import { makeTrack } from "../../src/auto/synth.ts";
const [from, to] = process.argv.slice(2, 4).map(Number), out = [];
const G = ["techno", "house", "festival", "dnb", "urban", "live"], BPM = { techno: 132, house: 123, festival: 128, dnb: 173, urban: 95, live: 118 };
for (let s = from; s < to; s++) {
  const genre = G[s % 6], tr = makeTrack(s, { genre }), a = new Analyzer(tr.rate), hop = Math.round(tr.rate / 100);
  a.tempoPrior = BPM[genre];
  const n = Math.min(tr.pcm.length, 90 * tr.rate);
  let was = 0, truth = -1, same = 0;
  for (let i = Math.round((s % 7) * 0.31 * tr.rate); i + hop < n; i += hop) {
    a.push(tr.pcm.subarray(i, i + hop));
    const h = Math.floor(a.beatPos * 2);
    if (h === was) continue;
    was = h;
    const real = (((i + hop) / tr.rate - tr.firstBeat) * tr.bpm) / 30, d = a.beatPos * 2 - real, k = ((Math.round(d) % 8) + 8) % 8;
    same = k === truth && Math.abs(d - Math.round(d)) < 0.25 ? same + 1 : 0;
    truth = k;
    if (same > 12 && h % 5 === 0) out.push(s, k, ...a.bar.acc);
  }
}
writeFileSync(process.argv[4], Buffer.from(new Float32Array(out).buffer));
console.log(from, to, out.length / (BAR_INPUTS + 2));
