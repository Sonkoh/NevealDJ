import assert from "node:assert/strict";
import { test } from "node:test";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import type { Track } from "../../src/auto/synth.ts";
import { makeTrack, play, start, type Sim } from "./sim.ts";

const roles = { heads: true, wash: true, pixels: true, strobes: true, blinders: true, lasers: true, screens: true, smoke: true };
const lit = (sim: Sim): number => { const r = sim.auto.renderer!.rig; let s = 0; for (const e of r.elem) s += sim.out[e * L_STRIDE + A.Dimmer]; return s / r.count; };

test("paused lights: still and steady with music, in a drop, in silence; the heads brake, and the show comes back", () => {
  const tr = makeTrack(207, { genre: "festival" }), drop = tr.drops[0];
  const quiet: Track = { ...tr, pcm: tr.pcm.slice() };
  quiet.pcm.fill(0, 20 * tr.rate);
  // music that goes on / the middle of a drop / pressed 6 s after the music stopped
  for (const [at, track] of [[14, tr], [drop + 0.2, tr], [26, quiet]] as const) {
    const sim = start({ type: "festival", roles }, 4, track, [[38, 0, 0]]), fx = sim.auto.renderer!.rig.fixtures;
    const get = (e: number, k: number) => sim.out[e * L_STRIDE + k];
    play(sim, at, () => {});
    const pan = fx.map((f) => [get(f.base, A.Pan), get(f.base, A.Tilt)]);
    sim.auto.handle({ t: "auto.cmd", cmd: "pause" });
    let last = pan, v = 0;
    play(sim, 1, () => {
      const now = fx.map((f) => [get(f.base, A.Pan), get(f.base, A.Tilt)]);
      v = Math.max(...now.map((p, i) => (fx[i].movable ? Math.hypot(p[0] - last[i][0], p[1] - last[i][1]) * 60 : 0)));
      last = now;
      for (const f of fx) if (f.role === "lasers" || f.role === "strobes" || f.role === "blinders") assert.equal(get(f.base, A.Dimmer), 0, f.role);
    }, at);
    assert.ok(v < 0.01, `stopped: ${v}`);
    assert.equal(sim.auto.report().paused, true);
    const photo = sim.out.slice(), light = lit(sim);
    assert.ok(light > 0.05, `there is light at ${at}: ${light}`);
    play(sim, 15, (t) => {
      for (const f of fx) if (f.role === "lasers" || f.role === "strobes" || f.role === "blinders") for (let e = f.base; e < f.base + f.count; e++) { assert.equal(get(e, A.Dimmer), 0, f.role); }
      for (const f of fx) if (f.role !== "smoke" && f.role !== "lasers" && f.role !== "strobes" && f.role !== "blinders") for (let i = f.base * L_STRIDE; i < (f.base + f.count) * L_STRIDE; i++) assert.ok(Math.abs(sim.out[i] - photo[i]) < 1e-3, `${f.role} attribute ${i % L_STRIDE} at ${t}: ${photo[i]} -> ${sim.out[i]}`);
    }, at + 1);
    sim.auto.handle({ t: "auto.cmd", cmd: "resume" });
    // no jump of the light or the beams when they are let go
    let jump = 0, was = lit(sim), pos = fx.map((f) => get(f.base, A.Pan)), turn = 0;
    play(sim, 0.4, () => {
      jump = Math.max(jump, Math.abs(lit(sim) - was)); was = lit(sim);
      const p = fx.map((f) => get(f.base, A.Pan)); turn = Math.max(turn, ...p.map((x, i) => Math.abs(x - pos[i]))); pos = p;
    }, at + 16);
    assert.ok(jump < 0.08, `light jumps ${jump}`);
    assert.ok(turn < 20, `beams jump ${turn}`);
    assert.equal(sim.auto.report().paused, false);
    if (track === tr) {
      let moved = 0;
      play(sim, 8, () => { moved = Math.max(moved, ...fx.map((f, i) => Math.abs(get(f.base, A.Pan) - pos[i]))); }, at + 16.4);
      assert.ok(moved > 3, "the show goes on");
    }
  }
});

test("paused lights: a hit brings the show back, blackout wins, and a new show never starts paused", () => {
  const sim = start({ type: "festival", roles }, 4, makeTrack(207, { genre: "festival" }));
  play(sim, 14, () => {});
  sim.auto.handle({ t: "auto.cmd", cmd: "pause" });
  play(sim, 2, () => {}, 14);
  sim.engine.handle({ t: "master", grand: 1, blackout: true, white: false });
  play(sim, 0.1, () => {}, 16);
  for (const f of sim.auto.renderer!.rig.fixtures) assert.equal(sim.out[f.base * L_STRIDE + A.Dimmer], 0);
  sim.engine.handle({ t: "master", grand: 1, blackout: false, white: false });
  sim.auto.handle({ t: "auto.cmd", cmd: "hit" });
  assert.equal(sim.auto.report().paused, false);
  let blind = 0;
  play(sim, 1, () => { for (const f of sim.auto.renderer!.rig.fixtures) if (f.role === "blinders" || f.role === "strobes") blind = Math.max(blind, sim.out[f.base * L_STRIDE + A.Dimmer]); }, 16.1);
  assert.ok(blind > 0.3, `the hit is seen: ${blind}`);
  sim.auto.handle({ t: "auto.cmd", cmd: "pause" });
  sim.auto.handle({ t: "auto.run", on: false });
  play(sim, 2, () => {}, 17);
  for (const f of sim.auto.renderer!.rig.fixtures) if (f.role === "heads") assert.ok(sim.out[f.base * L_STRIDE + A.Dimmer] < 0.01, "stopping the show turns it off");
  sim.auto.handle({ t: "auto.run", on: true });
  assert.equal(sim.auto.report().paused, false);
});
