/**
 * Pure fixture kinematics / dynamics helpers (no three.js, testable with `node --test`).
 *
 * Moving head convention (fixture local space, origin = centre of the base bottom):
 *   home beam direction = local +Y (tilt 0 = straight out of the base)
 *   dir(pan, tilt) = Ry(pan) * Rx(tilt) * (0, 1, 0) = (sin p sin t, cos t, cos p sin t)
 * Fixtures hung under a truss are simply rotated 180 deg about X by their transform.
 */
import { DEG, m34Compose, m34Invert, m34Point } from "./math.ts";

/**
 * Scanner (mirror) convention: home beam = local +Y out of the front of the body, pan deflects
 * towards +X, tilt towards +Z: dir = Rz(-pan) * Rx(tilt) * (0,1,0) = (cos t sin p, cos t cos p, sin t)
 */
export function scannerDir(panDeg: number, tiltDeg: number, out: Float32Array | number[], oo = 0): void {
  const p = panDeg * DEG, t = tiltDeg * DEG;
  const ct = Math.cos(t);
  out[oo] = ct * Math.sin(p);
  out[oo + 1] = ct * Math.cos(p);
  out[oo + 2] = Math.sin(t);
}

export function panTiltDir(panDeg: number, tiltDeg: number, out: Float32Array | number[], oo = 0): void {
  const p = panDeg * DEG, t = tiltDeg * DEG;
  const st = Math.sin(t);
  out[oo] = Math.sin(p) * st;
  out[oo + 1] = Math.cos(t);
  out[oo + 2] = Math.cos(p) * st;
}

/**
 * Motor model for one axis: trapezoidal velocity profile (accelerate, cruise, brake) toward target.
 * state: [pos, vel] at offset so (degrees, deg/s). Allocation free.
 */
export function motorStep(state: Float32Array, so: number, target: number, vmax: number, amax: number, dt: number): void {
  let pos = state[so], vel = state[so + 1];
  const d = target - pos;
  const ad = Math.abs(d);
  if (ad < 0.02 && Math.abs(vel) < amax * dt * 1.5) {
    state[so] = target;
    state[so + 1] = 0;
    return;
  }
  // velocity that still allows braking to stop exactly at the target
  let desired = Math.min(vmax, Math.sqrt(2 * amax * ad) * 0.97);
  if (d < 0) desired = -desired;
  const maxDv = amax * dt;
  let dv = desired - vel;
  if (dv > maxDv) dv = maxDv;
  else if (dv < -maxDv) dv = -maxDv;
  vel += dv;
  let step = vel * dt;
  // never overshoot
  if ((d > 0 && step > d) || (d < 0 && step < d)) {
    step = d;
    vel = 0;
  }
  pos += step;
  state[so] = pos;
  state[so + 1] = vel;
}

/** Motor parameters by visual kind (deg/s, deg/s^2) for pan and tilt at PTSpeed = 1. */
export function motorParams(kind: string, beamAngleMax: number, out: Float32Array): void {
  // beam fixtures (narrow) are much faster than big spots/washes
  const isBeam = beamAngleMax > 0 && beamAngleMax <= 8;
  if (kind === "scanner") {
    out[0] = 900; out[1] = 9000; out[2] = 900; out[3] = 9000; // mirror: very fast
  } else if (isBeam) {
    out[0] = 420; out[1] = 1400; out[2] = 380; out[3] = 1400; // 540 deg pan ~1.6 s
  } else {
    out[0] = 270; out[1] = 700; out[2] = 240; out[3] = 700; // 540 deg pan ~2.4 s
  }
}

/**
 * Strobe shape. mode: 0 none, 1 regular, 2 random, 3 pulse, 4 ramp-up, 5 ramp-down.
 * `phase` is the running cycle phase (cycles), `rnd` a per-cycle random in [0,1).
 */
export function strobeShape(mode: number, hz: number, phase: number, rnd: number): number {
  if (hz <= 0 || mode <= 0) return 1;
  const f = phase - Math.floor(phase);
  switch (mode | 0) {
    case 2: {
      // random: ~65 % of cycles flash, at a random offset inside the cycle
      if (rnd > 0.65) return 0;
      const duty = Math.min(0.45, 0.06 + hz * 0.015);
      const off = rnd * (1 - duty) / 0.65;
      return f >= off && f < off + duty ? 1 : 0;
    }
    case 3:
      return (1 - f) * (1 - f) * (1 - f);
    case 4:
      return f;
    case 5:
      return 1 - f;
    default: {
      const duty = Math.min(0.5, 0.1 + hz * 0.02);
      return f < duty ? 1 : 0;
    }
  }
}

