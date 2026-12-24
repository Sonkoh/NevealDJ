import { test } from "node:test";
import assert from "node:assert/strict";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { TasteNet } from "../../src/auto/nets.ts";
import { inventScene } from "../../src/auto/scene.ts";
import { mulberry } from "../../src/auto/nets.ts";
import { defaultParams, normalizeDoc, SHOW_TYPES } from "../../src/auto/types.ts";
import { panTiltDir } from "../../src/viz/kinematics.ts";
import { makeTrack, play, start, type Sim } from "./sim.ts";

const NAMES = ["silence", "calm", "groove", "build", "drop", "break"];
const fest = makeTrack(3, { genre: "festival" });
const DROP = fest.drops[0];

/** mean of something over the lights of a time window */
function watch(sim: Sim, seconds: number, from: number, skip: number, fn: () => void): void {
  play(sim, seconds, (t) => { if (t > from + skip) fn(); }, from);
}

for (const [seed, genre] of [[3, "festival"], [11, "techno"], [21, "house"], [31, "dnb"]] as const) {
  test(`hears tempo, sections and drops: ${genre}`, () => {
    const tr = makeTrack(seed, { genre });
    const sim = start({ type: genre }, seed, tr);
    const d = sim.auto.director;
    let ok = 0, n = 0, was = "", flashes = 0;
    const heard: number[] = [];
    play(sim, tr.pcm.length / tr.rate, (t) => {
      if (t > 6) { n++; if (NAMES[tr.labels[Math.min(tr.steps - 1, Math.floor(t / 0.2)) * 9]] === d.section) ok++; }
      if (d.section !== was) { was = d.section; if (was === "drop") heard.push(t); }
      flashes = Math.max(flashes, sim.auto.renderer!.flashes);
    });
    assert.ok(Math.abs(sim.auto.analyzer.bpm / tr.bpm - 1) < 0.01, `bpm ${sim.auto.analyzer.bpm} / ${tr.bpm}`);
    // the techno one brings the bass back at the start of a build-up: in real music that is nearly always the drop
    assert.ok(ok / n > (genre === "techno" ? 0.8 : 0.85), `sections ${ok / n}`);
    for (const x of tr.drops) assert.ok(heard.some((h) => h > x - 0.05 && h < x + 0.3), `drop at ${x}: ${heard}`);
    assert.ok(flashes <= 4, `flashes ${flashes}`);
    assert.ok(Math.abs(d.dark - d.params.darkness) < 0.15, `dark ${d.dark} / ${d.params.darkness}`);
  });
}

test("darkness control is met at both ends", () => {
  for (const darkness of [0.15, 0.8]) {
    const sim = start({ darkness }, 5, fest);
    play(sim, 60, () => {});
    assert.ok(Math.abs(sim.auto.director.dark - darkness) < 0.17, `${sim.auto.director.dark} / ${darkness}`);
  }
});

test("colour variation 0 keeps a red show red; 1 roams", () => {
  for (const [colorVar, roams] of [[0, false], [1, true]] as const) {
    const sim = start({ colorVar, palette: "custom", colors: ["#ff0000", "#0000ff", "#ffffff"] }, 9, fest);
    let blue = 0;
    const seen = new Set<string>();
    play(sim, 70, (t) => {
      seen.add(sim.auto.director.colors.join());
      const r = sim.auto.renderer!;
      if (t > 1) for (let i = 0; i < r.rig.count; i++) if (r.level[i] > 0.02) blue = Math.max(blue, sim.out[r.rig.elem[i] * L_STRIDE + A.ColorB]);
    });
    assert.equal(blue > 0.05, roams);
    assert.equal(seen.size > 1, roams);
  }
});

test("focus aims at the stage or at the audience", () => {
  const z: number[] = [];
  for (const focus of [0, 1]) {
    const sim = start({ focus }, 4, fest);
    let sum = 0, n = 0;
    const v = [0, 0, 0];
    watch(sim, 20, 5, 4, () => {
      const r = sim.auto.renderer!;
      r.rig.fixtures.forEach((f, i) => {
        if (!f.movable) return;
        panTiltDir(r.pan[i], r.tilt[i], v);
        // hung heads: rotated 180 degrees about X
        sum += -v[2]; n++;
      });
    });
    z.push(sum / n);
  }
  assert.ok(z[1] - z[0] > 0.35, z.join());
});

