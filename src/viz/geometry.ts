/**
 * Procedural unit geometries shared by all instanced batches. Every geometry only has
 * position + normal (+ index). Parts are scaled/placed by per-instance 3x4 matrices.
 */
import * as THREE from "three";

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  idx: number[] = [];

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    return this.pos.length / 3 - 1;
  }

  /** axis aligned box from min to max */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const faces: [number[], number[][]][] = [
      [[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]],
      [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
      [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]],
      [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
      [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
      [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]],
    ];
    for (const [n, q] of faces) {
      const a = this.vert(q[0][0], q[0][1], q[0][2], n[0], n[1], n[2]);
      const b = this.vert(q[1][0], q[1][1], q[1][2], n[0], n[1], n[2]);
      const c = this.vert(q[2][0], q[2][1], q[2][2], n[0], n[1], n[2]);
      const d = this.vert(q[3][0], q[3][1], q[3][2], n[0], n[1], n[2]);
      this.idx.push(a, b, c, a, c, d);
    }
  }

  /** cylinder between points a and b with radius r (and optional end radius r2) */
  tube(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, seg: number, caps: boolean, r2 = r): void {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.hypot(dx, dy, dz) || 1;
    const wx = dx / len, wy = dy / len, wz = dz / len;
    // basis
    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(wy) > 0.9) { ux = 1; uy = 0; uz = 0; }
    // u = normalize(up x w)
    let cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
    const cl = Math.hypot(cx, cy, cz);
    cx /= cl; cy /= cl; cz /= cl;
    const vx = wy * cz - wz * cy, vy = wz * cx - wx * cz, vz = wx * cy - wy * cx;
    const slope = (r - r2) / len;
    const start = this.pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2;
      const c = Math.cos(t), s = Math.sin(t);
      const nx = cx * c + vx * s, ny = cy * c + vy * s, nz = cz * c + vz * s;
      const nl = Math.hypot(1, slope);
      const fx = (nx + wx * slope) / nl, fy = (ny + wy * slope) / nl, fz = (nz + wz * slope) / nl;
      this.vert(ax + nx * r, ay + ny * r, az + nz * r, fx, fy, fz);
      this.vert(bx + nx * r2, by + ny * r2, bz + nz * r2, fx, fy, fz);
    }
    for (let i = 0; i < seg; i++) {
      const a = start + i * 2, b = a + 1, c = a + 2, d = a + 3;
      this.idx.push(a, c, b, b, c, d);
    }
    if (caps) {
      for (let e = 0; e < 2; e++) {
        const px = e ? bx : ax, py = e ? by : ay, pz = e ? bz : az, rr = e ? r2 : r;
        const sgn = e ? 1 : -1;
        const centre = this.vert(px, py, pz, wx * sgn, wy * sgn, wz * sgn);
        const ring = this.pos.length / 3;
        for (let i = 0; i <= seg; i++) {
          const t = (i / seg) * Math.PI * 2;
          const c = Math.cos(t), s = Math.sin(t);
          this.vert(px + (cx * c + vx * s) * rr, py + (cy * c + vy * s) * rr, pz + (cz * c + vz * s) * rr, wx * sgn, wy * sgn, wz * sgn);
        }
        for (let i = 0; i < seg; i++) {
          if (e) this.idx.push(centre, ring + i, ring + i + 1);
          else this.idx.push(centre, ring + i + 1, ring + i);
        }
      }
    }
  }

  sphere(cx: number, cy: number, cz: number, r: number, ws: number, hs: number, sy = 1): void {
    const start = this.pos.length / 3;
    for (let j = 0; j <= hs; j++) {
      const v = j / hs;
      const th = v * Math.PI;
      for (let i = 0; i <= ws; i++) {
        const ph = (i / ws) * Math.PI * 2;
        const nx = Math.sin(th) * Math.cos(ph), ny = Math.cos(th), nz = Math.sin(th) * Math.sin(ph);
        this.vert(cx + nx * r, cy + ny * r * sy, cz + nz * r, nx, ny / sy, nz);
      }
    }
    for (let j = 0; j < hs; j++) {
      for (let i = 0; i < ws; i++) {
        const a = start + j * (ws + 1) + i, b = a + ws + 1;
        this.idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    // normalise normals
    for (let i = 0; i < this.nrm.length; i += 3) {
      const l = Math.hypot(this.nrm[i], this.nrm[i + 1], this.nrm[i + 2]) || 1;
      this.nrm[i] /= l; this.nrm[i + 1] /= l; this.nrm[i + 2] /= l;
    }
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setIndex(this.idx);
    return g;
  }
}

export type GeoName = "box" | "cyl" | "cylLow" | "disc" | "yoke" | "head" | "sphere" | "person" | "trussBox" | "trussTri" | "panel";

/** unit box centred at origin */
function box(): THREE.BufferGeometry {
  const b = new Builder();
  b.box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5);
  return b.build();
}

