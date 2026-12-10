/**
 * Haze / smoke simulation on a low-res 3D density grid over the stage.
 * - Smoke machines emit CPU particles (jet velocity, drag, buoyancy, turbulence) that deposit their
 *   mass into the grid along their path.
 * - The grid diffuses and decays; hazers inject a smooth background and raise a global level.
 * - Uploaded as an R8 Data3DTexture at <= 30 Hz.
 */
import * as THREE from "three";

const MAX_PARTICLES = 4096;
const PSTRIDE = 8; // x y z vx vy vz mass age
export const HAZE_FMAX = 3; // density mapped to byte 255

export class HazeSim {
  nx = 0;
  ny = 0;
  nz = 0;
  min = new Float32Array(3);
  max = new Float32Array(3);
  cell = new Float32Array(3);
  field = new Float32Array(0);
  tmp = new Float32Array(0);
  bytes = new Uint8Array(1);
  texture: THREE.Data3DTexture;
  particles = new Float32Array(MAX_PARTICLES * PSTRIDE);
  pCount = 0;
  /** global level raised by hazers (0..1) */
  hazerLevel = 0;
  private acc = 0;
  private time = 0;
  private emitAcc = new Float32Array(64);
  private seed = 12345;
  totalMass = 0;
  dirty = true;

  constructor() {
    this.texture = this.makeTexture(1, 1, 1);
  }

  private makeTexture(nx: number, ny: number, nz: number): THREE.Data3DTexture {
    const t = new THREE.Data3DTexture(this.bytes, nx, ny, nz);
    t.format = THREE.RedFormat;
    t.type = THREE.UnsignedByteType;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  }

  /** (re)configure bounds + resolution. Keeps nothing (cheap; only on show/quality change). */
  configure(min: ArrayLike<number>, max: ArrayLike<number>, nx: number, ny: number, nz: number): void {
    const same = nx === this.nx && ny === this.ny && nz === this.nz && min[0] === this.min[0] && min[1] === this.min[1] && min[2] === this.min[2] && max[0] === this.max[0] && max[1] === this.max[1] && max[2] === this.max[2];
    if (same) return;
    for (let i = 0; i < 3; i++) {
      this.min[i] = min[i];
      this.max[i] = max[i];
    }
    this.cell[0] = (max[0] - min[0]) / nx;
    this.cell[1] = (max[1] - min[1]) / ny;
    this.cell[2] = (max[2] - min[2]) / nz;
    const resize = nx !== this.nx || ny !== this.ny || nz !== this.nz;
    this.nx = nx;
    this.ny = ny;
    this.nz = nz;
    if (resize) {
      const n = nx * ny * nz;
      this.field = new Float32Array(n);
      this.tmp = new Float32Array(n);
      this.bytes = new Uint8Array(n);
      const old = this.texture;
      this.texture = this.makeTexture(nx, ny, nz);
      old.dispose();
    } else {
      this.field.fill(0);
    }
    this.dirty = true;
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0;
    return ((this.seed >>> 0) & 0xffffff) / 0x1000000;
  }

  /**
   * Smoke machine emission for this frame. slot = stable emitter index (for fractional particle accumulation).
   * (x,y,z) nozzle, (dx,dy,dz) jet direction (unit), amount 0..1.
   */
  emitSmoke(slot: number, x: number, y: number, z: number, dx: number, dy: number, dz: number, amount: number, dt: number): void {
    if (amount <= 0.001) return;
    const s = slot & 63;
    this.emitAcc[s] += amount * 110 * dt; // particles per second at full output
    while (this.emitAcc[s] >= 1) {
      this.emitAcc[s] -= 1;
      if (this.pCount >= MAX_PARTICLES) return;
      const o = this.pCount++ * PSTRIDE;
      const sp = 7 + this.rand() * 4;
      const jx = (this.rand() - 0.5) * 0.35, jy = (this.rand() - 0.5) * 0.35, jz = (this.rand() - 0.5) * 0.35;
      this.particles[o] = x;
      this.particles[o + 1] = y;
      this.particles[o + 2] = z;
      this.particles[o + 3] = (dx + jx) * sp;
      this.particles[o + 4] = (dy + jy) * sp;
      this.particles[o + 5] = (dz + jz) * sp;
      this.particles[o + 6] = 1.1;
      this.particles[o + 7] = 0;
    }
  }

  /** Hazer: smooth injection at nozzle + global level rise. */
  emitHaze(x: number, y: number, z: number, amount: number, dt: number): void {
    if (amount <= 0.001) return;
    this.deposit(x, y + 0.3, z, amount * 1.5 * dt);
    this.hazerLevel = Math.min(1, this.hazerLevel + amount * dt / 90);
  }

