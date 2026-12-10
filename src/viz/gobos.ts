/**
 * Procedural gobo images as one DataArrayTexture (R8, mipmapped).
 * Layer 0 = open, layers 1..15 = gobo hash patterns (V.GoboHash), 16 = flower/derby dots, 17 = breakup (pixel beams).
 * Patterns cover the full square in beam-normalised coordinates (-1..1); the round beam edge is applied in the shader.
 */
import * as THREE from "three";

export const GOBO_SIZE = 128;
export const GOBO_LAYERS = 18;
export const GOBO_FLOWER = 16;

type Fn = (x: number, y: number, r: number, a: number) => number;

function sstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function noise2(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = noise2(ix, iy), b = noise2(ix + 1, iy), c = noise2(ix, iy + 1), d = noise2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

const AA = 0.035;
const ring = (r: number, r0: number, r1: number): number => sstep(r0 - AA, r0, r) * (1 - sstep(r1, r1 + AA, r));
const disk = (x: number, y: number, cx: number, cy: number, rad: number): number => 1 - sstep(rad - AA, rad, Math.hypot(x - cx, y - cy));

const PATTERNS: Fn[] = [
  // 0 open
  () => 1,
  // 1 ring of dots
  (x, y) => {
    let v = disk(x, y, 0, 0, 0.16);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      v = Math.max(v, disk(x, y, Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0.17));
    }
    return v;
  },
  // 2 star (5 points)
  (_x, _y, r, a) => {
    const k = Math.abs(Math.cos((a * 5) / 2));
    const edge = 0.32 + 0.6 * Math.pow(k, 6);
    return 1 - sstep(edge - AA, edge, r);
  },
  // 3 radial spokes
  (_x, _y, r, a) => {
    const s = Math.abs(Math.sin(a * 6));
    return sstep(0.55, 0.62, s) * sstep(0.1, 0.14, r);
  },
  // 4 concentric rings
  (_x, _y, r) => ring(r, 0.0, 0.14) + ring(r, 0.32, 0.46) + ring(r, 0.66, 0.82),
  // 5 triangles (3 petals)
  (_x, _y, r, a) => {
    const k = Math.cos(a * 3);
    return (1 - sstep(0.75 * Math.max(0, k) - AA, 0.75 * Math.max(0, k), r)) * sstep(0.08, 0.12, r);
  },
  // 6 bars
  (x) => sstep(0.4, 0.5, Math.abs(Math.sin(x * Math.PI * 2.4))),
  // 7 cross / X
  (x, y) => Math.max(1 - sstep(0.12, 0.16, Math.abs(x - y) * 0.707), 1 - sstep(0.12, 0.16, Math.abs(x + y) * 0.707)),
  // 8 flower petals
  (_x, _y, r, a) => {
    const e = 0.35 + 0.55 * Math.abs(Math.cos(a * 4));
    return (1 - sstep(e - AA, e, r)) * (1 - ring(r, 0.18, 0.24));
  },
  // 9 spiral
  (_x, _y, r, a) => {
    const s = Math.sin(a * 2 - r * 14);
    return sstep(0.1, 0.3, s) * sstep(0.05, 0.1, r);
  },
  // 10 breakup / leaves
  (x, y) => {
    const n = vnoise(x * 5 + 3, y * 5 + 1) * 0.65 + vnoise(x * 11, y * 11) * 0.35;
    return sstep(0.52, 0.58, n);
  },
  // 11 dot grid
  (x, y) => {
    const gx = x * 2.2 - Math.round(x * 2.2), gy = y * 2.2 - Math.round(y * 2.2);
    return 1 - sstep(0.24, 0.3, Math.hypot(gx, gy));
  },
  // 12 honeycomb / hex holes
  (x, y) => {
    const sx = x * 3, sy = y * 3;
    const qy = sy / 0.866;
    const row = Math.round(qy);
    const ox = row % 2 === 0 ? 0 : 0.5;
    const cx = Math.round(sx - ox) + ox;
    const d = Math.hypot(sx - cx, (qy - row) * 0.866);
    return 1 - sstep(0.3, 0.36, d);
  },
  // 13 half moon
  (x, y) => (1 - sstep(0.8, 0.84, Math.hypot(x, y))) * (1 - disk(x, y, 0.3, 0.15, 0.62)),
  // 14 triangle (single)
  (x, y) => {
    const d = Math.max(-y - 0.35, Math.max(x * 0.866 + y * 0.5, -x * 0.866 + y * 0.5) - 0.35);
    return 1 - sstep(-AA, 0, d);
  },
  // 15 swirl dots
  (_x, _y, r, a) => {
    const s = Math.sin(a * 7 + r * 8) * Math.sin(r * 18);
    return sstep(0.2, 0.4, s);
  },
  // 16 flower/derby: many small holes (each becomes a narrow beam)
  (x, y) => {
    let v = 0;
    for (let i = 0; i < 19; i++) {
      const rr = i === 0 ? 0 : i < 7 ? 0.42 : 0.82;
      const n = i < 7 ? 6 : 12;
      const k = i === 0 ? 0 : i < 7 ? i - 1 : i - 7;
      const a = (k / n) * Math.PI * 2 + (i >= 7 ? 0.26 : 0);
      v = Math.max(v, disk(x, y, Math.cos(a) * rr, Math.sin(a) * rr, 0.075));
    }
    return v;
  },
  // 17 soft breakup for pixel/wash beams
  (x, y) => 0.75 + 0.25 * vnoise(x * 4, y * 4),
];

export function buildGoboTexture(): THREE.DataArrayTexture {
  const S = GOBO_SIZE;
  const data = new Uint8Array(S * S * GOBO_LAYERS);
  for (let l = 0; l < GOBO_LAYERS; l++) {
    const fn = PATTERNS[l] ?? PATTERNS[0];
    for (let j = 0; j < S; j++) {
      for (let i = 0; i < S; i++) {
        // 2x2 supersampling
        let acc = 0;
        for (let sy = 0; sy < 2; sy++) {
          for (let sx = 0; sx < 2; sx++) {
            const x = ((i + 0.25 + sx * 0.5) / S) * 2 - 1;
            const y = ((j + 0.25 + sy * 0.5) / S) * 2 - 1;
            acc += Math.min(1, Math.max(0, fn(x, y, Math.hypot(x, y), Math.atan2(y, x))));
          }
        }
        data[l * S * S + j * S + i] = Math.round((acc / 4) * 255);
      }
    }
  }
  const tex = new THREE.DataArrayTexture(data, S, S, GOBO_LAYERS);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
