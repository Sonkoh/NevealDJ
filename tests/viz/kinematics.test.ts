/**
 * Visualizer fixture kinematics: aim IK, motor model, strobe shapes, logical/physical mapping.
 * Run with `node --test tests/viz/`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  logicalToPhysical,
  motorStep,
  panTiltDir,
  physicalToLogical,
  scannerDir,
  solveAim,
  strobeShape,
} from "../../src/viz/kinematics.ts";
import type { AimFixture } from "../../src/viz/kinematics.ts";
import { m34Compose, m34Dir, m34Point } from "../../src/viz/math.ts";

const close = (a: number, b: number, eps: number, label: string): void => {
  assert.ok(Math.abs(a - b) <= eps, `${label}: got ${a}, expected ${b}`);
};

/** Forward kinematics: world-space beam direction of a fixture for logical pan/tilt. */
function beamWorld(fx: AimFixture, pan: number, tilt: number): { o: number[]; d: number[] } {
  const pt = [0, 0];
  logicalToPhysical(pan, tilt, !!fx.invertPan, !!fx.invertTilt, !!fx.swapPanTilt, pt);
  const dl = [0, 0, 0];
  if (fx.scanner) scannerDir(pt[0], pt[1], dl);
  else panTiltDir(pt[0], pt[1], dl);
  const m = new Float32Array(12);
  m34Compose(m, 0, fx.position[0], fx.position[1], fx.position[2], fx.rotation[0], fx.rotation[1], fx.rotation[2], 1, 1, 1);
  const o = new Float32Array(3);
  const d = new Float32Array(3);
  m34Point(m, 0, 0, fx.pivotY, 0, o, 0);
  m34Dir(m, 0, dl[0], dl[1], dl[2], d, 0);
  return { o: [o[0], o[1], o[2]], d: [d[0], d[1], d[2]] };
}

