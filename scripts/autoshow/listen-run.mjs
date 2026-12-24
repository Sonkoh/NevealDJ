// node listen-run.mjs <work folder> <tag> [worker] [workers] [stride] [auto]: the whole engine over the real songs, never heard before; what it announces and when
import { execFileSync } from "node:child_process"; import { readFileSync, writeFileSync } from "node:fs"; import os from "node:os";
os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
const [here, tag, w = "0", W = "1", stride = "1", hand] = process.argv.slice(2);
const { AutoShow } = await import("../../src/auto/auto.ts"), T = await import("../../src/auto/types.ts");
const step = +stride || 1, inv = JSON.parse(readFileSync(here + "/inv.json", "utf8")), out = [], S = ["silence", "calm", "groove", "build", "drop", "break"];
for (let k = +w * step; k < inv.length; k += +W * step) {
  if (inv[k].d > 900 || (stride === "exam" && !inv[k].exam)) continue;
  let b; try { b = execFileSync("ffmpeg", ["-v", "error", "-t", "330", "-i", inv[k].path, "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], { maxBuffer: 2 ** 30, stdio: ["ignore", "pipe", "ignore"] }); } catch { continue; }
  const pcm = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)));
  const auto = new AutoShow({ ...T.applyShowType(T.defaultParams(), "festival"), learn: false, auto: hand === "auto" }, 4), d = auto.director;
  auto.patch({ fixtures: [], elementCount: 0 }, []);
  auto.handle({ t: "auto.audio", rate: 48000 }); auto.handle({ t: "auto.run", on: true });
  const rows = [], hits = [], o = new Float32Array(0), n = Math.floor(pcm.length / 800); let drops = 0;
  for (let i = 0; i < n; i++) {
    const t = i / 60;
    auto.feed(pcm.subarray(i * 800, i * 800 + 800), t); auto.render(o, t, 1 / 60);
    if (d.drops !== drops) { if (d.drops > drops) hits.push(+t.toFixed(2)); drops = d.drops; }
    if (i % 12 === 0) rows.push([+t.toFixed(2), +auto.analyzer.beatPos.toFixed(2), +d.dropIn.toFixed(2), +(d.dropP ?? (d.dropIn > 0 ? 1 : 0)).toFixed(2), S.indexOf(d.section), S.indexOf(d.play), +d.heat.toFixed(2), +(auto.foresight?.club ?? 0.5).toFixed(2), +d.hold.toFixed(2), +d.params.strobe.toFixed(2)]);
  }
  out.push({ i: k, hits, rows });
}
writeFileSync(`${here}/${tag}.${w}.json`, JSON.stringify(out));
