import assert from "node:assert/strict";
import { test } from "node:test";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { panTiltDir } from "../../src/viz/kinematics.ts";
import { makeTrack, play, start } from "./sim.ts";

test("beams reach the audience, and move up and down as well as from side to side", () => {
  for (const [seed, genre] of [[3, "festival"], [21, "house"], [11, "techno"]] as const) {
    const tr = makeTrack(seed, { genre }), sim = start({ type: genre, focus: 0.65 }, seed, tr), last = new Map<number, number[]>();
    let n = 0, crowd = 0, up = 0, side = 0;
    const heights: number[] = [];
    play(sim, 110, (t) => {
      for (const f of sim.auto.renderer!.rig.fixtures) {
        const o = f.base * L_STRIDE;
        if (f.role !== "heads" || t < 5 || sim.out[o + A.Dimmer] < 0.08) { last.delete(f.base); continue; }
        const v = [0, 0, 0];
        panTiltDir(sim.out[o + A.Pan], sim.out[o + A.Tilt], v);
        // hung heads: rotated 180 degrees about X
        const d = [v[0], -v[1], -v[2]], k = d[1] < 0 ? (f.y - 1.7) / -d[1] : 1e9, z = f.z + d[2] * k, was = last.get(f.base);
        n++;
        if (Math.abs(f.x + d[0] * k) < 11 && z > 3 && z < 17) crowd++;
        const e = (Math.asin(d[1]) * 180) / Math.PI, a = (Math.atan2(d[0], Math.max(0.2, d[2])) * 180) / Math.PI;
        heights.push(e);
        if (was) { up += Math.abs(e - was[0]); side += Math.abs(a - was[1]); }
        last.set(f.base, [e, a]);
      }
    });
    heights.sort((a, b) => a - b);
    const range = heights[Math.floor(n * 0.9)] - heights[Math.floor(n * 0.1)], msg = `${genre}: audience ${crowd / n}, range ${range}, vertical ${up / side}`;
    console.log(msg);
    assert.ok(crowd / n > 0.2 && range > 25 && up > side * 0.25, msg);
  }
});
