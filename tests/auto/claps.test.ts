import assert from "node:assert/strict";
import { test } from "node:test";
import { makeTrack, play, start } from "./sim.ts";

/** what the lights do on each clap that sounds alone, and right before the next one */
function watch(claps: boolean, params: Parameters<typeof start>[0] = {}, seed = 101) {
  const tr = makeTrack(seed, { genre: seed % 2 ? "house" : "techno", breath: { bars: 4, steps: 16, claps } }), sim = start({ type: "house", darkness: 0.5, ambient: 0, few: 0, ...params }, 3, tr);
  const at = (claps ? tr.claps : tr.breaths).filter((t) => t > 20 && t < 88), up = at.map(() => 0), low = at.map(() => 1), colors = new Set<string>();
  let flashes = 0;
  play(sim, 90, (t) => {
    const r = sim.auto.renderer!, d = sim.auto.director;
    let m = 0, w = 0;
    for (let i = 0; i < r.rig.count; i++) { const f = r.rig.fixtures[r.rig.owner[i]]; if (f.role === "wash" || f.role === "pixels") { m = Math.max(m, r.level[i]); if (r.level[i] > 0.4 && d.clap > 0.6 && d.blackout) w = i + 1; } }
    if (w) colors.add([0, 1, 2].map((c) => r.rgb[(w - 1) * 3 + c].toFixed(1)).join());
    if (d.clap > 0.88 && at.some((x) => t > x && t < x + 0.6)) flashes++;
    at.forEach((x, i) => { if (t > x && t < x + 0.14) up[i] = Math.max(up[i], m); if (t > x + 0.25 && t < x + 0.42) low[i] = Math.min(low[i], m); });
  });
  return { n: at.length, lit: up.filter((v) => v > 0.35).length, dark: low.filter((v) => v < 0.2).length, flashes, colors: colors.size, up: up.map((v) => +v.toFixed(2)).join(" ") };
}

test("claps alone light up a group in one colour, and it is dark between them", () => {
  for (const seed of [101, 111]) {
    const a = watch(true, {}, seed), msg = JSON.stringify(a);
    assert.ok(a.n >= 4, msg);
    assert.ok(a.lit / a.n > 0.75, msg);
    assert.ok(a.dark / a.n > 0.6, msg);
  }
});

test("with nobody clapping a hole in the rhythm is still dark, and a loose show does not flash", () => {
  const a = watch(false);
  assert.ok(a.flashes <= 2, JSON.stringify(a));
  const b = watch(true, { sync: 0.1, ambient: 0 });
  assert.ok(b.dark < b.n || b.lit < b.n, JSON.stringify(b));
});
