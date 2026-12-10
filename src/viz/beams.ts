/**
 * Per-frame instance buffers for beams (deferred spots + volumetrics share one buffer) and laser ribbons.
 */
import * as THREE from "three";
import { buildConeGeometry } from "./geometry.ts";

export const BSTRIDE = 24;

export class BeamBuffer {
  cap: number;
  data: Float32Array;
  count = 0;
  readonly geo: THREE.InstancedBufferGeometry;
  private buf!: THREE.InstancedInterleavedBuffer;

  constructor(cap: number) {
    this.cap = cap;
    this.data = new Float32Array(cap * BSTRIDE);
    this.geo = new THREE.InstancedBufferGeometry();
    const cone = buildConeGeometry(14);
    this.geo.index = cone.index;
    this.geo.setAttribute("position", cone.getAttribute("position"));
    this.bind();
  }

  private bind(): void {
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, BSTRIDE, 1);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    const names = ["bA", "bB", "bC", "bD", "bE", "bF"];
    for (let i = 0; i < 6; i++) this.geo.setAttribute(names[i], new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4));
  }

  setCapacity(cap: number): void {
    if (cap === this.cap) return;
    this.cap = cap;
    this.data = new Float32Array(cap * BSTRIDE);
    this.count = 0;
    this.bind();
  }

  begin(): void {
    this.count = 0;
  }

  get full(): boolean {
    return this.count >= this.cap;
  }

  /**
   * px..: origin; dx..: unit direction; ux..: unit right axis (perpendicular to dir); range m;
   * tanCore = tan(half beam angle); r,g,b = flux colour; gobo layer; goboAng rad; facets; prismAng rad;
   * soft 0..1; vol = volumetric multiplier; blur = gobo lod; spread = prism spread (beam radii); hot = hotspot 0..1
   */
  push(px: number, py: number, pz: number, dx: number, dy: number, dz: number, ux: number, uy: number, uz: number, range: number, tanCore: number, r: number, g: number, b: number, gobo: number, goboAng: number, facets: number, prismAng: number, soft: number, vol: number, blur: number, spread: number, hot: number): void {
    if (this.count >= this.cap) return;
    const d = this.data, o = this.count++ * BSTRIDE;
    d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = range;
    d[o + 4] = dx; d[o + 5] = dy; d[o + 6] = dz; d[o + 7] = tanCore;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = gobo;
    d[o + 12] = goboAng; d[o + 13] = facets; d[o + 14] = prismAng; d[o + 15] = soft;
    d[o + 16] = vol; d[o + 17] = blur; d[o + 18] = spread; d[o + 19] = hot;
    d[o + 20] = ux; d[o + 21] = uy; d[o + 22] = uz; d[o + 23] = 0;
  }

  commit(): void {
    this.geo.instanceCount = this.count;
    if (this.count > 0) {
      this.buf.clearUpdateRanges();
      this.buf.addUpdateRange(0, this.count * BSTRIDE);
      this.buf.needsUpdate = true;
    }
  }
}

export const LSTRIDE = 12;

export class LaserBuffer {
  cap: number;
  data: Float32Array;
  count = 0;
  readonly geo: THREE.InstancedBufferGeometry;
  private buf: THREE.InstancedInterleavedBuffer;

  constructor(cap: number) {
    this.cap = cap;
    this.data = new Float32Array(cap * LSTRIDE);
    this.geo = new THREE.InstancedBufferGeometry();
    // quad: x along 0..1, y side -1..1
    this.geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, LSTRIDE, 1);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute("lA", new THREE.InterleavedBufferAttribute(this.buf, 4, 0));
    this.geo.setAttribute("lB", new THREE.InterleavedBufferAttribute(this.buf, 4, 4));
    this.geo.setAttribute("lC", new THREE.InterleavedBufferAttribute(this.buf, 4, 8));
  }

  begin(): void {
    this.count = 0;
  }

  push(sx: number, sy: number, sz: number, ex: number, ey: number, ez: number, widthPx: number, intensity: number, r: number, g: number, b: number): void {
    if (this.count >= this.cap) return;
    const d = this.data, o = this.count++ * LSTRIDE;
    d[o] = sx; d[o + 1] = sy; d[o + 2] = sz; d[o + 3] = widthPx;
    d[o + 4] = ex; d[o + 5] = ey; d[o + 6] = ez; d[o + 7] = intensity;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = 0;
  }

  commit(): void {
    this.geo.instanceCount = this.count;
    if (this.count > 0) {
      this.buf.clearUpdateRanges();
      this.buf.addUpdateRange(0, this.count * LSTRIDE);
      this.buf.needsUpdate = true;
    }
  }
}
