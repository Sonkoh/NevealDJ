import assert from "node:assert/strict";
import { test } from "node:test";
import { makeTrack, play, start } from "./sim.ts";

test("energy: an active rhythm never freezes, has real black and strikes after it; calm music does not dance", () => {
  for (const genre of ["festival", "techno", "house"] as const) {
    const tr = makeTrack(11, { genre }), drop = tr.drops[0], sim = start({ type: genre }, 4, tr), d = sim.auto.director;
    const last: number[] = [], speeds: number[] = [];
    let cuts = 0, was = false, slams = 0, still = 0, worst = 0, move = 0, n = 0, flashes = 0;
    let pan: Float32Array | null = null, tilt: Float32Array | null = null;
    play(sim, drop + 24, (t) => {
      const r = sim.auto.renderer!, heads = r.rig.fixtures.filter((f) => f.role === "heads");
      let v = 0;
      if (pan && tilt) for (const f of heads) { const k = r.rig.fixtures.indexOf(f); if (r.level[f.e0] > 0.08) v = Math.max(v, Math.abs(r.pan[k] - pan[k]) * 60, Math.abs(r.tilt[k] - tilt[k]) * 60); }
      pan = r.pan.slice(); tilt = r.tilt.slice();
      flashes = Math.max(flashes, r.flashes);
      last.push(heads.reduce((s, f) => s + r.level[f.e0], 0) / heads.length); speeds.push(v);
      if (last.length > 120) { last.shift(); speeds.shift(); }
      if (d.cutting && !was) { cuts++; }
      if (d.cutting && was && d.blackout) assert.ok(d.slam < 0.5);
      if (!d.cutting && was && d.slam > 0.5) slams++;
      was = d.cutting;
      if (t < 12 || (d.play !== "drop" && d.play !== "groove")) { still = 0; return; }
      move += v; n++;
      const flat = Math.max(...last) - Math.min(...last) < 0.3 && speeds.reduce((a, b) => a + b, 0) / speeds.length < 25;
      still = flat ? still + 1 / 60 : 0;
      worst = Math.max(worst, still);
    });
    const msg = `${genre} ${JSON.stringify({ worst, cuts, slams, move: move / n, flashes })}`;
    assert.ok(worst < 4, msg);
    assert.ok(cuts >= 2 && slams >= 2, msg);
    assert.ok(move / n > 20, msg);
    assert.ok(flashes <= 4, msg);
  }
  const calm = start({ type: "festival" }, 5, makeTrack(1, { genre: "ambient" }));
  play(calm, 50, () => assert.ok(!calm.auto.director.cutting));
});