/** cylinder r=0.5, h=1 along Y centred */
function cyl(seg: number): THREE.BufferGeometry {
  const b = new Builder();
  b.tube(0, -0.5, 0, 0, 0.5, 0, 0.5, seg, true);
  return b.build();
}

/** disc r=0.5 facing +Y at y=0 (slightly domed so it reads as a lens) */
function disc(): THREE.BufferGeometry {
  const b = new Builder();
  const seg = 20;
  const c = b.vert(0, 0.04, 0, 0, 1, 0);
  const ring = b.pos.length / 3;
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    b.vert(Math.cos(t) * 0.5, 0, Math.sin(t) * 0.5, Math.cos(t) * 0.15, 1, Math.sin(t) * 0.15);
  }
  for (let i = 0; i < seg; i++) b.idx.push(c, ring + i + 1, ring + i);
  return b.build();
}

/** yoke: U shape, unit box footprint: x -0.5..0.5, y 0..1, z -0.5..0.5. arms on +-X */
function yoke(): THREE.BufferGeometry {
  const b = new Builder();
  b.box(-0.5, 0, -0.35, 0.5, 0.16, 0.35); // bottom bar
  b.box(-0.5, 0.0, -0.35, -0.36, 1.0, 0.35); // left arm
  b.box(0.36, 0.0, -0.35, 0.5, 1.0, 0.35); // right arm
  // rounded tops
  b.tube(-0.5, 1.0, 0, -0.36, 1.0, 0, 0.35, 10, true);
  b.tube(0.36, 1.0, 0, 0.5, 1.0, 0, 0.35, 10, true);
  return b.build();
}

/** moving head: body along +Y, unit: radius 0.5, y -0.5..0.5; front (+Y) wide, back rounded */
function head(): THREE.BufferGeometry {
  const b = new Builder();
  b.tube(0, -0.2, 0, 0, 0.5, 0, 0.47, 20, false, 0.5);
  b.sphere(0, -0.2, 0, 0.47, 20, 10, 0.62);
  // front bezel ring
  b.tube(0, 0.46, 0, 0, 0.5, 0, 0.5, 20, true);
  // tilt hubs
  b.tube(-0.56, 0, 0, 0.56, 0, 0, 0.16, 10, true);
  return b.build();
}

function sphere(): THREE.BufferGeometry {
  const b = new Builder();
  b.sphere(0, 0, 0, 0.5, 14, 8);
  return b.build();
}

/** low poly person, height 1, feet at y=0, facing -Z */
function person(): THREE.BufferGeometry {
  const b = new Builder();
  // legs
  b.tube(-0.06, 0, 0, -0.065, 0.47, 0, 0.045, 6, true, 0.06);
  b.tube(0.06, 0, 0, 0.065, 0.47, 0, 0.045, 6, true, 0.06);
  // hips + torso (tapered)
  b.tube(0, 0.45, 0, 0, 0.8, 0, 0.12, 8, true, 0.135);
  // shoulders
  b.tube(-0.15, 0.78, 0, 0.15, 0.78, 0, 0.05, 6, true);
  // arms
  b.tube(-0.16, 0.79, 0, -0.2, 0.47, -0.02, 0.04, 6, true, 0.035);
  b.tube(0.16, 0.79, 0, 0.2, 0.47, -0.02, 0.04, 6, true, 0.035);
  // neck + head
  b.tube(0, 0.8, 0, 0, 0.86, 0, 0.04, 6, false);
  b.sphere(0, 0.915, 0, 0.075, 8, 6, 1.15);
  return b.build();
}

