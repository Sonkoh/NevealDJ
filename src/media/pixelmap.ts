/**
 * Pixel mapping: fixture pixel elements sample a screen's composed image (or a media item) at their
 * projected world position. Sampling runs on the GPU (one point per element into an N x 1 target,
 * async PBO readback) at <= 30 Hz; results are sent to the engine as one `pixelmap` message.
 *
 * Positions: fixture transform (position, Euler XYZ degrees, scale) applied to the element's local
 * position = profile.matrix.positions[k-1] * profile.physical.dims (element k >= 1 of matrix fixtures;
 * single-element fixtures use their centre). The fixture transform origin is taken as the fixture box centre.
 * Projection "front": u = (X - minA) / (maxA - minA), v = (Y - minB) / (maxB - minB) (v up).
 * Projection "top":   u from X, v = (maxB - Z) / (maxB - minB) (upstage = top of the image).
 */
import type { PatchLayout } from "../core/layout.ts";
import type { Fixture, PixelMap, Show, Vec3 } from "../show/types.ts";

export interface MapRange {
  map: PixelMap;
  first: number;
  count: number;
}

export interface PixelPoints {
  elems: Int32Array;
  uv: Float32Array;
  /** per point scale applied to the sampled colour (map intensity / message amount) */
  gain: Float32Array;
  count: number;
  ranges: MapRange[];
  amount: number;
}

const D2R = Math.PI / 180;

/** rotate+scale+translate a local point by a fixture transform (three.js Euler XYZ: R = Rx*Ry*Rz) */
export function transformPoint(f: Fixture, lx: number, ly: number, lz: number, out: Vec3): Vec3 {
  const s = f.transform.scale;
  if (s) {
    lx *= s[0];
    ly *= s[1];
    lz *= s[2];
  }
  const [rx, ry, rz] = f.transform.rotation;
  const a = rx * D2R;
  const b = ry * D2R;
  const c = rz * D2R;
  // Rz
  let x = lx * Math.cos(c) - ly * Math.sin(c);
  let y = lx * Math.sin(c) + ly * Math.cos(c);
  let z = lz;
  // Ry
  const x2 = x * Math.cos(b) + z * Math.sin(b);
  const z2 = -x * Math.sin(b) + z * Math.cos(b);
  x = x2;
  z = z2;
  // Rx
  const y3 = y * Math.cos(a) - z * Math.sin(a);
  const z3 = y * Math.sin(a) + z * Math.cos(a);
  y = y3;
  z = z3;
  const p = f.transform.position;
  out[0] = p[0] + x;
  out[1] = p[1] + y;
  out[2] = p[2] + z;
  return out;
}

/** world positions of the mappable elements of a fixture: callback(element, x, y, z) */
export function forEachPixel(show: Show, layout: PatchLayout, fixtureId: string, cb: (elem: number, x: number, y: number, z: number) => void): void {
  const lf = layout.byId.get(fixtureId);
  const f = show.fixtures[lf ? lf.index : -1];
  if (!lf || !f || f.id !== fixtureId) return;
  const tmp: Vec3 = [0, 0, 0];
  const pos = lf.profile.matrix?.positions;
  const dims = lf.profile.physical.dims;
  if (lf.elementCount > 1 && pos && pos.length) {
    for (let k = 1; k < lf.elementCount; k++) {
      const pp = pos[k - 1];
      if (!pp) continue;
      transformPoint(f, pp[0] * dims[0], pp[1] * dims[1], pp[2] * dims[2], tmp);
      cb(lf.elementBase + k, tmp[0], tmp[1], tmp[2]);
    }
  } else {
    transformPoint(f, 0, 0, 0, tmp);
    cb(lf.elementBase, tmp[0], tmp[1], tmp[2]);
  }
}

export function projectA(_proj: PixelMap["projection"], x: number): number {
  return x;
}
export function projectB(proj: PixelMap["projection"], y: number, z: number): number {
  return proj === "top" ? z : y;
}

/** bounding rect of the fixtures' pixels in the projection plane (with a small margin) */
export function fitRect(show: Show, layout: PatchLayout, fixtureIds: string[], proj: PixelMap["projection"]): [number, number, number, number] | null {
  let a0 = Infinity;
  let b0 = Infinity;
  let a1 = -Infinity;
  let b1 = -Infinity;
  for (const id of fixtureIds) {
    forEachPixel(show, layout, id, (_e, x, y, z) => {
      const a = projectA(proj, x);
      const b = projectB(proj, y, z);
      if (a < a0) a0 = a;
      if (a > a1) a1 = a;
      if (b < b0) b0 = b;
      if (b > b1) b1 = b;
    });
  }
  if (!Number.isFinite(a0)) return null;
  const minExt = 0.5;
  if (a1 - a0 < 0.01) {
    a0 -= minExt;
    a1 += minExt;
  }
  if (b1 - b0 < 0.01) {
    b0 -= minExt;
    b1 += minExt;
  }
  const ma = (a1 - a0) * 0.02;
  const mb = (b1 - b0) * 0.02;
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return [r(a0 - ma), r(b0 - mb), r(a1 + ma), r(b1 + mb)];
}

/** build the sample point set for all enabled maps (call on show / layout change) */
export function buildPoints(show: Show, layout: PatchLayout, sourceOk: (m: PixelMap) => boolean): PixelPoints {
  const maps = show.pixelMaps.filter((m) => m.enabled && m.fixtureIds.length && m.intensity > 0 && sourceOk(m));
  let amount = 0;
  for (const m of maps) amount = Math.max(amount, Math.min(1, m.intensity));
  const elems: number[] = [];
  const uvs: number[] = [];
  const gains: number[] = [];
  const ranges: MapRange[] = [];
  for (const m of maps) {
    const first = elems.length;
    const [a0, b0, a1, b1] = m.rect;
    const da = a1 - a0 || 1;
    const db = b1 - b0 || 1;
    const gain = amount > 0 ? Math.min(1, m.intensity) / amount : 0;
    for (const id of m.fixtureIds) {
      forEachPixel(show, layout, id, (e, x, y, z) => {
        const u = (projectA(m.projection, x) - a0) / da;
        const v = m.projection === "top" ? (b1 - z) / db : (y - b0) / db;
        elems.push(e);
        uvs.push(u, v);
        gains.push(gain);
      });
    }
    ranges.push({ map: m, first, count: elems.length - first });
  }
  return { elems: Int32Array.from(elems), uv: Float32Array.from(uvs), gain: Float32Array.from(gains), count: elems.length, ranges, amount };
}

/** sRGB byte -> linear 0..1 */
export const SRGB_TO_LINEAR: Float32Array = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    t[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  return t;
})();
