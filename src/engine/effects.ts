/**
 * Effect runtime: waveforms, phase spread over targets and per-tick evaluation of an
 * `EffectInstance` (show/types.ts) on top of the merged logical state.
 *
 * Targets are resolved once (when the effect starts or the patch changes) into flat typed arrays:
 * element index, element span (how many consecutive elements share the value) and phase offset.
 * Per tick evaluation is allocation free.
 */
import { A, ATTRS, DISCRETE_MASK, HTP_MASK, L_STRIDE } from "../core/attributes.ts";
import type { PatchLayout } from "../core/layout.ts";
import type { EffectInstance, EffectLayer, Fixture, Waveform } from "../show/types.ts";

const WAVE: Record<Waveform, number> = {
  sine: 0,
  cosine: 1,
  triangle: 2,
  saw: 3,
  ramp: 4,
  square: 5,
  pulse: 6,
  random: 7,
  step: 8,
  "smooth-random": 9,
  bounce: 10,
};

const ATTR_MIN = new Float32Array(L_STRIDE);
const ATTR_MAX = new Float32Array(L_STRIDE);
for (const a of ATTRS) {
  ATTR_MIN[a.id] = a.min;
  ATTR_MAX[a.id] = a.max;
}

/** deterministic hash -> [0, 1) */
export function hash01(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Waveform value 0..1 at cycle position c (any real; integer part = cycle index used by random waves).
 */
export function waveValue(w: number, c: number, duty: number, seed: number): number {
  const ci = Math.floor(c);
  const p = c - ci;
  switch (w) {
    case 0: // sine
      return 0.5 + 0.5 * Math.sin(2 * Math.PI * p);
    case 1: // cosine
      return 0.5 + 0.5 * Math.cos(2 * Math.PI * p);
    case 2: // triangle (0 -> 1 -> 0)
      return p < 0.5 ? 2 * p : 2 - 2 * p;
    case 3: // saw (falling)
      return 1 - p;
    case 4: // ramp (rising)
      return p;
    case 5: // square
      return p < duty ? 1 : 0;
    case 6: // pulse: smooth bump during the duty part
      return p < duty && duty > 0 ? Math.sin((Math.PI * p) / duty) : 0;
    case 7: // random: new random value every cycle
      return hash01(ci, seed, 7);
    case 8: // step: 4-level staircase
      return Math.floor(p * 4) / 3;
    case 9: {
      // smooth random
      const a = hash01(ci, seed, 9);
      const b = hash01(ci + 1, seed, 9);
      const s = p * p * (3 - 2 * p);
      return a + (b - a) * s;
    }
    case 10: // bounce
      return 1 - (2 * p - 1) * (2 * p - 1);
  }
  return 0;
}

// ------------------------------------------------------------------------------------------------
// Targets & spread
// ------------------------------------------------------------------------------------------------

export interface EffectTargets {
  /** first element written per target */
  elems: Int32Array;
  /** number of consecutive elements sharing the target value (non-intensity attributes) */
  span: Int32Array;
  /** phase offset in cycles (0..1) */
  phase: Float32Array;
}

/** world-space position of an element (fixture position + rotated matrix pixel offset) */
function elementPosition(f: Fixture, layout: PatchLayout, fixtureIndex: number, element: number, out: Float64Array): void {
  const p = f.transform.position;
  out[0] = p[0];
  out[1] = p[1];
  out[2] = p[2];
  if (element <= 0) return;
  const lf = layout.fixtures[fixtureIndex];
  const m = lf.profile.matrix;
  if (!m || !m.positions[element - 1]) return;
  const d = lf.profile.physical.dims;
  let x = m.positions[element - 1][0] * d[0];
  let y = m.positions[element - 1][1] * d[1];
  let z = m.positions[element - 1][2] * d[2];
  const s = f.transform.scale;
  if (s) {
    x *= s[0];
    y *= s[1];
    z *= s[2];
  }
  // Euler XYZ (three.js order): v' = Rx * Ry * Rz * v
  const r = f.transform.rotation;
  const rx = (r[0] * Math.PI) / 180, ry = (r[1] * Math.PI) / 180, rz = (r[2] * Math.PI) / 180;
  let cx = Math.cos(rz) * x - Math.sin(rz) * y;
  let cy = Math.sin(rz) * x + Math.cos(rz) * y;
  x = cx;
  y = cy;
  cx = Math.cos(ry) * x + Math.sin(ry) * z;
  const cz = -Math.sin(ry) * x + Math.cos(ry) * z;
  x = cx;
  z = cz;
  cy = Math.cos(rx) * y - Math.sin(rx) * z;
  const cz2 = Math.sin(rx) * y + Math.cos(rx) * z;
  out[0] += x;
  out[1] += cy;
  out[2] += cz2;
}

/**
 * Resolve the targets of an effect with its phase spread.
 * - not perElement: one target per fixture, written to element 0 (intensity) or all its elements.
 * - perElement: one target per pixel element (element 0 for single-element fixtures).
 */
export function buildTargets(inst: EffectInstance, layout: PatchLayout, fixtures: Fixture[]): EffectTargets {
  const elems: number[] = [];
  const span: number[] = [];
  const pos: number[] = [];
  const tmp = new Float64Array(3);
  for (const id of inst.fixtureIds) {
    const lf = layout.byId.get(id);
    if (!lf) continue;
    const f = fixtures[lf.index];
    if (inst.perElement && lf.elementCount > 1) {
      for (let k = 1; k < lf.elementCount; k++) {
        elems.push(lf.elementBase + k);
        span.push(1);
        elementPosition(f, layout, lf.index, k, tmp);
        pos.push(tmp[0], tmp[1], tmp[2]);
      }
    } else {
      elems.push(lf.elementBase);
      span.push(lf.elementCount);
      elementPosition(f, layout, lf.index, 0, tmp);
      pos.push(tmp[0], tmp[1], tmp[2]);
    }
  }
  const n = elems.length;
  const phase = new Float32Array(n);
  const sp = inst.spread;
  if (n > 1) {
    // position value per target
    const pv = new Float64Array(n);
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      cx += pos[i * 3];
      cy += pos[i * 3 + 1];
      cz += pos[i * 3 + 2];
    }
    cx /= n;
    cy /= n;
    cz /= n;
    const seed = hashString(inst.id);
    for (let i = 0; i < n; i++) {
      switch (sp.mode) {
        case "x": pv[i] = pos[i * 3]; break;
        case "y": pv[i] = pos[i * 3 + 1]; break;
        case "z": pv[i] = pos[i * 3 + 2]; break;
        case "radial": pv[i] = Math.hypot(pos[i * 3] - cx, pos[i * 3 + 1] - cy, pos[i * 3 + 2] - cz); break;
        case "random": pv[i] = hash01(i, seed, 3); break;
        default: pv[i] = i;
      }
    }
    // dense ranks (equal positions share the rank)
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => pv[a] - pv[b]);
    const rank = new Int32Array(n);
    let r = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0 && Math.abs(pv[order[i]] - pv[order[i - 1]]) > 1e-3) r++;
      rank[order[i]] = r;
    }
    let m = r + 1;
    const blocks = Math.max(1, Math.floor(sp.blocks || 1));
    const groups = Math.max(0, Math.floor(sp.groups || 0));
    const wings = Math.max(0, Math.floor(sp.wings || 0));
    if (blocks > 1) {
      for (let i = 0; i < n; i++) rank[i] = Math.floor(rank[i] / blocks);
      m = Math.ceil(m / blocks);
    }
    if (groups > 0 && groups < m) {
      for (let i = 0; i < n; i++) rank[i] = rank[i] % groups;
      m = groups;
    }
    if (wings >= 2) {
      const ws = Math.ceil(m / wings);
      for (let i = 0; i < n; i++) {
        const q = Math.floor(rank[i] / ws);
        let j = rank[i] % ws;
        if (q % 2 === 1) j = ws - 1 - j;
        rank[i] = j;
      }
      m = ws;
    }
    const range = sp.phaseEnd - sp.phaseStart;
    const div = Math.abs(range) >= 360 ? m : m - 1;
    for (let i = 0; i < n; i++) {
      const norm = div > 0 ? rank[i] / div : 0;
      phase[i] = (sp.phaseStart + range * norm) / 360;
    }
  } else if (n === 1) phase[0] = sp.phaseStart / 360;
  return { elems: Int32Array.from(elems), span: Int32Array.from(span), phase };
}

