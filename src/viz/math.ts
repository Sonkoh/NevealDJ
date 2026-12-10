/**
 * Minimal allocation-free affine math on Float32Array 3x4 row-major matrices ("M34").
 * Layout: [r00 r01 r02 tx, r10 r11 r12 ty, r20 r21 r22 tz]. Point p' = R p + t.
 * Used for all per-frame instance matrices (no THREE.Object3D traversal in hot paths).
 */

export type M34 = Float32Array;

export const DEG = Math.PI / 180;

export function m34(): M34 {
  const m = new Float32Array(12);
  m[0] = 1;
  m[5] = 1;
  m[10] = 1;
  return m;
}

export function m34Identity(o: Float32Array, oo = 0): void {
  o[oo] = 1; o[oo + 1] = 0; o[oo + 2] = 0; o[oo + 3] = 0;
  o[oo + 4] = 0; o[oo + 5] = 1; o[oo + 6] = 0; o[oo + 7] = 0;
  o[oo + 8] = 0; o[oo + 9] = 0; o[oo + 10] = 1; o[oo + 11] = 0;
}

/** out = a * b (a, b, out may live in bigger arrays at offsets). out must not alias a or b. */
export function m34Mul(a: Float32Array, ao: number, b: Float32Array, bo: number, out: Float32Array, oo: number): void {
  const a00 = a[ao], a01 = a[ao + 1], a02 = a[ao + 2], a03 = a[ao + 3];
  const a10 = a[ao + 4], a11 = a[ao + 5], a12 = a[ao + 6], a13 = a[ao + 7];
  const a20 = a[ao + 8], a21 = a[ao + 9], a22 = a[ao + 10], a23 = a[ao + 11];
  const b00 = b[bo], b01 = b[bo + 1], b02 = b[bo + 2], b03 = b[bo + 3];
  const b10 = b[bo + 4], b11 = b[bo + 5], b12 = b[bo + 6], b13 = b[bo + 7];
  const b20 = b[bo + 8], b21 = b[bo + 9], b22 = b[bo + 10], b23 = b[bo + 11];
  out[oo] = a00 * b00 + a01 * b10 + a02 * b20;
  out[oo + 1] = a00 * b01 + a01 * b11 + a02 * b21;
  out[oo + 2] = a00 * b02 + a01 * b12 + a02 * b22;
  out[oo + 3] = a00 * b03 + a01 * b13 + a02 * b23 + a03;
  out[oo + 4] = a10 * b00 + a11 * b10 + a12 * b20;
  out[oo + 5] = a10 * b01 + a11 * b11 + a12 * b21;
  out[oo + 6] = a10 * b02 + a11 * b12 + a12 * b22;
  out[oo + 7] = a10 * b03 + a11 * b13 + a12 * b23 + a13;
  out[oo + 8] = a20 * b00 + a21 * b10 + a22 * b20;
  out[oo + 9] = a20 * b01 + a21 * b11 + a22 * b21;
  out[oo + 10] = a20 * b02 + a21 * b12 + a22 * b22;
  out[oo + 11] = a20 * b03 + a21 * b13 + a22 * b23 + a23;
}

/** Compose T * R(euler XYZ degrees, three.js order: R = Rx * Ry * Rz) * S */
export function m34Compose(o: Float32Array, oo: number, px: number, py: number, pz: number, rxDeg: number, ryDeg: number, rzDeg: number, sx: number, sy: number, sz: number): void {
  const x = rxDeg * DEG, y = ryDeg * DEG, z = rzDeg * DEG;
  const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z);
  // three.js Matrix4.makeRotationFromEuler, order XYZ
  const ae = a * e, af = a * f, be = b * e, bf = b * f;
  const r00 = c * e, r01 = -c * f, r02 = d;
  const r10 = af + be * d, r11 = ae - bf * d, r12 = -b * c;
  const r20 = bf - ae * d, r21 = be + af * d, r22 = a * c;
  o[oo] = r00 * sx; o[oo + 1] = r01 * sy; o[oo + 2] = r02 * sz; o[oo + 3] = px;
  o[oo + 4] = r10 * sx; o[oo + 5] = r11 * sy; o[oo + 6] = r12 * sz; o[oo + 7] = py;
  o[oo + 8] = r20 * sx; o[oo + 9] = r21 * sy; o[oo + 10] = r22 * sz; o[oo + 11] = pz;
}

/** Translation + scale only (local part placement). */
export function m34TS(o: Float32Array, oo: number, px: number, py: number, pz: number, sx: number, sy: number, sz: number): void {
  o[oo] = sx; o[oo + 1] = 0; o[oo + 2] = 0; o[oo + 3] = px;
  o[oo + 4] = 0; o[oo + 5] = sy; o[oo + 6] = 0; o[oo + 7] = py;
  o[oo + 8] = 0; o[oo + 9] = 0; o[oo + 10] = sz; o[oo + 11] = pz;
}

/** Rotation about X by angle (rad) then translation+scale: T * Rx * S */
export function m34TRxS(o: Float32Array, oo: number, px: number, py: number, pz: number, ang: number, sx: number, sy: number, sz: number): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  o[oo] = sx; o[oo + 1] = 0; o[oo + 2] = 0; o[oo + 3] = px;
  o[oo + 4] = 0; o[oo + 5] = c * sy; o[oo + 6] = -s * sz; o[oo + 7] = py;
  o[oo + 8] = 0; o[oo + 9] = s * sy; o[oo + 10] = c * sz; o[oo + 11] = pz;
}

