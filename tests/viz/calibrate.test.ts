import { test } from "node:test";
import assert from "node:assert/strict";
import { calibrate, missOf } from "../../src/viz/calibrate.ts";
import { solveAim, type AimFixture } from "../../src/viz/kinematics.ts";
import type { Vec3 } from "../../src/show/types.ts";

function rng(seed: number): () => number {
  let a = seed;
  return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
}
const corners: Vec3[] = [[-4, 1, 0], [4, 1, 0], [4, 1, -5], [-4, 1, -5]];
const probe: Vec3[] = [[0, 2.6, -2], [-2, 1, -3], [3, 1, -1], [0, 0, 5]];

/** a drawn head, the same head as it really hangs, and measurements by a person (0.2 degrees of slop) */
function scenario(seed: number, yaw: number, n: number) {
  const r = rng(seed * 7919 + 13), s = (k: number) => (r() * 2 - 1) * k;
  const drawn: AimFixture = { position: [s(4), 6, s(2) - 2], rotation: [180, s(30), 0], pivotY: 0.3, panRange: 540, tiltRange: 270, invertPan: seed % 2 === 0, scanner: false };
  const real: AimFixture = { ...drawn, position: [drawn.position[0] + s(0.6), 6 + s(0.4), drawn.position[2] + s(0.6)], rotation: [180 + s(4), drawn.rotation[1] + yaw + s(12), s(4)] };
  const measure = (at: Vec3) => { const a = solveAim(real, at, 0, 0)!; return { at, pan: a.pan + s(0.2), tilt: a.tilt + s(0.2) }; };
  return { drawn, real, measured: corners.slice(0, n).map(measure) };
}
/** how far from the target the REAL head lands when aimed with this pose */
function realMiss(real: AimFixture, pose: AimFixture): number {
  let sum = 0;
  for (const at of probe) { const a = solveAim(pose, at, 0, 0)!; sum += missOf(real, real, [{ at, ...a }]); }
  return sum / probe.length;
}

test("calibrate: four points bring a badly drawn head within centimetres, also at points never measured", () => {
  let before = 0, after = 0, worst = 0;
  for (let i = 0; i < 40; i++) {
    const { drawn, real, measured } = scenario(i, i % 4 === 3 ? 180 : 0, 4);
    const c = calibrate(drawn, measured);
    const m = realMiss(real, { ...drawn, ...c.pose });
    before += realMiss(real, drawn) / 40; after += m / 40; worst = Math.max(worst, m);
  }
  assert.ok(before > 0.7, `the drawing is wrong: ${before}`);
  assert.ok(after < 0.08, `mean ${after}`);
  assert.ok(worst < 0.25, `worst ${worst}`);
});

test("calibrate: one point fixes that point and improves the rest", () => {
  let before = 0, after = 0;
  for (let i = 0; i < 40; i++) {
    const { drawn, real, measured } = scenario(i, 0, 1);
    const c = calibrate(drawn, measured);
    assert.ok(c.after < 0.05, `miss at the point ${c.after}`);
    before += realMiss(real, drawn); after += realMiss(real, { ...drawn, ...c.pose });
  }
  assert.ok(after < before * 0.8, `${before / 40} -> ${after / 40}`);
});

test("calibrate: perfect measurements of a perfect drawing change nothing", () => {
  const { drawn } = scenario(1, 0, 4);
  const c = calibrate(drawn, corners.map((at) => ({ at, ...solveAim(drawn, at, 0, 0)! })));
  c.pose.position.forEach((v, i) => assert.ok(Math.abs(v - drawn.position[i]) < 0.01));
  assert.ok(c.after < 0.01);
});
