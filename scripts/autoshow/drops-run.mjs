// node drops-run.mjs <work folder> <tag> [worker] [workers] [stride]: the live engine over the real songs
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync } from "node:fs";
const [here, tag, w = "0", W = "1", stride = "1"] = process.argv.slice(2);
const { AutoShow } = await import("../../src/auto/auto.ts"), T = await import("../../src/auto/types.ts");
const ref = JSON.parse(readFileSync(here + "/ref.json", "utf8")), out = [];
for (let k = +w * +stride; k < ref.length; k += +W * +stride) {
  const b = execFileSync("ffmpeg", ["-v", "error", "-i", ref[k].path, "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], { maxBuffer: 2 ** 30 });
  const pcm = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const auto = new AutoShow({ ...T.applyShowType(T.defaultParams(), "festival"), learn: false }, 4), d = auto.director;
  auto.patch({ fixtures: [], elementCount: 0 }, []);
  auto.handle({ t: "auto.audio", rate: 48000 }); auto.handle({ t: "auto.run", on: true });
  const ev = [], o = new Float32Array(0), n = Math.floor(pcm.length / 800); let last = "", drops = 0;
  for (let i = 0; i < n; i++) {
    const t = i / 60;
    auto.feed(pcm.subarray(i * 800, i * 800 + 800), t); auto.render(o, t, 1 / 60);
    if (d.drops !== drops) { if (d.drops > drops) ev.push([+t.toFixed(2), "HIT"]); drops = d.drops; }
    if (d.section !== last) { last = d.section; ev.push([+t.toFixed(2), last]); }
  }
  out.push({ i: k, ev, bpm: +auto.analyzer.bpm.toFixed(1) });
}
writeFileSync(`${here}/${tag}.${w}.json`, JSON.stringify(out));