function assertHits(fx: AimFixture, target: [number, number, number], cur: [number, number]): { pan: number; tilt: number } {
  const r = solveAim(fx, target, cur[0], cur[1]);
  assert.ok(r !== null, "solution expected");
  const sol = r as { pan: number; tilt: number };
  const { o, d } = beamWorld(fx, sol.pan, sol.tilt);
  const v = [target[0] - o[0], target[1] - o[1], target[2] - o[2]];
  const len = Math.hypot(v[0], v[1], v[2]);
  const dot = (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / len;
  close(dot, 1, 1e-4, "beam points at target");
  assert.ok(Math.abs(sol.pan) <= fx.panRange / 2 + 1e-2, "pan in range");
  assert.ok(Math.abs(sol.tilt) <= fx.tiltRange / 2 + 1e-2, "tilt in range");
  return sol;
}

test("panTiltDir: home is +Y, tilt 90 pan 0 is +Z, pan 90 tilt 90 is +X", () => {
  const o = [0, 0, 0];
  panTiltDir(0, 0, o);
  close(o[1], 1, 1e-6, "home y");
  panTiltDir(0, 90, o);
  close(o[2], 1, 1e-6, "tilt z");
  panTiltDir(90, 90, o);
  close(o[0], 1, 1e-6, "pan x");
});

test("solveAim: floor-standing head hits targets all around", () => {
  const fx: AimFixture = { position: [1, 0, -2], rotation: [0, 0, 0], pivotY: 0.3, panRange: 540, tiltRange: 270 };
  const targets: [number, number, number][] = [[5, 3, 4], [-4, 6, -8], [1, 10, -2.01], [0, 0.5, 6], [8, -0.2, -2]];
  for (const t of targets) assertHits(fx, t, [0, 0]);
});

test("solveAim: hung head (rotated 180 about X) aims at the floor", () => {
  const fx: AimFixture = { position: [0, 8, -4], rotation: [180, 30, 0], pivotY: 0.35, panRange: 540, tiltRange: 270 };
  assertHits(fx, [0, 0, 0], [0, 0]);
  assertHits(fx, [-6, 0, -10], [0, 0]);
  assertHits(fx, [3, 1.7, 8], [100, -40]);
});

test("solveAim: chooses the solution closest to the current position", () => {
  const fx: AimFixture = { position: [0, 0, 0], rotation: [0, 0, 0], pivotY: 0, panRange: 540, tiltRange: 270 };
  const target: [number, number, number] = [3, 3, 0];
  const a = assertHits(fx, target, [90, 45]);
  close(a.pan, 90, 1e-3, "near pan");
  close(a.tilt, 45, 1e-3, "near tilt");
  // from pan -90 the flipped solution (pan -90, tilt -45) is closer
  const b = assertHits(fx, target, [-90, -45]);
  close(b.pan, -90, 1e-3, "flipped pan");
  close(b.tilt, -45, 1e-3, "flipped tilt");
  // from pan 260 the (pan+180, -tilt) solution at 270 is closest (pan range 540 allows +-270)
  const c = assertHits(fx, target, [260, 45]);
  close(c.pan, 270, 1e-3, "wrapped pan");
  close(c.tilt, -45, 1e-3, "wrapped tilt");
});

test("solveAim: inverted / swapped axes still hit the target", () => {
  const fx: AimFixture = {
    position: [2, 6, 1], rotation: [180, -20, 0], pivotY: 0.3, panRange: 540, tiltRange: 270,
    invertPan: true, invertTilt: true, swapPanTilt: true,
  };
  assertHits(fx, [0, 0, 5], [0, 0]);
  assertHits(fx, [-5, 0, -5], [30, 10]);
});

test("solveAim: scanner mirror kinematics and range limits", () => {
  const fx: AimFixture = { position: [0, 3, 0], rotation: [0, 0, 0], pivotY: 0.1, panRange: 170, tiltRange: 90, scanner: true };
  assertHits(fx, [2, 8, 1], [0, 0]);
  // behind the mirror: unreachable
  assert.equal(solveAim(fx, [0, -5, 0], 0, 0), null);
});

test("motorStep: reaches target without overshoot and respects vmax", () => {
  const s = new Float32Array(2);
  const vmax = 270, amax = 700, dt = 1 / 60;
  let maxPos = 0, maxVel = 0, t = 0;
  while (t < 5 && !(s[0] === 540 && s[1] === 0)) {
    motorStep(s, 0, 540, vmax, amax, dt);
    maxPos = Math.max(maxPos, s[0]);
    maxVel = Math.max(maxVel, Math.abs(s[1]));
    t += dt;
  }
  assert.equal(s[0], 540);
  assert.equal(s[1], 0);
  assert.ok(maxPos <= 540 + 1e-3, "no overshoot");
  assert.ok(maxVel <= vmax + 1e-3, "vmax respected");
  // 540 deg at 270 deg/s with 700 deg/s^2 accel: ~2.4 s
  assert.ok(t > 2.0 && t < 3.0, `travel time ${t}`);
});

test("strobeShape: modes", () => {
  assert.equal(strobeShape(0, 10, 0.3, 0), 1, "no strobe -> open");
  assert.equal(strobeShape(1, 0, 0.3, 0), 1, "0 Hz -> open");
  assert.equal(strobeShape(1, 10, 0.05, 0), 1, "regular on");
  assert.equal(strobeShape(1, 10, 0.9, 0), 0, "regular off");
  close(strobeShape(4, 5, 0.25, 0), 0.25, 1e-9, "ramp up");
  close(strobeShape(5, 5, 0.25, 0), 0.75, 1e-9, "ramp down");
  assert.equal(strobeShape(3, 5, 0, 0), 1, "pulse peak");
  assert.ok(strobeShape(3, 5, 0.5, 0) < 0.2, "pulse decays");
  assert.equal(strobeShape(2, 10, 0.5, 0.9), 0, "random skipped cycle");
});

test("logical <-> physical round trip for every flag combination", () => {
  const a = [0, 0], b = [0, 0];
  for (let m = 0; m < 8; m++) {
    const ip = (m & 1) !== 0, it = (m & 2) !== 0, sw = (m & 4) !== 0;
    logicalToPhysical(123, -45, ip, it, sw, a);
    physicalToLogical(a[0], a[1], ip, it, sw, b);
    close(b[0], 123, 1e-9, `pan m=${m}`);
    close(b[1], -45, 1e-9, `tilt m=${m}`);
  }
});
