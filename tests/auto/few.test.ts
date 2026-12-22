import assert from "node:assert/strict";
import { test } from "node:test";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { makeTrack, play, start } from "./sim.ts";

const tr = makeTrack(207, { genre: "festival" });

/** share of the time with 1-5 moving lights on, and how far the lit ones travel in those moments */
function watch(params: Parameters<typeof start>[0], seed: number) {
  const sim = start({ type: "festival", ...params }, seed, tr), last = new Map<number, [number, number]>();
  let few = 0, n = 0, long = 0, run = 0, travel = 0, fast = 0, asked = 0, most = 0;
  play(sim, 74, () => {
    const r = sim.auto.renderer!, d = sim.auto.director;
    let on = 0;
    for (const f of r.rig.fixtures) {
      if (!f.movable) continue;
      let v = 0;
      for (let e = f.e0; e < f.e1; e++) v = Math.max(v, r.shown[e]);
      const o = f.base * L_STRIDE, now: [number, number] = [sim.out[o + A.Pan], sim.out[o + A.Tilt]], was = last.get(f.base);
      if (v > 0.15) on++;
      if (v > 0.3 && was && run > 60) {
        const m = Math.max(Math.abs(now[0] - was[0]), Math.abs(now[1] - was[1]));
        travel += m;
        if (d.quiet > 0.8) fast = Math.max(fast, m * 60);
      }
      last.set(f.base, now);
    }
    n++;
    const is = on > 0 && on <= 5;
    if (is) few++;
    run = is ? run + 1 : 0;
    long = Math.max(long, run);
    if (d.few > 0 && d.section !== "build") { asked++; most = Math.max(most, d.few); }
  });
  return { few: few / n, long: long / 60, travel, fast, asked, most };
}

test("few lights: a couple of beams stay on and travel, for whole phrases", () => {
  for (const symmetry of [0, 1]) {
    const a = watch({ few: 1, symmetry }, 4), msg = JSON.stringify(a);
    assert.ok(a.few > 0.2, msg);
    assert.ok(a.long > 3, msg);
    assert.ok(a.travel > 60, "they move: " + msg);
    assert.ok(a.fast < 70, "calm ones move slowly: " + msg);
    assert.ok(a.most <= 4, msg);
  }
});

test("few lights: never with the control at zero or in a show without darkness", () => {
  assert.equal(watch({ few: 0 }, 4).asked, 0);
  assert.equal(watch({ few: 1, darkness: 0 }, 4).asked, 0);
});
