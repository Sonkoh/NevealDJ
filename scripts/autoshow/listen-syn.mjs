// node listen-syn.mjs <work folder> <worker> <workers> <count>: synthetic tracks heard like listen-dump.mjs, for the kinds of music that are missing among the real songs
import { writeFileSync } from "node:fs"; import os from "node:os";
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const [here, w, W, count] = process.argv.slice(2);
const { Analyzer } = await import("../../src/auto/analyzer.ts"), { Ear } = await import("../../src/auto/ear.ts"), { makeTrack } = await import("../../src/auto/synth.ts"), { pack, RAW } = await import("../../src/auto/foresight.ts");
const G = ["techno", "dnb", "festival", "urban", "live", "ambient", "house"], meta = [];
for (let k = +w; k < +count; k += +W) {
  const genre = G[k % 7], tr = makeTrack(70000 + k, { genre }), a = new Analyzer(tr.rate), ear = new Ear(), row = new Float32Array(RAW), out = [];
  a.tempoPrior = 124; let fired = false;
  a.push(tr.pcm, () => { if (a.drops.fired) fired = true; if (!a.featuresReady) return; ear.run(a.features); pack(a, ear, fired, row); out.push(...row); fired = false; });
  writeFileSync(`${here}/raw.${5000 + k}.bin`, Buffer.from(new Float32Array(out).buffer));
  const lv = []; for (let i = 1; i < tr.steps; i++) { const s = tr.labels[i * 9], p = tr.labels[(i - 1) * 9]; if ((p === 2 || p === 4) && (s === 5 || s === 3)) lv.push(i * 0.2); }
  meta.push({ k: 5000 + k, genre, drops: tr.drops, lv });
}
writeFileSync(`${here}/syn.${w}.json`, JSON.stringify(meta));
