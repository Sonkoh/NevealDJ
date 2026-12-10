/**
 * Engine behaviour: cue tracking, fades, HTP/LTP, flash, chase, follow, programmer, masters,
 * effects (waveforms & phase spread) and the logical -> DMX -> visual chain.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { A, L_STRIDE, V, V_STRIDE } from "../../src/core/attributes.ts";
import { Engine } from "../../src/engine/Engine.ts";
import { EFFECT_TEMPLATES } from "../../src/engine/templates.ts";
import { buildTargets } from "../../src/engine/effects.ts";
import { BUILTIN_PROFILES } from "../../src/core/profile/builtin.ts";
import type { Cue, CueList, EffectInstance, Fixture, FixtureValues } from "../../src/show/types.ts";
import { near } from "./helpers.ts";

function fixtures(n: number, profileId = "neveal:par-rgbw", mode = "8ch"): Fixture[] {
  const out: Fixture[] = [];
  for (let i = 0; i < n; i++)
    out.push({
      id: `f${i}`,
      fid: i + 1,
      name: `F${i}`,
      profileId,
      mode,
      universe: 1,
      address: 1 + i * 16,
      transform: { position: [i, 4, 0], rotation: [0, 0, 0] },
    });
  return out;
}

function cue(number: number, values: FixtureValues, extra: Partial<Cue> = {}): Cue {
  return { id: `c${number}`, number, name: "", fade: 0, delay: 0, trigger: "manual", followTime: 0, values, effects: [], ...extra };
}

function list(id: string, cues: Cue[], extra: Partial<CueList> = {}): CueList {
  return { id, name: id, cues, mode: "sequence", chase: { rate: 2, bpmSync: false, beats: 1, fade: 0 }, loop: false, offFade: 0, priority: 0, ...extra };
}

function engine(n = 4, profileId = "neveal:par-rgbw", mode = "8ch"): Engine {
  const e = new Engine();
  e.onError = (m) => {
    throw new Error(m);
  };
  e.handle({ t: "patch", fixtures: fixtures(n, profileId, mode), profiles: { [profileId]: BUILTIN_PROFILES[profileId] } });
  e.tick(0);
  return e;
}

const L = (e: Engine, el: number, a: number): number => e.out[el * L_STRIDE + a];

test("cue tracking, releases and fades", () => {
  const e = engine();
  e.handle({
    t: "cuelists",
    executors: [],
    cuelists: [
      list("A", [
        cue(1, { f0: { 0: { [A.Dimmer]: 1, [A.ColorR]: 1, [A.ColorG]: 0 } } }),
        cue(2, { f1: { 0: { [A.Dimmer]: 0.5 } } }, { fade: 2 }),
        cue(3, {}, { releases: { f0: [A.Dimmer] } }),
      ]),
    ],
  });
  e.handle({ t: "pb.go", cuelistId: "A" });
  let f = e.tick(0.01);
  assert.equal(L(e, 0, A.Dimmer), 1);
  assert.equal(L(e, 0, A.ColorG), 0);
  assert.equal(f.playbacks[0].cueIndex, 0);
  // cue 2: f0 tracks, f1 fades in over 2 s
  e.handle({ t: "pb.go", cuelistId: "A" });
  f = e.tick(1.01);
  assert.equal(L(e, 0, A.Dimmer), 1, "tracked");
  assert.ok(near(L(e, 1, A.Dimmer), 0.25, 0.01), `half fade ${L(e, 1, A.Dimmer)}`);
  assert.ok(near(f.playbacks[0].progress, 0.5, 0.01));
  e.tick(3);
  assert.ok(near(L(e, 1, A.Dimmer), 0.5));
  // cue 3: release f0 dimmer (snap, fade 0)
  e.handle({ t: "pb.go", cuelistId: "A" });
  e.tick(3.1);
  assert.equal(L(e, 0, A.Dimmer), 0);
  assert.equal(L(e, 0, A.ColorG), 0, "colour still tracked");
  // BACK to cue 2 brings it back
  e.handle({ t: "pb.back", cuelistId: "A" });
  e.tick(3.2);
  e.tick(6);
  assert.equal(L(e, 0, A.Dimmer), 1);
  // off
  e.handle({ t: "pb.off", cuelistId: "A" });
  f = e.tick(6.1);
  assert.equal(L(e, 1, A.Dimmer), 0);
  assert.equal(f.playbacks[0].active, false);
});

test("delay, discrete snap at 50 %, follow and wait triggers", () => {
  const e = engine();
  e.handle({
    t: "cuelists",
    executors: [],
    cuelists: [
      list("A", [
        cue(1, { f0: { 0: { [A.Macro]: 0, [A.Dimmer]: 0 } } }),
        cue(2, { f0: { 0: { [A.Macro]: 3, [A.Dimmer]: 1 } } }, { fade: 2, delay: 1 }),
        cue(3, { f0: { 0: { [A.ColorB]: 0 } } }, { trigger: "follow", followTime: 0 }),
        cue(4, { f0: { 0: { [A.ColorG]: 0 } } }, { trigger: "wait", followTime: 1 }),
      ]),
    ],
  });
  e.handle({ t: "pb.go", cuelistId: "A" });
  e.tick(0);
  e.handle({ t: "pb.go", cuelistId: "A" }); // cue 2 at t=0
  e.tick(0.9);
  assert.equal(L(e, 0, A.Dimmer), 0, "still in delay");
  e.tick(1.8);
  assert.ok(near(L(e, 0, A.Dimmer), 0.4), `fade ${L(e, 0, A.Dimmer)}`);
  assert.equal(L(e, 0, A.Macro), 0, "discrete before 50%");
  e.tick(2.2);
  assert.equal(L(e, 0, A.Macro), 3, "discrete after 50%");
  e.tick(3.0); // fade complete -> cue 3 follows
  e.tick(3.01);
  assert.equal(L(e, 0, A.ColorB), 0, "follow");
  assert.equal(L(e, 0, A.ColorG), 1);
  e.tick(4.05); // wait 1s after cue 3 GO
  e.tick(4.06);
  assert.equal(L(e, 0, A.ColorG), 0, "wait");
});

test("HTP intensity between playbacks, fader scaling, LTP last activated wins, programmer overrides", () => {
  const e = engine();
  e.handle({
    t: "cuelists",
    executors: [],
    cuelists: [
      list("A", [cue(1, { f0: { 0: { [A.Dimmer]: 0.6, [A.ColorR]: 1, [A.ColorG]: 0, [A.ColorB]: 0 } } })]),
      list("B", [cue(1, { f0: { 0: { [A.Dimmer]: 0.4, [A.ColorR]: 0, [A.ColorG]: 0, [A.ColorB]: 1 } } })]),
    ],
  });
  e.handle({ t: "pb.go", cuelistId: "A" });
  e.handle({ t: "pb.go", cuelistId: "B" });
  e.tick(0.1);
  assert.ok(near(L(e, 0, A.Dimmer), 0.6), "HTP max");
  assert.equal(L(e, 0, A.ColorB), 1, "B activated last wins colour");
  e.handle({ t: "pb.fader", cuelistId: "A", level: 0.5 });
  e.tick(0.2);
  assert.ok(near(L(e, 0, A.Dimmer), 0.4), `fader scaled ${L(e, 0, A.Dimmer)}`);
  // re-activating A (off + go) makes it the latest
  e.handle({ t: "pb.off", cuelistId: "A" });
  e.tick(0.3);
  e.handle({ t: "pb.go", cuelistId: "A" });
  e.tick(0.4);
  assert.equal(L(e, 0, A.ColorR), 1);
  // programmer on top
  e.handle({ t: "prog.set", elems: Int32Array.of(0), attr: A.Dimmer, values: Float32Array.of(0.1) });
  e.tick(0.5);
  assert.ok(near(L(e, 0, A.Dimmer), 0.1));
  e.handle({ t: "prog.release", elems: Int32Array.of(0), attrs: [] });
  e.tick(0.6);
  assert.ok(near(L(e, 0, A.Dimmer), 0.4));
});

test("flash, pause, goto, offAll and grand master / blackout", () => {
  const e = engine();
  e.handle({ t: "cuelists", executors: [], cuelists: [list("A", [cue(1, { f2: { 0: { [A.Dimmer]: 0.8 } } }), cue(2, { f2: { 0: { [A.Dimmer]: 0.2 } } }, { fade: 4 })], { offFade: 2 })] });
  e.handle({ t: "pb.flash", cuelistId: "A", down: true });
  let f = e.tick(0.1);
  assert.ok(f.playbacks[0].flash && f.playbacks[0].active);
  assert.ok(near(L(e, 2, A.Dimmer), 0.8));
  e.handle({ t: "pb.flash", cuelistId: "A", down: false });
  f = e.tick(0.2);
  assert.equal(f.playbacks[0].active, false);
  assert.equal(L(e, 2, A.Dimmer), 0);
  // goto + pause
  e.handle({ t: "pb.goto", cuelistId: "A", cueIndex: 0 });
  e.tick(1);
  e.handle({ t: "pb.go", cuelistId: "A" });
  e.tick(2); // 25%
  e.handle({ t: "pb.pause", cuelistId: "A" });
  e.tick(5);
  assert.ok(near(L(e, 2, A.Dimmer), 0.65, 0.01), `paused ${L(e, 2, A.Dimmer)}`);
  e.handle({ t: "pb.pause", cuelistId: "A" });
  e.tick(8);
  assert.ok(near(L(e, 2, A.Dimmer), 0.2, 0.01));
  // grand master halves, blackout zeroes
  e.handle({ t: "master", grand: 0.5, blackout: false });
  e.tick(8.1);
  assert.ok(near(L(e, 2, A.Dimmer), 0.1));
  e.handle({ t: "master", grand: 1, blackout: true });
  f = e.tick(8.2);
  assert.equal(L(e, 2, A.Dimmer), 0);
  assert.equal(f.visual[2 * V_STRIDE + V.Intensity], 0);
  e.handle({ t: "master", grand: 1, blackout: false });
  // off fade 2s
  e.handle({ t: "pb.offAll" });
  e.tick(9.2);
  assert.ok(near(L(e, 2, A.Dimmer), 0.1, 0.01), `off fading ${L(e, 2, A.Dimmer)}`);
  f = e.tick(10.3);
  assert.equal(f.playbacks[0].active, false);
});

test("chase steps at rate and BPM", () => {
  const e = engine();
  const steps = [0, 1, 2].map((i) => cue(i + 1, { [`f${i}`]: { 0: { [A.Dimmer]: 1 } } }));
  e.handle({ t: "cuelists", executors: [], cuelists: [list("C", steps, { mode: "chase", chase: { rate: 2, bpmSync: false, beats: 1, fade: 0 } })] });
  e.handle({ t: "pb.go", cuelistId: "C" });
  const seen: number[] = [];
  for (let t = 0; t < 2.0; t += 0.05) {
    const f = e.tick(t);
    seen.push(f.playbacks[0].cueIndex);
  }
  // 2 steps/s over 2s: indices 0,1,2,0
  assert.deepEqual([...new Set(seen)], [0, 1, 2]);
  assert.equal(seen[seen.length - 1], 0);
  assert.equal(L(e, 1, A.Dimmer), 0, "non tracking chase");
  // BPM sync: 120 bpm, 1 beat per step = 0.5s
  e.handle({ t: "tempo", bpm: 60 });
  e.handle({ t: "cuelists", executors: [], cuelists: [list("C", steps, { mode: "chase", chase: { rate: 2, bpmSync: true, beats: 1, fade: 0 } })] });
  e.handle({ t: "pb.off", cuelistId: "C" });
  e.tick(3);
  e.handle({ t: "pb.go", cuelistId: "C" });
  let f = e.tick(3.5);
  assert.equal(f.playbacks[0].cueIndex, 0);
  f = e.tick(4.05);
  assert.equal(f.playbacks[0].cueIndex, 1);
});

test("effects: waveform output and phase spread", () => {
  const e = engine(4);
  const tplSine = EFFECT_TEMPLATES.find((t) => t.id === "dimmerSine")!;
  const fx = tplSine.make(["f0", "f1", "f2", "f3"]);
  fx.fade = 0;
  fx.rate.hz = 1;
  e.handle({ t: "prog.effects", effects: [fx] });
  for (const t of [0.25, 0.5, 0.75, 1]) e.tick(t); // dt is clamped to 0.25 s per tick: 1 full cycle
  // phases 0, 90, 180, 270 degrees -> sine values .5, 1, .5, 0 at cycle 0
  const v = [0, 1, 2, 3].map((i) => L(e, i, A.Dimmer));
  assert.ok(near(v[0], 0.5) && near(v[1], 1) && near(v[2], 0.5) && near(v[3], 0), `spread ${v}`);
  // spread by X with wings: symmetric
  const layout = (e as unknown as { layout: Parameters<typeof buildTargets>[1] }).layout;
  const fx2: EffectInstance = { ...fx, id: "w", spread: { mode: "x", phaseStart: 0, phaseEnd: 180, blocks: 1, groups: 0, wings: 2 } };
  const t = buildTargets(fx2, layout, fixtures(4));
  assert.ok(near(t.phase[0], t.phase[3], 1e-6) && near(t.phase[1], t.phase[2], 1e-6) && !near(t.phase[0], t.phase[1], 1e-3));
  // blocks: pairs share the phase
  const t3 = buildTargets({ ...fx2, spread: { mode: "order", phaseStart: 0, phaseEnd: 360, blocks: 2, groups: 0, wings: 0 } }, layout, fixtures(4));
  assert.ok(near(t3.phase[0], t3.phase[1], 1e-6) && near(t3.phase[2], t3.phase[3], 1e-6) && near(t3.phase[2] - t3.phase[0], 0.5, 1e-6));
  // effect fades out after removal
  e.handle({ t: "prog.effects", effects: [] });
  e.tick(1.1);
  assert.equal(L(e, 1, A.Dimmer), 0);
});

test("relative position effect on moving heads, colour effect, effects in cues", () => {
  const e = engine(2, "neveal:beam-7r", "Extended");
  const circle = EFFECT_TEMPLATES.find((t) => t.id === "circle")!.make(["f0", "f1"]);
  circle.fade = 0;
  e.handle({ t: "prog.set", elems: Int32Array.of(0, 1), attr: A.Pan, values: Float32Array.of(30, 30) });
  e.handle({ t: "prog.set", elems: Int32Array.of(0, 1), attr: A.Dimmer, values: Float32Array.of(1, 1) });
  e.handle({ t: "prog.effects", effects: [circle] });
  const pans: number[] = [];
  for (let t = 1; t < 5; t += 0.1) {
    e.tick(t);
    pans.push(L(e, 0, A.Pan));
  }
  assert.ok(Math.min(...pans) < 1 && Math.max(...pans) > 59, `circle around base pan 30 +-30: ${Math.min(...pans)}..${Math.max(...pans)}`);
  const f = e.tick(5.05);
  assert.ok(near(f.visual[V.Pan], L(e, 0, A.Pan), 0.05), "visual pan follows the effect");

  const e2 = engine(3);
  const rainbow = EFFECT_TEMPLATES.find((t) => t.id === "rainbow")!.make(["f0", "f1", "f2"]);
  rainbow.fade = 0;
  e2.handle({ t: "cuelists", executors: [], cuelists: [list("A", [cue(1, { f0: { 0: { [A.Dimmer]: 1 } } }, { effects: [rainbow] }), cue(2, {})])] });
  e2.handle({ t: "pb.go", cuelistId: "A" });
  e2.tick(1);
  const c0 = [L(e2, 0, A.ColorR), L(e2, 0, A.ColorG), L(e2, 0, A.ColorB)];
  const c1 = [L(e2, 1, A.ColorR), L(e2, 1, A.ColorG), L(e2, 1, A.ColorB)];
  assert.notDeepEqual(c0, c1, "colour spread");
  // cue 2 tracks the effect
  e2.handle({ t: "pb.go", cuelistId: "A" });
  e2.tick(1.5);
  assert.notDeepEqual([L(e2, 0, A.ColorR), L(e2, 0, A.ColorG), L(e2, 0, A.ColorB)], [1, 1, 1]);
});

test("highlight, pixel map, programmer fade, pixel defaults, re-patch keeps programmer", () => {
  const e = engine(2, "neveal:pixel-bar-12", "38ch");
  assert.equal(e.elementCount, 26);
  assert.equal(L(e, 1, A.Dimmer), 1, "pixel default dimmer full");
  e.handle({ t: "highlight", elems: Int32Array.of(0) });
  let f = e.tick(0.1);
  assert.equal(L(e, 0, A.Dimmer), 1);
  assert.ok(near(f.visual[5 * V_STRIDE + V.Intensity], 1));
  e.handle({ t: "highlight", elems: new Int32Array(0) });
  // pixel map: green on all pixels of fixture 0
  const elems = Int32Array.from({ length: 12 }, (_, i) => i + 1);
  const rgb = new Float32Array(36);
  for (let i = 0; i < 12; i++) rgb[i * 3 + 1] = 1;
  e.handle({ t: "pixelmap", elems, rgb, amount: 1 });
  e.handle({ t: "prog.set", elems: Int32Array.of(0), attr: A.Dimmer, values: Float32Array.of(1) });
  f = e.tick(0.2);
  assert.ok(near(f.visual[3 * V_STRIDE + V.G], 1) && near(f.visual[3 * V_STRIDE + V.R], 0));
  // programmer fade
  e.handle({ t: "prog.fade", seconds: 2 });
  e.handle({ t: "prog.set", elems: Int32Array.of(13), attr: A.Dimmer, values: Float32Array.of(1) });
  e.tick(1.2);
  assert.ok(near(L(e, 13, A.Dimmer), 0.5), `prog fade ${L(e, 13, A.Dimmer)}`);
  e.tick(2.3);
  assert.equal(L(e, 13, A.Dimmer), 1);
  // re-patch with fixtures swapped: programmer follows the fixture id
  const fx = fixtures(2, "neveal:pixel-bar-12", "38ch").reverse();
  e.handle({ t: "patch", fixtures: fx, profiles: { "neveal:pixel-bar-12": BUILTIN_PROFILES["neveal:pixel-bar-12"] } });
  e.tick(3);
  assert.equal(L(e, 0, A.Dimmer), 1, "f1 (now first) keeps its programmed dimmer");
});

test("DMX universes and unpatched fixtures still decode", () => {
  const e = new Engine();
  const fx = fixtures(2);
  fx[1].universe = 0; // virtual
  fx.push({ ...fixtures(1)[0], id: "u2", fid: 99, universe: 2, address: 510 }); // overflows universe end
  e.handle({ t: "patch", fixtures: fx, profiles: { "neveal:par-rgbw": BUILTIN_PROFILES["neveal:par-rgbw"] } });
  e.handle({ t: "prog.set", elems: Int32Array.of(0, 1, 2), attr: A.Dimmer, values: Float32Array.of(1, 1, 1) });
  const f = e.tick(0);
  assert.deepEqual(f.universes, [1, 2]);
  assert.equal(f.dmx.length, 1024);
  assert.equal(f.dmx[0], 255);
  assert.ok(near(f.visual[1 * V_STRIDE + V.Intensity], 1), "virtual fixture visual");
  assert.ok(near(f.visual[2 * V_STRIDE + V.Intensity], 1), "out-of-range fixture visual");
});