/** Logical (programmer) pan/tilt -> physical (what the motors do). */
export function logicalToPhysical(pan: number, tilt: number, invertPan: boolean, invertTilt: boolean, swap: boolean, out: Float32Array | number[]): void {
  let p = invertPan ? -pan : pan;
  let t = invertTilt ? -tilt : tilt;
  if (swap) {
    const x = p;
    p = t;
    t = x;
  }
  out[0] = p;
  out[1] = t;
}

/** Physical -> logical (inverse of logicalToPhysical). */
export function physicalToLogical(p: number, t: number, invertPan: boolean, invertTilt: boolean, swap: boolean, out: Float32Array | number[]): void {
  if (swap) {
    const x = p;
    p = t;
    t = x;
  }
  out[0] = invertPan ? -p : p;
  out[1] = invertTilt ? -t : t;
}

export interface AimFixture {
  position: [number, number, number];
  rotation: [number, number, number]; // degrees XYZ
  /** local Y of the head pivot (pan/tilt rotation centre) */
  pivotY: number;
  panRange: number; // total degrees
  tiltRange: number;
  invertPan?: boolean;
  invertTilt?: boolean;
  swapPanTilt?: boolean;
  /** mirror scanner kinematics (see scannerDir) */
  scanner?: boolean;
}

const _m = new Float32Array(12);
const _inv = new Float32Array(12);
const _p = new Float32Array(3);
const _pt = [0, 0];

/**
 * Inverse kinematics: logical pan/tilt (degrees) so the beam of `fx` points at `point`.
 * Chooses, among all equivalent solutions inside the pan/tilt ranges, the one closest to the
 * current (logical) position. Returns null when the point is unreachable.
 */
export function solveAim(fx: AimFixture, point: [number, number, number], curPan: number, curTilt: number): { pan: number; tilt: number } | null {
  m34Compose(_m, 0, fx.position[0], fx.position[1], fx.position[2], fx.rotation[0], fx.rotation[1], fx.rotation[2], 1, 1, 1);
  m34Invert(_m, 0, _inv, 0);
  m34Point(_inv, 0, point[0], point[1], point[2], _p, 0);
  const lx = _p[0], ly = _p[1] - fx.pivotY, lz = _p[2];
  const len = Math.hypot(lx, ly, lz);
  if (len < 1e-4) return null;
  const nx = lx / len, ny = ly / len, nz = lz / len;
  const inv = !!fx.invertPan, invT = !!fx.invertTilt, sw = !!fx.swapPanTilt;
  logicalToPhysical(curPan, curTilt, inv, invT, sw, _pt);
  const cp = _pt[0], ct = _pt[1];
  if (fx.scanner) {
    const tilt = Math.asin(Math.max(-1, Math.min(1, nz))) / DEG;
    const pan = Math.atan2(nx, ny) / DEG;
    if (Math.abs(pan) > fx.panRange / 2 + 1e-3 || Math.abs(tilt) > fx.tiltRange / 2 + 1e-3) return null;
    physicalToLogical(pan, tilt, inv, invT, sw, _pt);
    return { pan: _pt[0], tilt: _pt[1] };
  }
  const t0 = Math.acos(Math.max(-1, Math.min(1, ny))) / DEG;
  const sinT = Math.sqrt(Math.max(0, 1 - ny * ny));
  const p0 = sinT < 1e-4 ? cp : Math.atan2(nx, nz) / DEG;
  const halfP = fx.panRange / 2 + 1e-3, halfT = fx.tiltRange / 2 + 1e-3;
  let best = -1, bp = 0, bt = 0;
  for (let s = 0; s < 2; s++) {
    const tilt = s === 0 ? t0 : -t0;
    const panBase = s === 0 ? p0 : p0 + 180;
    if (Math.abs(tilt) > halfT) continue;
    for (let k = -3; k <= 3; k++) {
      const pan = panBase + k * 360;
      if (Math.abs(pan) > halfP) continue;
      const d = (pan - cp) * (pan - cp) + (tilt - ct) * (tilt - ct);
      if (best < 0 || d < best) {
        best = d;
        bp = pan;
        bt = tilt;
      }
    }
  }
  if (best < 0) return null;
  physicalToLogical(bp, bt, inv, invT, sw, _pt);
  return { pan: _pt[0], tilt: _pt[1] };
}
