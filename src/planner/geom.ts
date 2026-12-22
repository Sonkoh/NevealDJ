/** Small 2D/3D helpers for the room planner. */
import type { Vec3 } from "../show/types.ts";
import type { Room, WallSide } from "./types.ts";

export const DEG = Math.PI / 180;
export const r3 = (v: number): number => Math.round(v * 1000) / 1000 + 0;
export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** oriented floor rectangle; yaw in degrees about +Y */
export interface Rect {
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
}

/** local frame on the floor: +z = forward (towards the audience), +x = right-hand side of the frame */
export interface Frame {
  x: number;
  z: number;
  yaw: number;
}

export function toWorld(f: Frame, lx: number, lz: number): [number, number] {
  const c = Math.cos(f.yaw * DEG), s = Math.sin(f.yaw * DEG);
  return [f.x + lx * c + lz * s, f.z - lx * s + lz * c];
}
export function dirToWorld(f: Frame, d: Vec3): Vec3 {
  const c = Math.cos(f.yaw * DEG), s = Math.sin(f.yaw * DEG);
  return [d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c];
}

export function corners(r: Rect): [number, number][] {
  const f = { x: r.x, z: r.z, yaw: r.yaw };
  const a = r.w / 2, b = r.d / 2;
  return [toWorld(f, -a, -b), toWorld(f, a, -b), toWorld(f, a, b), toWorld(f, -a, b)];
}

/** separating axis test; touching edges do not count as overlap */
export function overlaps(a: Rect, b: Rect): boolean {
  const reach = (Math.hypot(a.w, a.d) + Math.hypot(b.w, b.d)) / 2;
  if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 >= reach * reach) return false;
  const ca = corners(a), cb = corners(b);
  for (const yaw of [a.yaw, b.yaw]) {
    for (const off of [0, 90]) {
      const ax = Math.cos((yaw + off) * DEG), az = -Math.sin((yaw + off) * DEG);
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const [x, z] of ca) { const p = x * ax + z * az; a0 = Math.min(a0, p); a1 = Math.max(a1, p); }
      for (const [x, z] of cb) { const p = x * ax + z * az; b0 = Math.min(b0, p); b1 = Math.max(b1, p); }
      if (a1 <= b0 + 1e-3 || b1 <= a0 + 1e-3) return false;
    }
  }
  return true;
}

export function insideRoom(room: Room, r: Rect, tol = 0.02): boolean {
  return corners(r).every(([x, z]) => Math.abs(x) <= room.w / 2 + tol && Math.abs(z) <= room.d / 2 + tol);
}

/** distance from a point to the room boundary along a horizontal direction */
export function rayToWall(room: Room, x: number, z: number, dx: number, dz: number): number {
  let t = Infinity;
  if (dx > 1e-6) t = Math.min(t, (room.w / 2 - x) / dx);
  else if (dx < -1e-6) t = Math.min(t, (-room.w / 2 - x) / dx);
  if (dz > 1e-6) t = Math.min(t, (room.d / 2 - z) / dz);
  else if (dz < -1e-6) t = Math.min(t, (-room.d / 2 - z) / dz);
  return Math.max(0, t);
}

export function wallLength(room: Room, wall: WallSide): number {
  return wall === "back" || wall === "front" ? room.w : room.d;
}

/** floor areas nothing may stand on: columns and the space needed to walk through doors */
export function obstacleRects(room: Room): Rect[] {
  return room.features.map((f): Rect => {
    if (f.kind === "column") return { x: f.x, z: f.z, w: f.size, d: f.size, yaw: 0 };
    const D = 1;
    switch (f.wall) {
      case "back": return { x: f.pos, z: -room.d / 2 + D / 2, w: f.w, d: D, yaw: 0 };
      case "front": return { x: f.pos, z: room.d / 2 - D / 2, w: f.w, d: D, yaw: 0 };
      case "left": return { x: -room.w / 2 + D / 2, z: f.pos, w: D, d: f.w, yaw: 0 };
      case "right": return { x: room.w / 2 - D / 2, z: f.pos, w: D, d: f.w, yaw: 0 };
    }
  });
}

/**
 * Euler XYZ (degrees, three.js convention) that points the fixture's local +Y (home beam) along
 * `dir` while keeping its local X as close as possible to `tangent` (the bar / truss direction).
 */
export function aimEuler(dir: Vec3, tangent: Vec3): Vec3 {
  const len = Math.hypot(...dir) || 1;
  const y: Vec3 = [dir[0] / len, dir[1] / len, dir[2] / len];
  let x = orth(tangent, y) ?? orth([1, 0, 0], y) ?? orth([0, 0, 1], y)!;
  const xl = Math.hypot(...x);
  x = [x[0] / xl, x[1] / xl, x[2] / xl];
  const z: Vec3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  // rotation matrix columns = x, y, z
  const ry = Math.asin(clamp(z[0], -1, 1));
  let rx: number, rz: number;
  if (Math.abs(z[0]) < 0.99999) {
    rx = Math.atan2(-z[1], z[2]);
    rz = Math.atan2(-y[0], x[0]);
  } else {
    rx = Math.atan2(y[2], y[1]);
    rz = 0;
  }
  return [r3(rx / DEG), r3(ry / DEG), r3(rz / DEG)];
}
function orth(v: Vec3, y: Vec3): Vec3 | null {
  const d = v[0] * y[0] + v[1] * y[1] + v[2] * y[2];
  const o: Vec3 = [v[0] - d * y[0], v[1] - d * y[1], v[2] - d * y[2]];
  return Math.hypot(...o) > 0.05 ? o : null;
}
