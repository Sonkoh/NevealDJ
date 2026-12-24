import assert from "node:assert/strict";
import { test } from "node:test";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { panTiltDir } from "../../src/viz/kinematics.ts";
import { makeTrack, play, start } from "./sim.ts";

test("from one scene to another the heads travel with the light off, and never all at once", () => {
  for (const [seed, genre, sync] of [[21, "house", 0.85], [11, "techno", 0.85], [3, "festival", 0.3]] as const) {
    const tr = makeTrack(seed, { genre }), sim = start({ type: genre, sync, few: 0 }, seed, tr), d = sim.auto.director;
    const last = new Map<number, { q: number[]; run: number }>();
    let races = 0, scenes = 0, no = -1, out = 0, worst = 0;
    play(sim, 110, (t, dt) => {
      if (d.sceneNo !== no) { no = d.sceneNo; scenes++; }
      const r = sim.auto.renderer!;
      let lit = 0;
      for (const f of r.rig.fixtures) {
        const o = f.base * L_STRIDE, v = sim.out[o + A.Dimmer];
        if (v > 0.05) lit++;
        if (!f.movable) continue;
        const q = [0, 0, 0], was = last.get(f.base);
        panTiltDir(sim.out[o + A.Pan], sim.out[o + A.Tilt], q);
        const deg = was ? (Math.acos(Math.min(1, q[0] * was.q[0] + q[1] * was.q[1] + q[2] * was.q[2])) * 180) / Math.PI : 0;
        // the explosion of a drop is the only place for that
        const run = v > 0.08 && deg / dt > 100 && d.rage < 0.05 && d.hit < 0.05 && t > 5 ? (was?.run ?? 0) + deg : 0;
        if (run === 0 && was && was.run > 15) races++;
        last.set(f.base, { q, run });
      }
      out = lit === 0 && d.section === "groove" && !d.blackout && t > 5 ? out + dt : 0;
      worst = Math.max(worst, out);
    });
    assert.ok(scenes > 5);
    assert.ok(races <= scenes, `${genre}: ${races} races in ${scenes} scenes`);
    assert.ok(worst < 1, `${genre}: ${worst} s without any light`);
  }
});
