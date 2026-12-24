// node bar-real.mjs <work folder> <worker> <workers>: clues of the bar position in real songs. A drop falls on the "1", so the drops (exact places in ref.json) give the answer
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync } from "node:fs"; import os from "node:os";
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const { Analyzer } = await import("../../src/auto/analyzer.ts");
const [here, w, W] = process.argv.slice(2), ref = JSON.parse(readFileSync(here + "/ref.json", "utf8")), out = []; let used = 0;
for (let k = +w; k < ref.length; k += +W) {
  const r = ref[k]; if (!r.exact.length || r.d > 900) continue;
  const raw = readFileSync(`${here}/raw.${r.i}.bin`), rows = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), tempos = [];
  for (let i = 60 * 63; i < rows.length; i += 63) if (rows[i + 4] > 0.4) tempos.push(rows[i + 3]);
  tempos.sort((a, b) => a - b);
  let bpm = tempos[tempos.length >> 1]; if (!bpm) continue;
  if (Math.abs(bpm - Math.round(bpm)) < 0.3) bpm = Math.round(bpm);
  // the drops that agree with each other about the bar
  const bars = (a, b) => { const x = ((a - b) * bpm) / 240; return Math.abs(x - Math.round(x)) * 4 < 0.45; };
  const best = r.exact.map((a) => r.exact.filter((b) => bars(a, b))).reduce((a, b) => (b.length > a.length ? b : a));
  if (r.exact.length > 1 && best.length < 2) continue;
  const b = execFileSync("ffmpeg", ["-v", "error", "-i", r.path, "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], { maxBuffer: 2 ** 30, stdio: ["ignore", "pipe", "ignore"] }), pcm = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
  const a = new Analyzer(48000), hop = 480; a.tempoPrior = 124; used++;
  let was = 0, truth = -1, same = 0;
  for (let i = 0; i + hop < pcm.length; i += hop) {
    a.push(pcm.subarray(i, i + hop));
    const h = Math.floor(a.beatPos * 2); if (h === was) continue; was = h;
    const t = (i + hop) / 48000, T = best.reduce((p, q) => (Math.abs(q - t) < Math.abs(p - t) ? q : p)), d = a.beatPos * 2 - ((t - T) * bpm) / 30, q = ((Math.round(d) % 8) + 8) % 8;
    same = q === truth && Math.abs(d - Math.round(d)) < 0.3 ? same + 1 : 0; truth = q;
    if (same > 12 && h % 5 === 0 && Math.abs(t - T) < 100) out.push(100000 + r.i, q, a.bar.offset, t - T, ...a.bar.acc);
  }
}
writeFileSync(`${here}/barreal.${w}.bin`, Buffer.from(new Float32Array(out).buffer)); console.log(w, used, "songs");
