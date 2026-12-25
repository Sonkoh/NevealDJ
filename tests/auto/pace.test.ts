import assert from "node:assert/strict";
import { test } from "node:test";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { panTiltDir } from "../../src/viz/kinematics.ts";
import { makeTrack, play, start } from "./sim.ts";

test("a lit beam never runs: one cruising speed through scenes, looks, hits and drops, and it brakes softly", () => {
  for (const [genre, seed, auto] of [["festival", 207, true], ["techno", 11, true], ["house", 11, false], ["festival", 3, false]] as const) {
    const tr = makeTrack(seed, { genre }), sim = start({ type: genre, auto }, 5, tr);
    const last = new Map<number, { q: number[]; v: number; lit: boolean }>();
    let worst = 0, jerk = 0, sum = 0, n = 0, runs = 0, closed = 0, all = 0;
    play(sim, tr.drops[0] + 20, (t, dt) => {
      const r = sim.auto.renderer!, d = sim.auto.director;
      assert.ok(d.params.inhuman <= 0.9, "AUTO does not let everything loose by itself");
      r.rig.fixtures.forEach((f, k) => {
        if (f.role !== "heads" || !f.movable) return;
        const o = f.base * L_STRIDE, q = [0, 0, 0], was = last.get(k), lit = sim.out[o + A.Dimmer] > 0.08;
        panTiltDir(sim.out[o + A.Pan], sim.out[o + A.Tilt], q);
        const v = was ? (Math.acos(Math.min(1, q[0] * was.q[0] + q[1] * was.q[1] + q[2] * was.q[2])) * 180) / Math.PI / dt : 0;
        if (t > 4) { all++; if (r.level[f.e0] < 0.02 && r.move[k] === 3) closed++; }
        if (was && lit && was.lit && t > 4) {
          worst = Math.max(worst, v); jerk = Math.max(jerk, Math.abs(v - was.v));
          if (v > 100) runs++;
          if (d.play === "drop") { sum += v; n++; }
        }
        last.set(k, { q, v, lit });
      });
    });
    const msg = `${genre} ${seed} ${JSON.stringify({ worst, jerk, runs, drop: sum / n, closed: closed / all })}`;
    assert.ok(worst < 105, msg);
    assert.ok(jerk < 40, msg);
    // and it is not paid with stillness, nor with dark lights
    assert.ok(sum / n > 18, msg);
    assert.ok(closed / all < 0.1, msg);
  }
});
