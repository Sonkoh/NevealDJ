/**
 * Codec round trips: logical -> DMX -> visual must reflect what the real fixture does.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { A, V, L_STRIDE, V_STRIDE } from "../../src/core/attributes.ts";
import { rig, near } from "./helpers.ts";
import { EmitterSolver, PaletteMatcher } from "../../src/core/color.ts";
import { parseOfl } from "../../src/core/profile/ofl.ts";
import { buildLayout } from "../../src/core/layout.ts";
import { compileCodec } from "../../src/core/codec/index.ts";
import type { LibraryEntry } from "../../src/core/profile/types.ts";

const msg = (label: string, got: number) => `${label}: got ${got}`;

test("dimmer 50% -> visual 0.5 (16-bit dimmer)", () => {
  const r = rig("neveal:beam-7r", "Extended");
  r.set(A.Dimmer, 0.5);
  r.run();
  assert.ok(near(r.vis(V.Intensity), 0.5, 0.005), msg("intensity", r.vis(V.Intensity)));
  // dimmer is channel 3 (offset 2) coarse + fine at offset 3
  assert.equal(r.ch(2) * 256 + r.ch(3), 32768);
});

test("pan/tilt degrees round trip on 16-bit, invert & swap", () => {
  const r = rig("neveal:beam-7r", "Extended");
  for (const [p, t] of [[0, 0], [90, -45], [-200, 120], [270, -135]]) {
    r.set(A.Pan, p);
    r.set(A.Tilt, t);
    r.run();
    assert.ok(near(r.vis(V.Pan), p, 0.02), msg(`pan ${p}`, r.vis(V.Pan)));
    assert.ok(near(r.vis(V.Tilt), t, 0.02), msg(`tilt ${t}`, r.vis(V.Tilt)));
  }
  // clamped to the physical range
  r.set(A.Pan, 400);
  r.run();
  assert.ok(near(r.vis(V.Pan), 270, 0.02));
  // 8-bit mode quantises
  const r8 = rig("neveal:beam-7r", "Standard");
  r8.set(A.Pan, 100);
  r8.run();
  assert.ok(near(r8.vis(V.Pan), 100, 1.2), msg("pan 8-bit", r8.vis(V.Pan)));
  // invert: physical pan is mirrored
  const ri = rig("neveal:beam-7r", "Extended", { invertPan: true });
  ri.set(A.Pan, 30);
  ri.run();
  assert.ok(near(ri.vis(V.Pan), -30, 0.02));
  const rs = rig("neveal:beam-7r", "Extended", { swapPanTilt: true });
  rs.set(A.Pan, 20);
  rs.set(A.Tilt, 50);
  rs.run();
  assert.ok(near(rs.vis(V.Pan), 50, 0.02) && near(rs.vis(V.Tilt), 20, 0.02));
});

test("red on RGBW par -> visual red; white extraction", () => {
  const r = rig("neveal:par-rgbw", "8ch");
  r.set(A.Dimmer, 1);
  r.set(A.ColorR, 1);
  r.set(A.ColorG, 0);
  r.set(A.ColorB, 0);
  r.run();
  assert.deepEqual([r.ch(1), r.ch(2), r.ch(3), r.ch(4)], [255, 0, 0, 0]);
  assert.ok(near(r.vis(V.R), 1) && near(r.vis(V.G), 0) && near(r.vis(V.B), 0));
  assert.ok(near(r.vis(V.Intensity), 1));
  // white -> white emitter only
  r.set(A.ColorG, 1);
  r.set(A.ColorB, 1);
  r.run();
  assert.deepEqual([r.ch(1), r.ch(2), r.ch(3), r.ch(4)], [0, 0, 0, 255]);
  assert.ok(near(r.vis(V.R), 1) && near(r.vis(V.G), 1) && near(r.vis(V.B), 1));
  // pastel pink: white takes the common part
  r.set(A.ColorG, 0.5);
  r.set(A.ColorB, 0.6);
  r.run();
  assert.equal(r.ch(4), 128);
  assert.ok(near(r.vis(V.R), 1) && near(r.vis(V.G), 0.5) && near(r.vis(V.B), 0.6));
});

test("RGBW without dimmer channel: intensity scales emitters", () => {
  const r = rig("neveal:par-rgbw", "4ch");
  r.set(A.Dimmer, 0.5);
  r.set(A.ColorR, 1);
  r.set(A.ColorG, 0);
  r.set(A.ColorB, 0);
  r.run();
  assert.equal(r.ch(0), 128);
  assert.ok(near(r.vis(V.Intensity), 0.5) && near(r.vis(V.R), 1) && near(r.vis(V.G), 0));
});

test("RGBWA+UV: amber extraction and UV", () => {
  const r = rig("neveal:par-rgbwauv", "10ch");
  r.set(A.Dimmer, 1);
  r.set(A.ColorR, 1);
  r.set(A.ColorG, 0.52);
  r.set(A.ColorB, 0);
  r.set(A.UV, 0.5);
  r.run();
  assert.ok(r.ch(5) > 240, msg("amber", r.ch(5)));
  assert.ok(r.ch(1) < 10 && r.ch(2) < 10, "red/green nearly unused");
  assert.ok(near(r.vis(V.UV), 0.5));
});

test("red on colour-wheel-only fixture -> nearest red slot, visual red", () => {
  const r = rig("neveal:beam-7r", "Extended");
  r.set(A.Dimmer, 1);
  r.set(A.ColorR, 1);
  r.set(A.ColorG, 0);
  r.set(A.ColorB, 0);
  r.run();
  assert.ok(r.vis(V.R) > 0.6 && r.vis(V.G) < 0.05 && r.vis(V.B) < 0.05, `rgb ${r.vis(V.R)} ${r.vis(V.G)} ${r.vis(V.B)}`);
  // blue
  r.set(A.ColorR, 0);
  r.set(A.ColorB, 1);
  r.run();
  assert.ok(r.vis(V.B) > 0.2 && r.vis(V.R) < 0.1, `blue ${r.vis(V.R)} ${r.vis(V.G)} ${r.vis(V.B)}`);
  // white -> open
  r.set(A.ColorR, 1);
  r.set(A.ColorG, 1);
  r.run();
  assert.ok(near(r.vis(V.R), 1) && near(r.vis(V.G), 1) && near(r.vis(V.B), 1));
  // explicit slot k=3 (Yellow)
  r.set(A.ColorWheel, 3);
  r.run();
  assert.ok(r.vis(V.R) > 0.8 && r.vis(V.G) > 0.6 && r.vis(V.B) < 0.05, "yellow slot");
});

test("CMY spot mixes subtractively", () => {
  const r = rig("neveal:spot", "Extended");
  r.set(A.Dimmer, 1);
  r.set(A.ColorR, 0);
  r.set(A.ColorG, 1);
  r.set(A.ColorB, 1);
  r.run();
  assert.ok(r.vis(V.R) < 0.05 && r.vis(V.G) > 0.9 && r.vis(V.B) > 0.9, `cyan ${r.vis(V.R)}`);
});

test("strobe Hz -> visual Hz, shutter closed", () => {
  const r = rig("neveal:beam-7r", "Extended");
  r.set(A.Dimmer, 1);
  for (const hz of [1, 5, 12.5, 20]) {
    r.set(A.Strobe, hz);
    r.run();
    assert.ok(near(r.vis(V.StrobeHz), hz, 0.2), msg(`strobe ${hz}`, r.vis(V.StrobeHz)));
    assert.equal(r.vis(V.StrobeMode), 1);
  }
  r.set(A.Strobe, 0);
  r.set(A.Shutter, 0);
  r.run();
  assert.equal(r.vis(V.Intensity), 0);
  assert.equal(r.vis(V.StrobeHz), 0);
  // par: strobe channel
  const p = rig("neveal:par-rgbw", "8ch");
  p.set(A.Dimmer, 1);
  p.set(A.Strobe, 10);
  p.run();
  assert.ok(near(p.vis(V.StrobeHz), 10, 0.2));
  // par without closed capability: shutter closed -> dimmer 0
  p.set(A.Strobe, 0);
  p.set(A.Shutter, 0);
  p.run();
  assert.equal(p.ch(0), 0);
  assert.equal(p.vis(V.Intensity), 0);
});

test("gobo k, gobo shake, gobo rotation, prism", () => {
  const r = rig("neveal:beam-7r", "Extended");
  r.set(A.Dimmer, 1);
  r.set(A.Gobo, 4);
  r.run();
  assert.equal(r.vis(V.Gobo), 4);
  assert.ok(r.vis(V.GoboHash) >= 1 && r.vis(V.GoboHash) <= 15);
  r.set(A.GoboShake, 0.5);
  r.run();
  assert.equal(r.vis(V.Gobo), 4);
  assert.ok(r.vis(V.GoboShake) > 0);
  r.set(A.GoboShake, 0);
  r.set(A.Gobo, 0);
  r.run();
  assert.equal(r.vis(V.Gobo), 0);
  assert.equal(r.vis(V.GoboHash), 0);
  r.set(A.Prism, 1);
  r.set(A.PrismRot, 0.5);
  r.run();
  assert.equal(r.vis(V.PrismFacets), 8);
  assert.ok(near(r.vis(V.PrismRot), 0.5, 0.05), msg("prism rot", r.vis(V.PrismRot)));
  r.set(A.PrismRot, -1);
  r.run();
  assert.ok(near(r.vis(V.PrismRot), -1, 0.06), msg("prism rot ccw", r.vis(V.PrismRot)));

  const s = rig("neveal:spot", "Extended");
  s.set(A.Dimmer, 1);
  s.set(A.Gobo, 2);
  s.set(A.Gobo2, 5);
  s.set(A.GoboRot, 1);
  s.run();
  assert.equal(s.vis(V.Gobo), 2);
  assert.equal(s.vis(V.Gobo2), 5);
  assert.ok(near(s.vis(V.GoboRot), 1, 0.05), msg("gobo rot", s.vis(V.GoboRot)));
});

test("zoom degrees round trip, default and fixed lens", () => {
  const r = rig("neveal:wash-zoom", "Extended");
  r.set(A.Dimmer, 1);
  for (const z of [7, 12, 30, 50]) {
    r.set(A.Zoom, z);
    r.run();
    assert.ok(near(r.vis(V.BeamAngle), z, 0.05), msg(`zoom ${z}`, r.vis(V.BeamAngle)));
  }
  r.set(A.Zoom, 80);
  r.run();
  assert.ok(near(r.vis(V.BeamAngle), 50, 0.05));
  const s = rig("neveal:spot", "Extended");
  s.set(A.Zoom, 20);
  s.run();
  assert.ok(near(s.vis(V.BeamAngle), 20, 0.05));
  const b = rig("neveal:beam-7r");
  b.set(A.Zoom, 30);
  b.run();
  assert.equal(b.vis(V.BeamAngle), 2);
});

test("pixel bar: per-pixel colour, master dimmer", () => {
  const r = rig("neveal:pixel-bar-12", "38ch");
  assert.equal(r.layout.elementCount, 13);
  r.set(A.Dimmer, 0.8);
  for (let p = 1; p <= 12; p++) {
    r.set(A.ColorR, p % 2 ? 1 : 0, p);
    r.set(A.ColorG, 0, p);
    r.set(A.ColorB, p % 2 ? 0 : 1, p);
  }
  r.run();
  assert.equal(r.ch(0), 204);
  for (let p = 1; p <= 12; p++) {
    assert.ok(near(r.vis(V.Intensity, p), 0.8), `pixel ${p} intensity ${r.vis(V.Intensity, p)}`);
    assert.ok(near(r.vis(V.R, p), p % 2 ? 1 : 0) && near(r.vis(V.B, p), p % 2 ? 0 : 1), `pixel ${p} colour`);
  }
  assert.ok(near(r.vis(V.Intensity, 0), 0.8));
  // strobe from master reaches pixels
  r.set(A.Strobe, 8);
  r.run();
  assert.ok(near(r.vis(V.StrobeHz, 5), 8, 0.2));
  // mode without master dimmer: pixel brightness = pixel dim x element-0 dim
  const r2 = rig("neveal:pixel-bar-12", "36ch");
  r2.set(A.Dimmer, 0.5);
  r2.set(A.ColorG, 0, 3);
  r2.set(A.ColorB, 0, 3);
  r2.run();
  assert.equal(r2.ch(6), 128);
  assert.ok(near(r2.vis(V.Intensity, 3), 0.5) && near(r2.vis(V.R, 3), 1) && near(r2.vis(V.G, 3), 0));
  assert.ok(near(r2.vis(V.Intensity, 0), 0.5), msg("master summary", r2.vis(V.Intensity, 0)));
});

test("matrix 5x5, blinder groups, strobe/laser/smoke/hazer/screen", () => {
  const m = rig("neveal:matrix-5x5", "77ch");
  assert.equal(m.layout.elementCount, 26);
  m.set(A.Dimmer, 1);
  m.set(A.ColorR, 0, 13);
  m.set(A.ColorG, 1, 13);
  m.set(A.ColorB, 0, 13);
  m.run();
  assert.ok(near(m.vis(V.G, 13), 1) && near(m.vis(V.R, 13), 0));

  const b = rig("neveal:blinder-2", "2ch");
  b.set(A.Dimmer, 1);
  b.set(A.Dimmer, 0.25, 2);
  b.run();
  assert.ok(near(b.vis(V.Intensity, 1), 1) && near(b.vis(V.Intensity, 2), 0.25));
  assert.ok(near(b.vis(V.Intensity, 0), 1));

  const s = rig("neveal:strobe");
  s.set(A.Dimmer, 1);
  s.set(A.Strobe, 15);
  s.run();
  assert.ok(near(s.vis(V.StrobeHz), 15, 0.2), msg("atomic", s.vis(V.StrobeHz)));
  assert.equal(s.vis(V.StrobeMode), 1);

  const l = rig("neveal:laser-rgb");
  l.set(A.Dimmer, 1);
  l.set(A.Macro, 3);
  l.set(A.FxSize, 0.25);
  l.set(A.FxRot, 1);
  l.set(A.ColorR, 0);
  l.set(A.ColorB, 0);
  l.run();
  assert.equal(l.vis(V.Macro), 3);
  assert.ok(near(l.vis(V.FxSize), 0.25, 0.01));
  assert.ok(near(l.vis(V.FxRot), 1, 0.05), msg("laser rot", l.vis(V.FxRot)));
  assert.ok(near(l.vis(V.G), 1) && near(l.vis(V.R), 0), "laser green preset");

  const f = rig("neveal:smoke");
  f.set(A.Fog, 0.6);
  f.run();
  assert.ok(near(f.vis(V.Fog), 0.6, 0.01));
  assert.equal(f.vis(V.Intensity), 0);
  f.set(A.Fog, 0);
  f.run();
  assert.equal(f.vis(V.Fog), 0);

  const h = rig("neveal:hazer");
  h.set(A.Fog, 0.3);
  h.set(A.Fan, 0.7);
  h.run();
  assert.ok(near(h.vis(V.Fog), 0.3, 0.01) && near(h.vis(V.Fan), 0.7, 0.01), `haze ${h.vis(V.Fog)} fan ${h.vis(V.Fan)}`);

  const sc = rig("neveal:led-screen");
  sc.set(A.Dimmer, 1);
  sc.set(A.MediaClip, 7);
  sc.set(A.MediaSpeed, 2);
  sc.set(A.MediaFx, 0.5);
  sc.set(A.ColorB, 0.5);
  sc.run();
  assert.equal(sc.vis(V.MediaClip), 7);
  assert.ok(near(sc.vis(V.MediaSpeed), 2, 0.02) && near(sc.vis(V.MediaFx), 0.5) && near(sc.vis(V.B), 0.5));
  assert.ok(near(sc.vis(V.Intensity), 1));
});

test("halogen dimmer, flower, scanner", () => {
  const d = rig("neveal:dimmer");
  d.set(A.Dimmer, 0.3);
  d.run();
  assert.ok(near(d.vis(V.Intensity), 0.3) && d.vis(V.B) < d.vis(V.R), "warm halogen");
  const fl = rig("neveal:flower");
  fl.set(A.Dimmer, 1);
  fl.set(A.FxRot, -0.5);
  fl.run();
  assert.ok(near(fl.vis(V.FxRot), -0.5, 0.05), msg("flower rot", fl.vis(V.FxRot)));
  const sc = rig("neveal:scanner");
  sc.set(A.Dimmer, 1);
  sc.set(A.Pan, 40);
  sc.set(A.Tilt, -20);
  sc.set(A.ColorR, 0);
  sc.set(A.ColorG, 1);
  sc.set(A.ColorB, 0);
  sc.run();
  assert.ok(near(sc.vis(V.Pan), 40, 1) && near(sc.vis(V.Tilt), -20, 0.5));
  assert.ok(sc.vis(V.G) > 0.2 && sc.vis(V.R) < 0.05, "scanner green slot");
});

test("solver & palette basics", () => {
  const s = new EmitterSolver(["Red", "Green", "Blue", "Warm White", "Cold White"]);
  const out = new Float32Array(5);
  s.solve(1, 1, 1, out);
  assert.ok(out[4] > 0.9, "cold white for white");
  const pm = new PaletteMatcher(Float32Array.from([1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 1]));
  assert.equal(pm.nearest(0.5, 0, 0), 1);
  assert.equal(pm.nearest(0.9, 0.9, 0.9), 0);
  assert.equal(pm.nearest(0, 0.1, 0.9), 3);
});

test("every library fixture encodes/decodes without throwing or NaN", { skip: !existsSync(join(import.meta.dirname, "..", "..", "public", "library", "index.json")) }, () => {
  const lib = join(import.meta.dirname, "..", "..", "public", "library");
  const index = JSON.parse(readFileSync(join(lib, "index.json"), "utf8")) as LibraryEntry[];
  const failures: string[] = [];
  for (const e of index) {
    const p = parseOfl(e.id, JSON.parse(readFileSync(join(lib, e.path), "utf8")));
    for (const m of p.modes) {
      const f = { id: "x", fid: 1, name: "x", profileId: e.id, mode: m.name, universe: 1, address: 1, transform: { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] } };
      try {
        const layout = buildLayout([f], new Map([[e.id, p]]));
        const codec = compileCodec(layout.fixtures[0], f);
        const lv = new Float32Array(layout.elementCount * L_STRIDE);
        const vis = new Float32Array(layout.elementCount * V_STRIDE);
        const dmx = new Uint8Array(Math.max(512, m.channelCount + 8));
        for (let el = 0; el < layout.elementCount; el++) {
          const b = el * L_STRIDE;
          lv[b + A.Dimmer] = 0.7;
          lv[b + A.ColorR] = 1;
          lv[b + A.ColorG] = 0.3;
          lv[b + A.Shutter] = 1;
          lv[b + A.Strobe] = 5;
          lv[b + A.Gobo] = 2;
          lv[b + A.Prism] = 1;
          lv[b + A.Zoom] = 20;
          lv[b + A.Pan] = 45;
          lv[b + A.Macro] = 2;
          lv[b + A.PTSpeed] = 1;
          lv[b + A.Iris] = 1;
        }
        codec.encode(lv, dmx, 0);
        codec.decode(dmx, 0, vis);
        for (let i = 0; i < vis.length; i++) if (!Number.isFinite(vis[i])) throw new Error(`NaN visual at ${i % V_STRIDE}`);
      } catch (err) {
        failures.push(`${e.id} [${m.name}]: ${(err as Error).message}`);
      }
    }
  }
  assert.deepEqual(failures.slice(0, 20), []);
});
