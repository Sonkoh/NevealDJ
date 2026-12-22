/**
 * Draws the current scene on every single light, every engine tick: intensity patterns in space and time locked
 * to the predicted beat, darkness (which lights stay off), colour, and beam geometry computed in world space.
 * Includes the flash limiter for the whole room. No allocation per frame.
 */
import { A, L_STRIDE } from "../core/attributes.ts";
import type { Analyzer } from "./analyzer.ts";
import type { Director } from "./director.ts";
import { mulberry, PatternNet } from "./nets.ts";
import { aimDir, laserRoom, type Rig } from "./rig.ts";
import { panTiltDir } from "../viz/kinematics.ts";
import { isMirror } from "./scene.ts";
import type { AutoParams, DimPattern, RoleId } from "./types.ts";

const TAU = Math.PI * 2;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (a: number, b: number, x: number): number => { const k = clamp01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const fract = (x: number): number => x - Math.floor(x);
const hash = (n: number): number => { let x = (n | 0) ^ 0x9e3779b9; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

export interface Venue {
  /** the performer */
  stage: [number, number, number];
  /** middle of the audience, at head height */
  crowd: [number, number, number];
  /** the frame placed by the operator: beams only go to points inside it. x, z = centre, y = its floor, yaw in degrees */
  area?: { x: number; y: number; z: number; w: number; h: number; d: number; yaw: number };
}

export class Renderer {
  rig: Rig;
  venue: Venue;
  /** fraction of the lights that are on, and mean level (weighted by how much light each kind gives) */
  lit = 0;
  light = 0;
  /** mean level of the lights that fill the room (last seconds) */
  room = 0;
  /** whole-room flashes in the last second (for tests and the UI) */
  flashes = 0;
  /** current pan / tilt per fixture */
  readonly pan: Float32Array;
  readonly tilt: Float32Array;
  readonly level: Float32Array;

  /** the show alone, without the ambient light under it */
  private shown: Float32Array;
  private amb = 0;
  private ambGate = 1;
  private mirror = false;
  private rgb: Float32Array;
  private target: Float32Array;
  private snapL: Float32Array;
  private snapC: Float32Array;
  private rank: Float32Array;
  private fixLevel: Float32Array;
  private crowdMix: Float32Array;
  private weight: Float32Array;
  private netB: Float32Array;
  private netH: Float32Array;
  private pn = new PatternNet();
  private pal = new Float32Array(15);
  private palN = 1;
  private palRef: string[] | null = null;
  private sceneNo = -1;
  private fade = 1;
  private cut = 0.4;
  private fill = 0;
  private motion = 0;
  private netTime = 0;
  private morphIn = 0;
  private pt = new Float32Array(2);
  private flashAt: Float64Array = new Float64Array(16).fill(-1e9);
  private flashN = 0;
  private lo = 0;
  private hi = 0;
  private rising = false;
  private smokeUntil = -1;
  private smokeNext = 0;
  private lastHit = 0;
  private quiet = 0;
  /** spectrum, slowed down in calm music */
  private soft = new Float32Array(24);
  private col = [0, 0, 0];
  private dir = [0, 1, 0];

  constructor(rig: Rig, venue: Venue) {
    this.rig = rig;
    this.venue = venue;
    const n = rig.count, f = rig.fixtures.length;
    this.level = new Float32Array(n); this.shown = new Float32Array(n); this.target = new Float32Array(n); this.snapL = new Float32Array(n); this.rank = new Float32Array(f);
    this.netB = new Float32Array(n); this.netH = new Float32Array(n);
    this.rgb = new Float32Array(n * 3).fill(1); this.snapC = new Float32Array(n * 3).fill(1);
    this.pan = new Float32Array(f); this.tilt = new Float32Array(f); this.fixLevel = new Float32Array(f); this.crowdMix = new Float32Array(f).fill(0.5);
    this.weight = new Float32Array(n);
    let tot = 0;
    const W: Record<RoleId, number> = { heads: 1, wash: 1, pixels: 0.8, strobes: 4, blinders: 3, lasers: 0.4, screens: 2, smoke: 0 };
    for (let i = 0; i < n; i++) { const o = rig.fixtures[rig.owner[i]]; tot += this.weight[i] = W[o.role] / (o.e1 - o.e0); }
    for (let i = 0; i < n; i++) this.weight[i] /= tot || 1;
    for (const o of rig.fixtures) if (o.movable) this.tilt[rig.fixtures.indexOf(o)] = 20;
  }

  /** start from black */
  clear(): void {
    this.level.fill(0); this.shown.fill(0); this.amb = 0; this.room = 0; this.snapL.fill(0); this.fade = 1; this.sceneNo = -1;
  }

  private setPalette(c: string[]): void {
    this.palRef = c;
    this.palN = Math.max(1, Math.min(5, c.length));
    for (let i = 0; i < this.palN; i++) {
      const v = parseInt((c[i] ?? "#ffffff").slice(1), 16);
      // screen colours to light output
      this.pal[i * 3] = (((v >> 16) & 255) / 255) ** 1.6; this.pal[i * 3 + 1] = (((v >> 8) & 255) / 255) ** 1.6; this.pal[i * 3 + 2] = ((v & 255) / 255) ** 1.6;
    }
  }

  private newScene(d: Director, p: AutoParams): void {
    this.sceneNo = d.sceneNo;
    const s = d.scene!;
    this.snapL.set(this.shown);
    this.snapC.set(this.rgb);
    this.fade = d.section === "drop" ? (p.sync > 0.4 ? 0 : 0.5) : 0;
    if (p.repeat > 0.5 || this.morphIn === 0) this.pn.seed(s.seed);
    else this.pn.target(s.seed);
    this.morphIn = 8;
    this.ranks(s.seed, p);
  }

  private ranks(seed: number, p: AutoParams): void {
    // which lights go dark first: whole groups for a human show, single (symmetric) lights for an inhuman one
    const fx = this.rig.fixtures, r = mulberry(seed ^ 0x51ed);
    const roleKey: Record<string, number> = {};
    const v = fx.map((f) => {
      roleKey[f.role] ??= r();
      const pair = this.mirror ? Math.min(f.index, f.n - 1 - f.index) : f.index;
      const block = Math.floor(pair / Math.max(1, Math.round(lerp(4, 1, p.inhuman))));
      return roleKey[f.role] * (1.1 - p.inhuman * 0.8) + hash(seed + block * 7919 + f.role.length * 131) * (0.25 + p.inhuman);
    });
    const order = v.map((_, i) => i).filter((i) => fx[i].role !== "smoke").sort((a, b) => v[a] - v[b]);
    // lights with the same value share the rank so that pairs switch together
    order.forEach((i, k) => { this.rank[i] = k > 0 && Math.abs(v[order[k - 1]] - v[i]) < 1e-6 ? this.rank[order[k - 1]] : (k + 1) / order.length; });
  }

  private dim(pat: DimPattern, i: number, k: number, beat: number, rate: number, duty: number, a: Analyzer, seed: number, mirror: boolean): number {
    const { rig } = this;
    const step = beat * rate;
    const u = mirror ? Math.abs(rig.nx[i]) : rig.u[i];
    const n = rig.fixtures[k].n;
    const tail = (x: number): number => (x < 0 || x > duty ? 0 : (1 - x / duty) ** 1.4);
    switch (pat) {
      case "solid": return 0.9;
      case "breathe": return 0.25 + 0.75 * (0.5 - 0.5 * Math.cos(TAU * (step + rig.fixtures[k].u * 0.35)));
      case "pulse": return Math.max(tail(fract(step)), a.hits[0] * 0.85 * (1 - this.quiet));
      case "chase": return tail(fract(step / Math.min(4, Math.max(2, n / 2)) - u));
      case "center": return tail(fract(step / 2 - Math.abs(rig.nx[i]) * 0.9));
      case "alternate": return ((rig.fixtures[k].index + Math.floor(step)) & 1) === 0 ? 0.35 + 0.65 * tail(fract(step)) : 0;
      case "sparkle":
        // calm: stars that come and go, each at its own pace
        if (this.quiet > 0.5) return Math.max(0, Math.sin(TAU * (beat * (0.02 + 0.03 * hash(seed + i * 61)) + hash(seed + i * 389)))) ** 3;
        return hash(seed + i * 389 + Math.floor(step * 2) * 7121) > 0.72 ? 1 - 0.7 * fract(step * 2) : 0;
      case "spectrum": { const b = this.soft[Math.min(23, Math.floor(u * 23.99))]; return b * b * 1.5; }
      case "plane": {
        const t1 = hash(seed) * TAU + beat * 0.03, t2 = hash(seed + 1) * 1.2 - 0.6;
        const d = rig.nx[i] * Math.cos(t1) * Math.cos(t2) + rig.ny[i] * Math.sin(t2) + rig.nz[i] * Math.sin(t1) * Math.cos(t2);
        return tail(fract(step / 2 - d * 0.55));
      }
      case "sphere": {
        const o = beat * 0.11 + hash(seed) * TAU;
        const d = Math.hypot(rig.nx[i] - Math.cos(o) * 0.7, rig.ny[i] - Math.sin(o * 1.3) * 0.7, rig.nz[i] - Math.sin(o) * 0.7);
        return tail(fract(step / 2 - d * 0.6));
      }
      default: return smooth(-0.15, 0.55, this.netB[i]);
    }
  }

  private roleGain(role: RoleId, d: Director, p: AutoParams, lead: number): number {
    const sec = d.section, e = d.energy;
    const calm = sec === "calm" || sec === "break" || sec === "silence";
    const main = lead < 0.34 ? "heads" : lead < 0.67 ? "wash" : "pixels";
    switch (role) {
      case "heads": return main === role ? 1 : calm ? 0.65 : 0.9;
      case "wash": return (main === role ? 1 : 0.7) * (1.15 - 0.4 * p.focus);
      case "pixels": return main === role ? 1 : calm ? 0.5 : 0.8;
      case "screens": return 0.35 + 0.65 * e;
      default: return 0;
    }
  }

  private paletteAt(q: number, varK: number): void {
    const n = this.palN, x = fract(q) * n, i = Math.floor(x) % n, j = (i + 1) % n;
    // hold each colour, short blend between neighbours: clean colours instead of mud
    const k = smooth(0.6, 1, x - Math.floor(x));
    for (let c = 0; c < 3; c++) {
      const v = lerp(this.pal[i * 3 + c], this.pal[j * 3 + c], k);
      this.col[c] = lerp(this.pal[c], v, varK);
    }
  }

  /**
   * One frame. `beat` is the predicted beat position of the sound that is leaving the speakers now, `barOffset`
   * the first beat of the bar, `mix` the fade of the whole layer.
   */
  render(out: Float32Array, now: number, dt: number, beat: number, barOffset: number, d: Director, a: Analyzer, mix: number): void {
    const { rig, level, target, rgb } = this;
    const p = d.params, s = d.scene;
    if (!s) return;
    const mir = isMirror(s.seed, p.symmetry), turned = mir !== this.mirror;
    this.mirror = mir;
    if (this.sceneNo !== d.sceneNo) this.newScene(d, p);
    else if (turned) this.ranks(s.seed, p);
    if (this.palRef !== d.colors) this.setPalette(d.colors);
    const n = rig.count, fx = rig.fixtures;
    const h = p.inhuman, E = d.energy, sec = d.section;
    // in calm music everything is slow and soft, even in the most precise and inhuman show
    const quiet = d.blackout ? 0 : d.quiet * (1 - clamp01(d.hit * 2)), sync = lerp(p.sync, Math.min(p.sync, 0.22), quiet);
    this.quiet = quiet;
    for (let i = 0; i < 24; i++) this.soft[i] += (a.bands[i] - this.soft[i]) * lerp(1, Math.min(1, dt / 0.8), Math.sqrt(quiet));
    const rel = beat - barOffset;
    const calm = sec === "calm" || sec === "break" || sec === "silence";
    const bps = a.bpm / 60;

    // ---- time bases
    const fadeS = lerp(6, calm ? 1.2 : 0.12, Math.sqrt(p.sync));
    this.fade = Math.min(1, this.fade + dt / fadeS);
    if (sec === "drop" && d.hit > 0.7 && sync > 0.4) this.fade = 1;
    let rate = s.rate;
    if (sec === "build") rate *= d.ear[0] > 0.82 ? 4 : d.ear[0] > 0.62 ? 2 : 1;
    // relaxed shows move with the bars, not with the hits
    if (p.sync < 0.5) rate *= p.sync < 0.25 ? 0.25 : 0.5;
    rate = Math.min(rate, quiet > 0.4 ? 0.25 : lerp(2, 8, h)); // in one step: patterns count from the start of the song
    const spd = (0.25 + 1.5 * p.speed) * lerp(1, 0.35, quiet);
    this.motion += (dt * bps * spd * (0.6 + 0.8 * E)) / Math.max(s.cycle, 32 * quiet);

    // ---- neural pattern: evaluated on every light with its position and the state of the music
    const neural = s.dim === "neural" || s.dim2 === "neural", nHue = s.color === "neural";
    this.netTime += dt * bps * (0.05 + 0.1 * E) * (0.5 + p.speed) * lerp(1, 0.4, quiet);
    if (this.morphIn > 0) { this.morphIn = Math.max(0.001, this.morphIn - dt); this.pn.morph(Math.min(1, dt * 0.5)); }
    if (p.repeat < 0.5 && h > 0.3 && Math.floor(beat / 32) !== Math.floor((beat - dt * bps) / 32)) this.pn.target((s.seed + Math.floor(beat)) | 0);
    if (neural || nHue) {
      const x = this.pn.in;
      x[3] = Math.sin(this.netTime * TAU * 0.31); x[4] = Math.cos(this.netTime * TAU * 0.23);
      const live = 1 - quiet;
      x[5] = (a.groups[0] * 1.2 - 0.6 + a.hits[0] * 0.5) * live; x[6] = (a.groups[2] * 1.2 - 0.6) * live; x[7] = (a.groups[4] * 1.2 - 0.6) * live;
      x[8] = Math.sin(TAU * rel * 0.25 * Math.min(1, p.sync * 1.5)) * live;
      for (let i = 0; i < n; i++) {
        x[0] = mir ? Math.abs(rig.nx[i]) * 1.6 - 0.8 : rig.nx[i] * 1.2; x[1] = rig.ny[i]; x[2] = rig.nz[i];
        this.pn.run();
        this.netB[i] = this.pn.out[0]; this.netH[i] = this.pn.out[1];
      }
    }

    // ---- darkness: a control loop moves the cut until the measured darkness matches the request
    const calmDark = sec === "drop" ? -0.12 : sec === "break" || sec === "calm" ? 0.12 : 0;
    const want = clamp01(p.darkness + calmDark * p.contrast);
    const err = want - (1 - this.lit);
    // too dark: first open more lights, then widen the pulses and leave a base light; too bright: the other way round
    if (!d.blackout) {
      if (err > 0 && this.fill > 0) this.fill = Math.max(0, this.fill - err * dt * 0.5);
      else if (err < 0 && this.cut <= 0) this.fill = Math.min(1, this.fill - err * dt * 0.3);
      else this.cut = Math.max(0, Math.min(0.94, this.cut + err * dt * 0.35));
    }
    const duty = lerp(s.duty, 1, this.fill * 0.7);
    const sharp = 1 + p.contrast * 1.6 * (calm ? 0.4 : 1);
    const pulseK = p.contrast * sync * clamp01(d.ear[5] * 1.2) * (1 - quiet) * 0.75;
    const punch = 1 - pulseK + pulseK * Math.max(a.hits[0], (1 - fract(beat)) ** 2 * (a.confidence > 0.3 ? 0.8 : 0));
    const master = p.brightness * (0.45 + 0.55 * E) * (d.blackout ? 0 : 1);
    // strobes: flashes on the grid, never faster than the limit
    let sub = 4;
    while (sub > 0.25 && sub * bps > p.flashLimit) sub /= 2;
    const strobeOn = p.strobe > 0.02 && sync > 0.25 && ((sec === "drop" && fract(rel / 32) > 1 - 0.3 * p.strobe) || (sec === "drop" && d.hit > 1 - 0.75 * p.strobe) || (sec === "build" && d.ear[0] > 1 - 0.3 * p.strobe));
    const flash = strobeOn && fract(beat * sub) * (60 / a.bpm / sub) < 0.055 ? 1 : 0;
    const blind = p.blinder * (0.35 + 0.65 * p.focus) * 1.5 * Math.max(d.hit > 0.12 ? d.hit : 0, sec === "drop" && rel >= 0 && fract(rel / 32) < 0.02 ? 0.8 : 0) * clamp01(sync * 2);
    const single = p.colorVar < 0.15;
    const palIsWhite = Math.min(this.pal[0], this.pal[1], this.pal[2]) > 0.55;

    // ---- ambient light: a steady base under the show, on the lights that fill the room. A slow loop moves it until
    // their mean level is the requested one. Bright rooms keep it even in the blackout before a drop.
    const keep = d.blackout ? smooth(0.5, 0.9, p.ambient) : 1;
    this.ambGate += (keep - this.ambGate) * Math.min(1, dt / 0.06);
    const roomWant = p.ambient * p.brightness;
    if (!d.blackout) this.amb = roomWant < 0.005 ? Math.max(0, this.amb - dt * 0.3) : Math.max(0, Math.min(p.brightness, this.amb + (roomWant - this.room) * dt * 0.35));
    const floorA = this.amb * this.ambGate, floorB = floorA * 0.6 * smooth(0.6, 1, p.ambient);
    const floorOf = (f: Rig["fixtures"][number]): number => {
      if (!p.roles[f.role] || f.role === "strobes" || f.role === "blinders" || f.role === "lasers" || f.role === "screens" || f.role === "smoke") return 0;
      if (single && !f.hasColor && !palIsWhite) return 0;
      return f.filler ? floorA : floorB;
    };

    let mean = 0;
    for (let i = 0; i < n; i++) {
      const k = rig.owner[i], f = fx[k];
      let v = 0;
      if (p.roles[f.role]) {
        if (f.role === "strobes") v = flash * p.brightness * (d.blackout ? 0 : 1);
        else if (f.role === "blinders") v = clamp01(blind) * p.brightness * (d.blackout ? 0 : 1);
        else if (f.role === "lasers") v = this.laser(fx[mir ? f.twin : k], d, p, s.seed, rel) * p.brightness * (d.blackout ? 0 : 1);
        else if (f.role === "screens") v = this.roleGain(f.role, d, p, s.lead) * (d.blackout ? 0 : 1) * p.brightness;
        else {
          const pat = (f.role === "heads") === s.lead < 0.5 ? s.dim : s.dim2;
          const j = mir ? rig.twin[i] : i, kj = rig.owner[j];
          v = this.dim(pat, j, kj, rel, rate, duty, a, s.seed, mir);
          v = Math.max((v < 0 ? 0 : v > 1 ? 1 : v) ** sharp, this.fill * 0.4);
          v *= smooth(this.cut - 0.04, this.cut + 0.04, this.rank[kj]) * this.roleGain(f.role, d, p, s.lead) * punch * master;
          if (d.hit > 0.35 && sync > 0.4 && !d.blackout) v = Math.max(v, (d.hit - 0.35) * 1.4 * p.brightness * p.contrast);
        }
        // a one-colour show has no place for lamps that can only be white
        if (single && !f.hasColor && !palIsWhite && f.role !== "screens") v = 0;
      }
      if (this.fade < 1) v = lerp(this.snapL[i], v, smooth(0, 1, this.fade));
      target[i] = v > 1 ? 1 : v;
      mean += Math.max(target[i], floorOf(f)) * this.weight[i];
    }

    // ---- whole-room flash limiter (photosensitive safety)
    while (this.flashN > 0 && now - this.flashAt[0] > 1) { this.flashAt.copyWithin(0, 1); this.flashN--; }
    const STEP = 0.1;
    let g = 1;
    if (mean < this.lo) this.lo = mean;
    if (!this.rising && mean > this.lo + STEP) {
      if (this.flashN >= Math.floor(p.flashLimit)) g = (this.lo + STEP * 0.95) / mean;
      else {
        this.flashAt[this.flashN++] = now;
        this.rising = true;
        this.hi = mean;
      }
    } else if (this.rising) {
      if (mean > this.hi) this.hi = mean;
      if (mean < this.hi - STEP) { this.rising = false; this.lo = mean; }
    }
    this.flashes = this.flashN;

    // ---- attack / release: from razor sharp to candle-like
    const up = 1 - Math.exp(-dt / lerp(1.4, 0.002, sync ** 0.5)), down = 1 - Math.exp(-dt / lerp(1.8, 0.03, sync ** 0.6));
    const colK = 1 - Math.exp(-dt / lerp(2.5, 0.02, sync));
    const travel = (this.motion * s.cycle) / 32;
    const base = d.colorStep / Math.max(1, this.palN);
    const white = p.colorVar > 0.35 ? clamp01(d.hit * 1.2 - 0.3) * p.colorVar : 0;
    const varK = clamp01(p.colorVar * 2);
    let lit = 0, litN = 0, light = 0, fill = 0, fillN = 0;
    this.fixLevel.fill(0);
    for (let i = 0; i < n; i++) {
      const k = rig.owner[i], f = fx[k];
      const t = target[i] * g;
      const sh = this.shown[i] + (t - this.shown[i]) * (t > this.shown[i] ? up : down);
      this.shown[i] = sh < 0.002 ? 0 : sh;
      const v = level[i] = Math.max(this.shown[i], floorOf(f));
      if (f.filler && p.roles[f.role]) { fill += v / (f.e1 - f.e0); fillN += 1 / (f.e1 - f.e0); }
      light += v * this.weight[i];
      if (f.role !== "strobes" && f.role !== "blinders" && f.role !== "screens" && f.role !== "lasers") { litN += 1 / (f.e1 - f.e0); if (sh > 0.06) lit += 1 / (f.e1 - f.e0); }
      if (v > this.fixLevel[k]) this.fixLevel[k] = v;
      const j = mir ? rig.twin[i] : i;
      let q = base;
      const pn = this.palN;
      switch (s.color) {
        case "roles": q += (f.role === "heads" ? 0 : f.role === "pixels" ? 2 : 1) / pn; break;
        case "alternate": q += (fx[rig.owner[j]].index & 1) / pn; break;
        case "gradient": q += (mir ? Math.abs(rig.nx[i]) : rig.u[i]) * 0.99; break;
        case "travel": q += rig.u[j] * 0.7 - travel; break;
        case "neural": q += this.netH[j] * 0.8 + travel * 0.3; break;
        default: break;
      }
      this.paletteAt(q, varK);
      for (let c = 0; c < 3; c++) {
        const o = i * 3 + c;
        rgb[o] += (lerp(this.col[c], 1, white) - rgb[o]) * (level[i] === 0 ? 1 : colK);
      }
    }
    this.light = light;
    if (fillN > 0) this.room += (fill / fillN - this.room) * Math.min(1, dt / 2);
    if (litN > 0) this.lit += (lit / litN - this.lit) * Math.min(1, dt * 2.5);

    // ---- write
    for (let i = 0; i < n; i++) {
      const o = rig.elem[i] * L_STRIDE, k = rig.owner[i], f = fx[k];
      if (!p.roles[f.role] && mix < 1) continue;
      out[o + A.Dimmer] = Math.max(0, level[i] * mix);
      if (f.role !== "screens") {
        out[o + A.ColorR] = rgb[i * 3]; out[o + A.ColorG] = rgb[i * 3 + 1]; out[o + A.ColorB] = rgb[i * 3 + 2];
      }
    }
    this.aim(out, dt, d, p, mix);
    this.lasers(out, d, p, rel);
    this.smoke(out, now, d, p, mix);
  }

  /** level of a laser: the special effect of the show, so it is saved for the moments that deserve it */
  private laser(f: Rig["fixtures"][number], d: Director, p: AutoParams, seed: number, rel: number): number {
    const sec = d.section, E = d.energy, phrase = Math.floor(rel / 32), q = fract(rel / 32);
    const tail = (x: number): number => (1 - fract(x)) ** 1.5;
    if (sec === "drop") {
      // a new way of playing every 8 bars
      const way = p.sync < 0.3 ? 0 : Math.floor(hash(seed + phrase * 31) * 4);
      const on = way === 1 ? 0.25 + 0.75 * tail(rel) : way === 2 ? (((f.index + Math.floor(rel)) & 1) === 0 ? 1 : 0) : way === 3 ? 0.2 + 0.8 * tail(rel * 2) : 1;
      return on * (0.55 + 0.45 * E);
    }
    // from a hint to full power as the tension rises
    if (sec === "build") return smooth(0.3, 0.95, d.ear[0]) * 0.8 * (p.sync < 0.3 ? 1 : 0.35 + 0.65 * tail(rel * (d.ear[0] > 0.7 ? 2 : 1)));
    // slow sheet over the audience in some breaks
    if (sec === "break") return hash(seed ^ 0x1a5e) < 0.35 + 0.45 * p.intensity ? 0.45 * smooth(0, 0.15, q) : 0;
    // in the groove, only the last two bars of some phrases
    if (sec === "groove") return q > 0.75 && hash(seed + phrase * 77) < p.intensity ? tail(rel) * (0.4 + 0.5 * E) : 0;
    return 0;
  }

  /** figure, size and rotation of the lasers, and the check that keeps them over the audience */
  private lasers(out: Float32Array, d: Director, p: AutoParams, rel: number): void {
    const { rig, dir } = this, fx = rig.fixtures, seed = d.scene!.seed, sec = d.section;
    const phrase = Math.floor(rel / 32), T = d.ear[0];
    for (let k = 0; k < fx.length; k++) {
      const me = fx[k];
      if (me.role !== "lasers" || !p.roles.lasers) continue;
      const f = this.mirror ? fx[me.twin] : me, o = me.base * L_STRIDE, m = me.inv;
      if (me.movable && !me.scanner) panTiltDir(me.invertPan ? -this.pan[k] : this.pan[k], me.invertTilt ? -this.tilt[k] : this.tilt[k], dir);
      else { dir[0] = 0; dir[1] = 1; dir[2] = 0; }
      const a = dir[0], b = dir[1], c = dir[2];
      const half = laserRoom(me.x, me.y, me.z, m[0] * a + m[4] * b + m[8] * c, m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c, this.venue);
      if (half < 5) {
        for (let e = me.base; e < me.base + me.count; e++) out[e * L_STRIDE + A.Dimmer] = 0;
        continue;
      }
      if (me.figures.length) out[o + A.Macro] = me.figures[Math.floor(hash(seed * 5 + (sec === "drop" || sec === "groove" ? phrase : 0) * 613) * me.figures.length * 0.9999)];
      // sizes are taken as the widest common projector (50 degrees to each side)
      const max = clamp01((half - 5) / 50), ph = this.motion * TAU;
      const open = sec === "build" ? 0.1 + 0.9 * T : sec === "drop" ? 0.6 + 0.4 * Math.cos(ph) : 0.8 + 0.2 * Math.sin(ph * 0.5);
      out[o + A.FxSize] = max * open;
      const spin = (0.03 + 0.5 * p.speed * p.speed) * (sec === "drop" ? 1 : sec === "build" ? 0.3 + T : 0.25);
      out[o + A.FxRot] = spin * (hash(seed + 5) < 0.5 ? -1 : 1) * (this.mirror && me !== f ? -1 : 1);
      out[o + A.MacroSpeed] = clamp01(p.speed * (sec === "drop" ? 1 : 0.5));
    }
  }

  private aim(out: Float32Array, dt: number, d: Director, p: AutoParams, mix: number): void {
    const { rig, venue, pan, tilt, pt } = this;
    const s = d.scene!, fx = rig.fixtures, st = venue.stage, cr = venue.crowd;
    const ar = venue.area, yaw = ((ar?.yaw ?? 0) * Math.PI) / 180, cYaw = Math.cos(yaw), sYaw = Math.sin(yaw);
    const wide = Math.max(3, rig.size[0]) * (0.35 + 0.9 * s.spread);
    // figures shrink to the frame instead of piling up on its edges
    const ph = this.motion * TAU, W = ar ? Math.min(wide, ar.w * 0.42) : wide;
    const maxV = lerp(18, 480, p.speed * p.speed * 0.6 + p.speed * 0.4) * (0.5 + 0.7 * d.energy) * lerp(1, 0.16, this.quiet);
    const mir = this.mirror, axis = rig.center[0];
    // the brighter the room should be, the more the wide lights open and spread over it instead of following the figure
    const flood = smooth(0.15, 0.85, p.ambient) * 0.85;
    const room = venue.crowd[2] - venue.stage[2];
    for (let k = 0; k < fx.length; k++) {
      const me = fx[k];
      const f = mir ? fx[me.twin] : me; // a mirrored light draws its partner's figure
      const e0 = rig.elem[me.e0], o = me.base * L_STRIDE;
      // element 0 is the master of pixel fixtures
      if (e0 !== me.base) {
        out[o + A.Dimmer] = (p.roles[me.role] ? 1 : 0) * mix;
        out[o + A.ColorR] = this.rgb[me.e0 * 3]; out[o + A.ColorG] = this.rgb[me.e0 * 3 + 1]; out[o + A.ColorB] = this.rgb[me.e0 * 3 + 2];
      }
      if (!me.movable || !p.roles[me.role]) continue;
      const ux = f.n > 1 ? f.u * 2 - 1 : 0, par = f.index & 1 ? -1 : 1, side = ux < 0 ? -1 : 1;
      // who looks at the stage and who at the audience (symmetric pairs)
      const pair = mir ? Math.min(f.index, f.n - 1 - f.index) : f.index;
      const hh = hash(s.seed * 3 + pair * 977);
      const wantCrowd = smooth(-0.12, 0.12, p.focus * 1.24 - 0.12 - hh + (d.section === "drop" ? 0.12 * p.focus : 0));
      this.crowdMix[k] += (wantCrowd - this.crowdMix[k]) * Math.min(1, dt * (0.4 + 3 * p.speed * (1 - this.quiet)));
      const m = this.crowdMix[k];
      // aim centre: performer / a bit over the heads of the audience
      const cx = lerp(st[0], cr[0], m), cy = lerp(st[1], cr[1] + 2.2, m), cz = lerp(st[2], cr[2], m);
      const w = W * lerp(0.45, 1, m), a = ph + f.u * TAU * s.spread;
      let x = cx, y = cy, z = cz;
      switch (s.form) {
        case "fan": x += ux * w * 1.3; y += m * 1.5; z += Math.sin(ph) * 2 * m; break;
        case "cross": x -= ux * w * 1.4; z += Math.sin(ph + ux) * 2 * m; break;
        case "sky": x = f.x + ux * w * 0.8 + Math.sin(ph) * w * 0.3; y = lerp(f.y - 3, f.y + 8, m); z = f.z + lerp(1, 4, m); break;
        case "sweep": x += Math.sin(ph) * w * 1.4 + ux * w * 0.35; break;
        case "circle": x += Math.cos(a) * w * 0.8; z += Math.sin(a) * w * 0.6 * lerp(0.3, 1, m); break;
        case "wave": x += ux * w; y += (Math.sin(a) * 0.5 + 0.5) * 5 * lerp(0.25, 1, m); break;
        case "focus": {
          // every beam crosses in one travelling point in the air
          x = cx + Math.sin(ph) * w * 0.7; y = cy + 1.5 * m + Math.sin(ph * 2) * 1.2 * m; z = lerp(st[2], st[2] + room * 0.55, m) + Math.cos(ph) * 2 * m;
          break;
        }
        case "vortex": {
          // straight beams between two twisted rings: a rotating hyperboloid
          const t = f.u * TAU + ph, tw = 2.1 + Math.sin(ph * 0.5) * 0.8;
          x = lerp(st[0], cr[0], m * 0.6) + Math.cos(t + tw) * w; y = cy + 1.2 * m + (Math.sin(t + tw) * 0.5 + 0.5) * w * 0.6 * lerp(0.2, 1, m); z = lerp(st[2], st[2] + room * 0.7, m);
          break;
        }
        case "lattice": {
          // two families of parallel beams that cut each other
          const sw = 0.55 + 0.3 * Math.sin(ph);
          x = f.x + par * w * sw * 1.2; y = lerp(st[1], cr[1] + 2.5, m); z = f.z + lerp(1.5, room * 0.6, m) + par * Math.cos(ph);
          break;
        }
        case "orbit": {
          // points of a rotating sphere (golden angle)
          const g = f.index * 2.39996 + ph, yy = f.n > 1 ? 1 - 2 * f.u : 0, rr = Math.sqrt(Math.max(0, 1 - yy * yy * 0.8));
          x = cx + Math.cos(g) * rr * w; y = cy + 1.5 * m + (yy * 0.5 + 0.5) * w * 0.5 * m; z = lerp(cz, st[2] + room * 0.6, 0.5 * m) + Math.sin(g) * rr * w * 0.7 * lerp(0.3, 1, m);
          break;
        }
        default: {
          const q = this.pn.in;
          q[0] = mir ? Math.abs(ux) : ux; q[1] = f.row * 0.5; q[2] = Math.sin(ph); q[3] = Math.cos(ph); q[4] = Math.sin(ph * 0.5); q[5] = 0; q[6] = 0; q[7] = 0; q[8] = 0;
          this.pn.run();
          x = cx + this.pn.out[2] * w * 1.5 * (mir ? side : 1); y = cy + (this.pn.out[3] * 0.5 + 0.5) * 5 * m; z = cz + this.pn.out[1] * 4 * m;
        }
      }
      if (flood > 0 && me.filler) {
        // an even grid over the floor, from the stage to the back of the audience
        const gz = fract(0.2 + (mir ? Math.min(f.index, f.n - 1 - f.index) : f.index) * 0.618);
        if (ar) {
          const lx = ux * ar.w * 0.42, lz = (gz - 0.5) * ar.d * 0.85;
          x = lerp(x, ar.x + cYaw * lx + sYaw * lz, flood); y = lerp(y, ar.y + 0.1, flood); z = lerp(z, ar.z - sYaw * lx + cYaw * lz, flood);
        } else {
        x = lerp(x, axis + ux * Math.max(3, rig.size[0]) * 1.1, flood);
        y = lerp(y, 0.5, flood);
        z = lerp(z, lerp(st[2], cr[2] + room * 0.3, gz), flood);
        }
      }
      if (mir) {
        if (me !== f) x = 2 * axis - x;
        else if (Math.abs(me.x - axis) < 0.05) x = axis;
      }
      if (ar) {
        const dx = x - ar.x, dz = z - ar.z, hw = Math.max(0.1, ar.w / 2 - 0.3), hd = Math.max(0.1, ar.d / 2 - 0.3);
        const lx = Math.max(-hw, Math.min(hw, cYaw * dx - sYaw * dz)), lz = Math.max(-hd, Math.min(hd, sYaw * dx + cYaw * dz));
        x = ar.x + cYaw * lx + sYaw * lz; z = ar.z - sYaw * lx + cYaw * lz;
        y = Math.max(ar.y + 0.1, p.outdoor ? y : Math.min(y, ar.y + ar.h - 0.2));
      } else if (y < 0.3) y = 0.3;
      // under a roof a light that hangs has nothing to look for above itself (inv[5] = how upright its base stands)
      if (!p.outdoor && (me.inv[5] < 0 || me.y > 2.5)) y = Math.min(y, me.y - 0.3 - 0.1 * Math.hypot(x - me.x, z - me.z));
      // moving lasers fly over the audience
      if (me.role === "lasers") y = Math.max(y, me.y + 0.36 * Math.hypot(x - me.x, z - me.z), (ar?.y ?? 0) + 5);
      if (aimDir(me, x - me.x, y - me.y, z - me.z, pan[k], tilt[k], pt)) {
        // in the dark the heads travel fast to be in place when the light comes back
        const lim = maxV * dt * (this.fixLevel[k] < 0.03 ? lerp(2.5, 8, this.quiet) : 1);
        const dp = pt[0] - pan[k], dtl = pt[1] - tilt[k];
        const far = Math.max(Math.abs(dp), Math.abs(dtl));
        const kk = far > lim ? lim / far : 1;
        pan[k] += dp * kk; tilt[k] += dtl * kk;
      }
      out[o + A.Pan] = pan[k]; out[o + A.Tilt] = tilt[k];
      if (me.zoomMax - me.zoomMin > 1) out[o + A.Zoom] = lerp(me.zoomMin, me.zoomMax, lerp(clamp01(s.zoom * (0.7 + 0.3 * Math.sin(ph + ux))), 1, me.filler ? flood : 0));
      if (me.gobos > 0 && s.gobo > 0 && !(me.filler && flood > 0.3)) out[o + A.Gobo] = 1 + ((s.gobo - 1) % me.gobos);
    }
  }

  private smoke(out: Float32Array, now: number, d: Director, p: AutoParams, mix: number): void {
    if (p.haze > 0.3 && d.hit > 0.5 && this.lastHit <= 0.5 && now > this.smokeNext) {
      this.smokeUntil = now + 0.8 + 1.8 * p.haze;
      this.smokeNext = now + 90 - 60 * p.haze;
    }
    this.lastHit = d.hit;
    for (const f of this.rig.fixtures) {
      if (f.role !== "smoke" || !p.roles.smoke) continue;
      const o = f.base * L_STRIDE;
      out[o + A.Dimmer] = mix;
      out[o + A.Fog] = f.hazer ? p.haze * 0.7 * mix : now < this.smokeUntil ? mix : 0;
      out[o + A.Fan] = f.hazer ? 0.3 + 0.4 * p.haze : 0.8;
    }
  }
}
