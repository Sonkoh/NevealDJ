/**
 * World: owners (fixtures + stage objects) with world matrices / pick boxes, plus the shared instanced
 * G-buffer batches. Rebuilt on setShow; owner matrices can be updated cheaply (live gizmo drags).
 */
import * as THREE from "three";
import { Batch } from "./batches.ts";
import { buildGeometries, type GeoName } from "./geometry.ts";
import { m34Compose, m34Invert, m34TS } from "./math.ts";
import type { Transform } from "../show/types.ts";

export interface Owner {
  kind: "fixture" | "stage";
  id: string;
  /** index in show.fixtures / show.stage */
  index: number;
  type: string;
  pickable: boolean;
  /** surface you can hang fixtures under (truss) */
  hangable: boolean;
}

export const GEO_NAMES: GeoName[] = ["box", "cyl", "cylLow", "disc", "yoke", "head", "sphere", "person", "trussBox", "trussTri", "panel"];

export class World {
  readonly geos: Record<GeoName, THREE.BufferGeometry>;
  readonly batches: Record<GeoName, Batch>;
  readonly batchList: Batch[];
  readonly scene = new THREE.Scene();
  owners: Owner[] = [];
  ownerM = new Float32Array(12 * 64);
  ownerInv = new Float32Array(12 * 64);
  /** local pick AABB min xyz, max xyz */
  ownerBox = new Float32Array(6 * 64);
  ownerSel = new Uint8Array(64);
  /** scratch local matrix */
  readonly tl = new Float32Array(12);
  /** stage bounds (min xyz, max xyz) */
  bounds = new Float32Array([-10, 0, -10, 10, 8, 10]);

  constructor(material: THREE.Material) {
    this.geos = buildGeometries();
    const b = {} as Record<GeoName, Batch>;
    for (const n of GEO_NAMES) {
      if (n === "panel") continue;
      b[n] = new Batch(n, this.geos[n], material, 256);
      this.scene.add(b[n].mesh);
    }
    this.batches = b;
    this.batchList = GEO_NAMES.filter((n) => n !== "panel").map((n) => b[n]);
    this.scene.matrixAutoUpdate = false;
  }

  reset(): void {
    this.owners.length = 0;
    for (const b of this.batchList) b.reset();
  }

  private growOwners(n: number): void {
    if (n * 12 <= this.ownerM.length) return;
    let cap = this.ownerSel.length;
    while (cap < n) cap *= 2;
    const m = new Float32Array(cap * 12);
    m.set(this.ownerM);
    const iv = new Float32Array(cap * 12);
    iv.set(this.ownerInv);
    const bx = new Float32Array(cap * 6);
    bx.set(this.ownerBox);
    const s = new Uint8Array(cap);
    s.set(this.ownerSel);
    this.ownerM = m;
    this.ownerInv = iv;
    this.ownerBox = bx;
    this.ownerSel = s;
  }

  addOwner(o: Owner, t: Transform, useScale: boolean): number {
    const i = this.owners.length;
    this.growOwners(i + 1);
    this.owners.push(o);
    this.setOwnerTransform(i, t, useScale);
    this.ownerSel[i] = 0;
    this.setBox(i, 0, 0, 0, 0, 0, 0);
    return i;
  }

  setOwnerTransform(i: number, t: Transform, useScale: boolean): void {
    const s = useScale && t.scale ? t.scale : null;
    m34Compose(this.ownerM, i * 12, t.position[0], t.position[1], t.position[2], t.rotation[0], t.rotation[1], t.rotation[2], s ? s[0] : 1, s ? s[1] : 1, s ? s[2] : 1);
    m34Invert(this.ownerM, i * 12, this.ownerInv, i * 12);
  }

  setBox(i: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    const b = this.ownerBox, o = i * 6;
    b[o] = x0; b[o + 1] = y0; b[o + 2] = z0; b[o + 3] = x1; b[o + 4] = y1; b[o + 5] = z1;
  }

  /** add a static part with a translate+scale local matrix */
  part(geo: GeoName, owner: number, px: number, py: number, pz: number, sx: number, sy: number, sz: number, r: number, g: number, b: number, gloss: number, er = 0, eg = 0, eb = 0, mat = 0): number {
    m34TS(this.tl, 0, px, py, pz, sx, sy, sz);
    return this.batches[geo].add(owner, this.tl, 0, r, g, b, gloss, er, eg, eb, mat);
  }

  /** add a static part with an arbitrary local matrix in this.tl */
  partM(geo: GeoName, owner: number, r: number, g: number, b: number, gloss: number, er = 0, eg = 0, eb = 0, mat = 0): number {
    return this.batches[geo].add(owner, this.tl, 0, r, g, b, gloss, er, eg, eb, mat);
  }

  markDynamicStart(): void {
    for (const b of this.batchList) b.markDynamicStart();
  }

  refreshStatic(onlyOwner = -1): void {
    for (const b of this.batchList) b.refreshStatic(this.ownerM, this.ownerSel, onlyOwner);
  }

  commit(): void {
    for (const b of this.batchList) b.commit();
  }

  computeBounds(): void {
    let x0 = Infinity, y0 = 0, z0 = Infinity, x1 = -Infinity, y1 = 4, z1 = -Infinity;
    const p = [0, 0, 0];
    for (let i = 0; i < this.owners.length; i++) {
      const b = this.ownerBox, o = i * 6, m = this.ownerM, mo = i * 12;
      if (b[o] === b[o + 3] && b[o + 1] === b[o + 4]) continue;
      for (let c = 0; c < 8; c++) {
        const lx = c & 1 ? b[o + 3] : b[o], ly = c & 2 ? b[o + 4] : b[o + 1], lz = c & 4 ? b[o + 5] : b[o + 2];
        p[0] = m[mo] * lx + m[mo + 1] * ly + m[mo + 2] * lz + m[mo + 3];
        p[1] = m[mo + 4] * lx + m[mo + 5] * ly + m[mo + 6] * lz + m[mo + 7];
        p[2] = m[mo + 8] * lx + m[mo + 9] * ly + m[mo + 10] * lz + m[mo + 11];
        if (p[0] < x0) x0 = p[0];
        if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1];
        if (p[1] > y1) y1 = p[1];
        if (p[2] < z0) z0 = p[2];
        if (p[2] > z1) z1 = p[2];
      }
    }
    if (!Number.isFinite(x0)) {
      x0 = -10; z0 = -10; x1 = 10; z1 = 10;
    }
    const bb = this.bounds;
    bb[0] = x0; bb[1] = y0; bb[2] = z0; bb[3] = x1; bb[4] = y1; bb[5] = z1;
  }

  dispose(): void {
    for (const b of this.batchList) b.dispose();
    for (const n of GEO_NAMES) this.geos[n].dispose();
  }
}
