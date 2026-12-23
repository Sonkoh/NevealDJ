// node drops-dump.mjs <work folder> [worker] [workers]: what the drop detector sees at every candidate, for drops-fit.py
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync } from "node:fs";
const [here, w = "0", W = "1"] = process.argv.slice(2);
const { Analyzer } = await import("../../src/auto/analyzer.ts");
const ref = JSON.parse(readFileSync(here + "/ref.json", "utf8")), out = [];
for (let k = +w; k < ref.length; k += +W) {
  const b = execFileSync("ffmpeg", ["-v", "error", "-i", ref[k].path, "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], { maxBuffer: 2 ** 30 });
  const a = new Analyzer(48000); a.tempoPrior = 128; a.drops.training = true;
  a.push(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), () => { const f = a.drops; if (f.look >= 0) out.push([k, +a.time.toFixed(2), f.look, ...Array.from(f.x, (v) => +v.toFixed(4))]); });
}
writeFileSync(`${here}/c.${w}.json`, JSON.stringify(out));