  private deposit(x: number, y: number, z: number, m: number): void {
    const nx = this.nx, ny = this.ny, nz = this.nz;
    const fx = (x - this.min[0]) / this.cell[0] - 0.5;
    const fy = (y - this.min[1]) / this.cell[1] - 0.5;
    const fz = (z - this.min[2]) / this.cell[2] - 0.5;
    if (fx < -0.5 || fy < -0.5 || fz < -0.5 || fx > nx - 0.5 || fy > ny - 0.5 || fz > nz - 0.5) return;
    let ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    let tx = fx - ix, ty = fy - iy, tz = fz - iz;
    if (ix < 0) { ix = 0; tx = 0; }
    if (iy < 0) { iy = 0; ty = 0; }
    if (iz < 0) { iz = 0; tz = 0; }
    if (ix >= nx - 1) { ix = nx - 2; tx = 1; }
    if (iy >= ny - 1) { iy = ny - 2; ty = 1; }
    if (iz >= nz - 1) { iz = nz - 2; tz = 1; }
    // normalise to a 0.5 m reference cell so density is resolution independent
    const k = (m * 0.125) / (this.cell[0] * this.cell[1] * this.cell[2]);
    const f = this.field;
    const sx = 1, sy = nx, sz = nx * ny;
    const i0 = ix + iy * sy + iz * sz;
    const ax = 1 - tx, ay = 1 - ty, az = 1 - tz;
    f[i0] += k * ax * ay * az;
    f[i0 + sx] += k * tx * ay * az;
    f[i0 + sy] += k * ax * ty * az;
    f[i0 + sx + sy] += k * tx * ty * az;
    f[i0 + sz] += k * ax * ay * tz;
    f[i0 + sx + sz] += k * tx * ay * tz;
    f[i0 + sy + sz] += k * ax * ty * tz;
    f[i0 + sx + sy + sz] += k * tx * ty * tz;
    this.totalMass += m;
  }

  /** advance simulation; returns true when the texture was refreshed */
  step(dt: number, rateHz: number): boolean {
    this.time += dt;
    this.hazerLevel *= Math.exp(-dt / 240);
    this.stepParticles(dt);
    this.acc += dt;
    if (this.acc < 1 / rateHz) return false;
    const sdt = Math.min(this.acc, 0.1);
    this.acc = 0;
    if (this.totalMass > 1e-4 || this.dirty) {
      this.diffuse(sdt);
      this.upload();
      this.dirty = false;
      return true;
    }
    return false;
  }

  private stepParticles(dt: number): void {
    const p = this.particles;
    const t = this.time;
    const drag = Math.exp(-dt * 2.2);
    const depositK = 1 - Math.exp(-dt / 0.55);
    let n = this.pCount;
    for (let i = 0; i < n; i++) {
      const o = i * PSTRIDE;
      let x = p[o], y = p[o + 1], z = p[o + 2];
      let vx = p[o + 3], vy = p[o + 4], vz = p[o + 5];
      const age = p[o + 7] + dt;
      // cheap turbulence (divergence-ish free pattern) grows as the jet slows
      const turb = 1.6 * Math.min(1, age * 0.8);
      vx += (Math.sin(y * 1.7 + t * 0.9 + z * 0.6) + Math.sin(z * 2.3 - t * 1.3)) * turb * dt;
      vy += (Math.sin(x * 1.9 - t * 0.7) * 0.6 + 0.45 - age * 0.12) * dt; // warm rise, then slowly settle
      vz += (Math.sin(x * 2.1 + t * 1.1 + y * 0.5) + Math.sin(y * 1.3 - t * 0.6)) * turb * dt;
      vx *= drag; vy *= drag; vz *= drag;
      x += vx * dt; y += vy * dt; z += vz * dt;
      if (y < 0.05) { y = 0.05; vy = Math.abs(vy) * 0.3; }
      const m = p[o + 6];
      const dm = m * depositK;
      this.deposit(x, y, z, dm);
      const nm = m - dm;
      if (nm < 0.01 || age > 6) {
        // remove (swap with last)
        n--;
        const last = n * PSTRIDE;
        for (let k = 0; k < PSTRIDE; k++) p[o + k] = p[last + k];
        i--;
        continue;
      }
      p[o] = x; p[o + 1] = y; p[o + 2] = z;
      p[o + 3] = vx; p[o + 4] = vy; p[o + 5] = vz;
      p[o + 6] = nm; p[o + 7] = age;
    }
    this.pCount = n;
  }

  private diffuse(dt: number): void {
    const nx = this.nx, ny = this.ny, nz = this.nz;
    const f = this.field, o = this.tmp;
    // diffusion coefficient in cells^2/s (scaled by cell size) - smoke spreads ~ metres over seconds
    const h2 = this.cell[0] * this.cell[2];
    let k = (0.35 * dt) / h2;
    if (k > 0.16) k = 0.16;
    const decay = Math.exp(-dt / 45);
    const sy = nx, sz = nx * ny;
    let total = 0;
    for (let z = 0; z < nz; z++) {
      const zm = z > 0 ? -sz : 0, zp = z < nz - 1 ? sz : 0;
      for (let y = 0; y < ny; y++) {
        const ym = y > 0 ? -sy : 0, yp = y < ny - 1 ? sy : 0;
        let i = z * sz + y * sy;
        for (let x = 0; x < nx; x++, i++) {
          const c = f[i];
          const xm = x > 0 ? -1 : 0, xp = x < nx - 1 ? 1 : 0;
          const lap = f[i + xm] + f[i + xp] + f[i + ym] + f[i + yp] + f[i + zm] + f[i + zp] - 6 * c;
          // slight upward bias for the lower layers (warm smoke rises then spreads)
          const v = (c + k * lap) * decay;
          o[i] = v > 1e-5 ? v : 0;
          total += o[i];
        }
      }
    }
    this.field = o;
    this.tmp = f;
    const cellVol = (this.cell[0] * this.cell[1] * this.cell[2]) / 0.125;
    this.totalMass = total * cellVol;
  }

  private upload(): void {
    const f = this.field, b = this.bytes;
    const s = 255 / HAZE_FMAX;
    for (let i = 0; i < f.length; i++) {
      const v = f[i] * s;
      b[i] = v >= 255 ? 255 : v;
    }
    this.texture.image.data = b;
    this.texture.needsUpdate = true;
  }

  clear(): void {
    this.field.fill(0);
    this.pCount = 0;
    this.hazerLevel = 0;
    this.totalMass = 0;
    this.dirty = true;
  }
}
