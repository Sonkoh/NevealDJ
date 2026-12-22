import assert from "node:assert/strict";
import { test } from "node:test";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { makeTrack, play, start } from "./sim.ts";

test("white while held: everything steady and white over the show, lasers and strobes dark, black wins, then the show is back", () => {
  const sim = start({ type: "festival", roles: { heads: true, wash: true, pixels: true, strobes: true, blinders: true, lasers: true, screens: true, smoke: true } }, 4, makeTrack(207, { genre: "festival" }), [[38, 0, 0]]);
  const fx = sim.auto.renderer!.rig.fixtures, at = (e: number, k: number) => sim.out[e * L_STRIDE + k];
  play(sim, 20, () => {});
  sim.engine.handle({ t: "master", grand: 1, blackout: false, white: true });
  play(sim, 0.3, () => {}, 20);
  play(sim, 4, () => {
    for (const f of fx) {
      if (f.role === "smoke" || f.role === "screens") continue;
      const dark = f.role === "lasers" || f.role === "strobes";
      assert.ok(Math.abs(at(f.base, A.Dimmer) - (dark ? 0 : 1)) < 0.01, f.role);
      if (!dark) for (const k of [A.ColorR, A.ColorG, A.ColorB]) assert.ok(at(f.base, k) > 0.99, f.role);
      if (!dark) assert.equal(at(f.base, A.Strobe) + at(f.base, A.Gobo), 0);
    }
  }, 20.3);
  sim.engine.handle({ t: "master", grand: 1, blackout: true, white: true });
  play(sim, 0.1, () => {}, 24.3);
  for (const f of fx) assert.equal(at(f.base, A.Dimmer), 0);
  sim.engine.handle({ t: "master", grand: 1, blackout: false, white: false });
  play(sim, 1, () => {}, 24.4);
  assert.ok(fx.some((f) => at(f.base, A.ColorR) + at(f.base, A.ColorG) + at(f.base, A.ColorB) < 2.5 && f.role === "heads"));
});
