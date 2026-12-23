import assert from "node:assert/strict";
import { test } from "node:test";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { defaultParams, normalizeDoc, type AutoParams } from "../../src/auto/types.ts";
import { makeTrack, play, start, type Sim } from "./sim.ts";
import { slowPcm } from "./slow.ts";

/** mean speed of the lit heads (degrees per second), and what the show was doing */
function watch(sim: Sim, seconds: number, from: number, skip = 0) {
  const last = new Map<number, [number, number]>(), d = sim.auto.director, plays = new Set<string>();
  let move = 0, n = 0, calm = 0, quiet = 0, heat = 0, frames = 0, strobe = 0;
  play(sim, seconds, (t, dt) => {
    for (const f of sim.auto.renderer!.rig.fixtures) {
      if (f.role !== "heads" || !f.movable) continue;
      const o = f.base * L_STRIDE, now: [number, number] = [sim.out[o + A.Pan], sim.out[o + A.Tilt]], was = last.get(f.base);
      if (was && t - from >= skip && sim.out[o + A.Dimmer] > 0.05) { move += Math.hypot(now[0] - was[0], now[1] - was[1]) / dt; n++; }
      if (sim.out[o + A.Strobe] > 0.05) strobe++;
      last.set(f.base, now);
    }
    if (t - from < skip) return;
    frames++; plays.add(d.play); heat += d.heat; quiet += d.quiet;
    if (d.play === "calm" || d.play === "break") calm++;
  }, from);
  return { speed: move / Math.max(1, n), calm: calm / frames, quiet: quiet / frames, heat: heat / frames, strobe, plays: [...plays].join() };
}
const slowTrack = (at: number) => ({ ...makeTrack(1, { genre: "ambient" }), rate: 32000, pcm: slowPcm(32000, [["loud", 26], ["slow", 34], ["loud", 14]], 128, at) });

test("scene fader by itself: a slow part with soft drums gets still scenes, and the rhythm brings the show back", () => {
  for (const at of [64, 90]) {
    const sim = start({ type: "festival" }, 3, slowTrack(at));
    const loud = watch(sim, 26, 0, 10), slow = watch(sim, 34, 26, 5), back = watch(sim, 14, 60, 4);
    console.log(at, JSON.stringify({ loud, slow, back }));
    assert.ok(slow.calm > 0.9, `calm scenes ${slow.calm}: ${slow.plays}`);
    assert.ok(slow.quiet > 0.8, `quiet ${slow.quiet}`);
    assert.ok(slow.heat < 0.2 && loud.heat > slow.heat + 0.25 && back.heat > slow.heat + 0.25, `${loud.heat} ${slow.heat} ${back.heat}`);
    assert.ok(slow.speed < 19 && slow.strobe === 0, `speed ${slow.speed}`);
    assert.ok(back.calm < 0.35, `the rhythm is back: ${back.plays} ${back.calm}`);
  }
});

test("scene fader by itself: a real song keeps its build-up and its drop", () => {
  for (const genre of ["festival", "techno", "house"] as const) {
    const tr = makeTrack(11, { genre }), sim = start({ type: genre }, 4, tr), d = sim.auto.director, drop = tr.drops[0];
    play(sim, drop + 0.6, () => {});
    let wild = 0, n = 0, low = 1;
    play(sim, 10, () => { n++; if (d.play === "drop") wild++; low = Math.min(low, d.heat); }, drop + 0.6);
    console.log(genre, wild / n, low);
    assert.ok(wild / n > 0.9, `${genre}: drop played ${wild / n}`);
  }
});

test("scene fader by hand: it rules over the music in both directions, and gives it back", () => {
  const tr = makeTrack(11, { genre: "festival" }), drop = tr.drops[0], run = (heat: number | null, seed = 4) => {
    const sim = start({ type: "festival", few: 0, melt: 0, heat }, seed, tr);
    play(sim, drop, () => {});
    return { sim, ...watch(sim, 9, drop, 2) };
  };
  const still = run(0), mid = run(0.5), wild = run(1);
  console.log(still.speed, mid.speed, wild.speed, still.strobe, wild.strobe);
  assert.ok(still.calm === 1 && still.quiet > 0.95 && still.strobe === 0, `${still.plays} ${still.quiet} ${still.strobe}`);
  assert.equal(mid.plays, "groove");
  assert.equal(wild.plays, "drop");
  // some figures of one show barely move the heads: the speed is compared over three shows
  const calmest = still.speed + run(0, 5).speed + run(0, 6).speed, fast = wild.speed + run(1, 5).speed + run(1, 6).speed;
  assert.ok(still.speed < 19 && calmest < fast * 0.6, `${calmest} ${fast}`);
  // back to the music
  still.sim.auto.handle({ t: "auto.params", params: { ...still.sim.auto.director.params, heat: null } as AutoParams });
  play(still.sim, 3, () => {}, drop + 9);
  assert.ok(still.sim.auto.director.play !== "calm" && still.sim.auto.report().heat > 0.4);
  // wild on a slow part
  const slow = start({ type: "festival", heat: 1 }, 3, slowTrack(64));
  play(slow, 34, () => {});
  const w = watch(slow, 12, 34);
  assert.ok(!w.plays.includes("calm") && !w.plays.includes("break") && w.plays.includes("drop") && w.quiet < 0.05, `${w.plays} ${w.quiet}`);
});

test("scene fader: saved with the show, automatic in older files", () => {
  assert.equal(normalizeDoc({ params: { ...defaultParams(), heat: 0.3 } }).params.heat, 0.3);
  const old = { ...defaultParams() } as Partial<AutoParams>;
  delete old.heat;
  assert.equal(normalizeDoc({ params: old }).params.heat, null);
});