test("symmetry: 1 mirrors light, colour and beams; 0 does not", () => {
  const diff: number[][] = [];
  for (const symmetry of [1, 0]) {
    const sim = start({ symmetry, inhuman: 1 }, 12, fest), v = [0, 0, 0], w = [0, 0, 0];
    let light = 0, beam = 0, n = 0;
    watch(sim, 40, 20, 8, () => {
      const r = sim.auto.renderer!, g = r.rig;
      for (let i = 0; i < g.count; i++) {
        const j = g.twin[i];
        if (i === j || g.fixtures[g.owner[i]].role === "smoke") continue;
        n++;
        light += Math.abs(r.level[i] - r.level[j]) + Math.abs(sim.out[g.elem[i] * L_STRIDE + A.ColorR] - sim.out[g.elem[j] * L_STRIDE + A.ColorR]);
        const a = g.owner[i], b = g.owner[j];
        if (!g.fixtures[a].movable) continue;
        panTiltDir(r.pan[a], r.tilt[a], v); panTiltDir(r.pan[b], r.tilt[b], w);
        beam += Math.hypot(v[0] + w[0], v[1] - w[1], v[2] - w[2]);
      }
    });
    assert.ok(n > 1000);
    diff.push([light / n, beam / n]);
  }
  assert.ok(diff[0][0] < 0.01 && diff[0][1] < 0.03, `mirrored ${diff[0]}`);
  assert.ok(diff[1][0] > 0.05 && diff[1][1] > 0.03, `free ${diff[1]}`);
});

test("frame: indoors every beam ends inside it and none goes up; open air may use the sky", () => {
  const up: number[] = [];
  for (const outdoor of [false, true]) {
    const area = { x: 0, y: 0, z: 1, w: 16, h: 7.5, d: 18, yaw: 10 }, ar = (area.yaw * Math.PI) / 180;
    let ups = 0, out = 0, n = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const sim = start({ outdoor, inhuman: 0.9, focus: 0.8, speed: 1 }, seed, fest), v = [0, 0, 0];
      sim.auto.handle({ t: "auto.venue", venue: { stage: [0, 2.7, -4], crowd: [0, 1.7, 5], area } });
      watch(sim, 30, 45, 6, () => {
        const r = sim.auto.renderer!;
        r.rig.fixtures.forEach((f, i) => {
          if (!f.movable) return;
          panTiltDir(r.pan[i], r.tilt[i], v);
          const dx = v[0], dy = -v[1], dz = -v[2]; // hung: rotated 180 degrees about X
          n++;
          if (dy > 0.02) { ups++; return; }
          // where it meets the floor or, before that, the walls of the frame
          const at = (k: number) => { const x = f.x + dx * k - area.x, z = f.z + dz * k - area.z; return [Math.abs(Math.cos(ar) * x - Math.sin(ar) * z), Math.abs(Math.sin(ar) * x + Math.cos(ar) * z)]; };
          let hit = false;
          for (let k = 0.5; k < 40 && !hit; k += 0.25) { const [a, b] = at(k); hit = f.y + dy * k < 7.5 && a < area.w / 2 + 0.3 && b < area.d / 2 + 0.3; }
          if (!hit) out++;
        });
      });
    }
    up.push(ups / n);
    if (!outdoor) assert.ok(out / n < 0.01, `outside ${out / n}`);
  }
  assert.ok(up[0] < 0.01, `indoors up ${up[0]}`);
  assert.ok(up[1] > 0.02, `open air up ${up[1]}`);
});

