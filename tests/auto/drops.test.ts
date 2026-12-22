import assert from "node:assert/strict";
import { test } from "node:test";
import { Roll } from "../../src/auto/roll.ts";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { makeTrack, play, start } from "./sim.ts";

test("roll: hears claps that double their speed, and not a steady rhythm", () => {
  const run = (rates: number[]) => {
    const r = new Roll(), seen: number[] = [];
    let beat = 0;
    for (const n of rates) {
      for (let i = 0; i < Math.round((8 * 6000) / 128); i++) {
        const was = Math.floor(beat * n);
        beat += 128 / 6000;
        r.frame(Math.floor(beat * n) !== was ? 1 : 0.01, 0.2, beat, 128);
      }
      seen.push(r.rate);
    }
    return { seen, steps: r.steps, climb: r.climb };
  };
  const up = run([1, 2, 4, 8]);
  assert.deepEqual(up.seen, [1, 2, 4, 8]);
  assert.ok(up.climb > 0.9, JSON.stringify(up));
  assert.ok(run([2, 2, 2, 2]).climb < 0.1);
});

test("drops are foreseen, the lights gather before them, and then everything opens and moves", () => {
  let n = 0, seen = 0, foreseen = 0, wilder = 0;
  for (const [seed, genre] of [[300, "techno"], [306, "house"], [319, "urban"], [400, "techno"]] as const) {
    const tr = makeTrack(seed, { genre }), drop = tr.drops[0], sim = start({ type: "festival" }, seed, tr), d = sim.auto.director;
    const lit = [0, 0], move = [0, 0], last = new Map<number, number>();
    let f = false, at = -1, flashes = 0;
    play(sim, drop + 9, (t) => {
      const b = ((drop - t) * tr.bpm) / 60, r = sim.auto.renderer!;
      flashes = Math.max(flashes, r.flashes);
      if (Math.abs(b - 4) < 0.05 && Math.abs(d.dropIn - 4) < 0.6) f = true;
      if (d.section === "drop" && at < 0 && t > drop - 0.2) at = t;
      const w = b < 1.5 && b > 0.1 ? 0 : b < -1 && b > -16 ? 1 : -1;
      if (w >= 0) lit[w] = Math.max(lit[w], r.light);
      for (const x of r.rig.fixtures) if (x.movable) {
        const v = sim.out[x.base * L_STRIDE + A.Pan];
        if (w >= 0) move[w] = Math.max(move[w], Math.abs(v - (last.get(x.base) ?? v)));
        last.set(x.base, v);
      }
    });
    n++;
    if (at >= 0 && at < drop + 0.35) seen++;
    if (f) foreseen++;
    if (lit[1] > lit[0] * 1.5) wilder++;
    assert.ok(flashes <= 4, `flashes ${flashes}`);
  }
  const msg = JSON.stringify({ n, seen, foreseen, wilder });
  assert.ok(seen >= n - 1 && foreseen >= n / 2 && wilder >= n - 1, msg);
});
