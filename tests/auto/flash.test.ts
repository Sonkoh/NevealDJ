import assert from "node:assert/strict";
import { test } from "node:test";
import { burstOf, FLASHES, flashing, turns, type Burst } from "../../src/auto/flash.ts";
import { play, start, makeTrack } from "./sim.ts";

const burst = (kind: Burst["kind"], div: number, seed = 3): Burst => ({ kind, div, seed, wash: true, pixels: true, heads: true, white: false, rest: 0.4 });

test("strobes: no light flashes faster than the limit, everybody takes part and the room does not blink", () => {
  for (const kind of FLASHES) for (const div of [1, 2, 4]) for (const n of [1, 2, 3, 6, 16, 50, 96]) for (const bpm of [70, 128, 174]) for (const limit of [2, 4, 6]) {
    const b = burst(kind, div), bps = bpm / 60, count = new Array(n).fill(0), was = new Array(n).fill(false), dt = 0.002;
    let least = n, most = 0;
    for (let t = 0; t < 4; t += dt) {
      let on = 0;
      for (let i = 0; i < n; i++) { const f = flashing(b, i, n, n > 1 ? i / (n - 1) : 0.5, t * bps, bps, limit); if (f) on++; if (f && !was[i]) count[i]++; was[i] = f; }
      least = Math.min(least, on); most = Math.max(most, on);
    }
    const msg = `${kind} ${div} ${n} ${bpm} ${limit} ${count.slice(0, 6)} ${least}-${most}`;
    assert.ok(Math.max(...count) <= limit * 4 + 1, msg);
    assert.ok(Math.min(...count) >= 1, msg);
    if (n >= 16 && (kind === "scatter" || kind === "run")) assert.ok(most - least <= Math.ceil(n * 0.1), msg);
    assert.ok(turns(b, n, bps, limit).groups >= 1);
  }
});

test("strobes: they belong to the drop, its door and the end of the sentences, and the control switches them off", () => {
  const share = (section: string, strobe: number, up = 0): number => { let k = 0, n = 0; for (let b = 0; b < 256; b += 0.1, n++) if (burstOf({ section, beat: b, from: 0, up, heat: 0.7, strobe, lights: 20, wash: true, pixels: true, heads: true, seed: 5 })) k++; return k / n; };
  assert.equal(share("drop", 0), 0);
  assert.equal(share("calm", 1), 0);
  assert.equal(share("break", 1), 0);
  assert.ok(share("groove", 0.6) < 0.1 && share("groove", 0.6) > 0.02);
  assert.ok(share("drop", 0.6) > share("groove", 0.6) * 2 && share("drop", 1) < 0.5);
  assert.ok(share("build", 0.6, 0.9) > 0.95 && share("build", 0.6, 0.5) < 0.5 && share("build", 0.6, 0.1) === 0);
});

test("strobes: a rig without strobe lamps flashes in the drop, inside the limit of the room", () => {
  const tr = makeTrack(207, { genre: "festival" });
  const run = (strobe: number) => {
    const sim = start({ type: "festival", strobe, few: 0, roles: { heads: true, wash: true, pixels: true, strobes: false, blinders: false, lasers: false, screens: false, smoke: false } }, 5, tr), on: number[] = [];
    let flashes = 0, room = 0;
    play(sim, tr.drops[0] + 20, (t) => {
      const r = sim.auto.renderer!;
      room = Math.max(room, r.flashes);
      r.rig.fixtures.forEach((f, k) => { const v = r.level[f.e0]; if (on[k] === undefined) { if (v > 0.5) on[k] = t; } else if (v < 0.15) { if (t - on[k] < 0.16) flashes++; delete on[k]; } });
    });
    return { flashes, room };
  };
  const off = run(0), full = run(0.7), msg = JSON.stringify({ off, full });
  assert.ok(full.flashes > off.flashes + 80, msg);
  assert.ok(full.room <= 4, msg);
});
