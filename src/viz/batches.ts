/**
 * Instanced G-buffer batches: one draw call per unit geometry. Instance layout (20 floats):
 *   iR0, iR1, iR2 : affine world matrix rows (3x4)
 *   iAlb          : albedo rgb (linear), gloss
 *   iEm           : emissive rgb (HDR), material id (+2 when selected; 1 = floor grid)
 * Static instances (stage objects, fixture bodies) are stored with a LOCAL matrix relative to their
 * owner (stage object / fixture) so moving an owner only re-multiplies its instances.
 * Dynamic instances (heads, lenses, cells...) live at the end of the buffer and are rewritten per frame.
 */
import * as THREE from "three";
import { m34Mul } from "./math.ts";

export const ISTRIDE = 20;

export class Batch {
  readonly name: string;
  readonly geo: THREE.InstancedBufferGeometry;
  readonly mesh: THREE.Mesh;
  data: Float32Array;
  local: Float32Array;
  owner: Int32Array;
  matId: Float32Array;
  cap: number;
  count = 0;
  dynStart = 0;
  private buffer!: THREE.InstancedInterleavedBuffer;
  fullDirty = true;
  dynDirty = false;

  constructor(name: string, base: THREE.BufferGeometry, material: THREE.Material, cap = 64) {
    this.name = name;
    this.cap = cap;
    this.data = new Float32Array(cap * ISTRIDE);
    this.local = new Float32Array(cap * 12);
    this.owner = new Int32Array(cap);
    this.matId = new Float32Array(cap);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute("position", base.getAttribute("position"));
    this.geo.setAttribute("normal", base.getAttribute("normal"));
    if (base.getAttribute("uv")) this.geo.setAttribute("uv", base.getAttribute("uv"));
    this.bindBuffer();
    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.name = "batch:" + name;
  }

  private bindBuffer(): void {
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, ISTRIDE, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute("iR0", new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    this.geo.setAttribute("iR1", new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    this.geo.setAttribute("iR2", new THREE.InterleavedBufferAttribute(this.buffer, 4, 8));
    this.geo.setAttribute("iAlb", new THREE.InterleavedBufferAttribute(this.buffer, 4, 12));
    this.geo.setAttribute("iEm", new THREE.InterleavedBufferAttribute(this.buffer, 4, 16));
  }

  private grow(min: number): void {
    let cap = this.cap;
    while (cap < min) cap *= 2;
    const d = new Float32Array(cap * ISTRIDE);
    d.set(this.data.subarray(0, this.count * ISTRIDE));
    const l = new Float32Array(cap * 12);
    l.set(this.local.subarray(0, this.count * 12));
    const o = new Int32Array(cap);
    o.set(this.owner.subarray(0, this.count));
    const m = new Float32Array(cap);
    m.set(this.matId.subarray(0, this.count));
    this.data = d;
    this.local = l;
    this.owner = o;
    this.matId = m;
    this.cap = cap;
    this.bindBuffer();
    this.fullDirty = true;
  }

  reset(): void {
    this.count = 0;
    this.dynStart = 0;
    this.fullDirty = true;
  }

  /**
   * Add an instance. `lm` = local matrix (12 floats at offset lo) relative to the owner.
   * Returns the instance index.
   */
  add(owner: number, lm: Float32Array, lo: number, r: number, g: number, b: number, gloss: number, er: number, eg: number, eb: number, mat: number): number {
    if (this.count >= this.cap) this.grow(this.count + 1);
    const i = this.count++;
    const l = this.local, d = this.data;
    for (let k = 0; k < 12; k++) l[i * 12 + k] = lm[lo + k];
    this.owner[i] = owner;
    this.matId[i] = mat;
    const o = i * ISTRIDE;
    for (let k = 0; k < 12; k++) d[o + k] = lm[lo + k];
    d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = gloss;
    d[o + 16] = er; d[o + 17] = eg; d[o + 18] = eb; d[o + 19] = mat;
    return i;
  }

  markDynamicStart(): void {
    this.dynStart = this.count;
  }

  /** recompute world matrices + selection flag of static instances (owner matrices: 12 floats each) */
  refreshStatic(ownerM: Float32Array, ownerSel: Uint8Array, onlyOwner = -1): void {
    const d = this.data, l = this.local, ow = this.owner, mt = this.matId;
    for (let i = 0; i < this.dynStart; i++) {
      const o = ow[i];
      if (onlyOwner >= 0 && o !== onlyOwner) continue;
      if (o >= 0) m34Mul(ownerM, o * 12, l, i * 12, d, i * ISTRIDE);
      d[i * ISTRIDE + 19] = mt[i] + (o >= 0 && ownerSel[o] ? 2 : 0);
    }
    this.fullDirty = true;
  }

  /** write a dynamic instance's world matrix (12 floats at mo) + emissive + selection */
  setDyn(i: number, m: Float32Array, mo: number, er: number, eg: number, eb: number, sel: number): void {
    const d = this.data;
    const o = i * ISTRIDE;
    for (let k = 0; k < 12; k++) d[o + k] = m[mo + k];
    d[o + 16] = er; d[o + 17] = eg; d[o + 18] = eb;
    d[o + 19] = this.matId[i] + sel * 2;
    this.dynDirty = true;
  }

  /** hide a dynamic instance (zero scale) */
  hideDyn(i: number): void {
    const d = this.data;
    const o = i * ISTRIDE;
    for (let k = 0; k < 12; k++) d[o + k] = 0;
    this.dynDirty = true;
  }

  commit(): void {
    this.geo.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    if (this.fullDirty) {
      this.buffer.clearUpdateRanges();
      this.buffer.needsUpdate = true;
      this.fullDirty = false;
      this.dynDirty = false;
    } else if (this.dynDirty && this.count > this.dynStart) {
      this.buffer.clearUpdateRanges();
      this.buffer.addUpdateRange(this.dynStart * ISTRIDE, (this.count - this.dynStart) * ISTRIDE);
      this.buffer.needsUpdate = true;
      this.dynDirty = false;
    }
  }

  dispose(): void {
    this.geo.dispose();
  }
}
