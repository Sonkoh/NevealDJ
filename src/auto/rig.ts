/**
 * The rig as Autoshow sees it: every fixture gets a role, a place inside its role and world position; every
 * light-emitting element (heads and pixels) gets normalised room coordinates. Built once per patch.
 */
import type { PatchLayout } from "../core/layout.ts";
import type { Fixture } from "../show/types.ts";
import type { FixtureProfile } from "../core/profile/types.ts";
import { m34Compose, m34Invert } from "../viz/math.ts";
import type { RoleId } from "./types.ts";

export interface RigFixture {
  role: RoleId;
  base: number; // element index of the master
  count: number;
  hasColor: boolean;
  movable: boolean;
  scanner: boolean;
  hazer: boolean;
  /** order inside the role from stage left to right, 0..1 */
  u: number;
  index: number;
  n: number;
  /** depth row 0 = front */
  row: number;
  x: number; y: number; z: number;
  /** world -> fixture matrix */
  inv: Float32Array;
  panHalf: number; tiltHalf: number;
  invertPan: boolean; invertTilt: boolean; swap: boolean;
  zoomMin: number; zoomMax: number;
  gobos: number;
  prism: boolean;
  strobes: boolean;
  /** lasers: figures it can draw (values of A.Macro), without its own automatic / sound programs */
  figures: number[];
  /** light that fills the room (washes and wide heads), and the fixture it copies in a mirrored scene */
  filler: boolean;
  twin: number;
  /** element range in the emitter arrays */
  e0: number; e1: number;
}

export interface Rig {
  fixtures: RigFixture[];
  /** per emitter: element index, owner, normalised coordinates */
  elem: Int32Array;
  owner: Int32Array;
  nx: Float32Array; ny: Float32Array; nz: Float32Array;
  /** emitter each one copies in a mirrored scene: its partner on the left half, or itself */
  twin: Int32Array;
  /** 0..1 left to right over the emitters of the same fixture role */
  u: Float32Array;
  /** emitters without smoke / haze machines */
  count: number;
  center: [number, number, number];
  size: [number, number, number];
}

export function roleOf(kind: string): RoleId | null {
  switch (kind) {
    case "moving-head": case "scanner": return "heads";
    case "par": case "wash-bar": case "dimmer": case "generic": case "flower": return "wash";
    case "pixel-bar": case "matrix": return "pixels";
    case "strobe": return "strobes";
    case "blinder": return "blinders";
    case "laser": return "lasers";
    case "screen": return "screens";
    case "smoke": case "hazer": return "smoke";
    default: return null;
  }
}

