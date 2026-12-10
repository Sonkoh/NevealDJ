/**
 * Performance benchmark: 1000 moving heads (Beam 7R, 16 ch) + 50 pixel bars (12 px, 38 ch),
 * 2 playbacks (tracking sequence + pixel chase) and 2 effects (circle on all heads, per-pixel rainbow).
 * Target: average tick < 2 ms.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { A } from "../../src/core/attributes.ts";
import { Engine } from "../../src/engine/Engine.ts";
import { EFFECT_TEMPLATES } from "../../src/engine/templates.ts";
import { BUILTIN_PROFILES } from "../../src/core/profile/builtin.ts";
import type { CueList, Fixture, FixtureValues } from "../../src/show/types.ts";

test("perf: 1000 heads + 50 pixel bars, 2 playbacks + 2 effects < 2 ms/tick", () => {
  const fixtures: Fixture[] = [];
  let uni = 1;
  let addr = 1;
  const place = (fp: number) => {
    if (addr + fp - 1 > 512) {
      uni++;
      addr = 1;
    }
    const a = addr;
    addr += fp;
    return a;
  };
  for (let i = 0; i < 1000; i++) {
    const address = place(16);
    fixtures.push({ id: `h${i}`, fid: i + 1, name: `Head ${i}`, profileId: "neveal:beam-7r", mode: "Extended", universe: uni, address, transform: { position: [(i % 50) - 25, 8, Math.floor(i / 50)], rotation: [0, 0, 0] } });
  }
  uni++;
  addr = 1;
  for (let i = 0; i < 50; i++) {
    const address = place(38);
    fixtures.push({ id: `b${i}`, fid: 2000 + i, name: `Bar ${i}`, profileId: "neveal:pixel-bar-12", mode: "38ch", universe: uni, address, transform: { position: [i - 25, 1, -5], rotation: [0, 0, 0] } });
  }
  const heads = fixtures.filter((f) => f.profileId === "neveal:beam-7r").map((f) => f.id);
  const bars = fixtures.filter((f) => f.profileId === "neveal:pixel-bar-12").map((f) => f.id);

  const e = new Engine();
  e.onError = (m) => {
    throw new Error(m);
  };
  e.handle({ t: "patch", fixtures, profiles: { "neveal:beam-7r": BUILTIN_PROFILES["neveal:beam-7r"], "neveal:pixel-bar-12": BUILTIN_PROFILES["neveal:pixel-bar-12"] } });

  // playback 1: looks on the heads (2 cues, 1 s crossfade)
  const look = (r: number, g: number, b: number, gobo: number, tilt: number): FixtureValues => {
    const v: FixtureValues = {};
    for (const id of heads) v[id] = { 0: { [A.Dimmer]: 1, [A.ColorR]: r, [A.ColorG]: g, [A.ColorB]: b, [A.Gobo]: gobo, [A.Tilt]: tilt, [A.Prism]: 1, [A.PrismRot]: 0.3 } };
    return v;
  };
  const rainbow = EFFECT_TEMPLATES.find((t) => t.id === "pixelRainbow")!.make(bars);
  const seq: CueList = {
    id: "seq",
    name: "seq",
    mode: "sequence",
    chase: { rate: 1, bpmSync: false, beats: 1, fade: 0 },
    loop: true,
    offFade: 1,
    priority: 0,
    cues: [
      { id: "c1", number: 1, name: "", fade: 1, delay: 0, trigger: "manual", followTime: 0, values: look(1, 0, 0, 3, 40), effects: [] },
      { id: "c2", number: 2, name: "", fade: 1, delay: 0, trigger: "wait", followTime: 2, values: look(0, 0, 1, 5, -30), effects: [] },
    ],
  };
  // playback 2: pixel-bar chase (master dimmer steps) carrying the per-pixel rainbow effect
  const step = (k: number): FixtureValues => {
    const v: FixtureValues = {};
    bars.forEach((id, i) => (v[id] = { 0: { [A.Dimmer]: i % 2 === k ? 1 : 0.3 } }));
    return v;
  };
  const chase: CueList = {
    id: "chase",
    name: "chase",
    mode: "chase",
    chase: { rate: 4, bpmSync: false, beats: 1, fade: 0.5 },
    loop: true,
    offFade: 0,
    priority: 0,
    cues: [
      { id: "s1", number: 1, name: "", fade: 0, delay: 0, trigger: "manual", followTime: 0, values: step(0), effects: [rainbow] },
      { id: "s2", number: 2, name: "", fade: 0, delay: 0, trigger: "manual", followTime: 0, values: step(1), effects: [rainbow] },
    ],
  };
  e.handle({ t: "cuelists", cuelists: [seq, chase], executors: [] });
  e.handle({ t: "pb.go", cuelistId: "seq" });
  e.handle({ t: "pb.go", cuelistId: "chase" });
  // programmer effect: circle on every head
  e.handle({ t: "prog.effects", effects: [EFFECT_TEMPLATES.find((t) => t.id === "circle")!.make(heads)] });

  const dt = 1 / 60;
  let t = 0;
  for (let i = 0; i < 300; i++) e.tick((t += dt)); // warm-up (JIT)
  const N = 1200;
  const costs = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const t0 = performance.now();
    e.tick((t += dt));
    costs[i] = performance.now() - t0;
  }
  const sorted = Array.from(costs).sort((a, b) => a - b);
  const avg = sorted.reduce((a, b) => a + b, 0) / N;
  const p50 = sorted[Math.floor(N * 0.5)];
  const p95 = sorted[Math.floor(N * 0.95)];
  const p99 = sorted[Math.floor(N * 0.99)];
  console.log(
    `perf: ${e.elementCount} elements, ${fixtures.length} fixtures, ${e.tick(t + dt).universes.length} universes -> ` +
      `avg ${avg.toFixed(3)} ms, p50 ${p50.toFixed(3)} ms, p95 ${p95.toFixed(3)} ms, p99 ${p99.toFixed(3)} ms, max ${sorted[N - 1].toFixed(3)} ms`,
  );
  assert.ok(avg < 2, `average tick ${avg.toFixed(3)} ms >= 2 ms`);
});