test("breaths: dark when the drums stop for a moment, back with the kick; steady music and relaxed shows stay lit", () => {
  const tr = makeTrack(101, { genre: "house", breath: { bars: 4, steps: 4 } });
  const run = (sync: number) => {
    const sim = start({ type: "house", sync }, 4, tr), bl: [number, number][] = [];
    let was = false, drops = 0, close = 0, last = -99, cuts = 0;
    play(sim, 110, (t) => {
      const d = sim.auto.director;
      // the cuts that close a phrase are another thing: they are counted by the energy test
      const dark = d.blackout;
      if (dark && !was) { bl.push([t, t]); if (d.cutting) cuts++; }
      if (dark) bl[bl.length - 1][1] = t;
      was = dark;
      if (d.drops > drops) { if (t - last < 12) close++; last = t; }
      drops = d.drops;
    });
    return { bl, close, cuts };
  };
  const { bl, close, cuts } = run(0.9), br = tr.breaths.filter((x) => x > 30 && x < 109);
  assert.ok(br.length >= 5);
  const got = br.filter((x) => bl.some(([a, b]) => a > x - 0.08 && a < x + 0.2 && b < x + 0.75));
  assert.ok(got.length >= br.length - 1, `${got.length} of ${br.length}: ${JSON.stringify(bl)}`);
  assert.ok(bl.length - cuts < br.length + 9, `too many: ${bl.length}`);
  assert.equal(close, 0);
  assert.equal(run(0.2).bl.length, 0);
});

test("lasers: figures, rotation and big moments, never where they could reach the audience, only when enabled", () => {
  for (const on of [true, false]) {
    const sim = start({ roles: { ...defaultParams().roles, lasers: on } }, 3, fest, [[52, 0, 0], [90, 0, 0], [180, 0, 0]]);
    const ls = sim.auto.renderer!.rig.fixtures.filter((f) => f.role === "lasers");
    assert.equal(ls.length, 3);
    assert.equal(ls[0].figures.length, 12);
    const figs = new Set<number>(), sum = { drop: 0, calm: 0, rest: 0 }, cnt = { drop: 0, calm: 0, rest: 0 };
    let unsafe = 0, spin = 0, flashes = 0;
    // from far enough back to have heard the bass of the song before its break
    watch(sim, 90, DROP - 45, 25, () => {
      const at = (k: number, a: number) => sim.out[ls[k].base * L_STRIDE + a], sec = sim.auto.director.section;
      const v = at(0, A.Dimmer), g = sec === "drop" ? "drop" : sec === "break" ? "rest" : "calm";
      sum[g] += v; cnt[g]++;
      unsafe = Math.max(unsafe, at(1, A.Dimmer), at(2, A.Dimmer));
      flashes = Math.max(flashes, sim.auto.renderer!.flashes);
      if (v > 0.05) {
        figs.add(at(0, A.Macro)); spin = Math.max(spin, Math.abs(at(0, A.FxRot)));
        // 38 degrees up: the lowest ray stays over the heads
        assert.ok(5 + at(0, A.FxSize) * 50 < 38 - 10, `size ${at(0, A.FxSize)}`);
      }
    });
    assert.equal(unsafe, 0);
    if (!on) { assert.equal(sum.drop + sum.calm + sum.rest, 0); continue; }
    assert.ok(cnt.drop > 0 && sum.drop / cnt.drop > 0.25, `drop ${sum.drop / cnt.drop}`);
    assert.ok(sum.drop / cnt.drop > (2 * sum.calm) / Math.max(1, cnt.calm), `other ${sum.calm / cnt.calm}`);
    assert.ok(sum.drop / cnt.drop > (1.2 * sum.rest) / Math.max(1, cnt.rest), `break ${sum.rest / cnt.rest}`);
    assert.ok(figs.size >= 1 && ![...figs].includes(0) && spin > 0.05 && flashes <= 4);
  }
});

test("room light: the fill lights average what was asked, without changing the darkness of the show", () => {
  const rooms: number[] = [];
  for (const ambient of [0, 0.5, 0.9]) {
    const sim = start({ ambient, brightness: 1, darkness: 0.5 }, 5, fest);
    let room = 0, n = 0, low = 1, flashes = 0;
    play(sim, 60, (t) => { const r = sim.auto.renderer!; flashes = Math.max(flashes, r.flashes); if (t > 20) { room += r.room; n++; low = Math.min(low, r.room); } });
    rooms.push(room / n);
    if (ambient > 0) assert.ok(Math.abs(room / n - ambient) < 0.12, `room ${room / n} / ${ambient}`);
    if (ambient === 0.9) assert.ok(low > 0.6, `never dark: ${low}`);
    assert.ok(Math.abs(sim.auto.director.dark - 0.5) < 0.17, `dark ${sim.auto.director.dark}`);
    assert.ok(flashes <= 4);
  }
  assert.ok(rooms[0] < 0.35, rooms.join());
});