export function buildRig(layout: PatchLayout, fixtures: Fixture[]): Rig {
  const list: RigFixture[] = [];
  const m = new Float32Array(12);
  const elem: number[] = [], owner: number[] = [], px: number[] = [], py: number[] = [], pz: number[] = [];
  for (const lf of layout.fixtures) {
    const f = fixtures[lf.index];
    const p: FixtureProfile | undefined = lf.profile;
    const role = p ? roleOf(p.kind) : null;
    if (!f || !p || !role) continue;
    const [x, y, z] = f.transform.position, [rx, ry, rz] = f.transform.rotation;
    m34Compose(m, 0, x, y, z, rx, ry, rz, 1, 1, 1);
    // the point pan and tilt turn around (same proportions as the 3D model)
    const py0 = p.physical.dims[1] * (p.kind === "moving-head" ? 0.63 : p.kind === "scanner" ? 0.9 : 0);
    const inv = new Float32Array(12);
    m34Invert(m, 0, inv, 0);
    let hasColor = false, strobes = false, gobos = 0, prism = false;
    const mode = p.modes.find((k) => k.name === f.mode) ?? p.modes[0];
    for (const c of mode?.channels ?? []) for (const cap of c.capabilities) {
      if (cap.type === "ColorIntensity" || cap.type === "ColorPreset" || cap.colors?.length) hasColor = true;
      if (cap.type === "ShutterStrobe" && cap.shutterEffect === "Strobe") strobes = true;
      if (cap.type === "Prism") prism = true;
      if (cap.type === "WheelSlot" && cap.wheel) gobos = Math.max(gobos, (p.wheels[cap.wheel]?.slots ?? []).filter((s) => s.type === "Gobo").length);
    }
    const figures: number[] = [];
    if (role === "lasers") for (const c of mode?.channels ?? []) {
      if (c.capabilities.some((k) => k.type === "ColorPreset" || k.type === "ColorIntensity")) continue;
      for (const k of c.capabilities) if (k.type === "Effect" && k.ordinal && !figures.includes(k.ordinal) && !/auto|sound|music|audio|demo|show/i.test((k.effectName ?? "") + " " + (k.comment ?? ""))) figures.push(k.ordinal);
    }
    const e0 = elem.length;
    const pixels = lf.elementCount > 1 && p.matrix;
    for (let e = pixels ? 1 : 0; e < (pixels ? lf.elementCount : 1); e++) {
      const q = pixels ? p.matrix!.positions[e - 1] ?? [0, 0, 0] : [0, 0, 0];
      const lx = q[0] * p.physical.dims[0], ly = q[1] * p.physical.dims[1], lz = q[2] * p.physical.dims[2];
      elem.push(lf.elementBase + e);
      owner.push(list.length);
      px.push(m[0] * lx + m[1] * ly + m[2] * lz + x);
      py.push(m[4] * lx + m[5] * ly + m[6] * lz + y);
      pz.push(m[8] * lx + m[9] * ly + m[10] * lz + z);
    }
    list.push({
      role, base: lf.elementBase, count: lf.elementCount, hasColor, movable: p.movable, scanner: p.kind === "scanner", hazer: p.kind === "hazer",
      u: 0, index: 0, n: 1, row: 0, x: x + m[1] * py0, y: y + m[5] * py0, z: z + m[9] * py0, inv, panHalf: p.physical.panRange / 2, tiltHalf: p.physical.tiltRange / 2,
      invertPan: !!f.invertPan, invertTilt: !!f.invertTilt, swap: !!f.swapPanTilt, zoomMin: p.physical.beamAngle[0], zoomMax: p.physical.beamAngle[1], gobos, prism, strobes, figures, filler: false, twin: list.length, e0, e1: elem.length,
    });
  }
  // order inside each role
  for (const role of new Set(list.map((f) => f.role))) {
    const g = list.filter((f) => f.role === role).sort((a, b) => a.x - b.x || b.z - a.z || a.y - b.y);
    const zs = [...new Set(g.map((f) => Math.round(f.z)))].sort((a, b) => b - a);
    g.forEach((f, i) => { f.index = i; f.n = g.length; f.u = g.length > 1 ? i / (g.length - 1) : 0.5; f.row = zs.indexOf(Math.round(f.z)); });
  }
  const span = (a: number[]): [number, number] => {
    let lo = Infinity, hi = -Infinity;
    for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; }
    return a.length ? [(lo + hi) / 2, Math.max(1, (hi - lo) / 2)] : [0, 1];
  };
  const sx = span(px), sy = span(py), sz = span(pz);
  const n = elem.length;
  const rig: Rig = {
    fixtures: list, elem: Int32Array.from(elem), owner: Int32Array.from(owner),
    nx: Float32Array.from(px, (v) => (v - sx[0]) / sx[1]), ny: Float32Array.from(py, (v) => (v - sy[0]) / sy[1]), nz: Float32Array.from(pz, (v) => (v - sz[0]) / sz[1]),
    u: new Float32Array(n), twin: new Int32Array(n), count: n, center: [sx[0], sy[0], sz[0]], size: [sx[1], sy[1], sz[1]],
  };
  for (const role of new Set(list.map((f) => f.role))) {
    const es: number[] = [];
    for (let i = 0; i < n; i++) if (list[owner[i]].role === role) es.push(i);
    es.sort((a, b) => px[a] - px[b]);
    es.forEach((e, i) => { rig.u[e] = es.length > 1 ? i / (es.length - 1) : 0.5; });
  }
  // partners across the middle line, matched by position (rigs are rarely hung to the centimetre)
  const tol = Math.max(0.5, sx[1] * 0.08);
  const partner = (count: number, role: (i: number) => RoleId, x: (i: number) => number, y: (i: number) => number, z: (i: number) => number, i: number): number => {
    if (x(i) <= sx[0] + 0.05) return i;
    let best = i, bd = tol;
    for (let j = 0; j < count; j++) {
      if (role(j) !== role(i) || x(j) > sx[0]) continue;
      const dd = Math.hypot(x(j) + x(i) - 2 * sx[0], y(j) - y(i), z(j) - z(i));
      if (dd < bd) { bd = dd; best = j; }
    }
    return best;
  };
  for (let i = 0; i < n; i++) rig.twin[i] = partner(n, (j) => list[owner[j]].role, (j) => px[j], (j) => py[j], (j) => pz[j], i);
  list.forEach((f, i) => { f.twin = partner(list.length, (j) => list[j].role, (j) => list[j].x, (j) => list[j].y, (j) => list[j].z, i); });
  // who fills the room: washes and wide heads; without them, whatever there is
  const can = list.filter((f) => f.role === "heads" || f.role === "wash" || f.role === "pixels");
  const wide = can.filter((f) => f.role === "wash" || (f.role === "heads" && f.zoomMax >= 30));
  for (const f of wide.length ? wide : can) f.filler = true;
  return rig;
}

