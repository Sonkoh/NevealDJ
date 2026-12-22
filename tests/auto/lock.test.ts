import assert from "node:assert/strict";
import { test } from "node:test";
import { makeTrack, play, start } from "./sim.ts";

test("locked scene: nothing changes through a break, a build-up and a drop, but it keeps beating; then it is released", () => {
  const tr = makeTrack(207, { genre: "festival" }), drop = tr.drops[0];
  for (const at of [14, drop + 1]) {
    const sim = start({ type: "festival", ambient: 0 }, 4, tr), d = sim.auto.director, end = Math.min(at + 45, tr.pcm.length / tr.rate - 14), heard = new Set<string>();
    play(sim, at, () => {});
    sim.auto.handle({ t: "auto.cmd", cmd: "lock" });
    const scene = d.scene!, colors = d.colors, step = d.colorStep, few = d.view!.few, riff = d.view!.riff, no = d.sceneNo;
    let lo = 1, hi = 0, dark = 0, longest = 0;
    play(sim, end - at, (t) => {
      heard.add(d.section);
      assert.ok(d.scene === scene && d.colors === colors && d.colorStep === step && d.sceneNo === no, `changed at ${t}`);
      const v = d.view!, r = sim.auto.renderer!;
      assert.ok(v.few === few && v.riff === riff && !v.blackout && v.hit < 0.01, `moment at ${t}`);
      if (t > at + 3) { lo = Math.min(lo, r.light); hi = Math.max(hi, r.light); dark = r.light < 0.01 ? dark + 1 : 0; longest = Math.max(longest, dark); }
    }, at);
    if (at === 14) assert.ok(heard.size >= 3, "the song did change: " + [...heard].join());
    assert.ok(hi - lo > 0.03, `it beats: ${lo} ${hi}`);
    assert.ok(longest < 240, `dark for ${longest} frames`);
    assert.equal(sim.auto.report().locked, true);
    // asking for another one changes it, and it stays locked
    sim.auto.handle({ t: "auto.cmd", cmd: "next" });
    assert.ok(d.scene !== scene && d.view !== null);
    const second = d.scene;
    play(sim, 4, () => assert.equal(d.scene, second), end);
    sim.auto.handle({ t: "auto.cmd", cmd: "unlock" });
    assert.equal(d.scene, second, "no jump when it is released");
    play(sim, 4, () => {}, end + 4);
    assert.ok(d.scene !== second && !sim.auto.report().locked);
  }
});

test("locked scene: a hit and a palette asked by hand still work", () => {
  const sim = start({ type: "festival", palette: "neon" }, 4, makeTrack(207, { genre: "festival" })), d = sim.auto.director;
  play(sim, 14, () => {});
  sim.auto.handle({ t: "auto.cmd", cmd: "lock" });
  sim.auto.handle({ t: "auto.cmd", cmd: "hit" });
  assert.ok(d.view!.hit > 0.9);
  const was = d.colors;
  sim.auto.handle({ t: "auto.params", params: { ...d.params, palette: "gold" } });
  play(sim, 1, () => {}, 14);
  assert.notEqual(d.colors, was);
  sim.auto.handle({ t: "auto.run", on: false });
  sim.auto.handle({ t: "auto.run", on: true });
  assert.equal(d.view, null);
});
