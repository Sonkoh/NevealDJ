// node listen-dump.mjs <work folder> [worker] [workers]: what the analyzer and the ear hear 5 times per second in the songs of inv.json,
// live (nothing of the future), for listen-fit.py. The songs are only read. Needs ffmpeg.
import { execFileSync } from "node:child_process"; import { existsSync, readFileSync, writeFileSync } from "node:fs"; import os from "node:os";
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const [here, w = "0", W = "1"] = process.argv.slice(2);
const { Analyzer } = await import("../../src/auto/analyzer.ts"), { Ear } = await import("../../src/auto/ear.ts");
const list = JSON.parse(readFileSync(here + "/inv.json", "utf8"));
for (let k = +w; k < list.length; k += +W) {
  const file = `${here}/raw.${k}.bin`;
  if (existsSync(file) || list[k].d > 900) continue;
  let b; try { b = execFileSync("ffmpeg", ["-v", "error", "-i", list[k].path, "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], { maxBuffer: 2 ** 30, stdio: ["ignore", "pipe", "ignore"] }); } catch { console.log("no", k); continue; }
  const a = new Analyzer(48000), ear = new Ear(), out = [];
  a.tempoPrior = 124;
  let fired = 0;
  a.push(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3))), () => {
    if (a.drops.fired) fired = 1;
    if (!a.featuresReady) return;
    ear.run(a.features);
    out.push(a.time, a.beatPos, a.barOffset, a.bpm, a.confidence, a.drops.full ? 1 : 0, a.drops.held, a.drops.beating ? 1 : 0, a.roll.climb, a.roll.rate, a.roll.steps, Math.min(99, a.roll.since), fired, a.bar.certainty, ...a.raw, ...a.features, ...ear.sections, ...ear.values);
    fired = 0;
  });
  writeFileSync(file, Buffer.from(new Float32Array(out).buffer));
}
console.log("done", w);