/**
 * How far (degrees, any side) a laser at a position may open around its direction with every ray kept 3 m over the
 * floor where the audience can be. Under 5 = it must stay off. Geometry of the model, not a safety certificate.
 */
export function laserRoom(x: number, y: number, z: number, dx: number, dy: number, dz: number, v: { crowd: readonly number[]; area?: { y: number } }): number {
  const el = (Math.asin(Math.max(-1, Math.min(1, dy / (Math.hypot(dx, dy, dz) || 1)))) * 180) / Math.PI;
  const dist = Math.hypot(v.crowd[0] - x, v.crowd[2] - z), top = (v.area?.y ?? 0) + 3 - y;
  // from below it has to clear the nearest people; from above, the farthest
  const min = (Math.atan2(top, top > 0 ? Math.max(1.5, dist * 0.5) : Math.max(4, dist * 2)) * 180) / Math.PI;
  return Math.min(60, el - min);
}

/**
 * Pan / tilt (logical degrees) so the head points along the world direction; picks the solution closest to the
 * current one. Writes out[0..1]; returns false when the direction is outside the range. No allocation.
 */
export function aimDir(f: RigFixture, dx: number, dy: number, dz: number, curPan: number, curTilt: number, out: Float32Array): boolean {
  const m = f.inv;
  let x = m[0] * dx + m[1] * dy + m[2] * dz, y = m[4] * dx + m[5] * dy + m[6] * dz, z = m[8] * dx + m[9] * dy + m[10] * dz;
  const l = Math.hypot(x, y, z);
  if (l < 1e-5) return false;
  x /= l; y /= l; z /= l;
  const D = 180 / Math.PI;
  let cp = f.invertPan ? -curPan : curPan, ct = f.invertTilt ? -curTilt : curTilt;
  if (f.swap) { const q = cp; cp = ct; ct = q; }
  let bp = 0, bt = 0, best = -1;
  if (f.scanner) {
    bt = Math.asin(z) * D; bp = Math.atan2(x, y) * D;
    if (Math.abs(bp) <= f.panHalf && Math.abs(bt) <= f.tiltHalf) best = 1;
  } else {
    const t0 = Math.acos(Math.max(-1, Math.min(1, y))) * D;
    const flat = 1 - y * y < 1e-7;
    const p0 = flat ? cp : Math.atan2(x, z) * D;
    for (let s = 0; s < 2; s++) {
      const t = s ? -t0 : t0;
      if (Math.abs(t) > f.tiltHalf) continue;
      for (let k = -2; k <= 2; k++) {
        const p = p0 + (s && !flat ? 180 : 0) + k * 360;
        if (Math.abs(p) > f.panHalf) continue;
        const d = (p - cp) * (p - cp) + (t - ct) * (t - ct) * 1.5 + Math.abs(p) * 2;
        if (best < 0 || d < best) { best = d; bp = p; bt = t; }
      }
    }
  }
  if (best < 0) return false;
  if (f.swap) { const q = bp; bp = bt; bt = q; }
  out[0] = f.invertPan ? -bp : bp;
  out[1] = f.invertTilt ? -bt : bt;
  return true;
}
