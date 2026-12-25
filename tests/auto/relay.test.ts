import assert from "node:assert/strict";
import { test } from "node:test";
import { makeTrack, play, rigFixtures, start } from "./sim.ts";

/** what is lit while the heads change place */
function watch(genre: "festival" | "techno", seed: number, onlyHeads = false) {
  const tr = makeTrack(seed, { genre }), sim = start({ type: genre, few: 0 }, 5, tr);
  if (onlyHeads) {
    const r = rigFixtures(), keep = r.fixtures.filter((f) => f.profileId === "neveal:beam-7r");
    sim.engine.handle({ t: "patch", fixtures: keep, profiles: r.profiles } as unknown as Parameters<typeof sim.engine.handle>[0]);
  }
  let relays = 0, was = 0, lit = 0, n = 0, travelLit = 0, dark = 0, worst = 0, most = 0, flashes = 0;
  play(sim, tr.drops[0] + 24, (t, dt) => {
    const r = sim.auto.renderer!, d = sim.auto.director, heads = r.rig.fixtures.map((_, k) => k).filter((k) => r.rig.fixtures[k].role === "heads");
    flashes = Math.max(flashes, r.flashes);
    // closed in the last frame and in this one: whoever travels gives no light
    const away = heads.filter((k) => r.move[k] === 3).length / heads.length;
    for (const k of heads) if (r.move[k] === 3 && was > 0.5 && r.level[r.rig.fixtures[k].e0] > 0.05) travelLit++;
    if (away > 0.5 && was <= 0.5 && t > 5) relays++;
    was = away; most = Math.max(most, away);
    if (t < 5 || d.blackout || d.clapping || (d.play !== "groove" && d.play !== "drop") || d.riff) { dark = 0; return; }
    const others = r.rig.fixtures.filter((f) => f.role === "wash" || f.role === "pixels"), v = others.length ? Math.max(...others.map((f) => r.level[f.e0])) : 0;
    if (away > 0.5 && r.cover > 0.5) { lit += v; n++; }
    dark = Math.max(v, ...heads.map((k) => r.level[r.rig.fixtures[k].e0])) < 0.02 ? dark + dt : 0;
    worst = Math.max(worst, dark);
  });
  return { relays, travelLit, light: lit / Math.max(1, n), n, worst, most, flashes };
}

test("relay: heads that change place are dark, and washes and bars hold the rhythm meanwhile", () => {
  for (const [genre, seed] of [["festival", 207], ["techno", 11]] as const) {
    const a = watch(genre, seed), msg = `${genre} ${JSON.stringify(a)}`;
    assert.ok(a.relays >= 3, msg);
    assert.ok(a.travelLit < 10, msg);
    assert.ok(a.n > 0 && a.light > 0.15, msg);
    assert.ok(a.worst < 0.7, msg);
    assert.ok(a.flashes <= 4, msg);
  }
});

test("relay: a rig with nothing but heads is not left in the dark", () => {
  const a = watch("festival", 207, true), msg = JSON.stringify(a);
  assert.ok(a.worst < 0.9, msg);
  assert.ok(a.flashes <= 4, msg);
});