/** T * Rz * S */
export function m34TRzS(o: Float32Array, oo: number, px: number, py: number, pz: number, ang: number, sx: number, sy: number, sz: number): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  o[oo] = c * sx; o[oo + 1] = -s * sy; o[oo + 2] = 0; o[oo + 3] = px;
  o[oo + 4] = s * sx; o[oo + 5] = c * sy; o[oo + 6] = 0; o[oo + 7] = py;
  o[oo + 8] = 0; o[oo + 9] = 0; o[oo + 10] = sz; o[oo + 11] = pz;
}

/** T * Ry * S */
export function m34TRyS(o: Float32Array, oo: number, px: number, py: number, pz: number, ang: number, sx: number, sy: number, sz: number): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  o[oo] = c * sx; o[oo + 1] = 0; o[oo + 2] = s * sz; o[oo + 3] = px;
  o[oo + 4] = 0; o[oo + 5] = sy; o[oo + 6] = 0; o[oo + 7] = py;
  o[oo + 8] = -s * sx; o[oo + 9] = 0; o[oo + 10] = c * sz; o[oo + 11] = pz;
}

/** Pan/tilt rotation Ry(pan) * Rx(tilt) placed at (px,py,pz). Angles in radians. */
export function m34PanTilt(o: Float32Array, oo: number, px: number, py: number, pz: number, pan: number, tilt: number): void {
  const cp = Math.cos(pan), sp = Math.sin(pan), ct = Math.cos(tilt), st = Math.sin(tilt);
  o[oo] = cp; o[oo + 1] = sp * st; o[oo + 2] = sp * ct; o[oo + 3] = px;
  o[oo + 4] = 0; o[oo + 5] = ct; o[oo + 6] = -st; o[oo + 7] = py;
  o[oo + 8] = -sp; o[oo + 9] = cp * st; o[oo + 10] = cp * ct; o[oo + 11] = pz;
}

/** General inverse of an affine 3x4. */
export function m34Invert(a: Float32Array, ao: number, out: Float32Array, oo: number): void {
  const a00 = a[ao], a01 = a[ao + 1], a02 = a[ao + 2], tx = a[ao + 3];
  const a10 = a[ao + 4], a11 = a[ao + 5], a12 = a[ao + 6], ty = a[ao + 7];
  const a20 = a[ao + 8], a21 = a[ao + 9], a22 = a[ao + 10], tz = a[ao + 11];
  const c00 = a11 * a22 - a12 * a21, c01 = a12 * a20 - a10 * a22, c02 = a10 * a21 - a11 * a20;
  let det = a00 * c00 + a01 * c01 + a02 * c02;
  det = det !== 0 ? 1 / det : 0;
  const i00 = c00 * det, i01 = (a02 * a21 - a01 * a22) * det, i02 = (a01 * a12 - a02 * a11) * det;
  const i10 = c01 * det, i11 = (a00 * a22 - a02 * a20) * det, i12 = (a02 * a10 - a00 * a12) * det;
  const i20 = c02 * det, i21 = (a01 * a20 - a00 * a21) * det, i22 = (a00 * a11 - a01 * a10) * det;
  out[oo] = i00; out[oo + 1] = i01; out[oo + 2] = i02; out[oo + 3] = -(i00 * tx + i01 * ty + i02 * tz);
  out[oo + 4] = i10; out[oo + 5] = i11; out[oo + 6] = i12; out[oo + 7] = -(i10 * tx + i11 * ty + i12 * tz);
  out[oo + 8] = i20; out[oo + 9] = i21; out[oo + 10] = i22; out[oo + 11] = -(i20 * tx + i21 * ty + i22 * tz);
}

export function m34Copy(a: Float32Array, ao: number, out: Float32Array, oo: number): void {
  for (let i = 0; i < 12; i++) out[oo + i] = a[ao + i];
}

/** Transform point (x,y,z) by m into out[oo..oo+2]. */
export function m34Point(m: Float32Array, mo: number, x: number, y: number, z: number, out: Float32Array, oo: number): void {
  out[oo] = m[mo] * x + m[mo + 1] * y + m[mo + 2] * z + m[mo + 3];
  out[oo + 1] = m[mo + 4] * x + m[mo + 5] * y + m[mo + 6] * z + m[mo + 7];
  out[oo + 2] = m[mo + 8] * x + m[mo + 9] * y + m[mo + 10] * z + m[mo + 11];
}

/** Transform direction (no translation). */
export function m34Dir(m: Float32Array, mo: number, x: number, y: number, z: number, out: Float32Array, oo: number): void {
  out[oo] = m[mo] * x + m[mo + 1] * y + m[mo + 2] * z;
  out[oo + 1] = m[mo + 4] * x + m[mo + 5] * y + m[mo + 6] * z;
  out[oo + 2] = m[mo + 8] * x + m[mo + 9] * y + m[mo + 10] * z;
}

export function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}

/** Deterministic hash -> [0,1) */
export function hash01(n: number): number {
  let x = (n | 0) * 374761393 + 668265263;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x = x ^ (x >>> 16);
  return (x >>> 0) / 4294967296;
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** sRGB hex "#rrggbb" -> linear rgb into out */
export function hexToLinear(hex: string | undefined, out: Float32Array | number[], oo: number, fr: number, fg: number, fb: number): void {
  if (!hex || hex.length < 7 || hex[0] !== "#") {
    out[oo] = fr; out[oo + 1] = fg; out[oo + 2] = fb;
    return;
  }
  const v = parseInt(hex.slice(1, 7), 16);
  if (!Number.isFinite(v)) {
    out[oo] = fr; out[oo + 1] = fg; out[oo + 2] = fb;
    return;
  }
  out[oo] = srgbToLinear(((v >> 16) & 255) / 255);
  out[oo + 1] = srgbToLinear(((v >> 8) & 255) / 255);
  out[oo + 2] = srgbToLinear((v & 255) / 255);
}

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
