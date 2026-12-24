import assert from "node:assert/strict";
import { test } from "node:test";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { makeTrack, play, start } from "./sim.ts";

/** speed of the beams that are lit (degrees per second) and colours seen at once, out of the explosion of the drop */
function look(seed: number, genre: "festival" | "techno" | "house", inhuman?: number) {
  const sim = start({ type: genre, ambient: 0, few: 0, ...(inhuman === undefined ? {} : { inhuman }) }, 5, makeTrack(seed, { genre }));
  const last = new Map<number, [number, number]>();
  let move = 0, n = 0, colors = 0, frames = 0;
  play(sim, 70, (t) => {
    const r = sim.auto.renderer!, d = sim.auto.director, seen = new Set<string>();
    for (const f of r.rig.fixtures) {
      if (f.role !== "heads" && f.role !== "wash" && f.role !== "pixels") continue;
      const o = f.base * L_STRIDE, now: [number, number] = [sim.out[o + A.Pan], sim.out[o + A.Tilt]], was = last.get(f.base), v = r.shown[f.e0];
      last.set(f.base, now);
      if (v < 0.2 || t < 5 || d.rage > 0.3 || d.clapping) continue;
      if (f.movable && was) { move += Math.max(Math.abs(now[0] - was[0]), Math.abs(now[1] - was[1])) * 60; n++; }
      const c = [0, 1, 2].map((k) => r.rgb[f.e0 * 3 + k]), m = Math.max(...c, 1e-6);
      seen.add(c.map((x) => Math.round((x / m) * 2)).join());
    }
    if (seen.size) { colors += seen.size; frames++; }
  });
  return { move: move / Math.max(1, n), colors: colors / frames };
}

test("one clear idea at a time: lit beams move together without running, and few colours share the stage", () => {
  for (const [seed, genre] of [[207, "festival"], [210, "techno"], [216, "house"]] as const) {
    const a = look(seed, genre), msg = `${genre} ${JSON.stringify(a)}`;
    assert.ok(a.move > 12 && a.move < 75, msg);
    assert.ok(a.colors < 2.1, msg);
  }
  const wild = look(210, "techno", 1), calm = look(210, "techno");
  assert.ok(wild.move > calm.move * 1.5, `the top of the control still lets everything loose: ${JSON.stringify([wild, calm])}`);
});