/**
 * Box truss module: length 1 along X (x -0.5..0.5), cross-section 1x1 (y,z -0.5..0.5) chord centres
 * at +-0.42; geometry is scaled by (0.5 m, section, section).
 * Chord/lacing radii are designed for a 0.3 m section; scaling keeps them proportional.
 */
function trussBox(): THREE.BufferGeometry {
  const b = new Builder();
  const c = 0.42, r = 0.08, rl = 0.035;
  const ys = [-c, c], zs = [-c, c];
  for (const y of ys) for (const z of zs) b.tube(-0.5, y, z, 0.5, y, z, r, 6, false);
  // lacing: diagonals on the 4 faces + rungs
  const faces: [number, number, number, number][] = [
    [-c, -c, -c, c], // y=-c face (z from -c to c)
    [c, -c, c, c],
    [-c, -c, c, -c], // z=-c face (y from -c to c)
    [-c, c, c, c],
  ];
  for (const [y0, z0, y1, z1] of faces) {
    b.tube(-0.5, y0, z0, 0.0, y1, z1, rl, 4, false);
    b.tube(0.0, y1, z1, 0.5, y0, z0, rl, 4, false);
    b.tube(-0.48, y0, z0, -0.48, y1, z1, rl, 4, false);
  }
  return b.build();
}

/** triangle truss module, same convention (apex up) */
function trussTri(): THREE.BufferGeometry {
  const b = new Builder();
  const r = 0.08, rl = 0.035;
  const pts: [number, number][] = [
    [-0.42, -0.42], // y,z
    [-0.42, 0.42],
    [0.42, 0],
  ];
  for (const [y, z] of pts) b.tube(-0.5, y, z, 0.5, y, z, r, 6, false);
  for (let i = 0; i < 3; i++) {
    const [y0, z0] = pts[i];
    const [y1, z1] = pts[(i + 1) % 3];
    b.tube(-0.5, y0, z0, 0.0, y1, z1, rl, 4, false);
    b.tube(0.0, y1, z1, 0.5, y0, z0, rl, 4, false);
  }
  return b.build();
}

/** front panel: unit quad in XY facing +Z at z=0 (used for screens) */
function panel(): THREE.BufferGeometry {
  const b = new Builder();
  const a = b.vert(-0.5, -0.5, 0, 0, 0, 1);
  const c = b.vert(0.5, -0.5, 0, 0, 0, 1);
  const d = b.vert(0.5, 0.5, 0, 0, 0, 1);
  const e = b.vert(-0.5, 0.5, 0, 0, 0, 1);
  b.idx.push(a, c, d, a, d, e);
  const g = b.build();
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  return g;
}

export function buildGeometries(): Record<GeoName, THREE.BufferGeometry> {
  return {
    box: box(),
    cyl: cyl(20),
    cylLow: cyl(8),
    disc: disc(),
    yoke: yoke(),
    head: head(),
    sphere: sphere(),
    person: person(),
    trussBox: trussBox(),
    trussTri: trussTri(),
    panel: panel(),
  };
}

/**
 * Cone volume for deferred lights / volumetric beams: apex at origin, axis +Z (z 0..1), base radius 1
 * (circumscribed polygon so the true cone of radius 1 fits inside), closed cap.
 * The vertex shader maps (x, y, z) -> pos + (u x + v y) * tan * z * range + dir * z * range.
 */
export function buildConeGeometry(seg: number): THREE.BufferGeometry {
  const pos: number[] = [0, 0, 0];
  const k = 1 / Math.cos(Math.PI / seg);
  for (let i = 0; i < seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    pos.push(Math.cos(t) * k, Math.sin(t) * k, 1);
  }
  pos.push(0, 0, 1);
  const capC = seg + 1;
  const idx: number[] = [];
  for (let i = 0; i < seg; i++) {
    const a = 1 + i, b = 1 + ((i + 1) % seg);
    idx.push(0, b, a); // side (outward winding)
    idx.push(capC, a, b); // cap facing +Z
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