export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}

// ------------------------------------------------------------------------------------------------
// Running effect
// ------------------------------------------------------------------------------------------------

interface CLayer {
  attr: number;
  wave: number;
  abs: boolean;
  low: number;
  high: number;
  size: number;
  phase: number; // cycles
  /** cycle multiplier */
  freq: number;
  duty: number;
  colors: Float32Array | null; // 3 per colour
  colorCount: number;
  colorFade: boolean;
  htp: boolean;
  discrete: boolean;
}

function compileLayer(l: EffectLayer): CLayer {
  const cols = l.colors && l.colors.length ? l.colors : null;
  const attr = l.attr | 0;
  return {
    attr,
    wave: WAVE[l.wave] ?? 0,
    abs: l.mode !== "rel",
    low: l.low,
    high: l.high,
    size: l.size,
    phase: (l.phase || 0) / 360,
    freq: l.freq !== undefined && l.freq > 0 ? l.freq : 1,
    duty: l.duty > 0 ? l.duty : 0.5,
    colors: cols ? Float32Array.from(cols.flat()) : null,
    colorCount: cols ? cols.length : 0,
    colorFade: l.colorFade !== false,
    htp: attr >= 0 && attr < L_STRIDE ? HTP_MASK[attr] === 1 : false,
    discrete: attr >= 0 && attr < L_STRIDE ? DISCRETE_MASK[attr] === 1 : false,
  };
}