test("sync: exact shows jump on the hit, loose shows glide", () => {
  const jump: number[] = [];
  for (const sync of [1, 0]) {
    const sim = start({ sync, type: "festival" }, 6, fest);
    let prev = -1, m = 0;
    watch(sim, 24, DROP - 16, 8, () => { if (prev >= 0) m = Math.max(m, sim.auto.renderer!.light - prev); prev = sim.auto.renderer!.light; });
    jump.push(m);
  }
  assert.ok(jump[0] > 0.12 && jump[1] < 0.03, jump.join());
});

test("repetition: 0 never stores nor repeats, 1 always brings back the same scene", () => {
  const run = (repeat: number) => {
    const sim = start({ repeat }, 8, fest), d = sim.auto.director, drops = new Set<string>();
    let no = 0;
    play(sim, fest.pcm.length / fest.rate, () => { if (d.sceneNo !== no) { no = d.sceneNo; if (d.scene!.section === "drop") drops.add(d.scene!.id); } });
    return { drops: drops.size, stored: d.rep.scenes.length };
  };
  const free = run(0), same = run(1);
  assert.equal(free.stored, 0);
  assert.ok(free.drops >= 2);
  assert.equal(same.drops, 1);
});

test("the programmer wins over the automatic show, and stopping leaves the rig dark", () => {
  const sim = start({}, 2, fest);
  const el = sim.auto.renderer!.rig.fixtures[0].base;
  sim.engine.handle({ t: "prog.set", elems: Int32Array.of(el), attr: A.Dimmer, values: Float32Array.of(0.33) });
  play(sim, 10, (t) => { if (t > 1) assert.ok(Math.abs(sim.out[el * L_STRIDE + A.Dimmer] - 0.33) < 1e-6); });
  sim.auto.handle({ t: "auto.run", on: false });
  play(sim, 2, () => {}, 10);
  assert.equal(sim.auto.active, false);
  assert.equal(sim.out[sim.auto.renderer!.rig.fixtures[1].base * L_STRIDE + A.Dimmer], 0);
});

test("silence: warns, stays calm and never produces invalid values", () => {
  const sim = start({}, 2, { ...fest, pcm: new Float32Array(fest.rate * 40) });
  play(sim, 20, () => { for (let i = 0; i < sim.out.length; i += 7) assert.ok(Number.isFinite(sim.out[i])); });
  assert.ok(sim.auto.report().suggestions.some((s) => s.id === "noSignal"));
  assert.ok(sim.auto.renderer!.light < 0.25);
});

test("taste network learns likes and dislikes", () => {
  const net = new TasteNet(), r = mulberry(1), p = defaultParams();
  const scenes = Array.from({ length: 60 }, () => inventScene("drop", p, r));
  for (const s of scenes.slice(0, 30)) net.learn(s, 0.8, s.dim === "chase" || s.dim === "plane" ? 1 : -1);
  const avg = (l: typeof scenes) => l.reduce((a, s) => a + net.score(s, 0.8), 0) / Math.max(1, l.length);
  const good = scenes.slice(30).filter((s) => s.dim === "chase" || s.dim === "plane"), bad = scenes.slice(30).filter((s) => !good.includes(s));
  assert.ok(good.length > 0 && avg(good) > avg(bad) + 0.3, `${avg(good)} / ${avg(bad)}`);
});

test("document reader repairs damaged data", () => {
  const d = normalizeDoc({ params: { type: "toString", intensity: 9, colors: ["red"], palette: "x" }, scenes: [{ id: 1 }], taste: ["a"] });
  assert.ok(Object.hasOwn(SHOW_TYPES, d.params.type));
  assert.equal(d.params.intensity, 1);
  assert.equal(d.scenes.length, 0);
  assert.equal(d.taste, undefined);
  assert.equal(d.params.roles.lasers, false);
});
