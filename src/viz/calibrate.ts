/**
 * Aim calibration: from a few "with this pan / tilt the real beam hits that known point" measurements,
 * find where the fixture really is and how it is really turned. Pure maths, testable with node.
 *
 * Six unknowns (position, yaw around its own axis, two leans). Every measurement gives two equations; what the
 * measurements do not settle stays as close as possible to the drawn pose, so one single point already helps.
 */
import type { CalibPoint, Transform, Vec3 } from "../show/types.ts";
import { logicalToPhysical, panTiltDir, scannerDir, type AimFixture } from "./kinematics.ts";
import { DEG, m34Compose, m34Dir, m34Point } from "./math.ts";

/** how wrong we expect a drawing to be: metres, degrees of lean, degrees of yaw; and how well a person aims */
const S_POS = 0.6, S_LEAN = 6, S_YAW = 60, S_AIM = 0.3;

type Pose = Pick<Transform, "position" | "rotation">;
type Rot = number[]; // 3x3 row major

function rotOf(r: Vec3): Rot {
  const m = new Float32Array(12);
  m34Compose(m, 0, 0, 0, 0, r[0], r[1], r[2], 1, 1, 1);
  return [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
}
function mul(a: Rot, b: Rot): Rot {
  const o: Rot = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]);
  return o;
}
function eulerOf(r: Rot): Vec3 {
  const y = Math.asin(Math.max(-1, Math.min(1, r[2])));
  const flat = Math.abs(r[2]) > 0.99999;
  const x = flat ? Math.atan2(r[7], r[4]) : Math.atan2(-r[5], r[8]);
  const z = flat ? 0 : Math.atan2(-r[1], r[0]);
  return [x / DEG, y / DEG, z / DEG];
}

/** drawn rotation, then yaw about the fixture's own axis, then the two leans */
function turned(base: Rot, yaw: number, a: number, b: number): Rot {
  const cy = Math.cos(yaw * DEG), sy = Math.sin(yaw * DEG), ca = Math.cos(a * DEG), sa = Math.sin(a * DEG), cb = Math.cos(b * DEG), sb = Math.sin(b * DEG);
  return mul(mul(mul(base, [cy, 0, sy, 0, 1, 0, -sy, 0, cy]), [1, 0, 0, 0, ca, -sa, 0, sa, ca]), [cb, -sb, 0, sb, cb, 0, 0, 0, 1]);
}

function localDir(fx: AimFixture, pan: number, tilt: number): number[] {
  const pt = [0, 0], d = [0, 0, 0];
  logicalToPhysical(pan, tilt, !!fx.invertPan, !!fx.invertTilt, !!fx.swapPanTilt, pt);
  (fx.scanner ? scannerDir : panTiltDir)(pt[0], pt[1], d);
  return d;
}

/** solve the small symmetric system A x = b in place (Gauss with pivoting) */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) {
      const k = A[r][c] / A[c][c];
      for (let j = c; j < n; j++) A[r][j] -= k * A[c][j];
      b[r] -= k * b[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    for (let j = r + 1; j < n; j++) b[r] -= A[r][j] * b[j];
    b[r] /= A[r][r];
  }
  return b;
}

export interface CalibResult {
  pose: Pose;
  /** mean miss at the measured points, in metres, with the drawn pose and with the corrected one */
  before: number;
  after: number;
}

/** mean distance between the measured points and the beam axis when the fixture is at `pose` */
export function missOf(fx: AimFixture, pose: Pose, pts: CalibPoint[]): number {
  let sum = 0;
  for (const p of pts) {
    const { o, d } = beam(fx, pose, p.pan, p.tilt);
    const v = [p.at[0] - o[0], p.at[1] - o[1], p.at[2] - o[2]];
    const along = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
    const len = Math.hypot(v[0], v[1], v[2]);
    sum += along <= 0 ? len : Math.sqrt(Math.max(0, len * len - along * along));
  }
  return pts.length ? sum / pts.length : 0;
}