export class RunningEffect {
  inst: EffectInstance;
  targets: EffectTargets;
  private layers: CLayer[];
  private seed: number;
  /** cycle accumulator for Hz rate */
  private cycle = 0;
  startT: number;
  stopT = -1;

  constructor(inst: EffectInstance, targets: EffectTargets, now: number) {
    this.inst = inst;
    this.targets = targets;
    this.layers = inst.layers.filter((l) => l.attr >= 0 && l.attr < L_STRIDE).map(compileLayer);
    this.seed = hashString(inst.id);
    this.startT = now;
  }

  /** replace the instance (same id) keeping the running phase */
  update(inst: EffectInstance, targets: EffectTargets): void {
    this.inst = inst;
    this.targets = targets;
    this.layers = inst.layers.filter((l) => l.attr >= 0 && l.attr < L_STRIDE).map(compileLayer);
  }

  stop(now: number): void {
    if (this.stopT < 0) this.stopT = now;
  }

  /** fade envelope 0..1; <= 0 after a completed stop */
  envelope(now: number): number {
    const fade = this.inst.fade > 0 ? this.inst.fade : 0;
    let e = fade > 0 ? Math.min(1, (now - this.startT) / fade) : 1;
    if (this.stopT >= 0) e = Math.min(e, fade > 0 ? 1 - (now - this.stopT) / fade : 0);
    return e;
  }

  /** true once a stopped effect has completely faded out (the owner removes it) */
  finished(now: number): boolean {
    return this.stopT >= 0 && this.envelope(now) <= 0;
  }

  /**
   * Evaluate onto `out` (logical array).
   * @param level playback level (scales intensity layers; others apply while level > 0)
   */
  apply(out: Float32Array, now: number, dt: number, beatPos: number, fxSpeed: number, level: number): void {
    const env = this.envelope(now);
    const rate = this.inst.rate;
    let base: number;
    if (rate.mode === "bpm") base = beatPos / (rate.beats > 0 ? rate.beats : 1);
    else {
      this.cycle += dt * (rate.hz > 0 ? rate.hz : 0) * fxSpeed;
      if (this.cycle > 1e6) this.cycle -= 1e6;
      base = this.cycle;
    }
    if (env <= 0 || level <= 0) return;
    const size = this.inst.size;
    const t = this.targets;
    const n = t.elems.length;
    const layers = this.layers;
    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const a = L.attr;
      for (let i = 0; i < n; i++) {
        const c = (base + t.phase[i]) * L.freq + L.phase;
        const e0 = t.elems[i];
        const spanN = L.htp && a === A.Dimmer ? 1 : t.span[i];
        if (L.colors && L.colorCount > 0) {
          // colour layer: walk through the colour list over one cycle
          let p = c - Math.floor(c);
          p *= L.colorCount;
          const k = Math.floor(p);
          const f = L.colorFade ? p - k : 0;
          const k1 = (k + 1) % L.colorCount;
          const cs = L.colors;
          const r = cs[k * 3] + (cs[k1 * 3] - cs[k * 3]) * f;
          const g = cs[k * 3 + 1] + (cs[k1 * 3 + 1] - cs[k * 3 + 1]) * f;
          const b = cs[k * 3 + 2] + (cs[k1 * 3 + 2] - cs[k * 3 + 2]) * f;
          for (let s = 0; s < spanN; s++) {
            const o = (e0 + s) * L_STRIDE;
            out[o + A.ColorR] += (r - out[o + A.ColorR]) * env;
            out[o + A.ColorG] += (g - out[o + A.ColorG]) * env;
            out[o + A.ColorB] += (b - out[o + A.ColorB]) * env;
            out[o + A.ColorWheel] = 0;
          }
          continue;
        }
        const w = waveValue(L.wave, c, L.duty, this.seed + i * 31 + li);
        for (let s = 0; s < spanN; s++) {
          const idx = (e0 + s) * L_STRIDE + a;
          const cur = out[idx];
          let v = L.abs ? L.low + (L.high - L.low) * w * size : cur + (L.size * size * (w * 2 - 1)) / 2;
          if (L.htp) v = L.abs ? v * level : cur + (v - cur) * level;
          if (v < ATTR_MIN[a]) v = ATTR_MIN[a];
          else if (v > ATTR_MAX[a]) v = ATTR_MAX[a];
          if (L.discrete) v = Math.round(env >= 0.5 ? v : cur);
          else v = cur + (v - cur) * env;
          out[idx] = v;
        }
      }
    }
  }
}