/** origin and direction of the beam in the room */
export function beam(fx: AimFixture, pose: Pose, pan: number, tilt: number): { o: Vec3; d: Vec3 } {
  const m = new Float32Array(12), o = new Float32Array(3), d = new Float32Array(3), l = localDir(fx, pan, tilt);
  const [x, y, z] = pose.position, [rx, ry, rz] = pose.rotation;
  m34Compose(m, 0, x, y, z, rx, ry, rz, 1, 1, 1);
  m34Point(m, 0, 0, fx.pivotY, 0, o, 0);
  m34Dir(m, 0, l[0], l[1], l[2], d, 0);
  return { o: [o[0], o[1], o[2]], d: [d[0], d[1], d[2]] };
}

export function calibrate(fx: AimFixture, pts: CalibPoint[]): CalibResult {
  const base = rotOf(fx.rotation);
  const dirs = pts.map((p) => localDir(fx, p.pan, p.tilt));
  // unknowns are already divided by their expected size: the prior is simply |x|^2
  const residuals = (x: number[]): number[] => {
    const R = turned(base, x[3] * S_YAW, x[4] * S_LEAN, x[5] * S_LEAN);
    const px = fx.position[0] + x[0] * S_POS + R[1] * fx.pivotY, py = fx.position[1] + x[1] * S_POS + R[4] * fx.pivotY, pz = fx.position[2] + x[2] * S_POS + R[7] * fx.pivotY;
    const out = [...x];
    pts.forEach((p, i) => {
      const d = dirs[i], vx = p.at[0] - px, vy = p.at[1] - py, vz = p.at[2] - pz, n = Math.hypot(vx, vy, vz) || 1, w = 1 / (S_AIM * DEG);
      out.push(
        (R[0] * d[0] + R[1] * d[1] + R[2] * d[2] - vx / n) * w,
        (R[3] * d[0] + R[4] * d[1] + R[5] * d[2] - vy / n) * w,
        (R[6] * d[0] + R[7] * d[1] + R[8] * d[2] - vz / n) * w,
      );
    });
    return out;
  };
  const cost = (r: number[]): number => r.reduce((a, v) => a + v * v, 0);
  let best: number[] = [0, 0, 0, 0, 0, 0], bestCost = Infinity;
  // a fixture hung a quarter or half turn round is a common mistake: start from every side
  for (const yaw of [0, 90, -90, 180]) {
    let x = [0, 0, 0, yaw / S_YAW, 0, 0], r = residuals(x), c = cost(r), lambda = 1e-2;
    for (let it = 0; it < 80; it++) {
      const J = x.map((_, k) => {
        const y = [...x];
        y[k] += 1e-5;
        return residuals(y).map((v, i) => (v - r[i]) / 1e-5);
      });
      const A = J.map((a, i) => J.map((b, j) => a.reduce((s, v, k) => s + v * b[k], 0) * (i === j ? 1 + lambda : 1)));
      const step = solve(A, J.map((a) => -a.reduce((s, v, k) => s + v * r[k], 0)));
      if (!step) break;
      const y = x.map((v, k) => v + step[k]), ry = residuals(y), cy = cost(ry);
      if (cy < c) {
        const gain = c - cy;
        x = y; r = ry; c = cy;
        lambda = Math.max(1e-7, lambda / 5);
        if (gain < 1e-7) break;
      } else {
        lambda *= 6;
        if (lambda > 1e8) break;
      }
    }
    if (c < bestCost) { bestCost = c; best = x; }
  }
  const pose: Pose = {
    position: [fx.position[0] + best[0] * S_POS, fx.position[1] + best[1] * S_POS, fx.position[2] + best[2] * S_POS],
    rotation: eulerOf(turned(base, best[3] * S_YAW, best[4] * S_LEAN, best[5] * S_LEAN)),
  };
  return { pose, before: missOf(fx, fx, pts), after: missOf(fx, pose, pts) };
}
