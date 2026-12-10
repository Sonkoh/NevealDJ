/**
 * Fixture codec: logical attributes <-> DMX <-> visual state.
 *
 * `compileCodec(lf, fixture)` builds, once per patched fixture, a flat "channel plan":
 *  - every mode channel becomes a `CChan` with its capabilities compiled into `CCap` structs
 *    (numeric type code + a primary value range a0..a1, e.g. degrees / Hz / rev/s / 0..1),
 *  - an 8-bit channel gets a 256-entry capability lookup table, a 16/24-bit channel a sorted
 *    start array for binary search,
 *  - each channel gets an ordered list of encode "functions" (closed, strobe, macro, wheel, intensity...)
 *    evaluated in priority order: the first function that applies picks the capability and value.
 *
 * ENCODE (per tick): for each element compute the colour solution once (emitters / CMY / wheel slot /
 * preset), then every channel led by that element writes its coarse+fine bytes.
 * DECODE (per tick): every channel value -> capability -> contribution to the visual state of the
 * element(s) it drives. Pixel elements inherit the master (element 0) state and override what their
 * own channels define; pixel intensity = master intensity x pixel dimmer.
 *
 * Both paths are allocation free.
 */
import { A, L_STRIDE, V, V_STRIDE } from "../attributes.ts";
import { EmitterSolver, PaletteMatcher, colorFromName, emitterColor, hexToLinear, kelvinToRgb, solveCmy } from "../color.ts";
import type { LayoutFixture } from "../layout.ts";
import type { Capability, FixtureProfile, ModeChannel, ProfileMode, Wheel } from "../profile/types.ts";
import type { Fixture } from "../../show/types.ts";

// ================================================================================================
// Capability type codes
// ================================================================================================

const CT = {
  None: 0,
  Shutter: 1,
  StrobeSpeed: 2,
  Intensity: 3,
  ColorIntensity: 4,
  ColorPreset: 5,
  ColorTemp: 6,
  Pan: 7,
  Tilt: 8,
  PanCont: 9,
  TiltCont: 10,
  PTSpeed: 11,
  WheelSlot: 12,
  WheelShake: 13,
  WheelSlotRot: 14,
  WheelRot: 15,
  Effect: 16,
  EffectSpeed: 17,
  EffectParam: 18,
  Zoom: 19,
  Focus: 20,
  Iris: 21,
  Frost: 22,
  Prism: 23,
  PrismRot: 24,
  Fog: 25,
  Rotation: 26,
  Speed: 27,
  MediaClip: 28,
  MediaSpeed: 29,
  MediaFx: 30,
  Maintenance: 31,
  Generic: 32,
} as const;

const CT_BY_NAME: Record<string, number> = {
  NoFunction: CT.None,
  ShutterStrobe: CT.Shutter,
  StrobeSpeed: CT.StrobeSpeed,
  Intensity: CT.Intensity,
  ColorIntensity: CT.ColorIntensity,
  ColorPreset: CT.ColorPreset,
  ColorTemperature: CT.ColorTemp,
  Pan: CT.Pan,
  Tilt: CT.Tilt,
  PanContinuous: CT.PanCont,
  TiltContinuous: CT.TiltCont,
  PanTiltSpeed: CT.PTSpeed,
  WheelSlot: CT.WheelSlot,
  WheelShake: CT.WheelShake,
  WheelSlotRotation: CT.WheelSlotRot,
  WheelRotation: CT.WheelRot,
  Effect: CT.Effect,
  EffectSpeed: CT.EffectSpeed,
  EffectParameter: CT.EffectParam,
  Zoom: CT.Zoom,
  BeamAngle: CT.Zoom,
  Focus: CT.Focus,
  Iris: CT.Iris,
  Frost: CT.Frost,
  Prism: CT.Prism,
  PrismRotation: CT.PrismRot,
  Fog: CT.Fog,
  FogOutput: CT.Fog,
  Rotation: CT.Rotation,
  Speed: CT.Speed,
  NevealMediaClip: CT.MediaClip,
  NevealMediaSpeed: CT.MediaSpeed,
  NevealMediaFx: CT.MediaFx,
  Maintenance: CT.Maintenance,
};

/** shutter effect codes, mapped to V.StrobeMode in decode */
const SH = { Open: 0, Closed: 1, Strobe: 2, Pulse: 3, RampUp: 4, RampDown: 5, RampUpDown: 6, Lightning: 7, Spikes: 8, Burst: 9 } as const;
const SH_BY_NAME: Record<string, number> = SH;

// ================================================================================================
// Encode functions (priority order = numeric order)
// ================================================================================================

const F = {
  Closed: 0,
  Strobe: 1,
  StrobeSpeed: 2,
  Macro: 3,
  ColorSpin: 4,
  Shake: 5,
  Wheel: 6,
  Intensity: 7,
  Open: 8,
  Emitter: 9,
  CTC: 10,
  SlotRot: 11,
  Prism: 12,
  PrismRot: 13,
  Pan: 14,
  Tilt: 15,
  PTSpeed: 16,
  Zoom: 17,
  Focus: 18,
  Iris: 19,
  Frost: 20,
  Fog: 21,
  Fan: 22,
  EffectSpeed: 23,
  FxRot: 24,
  FxSize: 25,
  MediaClip: 26,
  MediaSpeed: 27,
  MediaFx: 28,
  Preset: 29,
  COUNT: 30,
} as const;

/** colour modes of an element */
const CM = { None: 0, Emit: 1, Cmy: 2, Wheel: 3, Preset: 4 } as const;

/** wheel roles */
const WR = { Other: 0, Color: 1, Gobo: 2, Prism: 3, Frost: 4 } as const;

/** wheel slot kinds */
const SK = { Open: 0, Closed: 1, Color: 2, Gobo: 3, Prism: 4, Iris: 5, Frost: 6, Anim: 7 } as const;

// ================================================================================================
// Compiled structures
// ================================================================================================

interface CWheel {
  name: string;
  role: number;
  /** slot kinds, index = slotNumber - 1 */
  kind: Uint8Array;
  /** per slot: 1-based ordinal among slots of the same kind (Color / Gobo / Prism), 0 otherwise */
  ordinal: Int16Array;
  /** linear colour per slot (3 floats), open = white, closed = black */
  colors: Float32Array;
  goboHash: Uint8Array;
  facets: Uint8Array;
  /** slot numbers (1-based) of Color / Gobo / Prism slots in order */
  colorSlots: number[];
  goboSlots: number[];
  prismSlots: number[];
  frostSlot: number;
  openSlot: number;
  /** palette for nearest colour: open slot + colour slots */
  matcher: PaletteMatcher;
  matcherSlots: Int16Array;
}

interface CCap {
  t: number;
  s: number;
  e: number;
  /** primary value range (meaning depends on t) */
  a0: number;
  a1: number;
  hasA: boolean;
  /** secondary value range (angle for rotations, fastness for shakes / effects) */
  b0: number;
  b1: number;
  hasB: boolean;
  /** Zoom given in percent of the fixture's beam range (instead of degrees) */
  pct: boolean;
  shutter: number;
  random: boolean;
  wheel: CWheel | null;
  /** ColorIntensity: emitter name; Fog: fog type */
  name: string;
  /** colour for ColorPreset / ColorIntensity (linear) */
  col: Float32Array | null;
  /** Prism ordinal (per channel), Effect global macro index (per element) */
  ordinal: number;
  facets: number;
  /** maintenance-like capability (never chosen as safe value) */
  maint: boolean;
}

interface CChan {
  offset: number;
  fineCount: number;
  /** absolute offsets (within the footprint) of the fine bytes, most significant first */
  fineOffsets: Int32Array;
  maxValue: number;
  element: number;
  /** elements this channel drives (decode) */
  elements: Int32Array;
  caps: CCap[];
  lut: Int16Array | null;
  starts: Float64Array;
  def: number;
  /** encode functions present, in priority order */
  ops: Uint8Array;
  /** caps per function */
  fcaps: (CCap[] | null)[];
  /** wheel whose WheelSlot caps live on this channel */
  wheel: CWheel | null;
  /** slot number -> cap index for exact WheelSlot / WheelShake caps */
  slotCap: Int16Array | null;
  shakeCap: Int16Array | null;
  /** Pan/Tilt centre (degrees in cap space) */
  centre: number;
  /** emitter index within the element emitter list (-1 none), UV / CMY flags */
  emitter: number;
  uv: boolean;
  cmy: number; // -1 none, 0 C, 1 M, 2 Y
  isFan: boolean;
  /** param range normalisation for FxSize */
  pMin: number;
  pMax: number;
  /** element-level ownership flags (strobe / closed owner) */
  strobeOwner: boolean;
  closedOwner: boolean;
}

interface CElem {
  /** channels led by this element (encode) */
  enc: CChan[];
  /** channels driving this element (decode) */
  dec: CChan[];
  colorMode: number;
  solver: EmitterSolver | null;
  emitterCount: number;
  colorWheel: CWheel | null;
  presetMatcher: PaletteMatcher | null;
  presetCaps: CCap[];
  hasDimChannel: boolean;
  hasCtcChannel: boolean;
  hasClosed: boolean;
  /** no intensity / emitter control at all: Dimmer ~0 closes the shutter */
  dimViaShutter: boolean;
  goboWheel: CWheel | null;
  gobo2Wheel: CWheel | null;
  strobeSpeedOnly: boolean;
}

/** compiled plan shared by all fixtures of the same profile mode */
interface SharedPlan {
  base: Float32Array;
  chans: CChan[];
  elems: CElem[];
  emit: Float32Array;
  visDefaults: Float32Array;
}
const SHARED = new WeakMap<ProfileMode, SharedPlan>();

/** Public codec interface used by the engine. */
export interface FixtureCodec {
  readonly fixtureId: string;
  readonly elementBase: number;
  readonly elementCount: number;
  /** DMX footprint (channels) */
  readonly footprint: number;
  /** encode logical attributes (global array, this fixture's elements) into out[outOffset..+footprint] */
  encode(logical: Float32Array, out: Uint8Array, outOffset: number): void;
  /** decode DMX bytes at dmx[inOffset..] into the visual state of this fixture's elements (global array) */
  decode(dmx: Uint8Array, inOffset: number, visual: Float32Array): void;
  /** true if the element (relative index) has its own dimmer channel */
  hasDimmer(element: number): boolean;
}

// ================================================================================================
// Compile helpers
// ================================================================================================

const tmp3 = new Float32Array(3);

function avgColors(cols: string[] | undefined, out: Float32Array, off: number): boolean {
  if (!cols || !cols.length) return false;
  let r = 0, g = 0, b = 0;
  for (const c of cols) {
    hexToLinear(c, tmp3, 0);
    r += tmp3[0];
    g += tmp3[1];
    b += tmp3[2];
  }
  out[off] = r / cols.length;
  out[off + 1] = g / cols.length;
  out[off + 2] = b / cols.length;
  return true;
}

function compileWheel(w: Wheel): CWheel {
  const n = w.slots.length;
  const kind = new Uint8Array(n);
  const ordinal = new Int16Array(n);
  const colors = new Float32Array(n * 3).fill(1);
  const goboHash = new Uint8Array(n);
  const facets = new Uint8Array(n);
  const colorSlots: number[] = [];
  const goboSlots: number[] = [];
  const prismSlots: number[] = [];
  let frostSlot = 0;
  let openSlot = 0;
  const counts = [0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const s = w.slots[i];
    switch (s.type) {
      case "Open":
        kind[i] = SK.Open;
        if (!openSlot) openSlot = i + 1;
        break;
      case "Closed":
        kind[i] = SK.Closed;
        colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = 0;
        break;
      case "Color":
        kind[i] = SK.Color;
        colorSlots.push(i + 1);
        ordinal[i] = colorSlots.length;
        counts[WR.Color]++;
        if (!avgColors(s.colors, colors, i * 3)) {
          if (s.colorTemperature) kelvinToRgb(s.colorTemperature, colors, i * 3);
          else if (!(s.name && colorFromName(s.name, colors, i * 3))) colors.fill(1, i * 3, i * 3 + 3);
        }
        break;
      case "Gobo":
      case "AnimationGoboStart":
        kind[i] = s.type === "Gobo" ? SK.Gobo : SK.Anim;
        goboSlots.push(i + 1);
        ordinal[i] = goboSlots.length;
        goboHash[i] = s.goboHash ?? 1;
        counts[WR.Gobo]++;
        break;
      case "AnimationGoboEnd":
        kind[i] = SK.Anim;
        break;
      case "Prism":
        kind[i] = SK.Prism;
        prismSlots.push(i + 1);
        ordinal[i] = prismSlots.length;
        facets[i] = s.facets ?? 3;
        counts[WR.Prism]++;
        break;
      case "Iris":
        kind[i] = SK.Iris;
        break;
      case "Frost":
        kind[i] = SK.Frost;
        if (!frostSlot) frostSlot = i + 1;
        counts[WR.Frost]++;
        break;
    }
  }
  let role: number = WR.Other;
  let best = 0;
  for (const r of [WR.Color, WR.Gobo, WR.Prism, WR.Frost]) {
    if (counts[r] > best) {
      best = counts[r];
      role = r;
    }
  }
  const palIdx: number[] = [];
  if (openSlot) palIdx.push(openSlot);
  palIdx.push(...colorSlots);
  const pal = new Float32Array(palIdx.length * 3);
  palIdx.forEach((s, i) => pal.set(colors.subarray((s - 1) * 3, s * 3), i * 3));
  return {
    name: w.name,
    role,
    kind,
    ordinal,
    colors,
    goboHash,
    facets,
    colorSlots,
    goboSlots,
    prismSlots,
    frostSlot,
    openSlot,
    matcher: new PaletteMatcher(pal),
    matcherSlots: Int16Array.from(palIdx),
  };
}

function compileCap(c: Capability, wheels: Map<string, CWheel>, profile: FixtureProfile): CCap {
  const t = CT_BY_NAME[c.type] ?? CT.Generic;
  const cap: CCap = {
    t,
    s: c.dmxStart,
    e: c.dmxEnd,
    a0: 0,
    a1: 0,
    hasA: false,
    b0: 0,
    b1: 0,
    hasB: false,
    pct: false,
    shutter: SH.Open,
    random: !!c.randomTiming,
    wheel: c.wheel ? wheels.get(c.wheel) ?? null : null,
    name: c.color ?? c.effectName ?? "",
    col: null,
    ordinal: c.ordinal ?? 0,
    facets: 0,
    maint: t === CT.Maintenance,
  };
  const setA = (p: [number, number] | undefined) => {
    if (p) {
      cap.a0 = p[0];
      cap.a1 = p[1];
      cap.hasA = true;
    }
  };
  const setB = (p: [number, number] | undefined) => {
    if (p) {
      cap.b0 = p[0];
      cap.b1 = p[1];
      cap.hasB = true;
    }
  };
  switch (t) {
    case CT.Shutter:
      cap.shutter = SH_BY_NAME[c.shutterEffect ?? "Open"] ?? SH.Strobe;
      setA(c.speed);
      break;
    case CT.StrobeSpeed:
      setA(c.speed);
      break;
    case CT.Intensity:
      setA(c.brightness ?? [0, 1]);
      break;
    case CT.ColorIntensity:
      setA(c.brightness ?? [0, 1]);
      cap.col = new Float32Array(3);
      emitterColor(cap.name, cap.col, 0);
      break;
    case CT.ColorPreset: {
      cap.col = new Float32Array(3);
      if (!avgColors(c.colors, cap.col, 0)) {
        if (c.colorTemperature) kelvinToRgb((c.colorTemperature[0] + c.colorTemperature[1]) / 2, cap.col, 0);
        else if (!(c.comment && colorFromName(c.comment, cap.col, 0))) cap.col.fill(1);
      }
      break;
    }
    case CT.ColorTemp:
      setA(c.colorTemperature);
      break;
    case CT.Pan:
    case CT.Tilt:
      setA(c.angle);
      break;
    case CT.PanCont:
    case CT.TiltCont:
    case CT.Rotation:
    case CT.WheelRot:
    case CT.WheelSlotRot:
    case CT.PrismRot:
    case CT.Prism:
      setA(c.speed);
      setB(c.angle);
      if (t === CT.WheelSlotRot && c.slot) cap.b0 = c.slot[0];
      if (t === CT.Prism) {
        const m = /(\d+)\s*-?\s*facet/i.exec(c.comment ?? "");
        cap.facets = m ? Math.max(2, Number(m[1])) : 3;
      }
      break;
    case CT.PTSpeed:
    case CT.EffectSpeed:
    case CT.Speed:
    case CT.EffectParam:
    case CT.Focus:
    case CT.Iris:
    case CT.Frost:
    case CT.Fog:
    case CT.MediaSpeed:
    case CT.MediaFx:
      setA(c.percent);
      break;
    case CT.Effect:
      setA(c.percent);
      break;
    case CT.WheelSlot:
      setA(c.slot);
      break;
    case CT.WheelShake:
      setA(c.slot);
      setB(c.percent);
      break;
    case CT.Zoom:
      if (c.angle) setA(c.angle);
      else {
        const p = c.percent ?? [0, 1];
        const [lo, hi] = profile.physical.beamAngle;
        cap.a0 = lo + (hi - lo) * p[0];
        cap.a1 = lo + (hi - lo) * p[1];
        cap.hasA = true;
        cap.pct = true;
      }
      break;
    case CT.MediaClip:
      setA(c.slot);
      break;
  }
  return cap;
}

const lo = (c: CCap) => (c.a0 < c.a1 ? c.a0 : c.a1);
const hi = (c: CCap) => (c.a0 < c.a1 ? c.a1 : c.a0);

/** DMX value (full resolution) for primary value x inside cap c */
function capValue(c: CCap, x: number): number {
  if (!c.hasA || c.a0 === c.a1) return Math.round((c.s + c.e) / 2);
  let t = (x - c.a0) / (c.a1 - c.a0);
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.round(c.s + t * (c.e - c.s));
}

/** choose the cap whose primary range contains x (else the nearest) and return its DMX value */
function encodeRange(caps: CCap[], x: number): number {
  let best = caps[0];
  let bestD = Infinity;
  for (let i = 0; i < caps.length; i++) {
    const c = caps[i];
    if (!c.hasA) {
      if (bestD === Infinity) best = c;
      continue;
    }
    const l = lo(c), h = hi(c);
    const d = x < l ? l - x : x > h ? x - h : 0;
    if (d < bestD) {
      bestD = d;
      best = c;
      if (d === 0) break;
    }
  }
  return capValue(best, x);
}

const mid = (c: CCap) => Math.round((c.s + c.e) / 2);
const POW256 = [1, 256, 65536, 16777216];

// ================================================================================================
// Codec
// ================================================================================================

class Codec implements FixtureCodec {
  readonly fixtureId: string;
  readonly elementBase: number;
  readonly elementCount: number;
  readonly footprint: number;
  private readonly chans: CChan[];
  private readonly elems: CElem[];
  private readonly invertPan: boolean;
  private readonly invertTilt: boolean;
  private readonly swap: boolean;
  private readonly visDefaults: Float32Array;
  private readonly base: Float32Array = new Float32Array(3);
  private readonly lightless: boolean;

  // ---- encode scratch (per element)
  private readonly emit: Float32Array;
  private readonly cmy = new Float32Array(3);
  private readonly ktmp = new Float32Array(3);
  private colorSlot = 0;
  private presetCap: CCap | null = null;
  private effDim = 0;
  private effDim0 = 0;
  private closedWanted = false;
  private lvBase = 0;

  // ---- decode accumulators (per element)
  private aDim = 1;
  private aHasDim = false;
  private aClosed = false;
  private aEmit = new Float32Array(3);
  private aHasEmit = false;
  private aFilt = new Float32Array(3);
  private aHasFilt = false;
  private aPreset = new Float32Array(3);
  private aHasPreset = false;
  private aStrobeNoSpeed = false;
  private aStrobeSpeed = 0;
  private aStrobeSpeedSet = false;
  /** per element: had its own intensity source (dimmer or emitters) */
  private readonly hadDim: Uint8Array;
  private readonly hadColor: Uint8Array;

  constructor(lf: LayoutFixture, fixture: Fixture) {
    const profile = lf.profile;
    const mode = lf.mode;
    this.fixtureId = lf.id;
    this.elementBase = lf.elementBase;
    this.elementCount = lf.elementCount;
    this.footprint = Math.max(1, mode.channelCount);
    this.invertPan = !!fixture.invertPan;
    this.invertTilt = !!fixture.invertTilt;
    this.swap = !!fixture.swapPanTilt;
    this.lightless = profile.physical.source === "none";
    this.hadDim = new Uint8Array(this.elementCount);
    this.hadColor = new Uint8Array(this.elementCount);

    // the compiled plan is shared by every fixture using the same profile mode (1000 identical
    // heads share one set of capability tables: small memory, hot caches)
    const shared = SHARED.get(mode);
    if (shared) {
      this.base = shared.base;
      this.chans = shared.chans;
      this.elems = shared.elems;
      this.emit = shared.emit;
      this.visDefaults = shared.visDefaults;
      return;
    }

    // base lamp colour
    if (profile.physical.source === "halogen") kelvinToRgb(3100, this.base, 0);
    else this.base.fill(1);

    const wheels = new Map<string, CWheel>();
    for (const [name, w] of Object.entries(profile.wheels)) wheels.set(name, compileWheel(w));

    this.chans = mode.channels.filter((mc) => mc.fine.length <= 3).map((mc) => this.compileChannel(mc, wheels, profile));

    // ---- elements
    const E = this.elementCount;
    this.elems = [];
    let maxEmit = 1;
    for (let e = 0; e < E; e++) {
      const enc = this.chans.filter((c) => c.element === e);
      const dec = this.chans.filter((c) => {
        for (let i = 0; i < c.elements.length; i++) if (c.elements[i] === e) return true;
        return false;
      });
      const el = this.compileElement(enc);
      this.elems.push({ ...el, enc, dec });
      maxEmit = Math.max(maxEmit, el.emitterCount);
    }
    // ownership of closed / strobe per element (master closed cap also serves pixels through effDim)
    for (const el of this.elems) {
      let closedDone = false;
      // prefer a dedicated shutter channel (no intensity caps) as strobe owner
      let owner: CChan | null = null;
      for (const c of el.enc) {
        const st = c.fcaps[F.Strobe];
        if (!st) continue;
        const dedicated = !c.fcaps[F.Intensity];
        const speedy = st.some((x) => x.hasA);
        const score = (dedicated ? 2 : 0) + (speedy ? 1 : 0);
        const ownerScore = owner ? (!owner.fcaps[F.Intensity] ? 2 : 0) + (owner.fcaps[F.Strobe]!.some((x) => x.hasA) ? 1 : 0) : -1;
        if (score > ownerScore) owner = c;
      }
      if (owner) owner.strobeOwner = true;
      for (const c of el.enc) {
        if (!closedDone && c.fcaps[F.Closed]) {
          c.closedOwner = true;
          closedDone = true;
        }
      }
      el.hasClosed = closedDone;
      el.strobeSpeedOnly = !owner && el.enc.some((c) => !!c.fcaps[F.StrobeSpeed]);
    }
    // global macro numbering per element (k-th Effect capability across the element's channels)
    for (const el of this.elems) {
      let k = 0;
      for (const c of el.enc) {
        const m = c.fcaps[F.Macro];
        if (m) for (const cap of m) cap.ordinal = ++k;
      }
    }
    this.emit = new Float32Array(maxEmit);

    // visual defaults
    const vd = new Float32Array(V_STRIDE);
    const [bmin, bmax] = profile.physical.beamAngle;
    vd[V.BeamAngle] = bmax > 0 ? bmax : bmin;
    vd[V.Iris] = 1;
    vd[V.Focus] = 0.5;
    vd[V.PTSpeed] = 1;
    vd[V.MacroSpeed] = 0.5;
    vd[V.FxSize] = 0.5;
    vd[V.MediaSpeed] = 1;
    vd[V.R] = this.base[0];
    vd[V.G] = this.base[1];
    vd[V.B] = this.base[2];
    this.visDefaults = vd;
    SHARED.set(mode, { base: this.base, chans: this.chans, elems: this.elems, emit: this.emit, visDefaults: this.visDefaults });
  }

  hasDimmer(element: number): boolean {
    return this.elems[element]?.hasDimChannel ?? false;
  }

  // ----------------------------------------------------------------------------------------------
  // compile
  // ----------------------------------------------------------------------------------------------

  private compileChannel(mc: ModeChannel, wheels: Map<string, CWheel>, profile: FixtureProfile): CChan {
    const caps = mc.capabilities.map((c) => compileCap(c, wheels, profile));
    const maxValue = mc.maxValue;
    let lut: Int16Array | null = null;
    if (maxValue === 255) {
      lut = new Int16Array(256).fill(-1);
      for (let i = 0; i < caps.length; i++) {
        const c = caps[i];
        for (let v = Math.max(0, c.s); v <= Math.min(255, c.e); v++) if (lut[v] < 0) lut[v] = i;
      }
    }
    const fcaps: (CCap[] | null)[] = new Array(F.COUNT).fill(null);
    const push = (f: number, c: CCap) => {
      (fcaps[f] ??= []).push(c);
    };
    let wheel: CWheel | null = null;
    let emitterName = "";
    let uv = false;
    let cmy = -1;
    const isFan = /\bfan\b/i.test(mc.name);
    let pMin = Infinity;
    let pMax = -Infinity;
    let panLo = Infinity, panHi = -Infinity;
    for (const c of caps) {
      switch (c.t) {
        case CT.Shutter:
          if (c.shutter === SH.Closed) push(F.Closed, c);
          else if (c.shutter === SH.Open) push(F.Open, c);
          else push(F.Strobe, c);
          break;
        case CT.StrobeSpeed:
          push(F.StrobeSpeed, c);
          break;
        case CT.Intensity:
          push(F.Intensity, c);
          break;
        case CT.ColorIntensity:
          if (c.name === "UV") uv = true;
          else if (!emitterName) emitterName = c.name;
          push(F.Emitter, c);
          break;
        case CT.ColorPreset:
          push(F.Preset, c);
          break;
        case CT.ColorTemp:
          push(F.CTC, c);
          break;
        case CT.Pan:
        case CT.Tilt:
          push(c.t === CT.Pan ? F.Pan : F.Tilt, c);
          if (c.hasA) {
            panLo = Math.min(panLo, c.a0, c.a1);
            panHi = Math.max(panHi, c.a0, c.a1);
          }
          break;
        case CT.PTSpeed:
          push(F.PTSpeed, c);
          break;
        case CT.WheelSlot:
          if (c.wheel) {
            wheel ??= c.wheel;
            if (c.wheel === wheel) push(F.Wheel, c);
          }
          break;
        case CT.WheelShake:
          if (c.wheel && c.hasA) push(F.Shake, c);
          break;
        case CT.WheelRot:
          if (c.wheel && c.wheel.role === WR.Color && c.hasA) push(F.ColorSpin, c);
          break;
        case CT.WheelSlotRot:
          push(F.SlotRot, c);
          break;
        case CT.Effect:
          push(F.Macro, c);
          break;
        case CT.EffectSpeed:
          push(F.EffectSpeed, c);
          break;
        case CT.Speed:
          if (isFan) push(F.Fan, c);
          else push(F.EffectSpeed, c);
          break;
        case CT.EffectParam:
          push(F.FxSize, c);
          if (c.hasA) {
            pMin = Math.min(pMin, c.a0, c.a1);
            pMax = Math.max(pMax, c.a0, c.a1);
          }
          break;
        case CT.Zoom:
          push(F.Zoom, c);
          break;
        case CT.Focus:
          push(F.Focus, c);
          break;
        case CT.Iris:
          push(F.Iris, c);
          break;
        case CT.Frost:
          push(F.Frost, c);
          break;
        case CT.Prism:
          push(F.Prism, c);
          break;
        case CT.PrismRot:
          push(F.PrismRot, c);
          break;
        case CT.Fog:
          push(F.Fog, c);
          break;
        case CT.Rotation:
        case CT.PanCont:
          if (c.hasA) push(F.FxRot, c);
          break;
        case CT.MediaClip:
          push(F.MediaClip, c);
          break;
        case CT.MediaSpeed:
          push(F.MediaSpeed, c);
          break;
        case CT.MediaFx:
          push(F.MediaFx, c);
          break;
      }
    }
    if (isFan && !fcaps[F.Fan]) {
      for (const c of caps) if (c.t !== CT.None && c.hasA && c.t !== CT.Maintenance) push(F.Fan, c);
    }
    // CMY: subtractive flags are decided at element level; mark the channel colour index
    if (emitterName === "Cyan") cmy = 0;
    else if (emitterName === "Magenta") cmy = 1;
    else if (emitterName === "Yellow") cmy = 2;

    // exact slot -> cap tables
    let slotCap: Int16Array | null = null;
    let shakeCap: Int16Array | null = null;
    if (wheel) {
      const n = wheel.kind.length;
      slotCap = new Int16Array(n + 2).fill(-1);
      // pass 1: single-slot caps; pass 2: ranges containing the slot
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < caps.length; i++) {
          const c = caps[i];
          if (c.t !== CT.WheelSlot || c.wheel !== wheel || !c.hasA) continue;
          if (pass === 0 && c.a0 === c.a1 && Number.isInteger(c.a0) && c.a0 >= 1 && c.a0 <= n) {
            if (slotCap[c.a0] < 0) slotCap[c.a0] = i;
          } else if (pass === 1) {
            for (let s = Math.ceil(lo(c)); s <= Math.floor(hi(c)); s++) if (s >= 1 && s <= n && slotCap[s] < 0) slotCap[s] = i;
          }
        }
      }
    }
    if (fcaps[F.Shake]) {
      const w = fcaps[F.Shake]![0].wheel!;
      shakeCap = new Int16Array(w.kind.length + 2).fill(-1);
      for (let i = 0; i < caps.length; i++) {
        const c = caps[i];
        if (c.t !== CT.WheelShake || !c.hasA) continue;
        for (let s = Math.ceil(lo(c)); s <= Math.floor(hi(c)); s++) if (s >= 1 && s < shakeCap.length && shakeCap[s] < 0) shakeCap[s] = i;
      }
    }

    const ops: number[] = [];
    for (let f = 0; f < F.COUNT; f++) if (fcaps[f]) ops.push(f);

    // safe default: avoid maintenance functions
    let def = Math.min(mc.defaultValue, maxValue);
    const defCap = this.findCapIn(caps, lut, def);
    if (defCap && defCap.maint) {
      const safe = caps.find((c) => c.t === CT.None || c.t === CT.Generic);
      def = safe ? safe.s : 0;
    }
    const elements = mc.elements && mc.elements.length ? Int32Array.from(mc.elements) : Int32Array.of(mc.element);
    return {
      offset: mc.offset,
      fineCount: mc.fine.length,
      fineOffsets: Int32Array.from(mc.fine),
      maxValue,
      element: mc.element,
      elements,
      caps,
      lut,
      starts: Float64Array.from(caps.map((c) => c.s)),
      def,
      ops: Uint8Array.from(ops),
      fcaps,
      wheel,
      slotCap,
      shakeCap,
      centre: panHi > panLo ? (panLo + panHi) / 2 : 0,
      emitter: -1,
      uv,
      cmy,
      isFan,
      pMin: Number.isFinite(pMin) ? pMin : 0,
      pMax: Number.isFinite(pMax) && pMax > pMin ? pMax : 1,
      strobeOwner: false,
      closedOwner: false,
    };
  }

  private findCapIn(caps: CCap[], lut: Int16Array | null, v: number): CCap | null {
    if (lut) {
      const i = lut[v & 255];
      return i >= 0 ? caps[i] : null;
    }
    for (let i = caps.length - 1; i >= 0; i--) if (caps[i].s <= v) return v <= caps[i].e ? caps[i] : null;
    return null;
  }

  private compileElement(enc: CChan[]): Omit<CElem, "enc" | "dec"> {
    const names: string[] = [];
    let cyan = false, magenta = false, yellow = false, rgb = false;
    let hasDim = false;
    let hasCtc = false;
    let colorWheel: CWheel | null = null;
    let goboWheel: CWheel | null = null;
    let gobo2Wheel: CWheel | null = null;
    const presetCaps: CCap[] = [];
    let presetChan: CChan | null = null;
    for (const c of enc) {
      if (c.fcaps[F.Intensity]) hasDim = true;
      if (c.fcaps[F.CTC]) hasCtc = true;
      if (c.fcaps[F.Emitter] && !c.uv) {
        const name = c.fcaps[F.Emitter]![0].name;
        if (name === "Cyan") cyan = true;
        else if (name === "Magenta") magenta = true;
        else if (name === "Yellow") yellow = true;
        if (name === "Red" || name === "Green" || name === "Blue") rgb = true;
      }
      if (c.wheel) {
        if (c.wheel.role === WR.Color) colorWheel ??= c.wheel;
        else if (c.wheel.role === WR.Gobo) {
          if (!goboWheel) goboWheel = c.wheel;
          else if (c.wheel !== goboWheel && !gobo2Wheel) gobo2Wheel = c.wheel;
        }
      }
      if (c.fcaps[F.Preset] && !presetChan && c.fcaps[F.Preset]!.length >= 2) {
        presetChan = c;
        presetCaps.push(...c.fcaps[F.Preset]!);
      }
    }
    const subtractive = cyan && magenta && yellow && !rgb;
    for (const c of enc) {
      if (!c.fcaps[F.Emitter] || c.uv) continue;
      const name = c.fcaps[F.Emitter]![0].name;
      if (subtractive && c.cmy >= 0) continue;
      let idx = names.indexOf(name);
      if (idx < 0) {
        names.push(name);
        idx = names.length - 1;
      }
      c.emitter = idx;
    }
    if (!subtractive) for (const c of enc) c.cmy = -1;
    let colorMode: number = CM.None;
    if (names.length) colorMode = CM.Emit;
    else if (subtractive) colorMode = CM.Cmy;
    else if (colorWheel) colorMode = CM.Wheel;
    else if (presetCaps.length) colorMode = CM.Preset;
    let presetMatcher: PaletteMatcher | null = null;
    if (presetCaps.length) {
      const pal = new Float32Array(presetCaps.length * 3);
      presetCaps.forEach((p, i) => pal.set(p.col!, i * 3));
      presetMatcher = new PaletteMatcher(pal);
    }
    const anyColor = names.length > 0 || subtractive;
    return {
      colorMode,
      solver: names.length ? new EmitterSolver(names) : null,
      emitterCount: names.length,
      colorWheel,
      presetMatcher,
      presetCaps,
      hasDimChannel: hasDim,
      hasCtcChannel: hasCtc,
      hasClosed: false,
      dimViaShutter: !hasDim && !anyColor,
      goboWheel,
      gobo2Wheel,
      strobeSpeedOnly: false,
    };
  }

  // ----------------------------------------------------------------------------------------------
  // ENCODE
  // ----------------------------------------------------------------------------------------------

  encode(logical: Float32Array, out: Uint8Array, outOffset: number): void {
    const E = this.elementCount;
    const base0 = this.elementBase * L_STRIDE;
    const el0 = this.elems[0];
    // master effective dimmer (element 0)
    const shutterClosed0 = logical[base0 + A.Shutter] < 0.5;
    let d0 = logical[base0 + A.Dimmer];
    d0 = d0 < 0 ? 0 : d0 > 1 ? 1 : d0;
    this.effDim0 = shutterClosed0 && !el0.hasClosed ? 0 : d0;
    for (let e = 0; e < E; e++) {
      const el = this.elems[e];
      if (!el.enc.length) continue;
      const lb = (this.elementBase + e) * L_STRIDE;
      this.lvBase = lb;
      let d = logical[lb + A.Dimmer];
      d = d < 0 ? 0 : d > 1 ? 1 : d;
      if (e === 0) {
        this.effDim = this.effDim0;
        this.closedWanted = shutterClosed0 || (el.dimViaShutter && d <= 0.004);
      } else {
        this.effDim = d * (el0.hasDimChannel ? 1 : this.effDim0);
        this.closedWanted = logical[lb + A.Shutter] < 0.5 || (el.dimViaShutter && this.effDim <= 0.004);
      }
      this.solveColor(el, logical, lb);
      for (let i = 0; i < el.enc.length; i++) {
        const ch = el.enc[i];
        const v = this.encodeChannel(ch, el, logical, lb);
        this.write(out, outOffset, ch, v);
      }
    }
  }

  private write(out: Uint8Array, off: number, ch: CChan, v: number): void {
    if (v < 0) v = 0;
    else if (v > ch.maxValue) v = ch.maxValue;
    const n = ch.fineCount;
    if (n === 0) {
      out[off + ch.offset] = v;
      return;
    }
    // most significant byte in the coarse channel, then the fine channels
    let div = POW256[n];
    out[off + ch.offset] = Math.floor(v / div) & 255;
    for (let k = 0; k < n; k++) {
      div /= 256;
      out[off + ch.fineOffsets[k]] = Math.floor(v / div) & 255;
    }
  }

  private solveColor(el: CElem, lv: Float32Array, lb: number): void {
    let r = lv[lb + A.ColorR], g = lv[lb + A.ColorG], b = lv[lb + A.ColorB];
    r = r < 0 ? 0 : r > 1 ? 1 : r;
    g = g < 0 ? 0 : g > 1 ? 1 : g;
    b = b < 0 ? 0 : b > 1 ? 1 : b;
    const ctc = lv[lb + A.CTC];
    if (ctc > 0 && !el.hasCtcChannel) {
      kelvinToRgb(ctc, this.ktmp, 0);
      r *= this.ktmp[0];
      g *= this.ktmp[1];
      b *= this.ktmp[2];
    }
    const k = Math.round(lv[lb + A.ColorWheel]);
    this.colorSlot = 0;
    this.presetCap = null;
    switch (el.colorMode) {
      case CM.Emit: {
        el.solver!.solve(r, g, b, this.emit, 0);
        if (!el.hasDimChannel) {
          const s = this.effDim;
          for (let i = 0; i < el.emitterCount; i++) this.emit[i] *= s;
        }
        break;
      }
      case CM.Cmy:
        if (k > 0 && el.colorWheel) {
          this.cmy[0] = this.cmy[1] = this.cmy[2] = 0;
        } else solveCmy(r, g, b, this.cmy, 0);
        break;
    }
    const w = el.colorWheel;
    if (w) {
      if (k > 0 && w.colorSlots.length) this.colorSlot = w.colorSlots[Math.min(k, w.colorSlots.length) - 1];
      else if (el.colorMode === CM.Wheel) {
        const idx = w.matcher.nearest(r, g, b);
        this.colorSlot = idx >= 0 ? w.matcherSlots[idx] : w.openSlot;
      } else this.colorSlot = w.openSlot;
    }
    if (el.presetMatcher && (el.colorMode === CM.Preset || (k > 0 && !w))) {
      if (k > 0) this.presetCap = el.presetCaps[Math.min(k, el.presetCaps.length) - 1];
      else {
        const idx = el.presetMatcher.nearest(r, g, b);
        this.presetCap = idx >= 0 ? el.presetCaps[idx] : null;
      }
    }
  }

  private encodeChannel(ch: CChan, el: CElem, lv: Float32Array, lb: number): number {
    const ops = ch.ops;
    for (let i = 0; i < ops.length; i++) {
      const v = this.encodeFn(ops[i], ch, el, lv, lb);
      if (v >= 0) return v;
    }
    return ch.def;
  }

  /** returns DMX value or -1 when this function does not apply right now */
  private encodeFn(f: number, ch: CChan, el: CElem, lv: Float32Array, lb: number): number {
    const caps = ch.fcaps[f]!;
    switch (f) {
      case F.Closed:
        return ch.closedOwner && this.closedWanted ? mid(caps[0]) : -1;
      case F.Strobe: {
        const hz = lv[lb + A.Strobe];
        if (!(hz > 0) || !ch.strobeOwner || this.closedWanted) return -1;
        // prefer regular (non random) strobe ranges with speeds
        let best: CCap | null = null;
        let bestD = Infinity;
        for (let i = 0; i < caps.length; i++) {
          const c = caps[i];
          let d = c.shutter === SH.Strobe ? 0 : 1000;
          if (c.random) d += 500;
          if (c.hasA) {
            const l = lo(c), h = hi(c);
            d += hz < l ? l - hz : hz > h ? hz - h : 0;
          } else d += 100;
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        return best ? capValue(best, hz) : -1;
      }
      case F.StrobeSpeed: {
        const hz = lv[lb + A.Strobe];
        if (hz > 0) return encodeRange(caps, hz);
        // off: a 0 Hz cap if any, else default
        for (let i = 0; i < caps.length; i++) if (caps[i].hasA && lo(caps[i]) <= 0) return capValue(caps[i], 0);
        return -1;
      }
      case F.Macro: {
        const k = Math.round(lv[lb + A.Macro]);
        if (k <= 0) return -1;
        for (let i = 0; i < caps.length; i++) {
          const c = caps[i];
          if (c.ordinal === k) return c.hasA ? capValue(c, lv[lb + A.MacroSpeed]) : mid(c);
        }
        return -1;
      }
      case F.ColorSpin: {
        const s = lv[lb + A.ColorSpin];
        if (s === 0 || !(Math.abs(s) > 1e-4)) return -1;
        return encodeRange(caps, s);
      }
      case F.Shake: {
        const sh = lv[lb + A.GoboShake];
        if (!(sh > 0)) return -1;
        const w = caps[0].wheel!;
        const slot = this.goboSlotFor(el, w, lv, lb);
        if (slot <= 0 || !ch.shakeCap || ch.shakeCap[slot] < 0) return -1;
        const c = ch.caps[ch.shakeCap[slot]];
        if (!c.hasB || c.b0 === c.b1) return mid(c);
        let t = (sh - c.b0) / (c.b1 - c.b0);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        return Math.round(c.s + t * (c.e - c.s));
      }
      case F.Wheel: {
        const w = ch.wheel!;
        let slot = 0;
        switch (w.role) {
          case WR.Color:
            slot = w === el.colorWheel ? this.colorSlot : w.openSlot;
            break;
          case WR.Gobo:
            slot = this.goboSlotFor(el, w, lv, lb);
            if (slot <= 0) slot = w.openSlot;
            break;
          case WR.Prism: {
            const k = Math.round(lv[lb + A.Prism]);
            slot = k > 0 && w.prismSlots.length ? w.prismSlots[Math.min(k, w.prismSlots.length) - 1] : w.openSlot;
            break;
          }
          case WR.Frost:
            slot = lv[lb + A.Frost] > 0.5 && w.frostSlot ? w.frostSlot : w.openSlot;
            break;
          default:
            slot = w.openSlot;
        }
        if (slot <= 0) return -1;
        const ci = ch.slotCap![slot];
        if (ci < 0) return -1;
        const c = ch.caps[ci];
        return c.a0 === c.a1 ? mid(c) : capValue(c, slot);
      }
      case F.Intensity: {
        // shutter closing without a closed capability is done by the dimmer
        let d = this.effDim;
        if (this.closedWanted && !el.hasClosed) d = 0;
        return encodeRange(caps, d);
      }
      case F.Open:
        return mid(caps[0]);
      case F.Emitter: {
        if (ch.uv) {
          let u = lv[lb + A.UV];
          u = u < 0 ? 0 : u > 1 ? 1 : u;
          if (!el.hasDimChannel) u *= this.effDim;
          return encodeRange(caps, u);
        }
        if (ch.cmy >= 0) return encodeRange(caps, this.cmy[ch.cmy]);
        if (ch.emitter >= 0) return encodeRange(caps, this.emit[ch.emitter]);
        return -1;
      }
      case F.CTC: {
        const k = lv[lb + A.CTC];
        return k > 0 ? encodeRange(caps, k) : -1;
      }
      case F.SlotRot: {
        const s = lv[lb + A.GoboRot];
        // prefer speed caps; with 0 a "stop" speed cap or the 0° index
        let best: CCap | null = null;
        let bestD = Infinity;
        for (let i = 0; i < caps.length; i++) {
          const c = caps[i];
          let d: number;
          if (c.hasA) {
            const l = lo(c), h = hi(c);
            d = s < l ? l - s : s > h ? s - h : 0;
          } else if (c.hasB) d = s === 0 ? 0.0005 + Math.abs(Math.min(c.b0, c.b1)) / 1e5 : Infinity;
          else d = Infinity;
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        if (!best) return -1;
        if (best.hasA) return capValue(best, s);
        // indexed: closest to 0°
        return best.b0 <= best.b1 ? best.s : best.e;
      }
      case F.Prism: {
        const k = Math.round(lv[lb + A.Prism]);
        if (k <= 0) return -1;
        const rot = lv[lb + A.PrismRot];
        let fallback: CCap | null = null;
        for (let i = 0; i < caps.length; i++) {
          const c = caps[i];
          if (c.ordinal !== k) continue;
          if (rot === 0 ? !c.hasA : c.hasA && rot >= lo(c) && rot <= hi(c)) return c.hasA ? capValue(c, rot) : mid(c);
          if (!fallback || (!c.hasA && rot === 0)) fallback = c;
        }
        if (fallback) return fallback.hasA ? capValue(fallback, rot) : mid(fallback);
        // k beyond the list: last prism
        const last = caps[caps.length - 1];
        return mid(last);
      }
      case F.PrismRot:
        return this.encodeRotation(caps, lv[lb + A.PrismRot]);
      case F.Pan:
      case F.Tilt: {
        const isPan = f === F.Pan;
        let deg = this.swap ? (isPan ? lv[lb + A.Tilt] : lv[lb + A.Pan]) : isPan ? lv[lb + A.Pan] : lv[lb + A.Tilt];
        if (isPan ? this.invertPan : this.invertTilt) deg = -deg;
        return encodeRange(caps, ch.centre + deg);
      }
      case F.PTSpeed:
        return encodeRange(caps, lv[lb + A.PTSpeed]);
      case F.Zoom: {
        const z = lv[lb + A.Zoom];
        return z > 0 ? encodeRange(caps, z) : -1;
      }
      case F.Focus:
        return encodeRange(caps, lv[lb + A.Focus]);
      case F.Iris:
        return encodeRange(caps, lv[lb + A.Iris]);
      case F.Frost:
        return encodeRange(caps, lv[lb + A.Frost]);
      case F.Fog: {
        const fog = lv[lb + A.Fog];
        if (fog > 0.001) {
          // ignore pure "off" caps when fog is wanted
          let best: CCap | null = null;
          let bestD = Infinity;
          for (let i = 0; i < caps.length; i++) {
            const c = caps[i];
            if (!c.hasA || hi(c) <= 0) continue;
            const l = lo(c), h = hi(c);
            const d = fog < l ? l - fog : fog > h ? fog - h : 0;
            if (d < bestD) {
              bestD = d;
              best = c;
            }
          }
          return best ? capValue(best, fog) : -1;
        }
        for (let i = 0; i < caps.length; i++) if (caps[i].hasA && lo(caps[i]) <= 0) return capValue(caps[i], 0);
        return -1;
      }
      case F.Fan: {
        const fan = lv[lb + A.Fan];
        if (!(fan > 0.001)) return -1;
        return encodeRange(caps, fan);
      }
      case F.EffectSpeed:
        return encodeRange(caps, lv[lb + A.MacroSpeed]);
      case F.FxRot:
        return this.encodeRotation(caps, lv[lb + A.FxRot]);
      case F.FxSize: {
        const x = ch.pMin + (ch.pMax - ch.pMin) * lv[lb + A.FxSize];
        return encodeRange(caps, x);
      }
      case F.MediaClip: {
        const k = Math.round(lv[lb + A.MediaClip]);
        if (k <= 0) return -1;
        for (let i = 0; i < caps.length; i++) {
          const c = caps[i];
          if (k >= lo(c) && k <= hi(c)) return capValue(c, k);
        }
        return -1;
      }
      case F.MediaSpeed:
        return encodeRange(caps, lv[lb + A.MediaSpeed]);
      case F.MediaFx:
        return encodeRange(caps, lv[lb + A.MediaFx]);
      case F.Preset:
        return this.presetCap && caps.indexOf(this.presetCap) >= 0 ? mid(this.presetCap) : -1;
    }
    return -1;
  }

  private encodeRotation(caps: CCap[], s: number): number {
    // speed caps first; 0 -> stop speed cap or the first indexed angle
    let best: CCap | null = null;
    let bestD = Infinity;
    for (let i = 0; i < caps.length; i++) {
      const c = caps[i];
      if (!c.hasA) continue;
      const l = lo(c), h = hi(c);
      const d = s < l ? l - s : s > h ? s - h : 0;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best && (bestD === 0 || s !== 0)) return capValue(best, s);
    // stopped: an indexed position at angle 0 if present
    for (let i = 0; i < caps.length; i++) {
      const c = caps[i];
      if (!c.hasA && c.hasB) return c.b0 <= c.b1 ? c.s : c.e;
    }
    return best ? capValue(best, s) : -1;
  }

  private goboSlotFor(el: CElem, w: CWheel, lv: Float32Array, lb: number): number {
    const k = Math.round(w === el.gobo2Wheel ? lv[lb + A.Gobo2] : lv[lb + A.Gobo]);
    if (k <= 0 || !w.goboSlots.length) return 0;
    if (w !== el.goboWheel && w !== el.gobo2Wheel) return 0;
    return w.goboSlots[Math.min(k, w.goboSlots.length) - 1];
  }

  // ----------------------------------------------------------------------------------------------
  // DECODE
  // ----------------------------------------------------------------------------------------------

  decode(dmx: Uint8Array, inOffset: number, visual: Float32Array): void {
    const E = this.elementCount;
    const vb0 = this.elementBase * V_STRIDE;
    // element 0
    visual.set(this.visDefaults, vb0);
    this.resetAcc();
    const el0 = this.elems[0];
    for (let i = 0; i < el0.dec.length; i++) this.decodeChannel(el0.dec[i], el0, dmx, inOffset, visual, vb0);
    this.finalize(visual, vb0, 0, -1);
    if (E === 1) return;
    // pixels
    let maxI = 0;
    let sr = 0, sg = 0, sb = 0;
    for (let e = 1; e < E; e++) {
      const vb = vb0 + e * V_STRIDE;
      visual.copyWithin(vb, vb0, vb0 + V_STRIDE);
      const el = this.elems[e];
      this.resetAcc();
      for (let i = 0; i < el.dec.length; i++) this.decodeChannel(el.dec[i], el, dmx, inOffset, visual, vb);
      this.finalize(visual, vb, e, vb0);
      const I = visual[vb + V.Intensity];
      if (I > maxI) maxI = I;
      sr += visual[vb + V.R] * I;
      sg += visual[vb + V.G] * I;
      sb += visual[vb + V.B] * I;
    }
    // master summary when it has no own source
    if (!this.hadDim[0]) visual[vb0 + V.Intensity] = this.closedMaster ? 0 : maxI;
    if (!this.hadColor[0]) {
      const n = (E - 1) * (maxI > 1e-6 ? maxI : 1);
      if (maxI > 1e-6) {
        visual[vb0 + V.R] = sr / n;
        visual[vb0 + V.G] = sg / n;
        visual[vb0 + V.B] = sb / n;
      }
    }
  }

  private closedMaster = false;

  private resetAcc(): void {
    this.aDim = 1;
    this.aHasDim = false;
    this.aClosed = false;
    this.aEmit[0] = this.aEmit[1] = this.aEmit[2] = 0;
    this.aHasEmit = false;
    this.aFilt[0] = this.aFilt[1] = this.aFilt[2] = 1;
    this.aHasFilt = false;
    this.aHasPreset = false;
    this.aStrobeNoSpeed = false;
    this.aStrobeSpeed = 0;
    this.aStrobeSpeedSet = false;
  }

  /** element e finalisation; masterVb >= 0 for pixels (inherit master state) */
  private finalize(vis: Float32Array, vb: number, e: number, masterVb: number): void {
    const isPixel = masterVb >= 0;
    let dim = this.aHasDim ? this.aDim : 1;
    const ownColor = this.aHasEmit || this.aHasPreset || this.aHasFilt;
    let r: number, g: number, b: number;
    if (this.aHasPreset) {
      r = this.aPreset[0];
      g = this.aPreset[1];
      b = this.aPreset[2];
    } else if (this.aHasEmit) {
      r = this.aEmit[0];
      g = this.aEmit[1];
      b = this.aEmit[2];
    } else if (isPixel) {
      r = vis[masterVb + V.R];
      g = vis[masterVb + V.G];
      b = vis[masterVb + V.B];
    } else {
      r = this.base[0];
      g = this.base[1];
      b = this.base[2];
    }
    if (this.aHasFilt) {
      r *= this.aFilt[0];
      g *= this.aFilt[1];
      b *= this.aFilt[2];
    }
    const chainHasDim = this.aHasDim || (isPixel && this.hadDim[0] === 1);
    if (!chainHasDim && this.aHasEmit && !this.aHasPreset) {
      // emitters carry the intensity: normalise the colour
      const m = Math.max(r, g, b);
      const I = m > 1 ? 1 : m;
      if (I > 1e-6) {
        r /= I;
        g /= I;
        b /= I;
      }
      dim *= I;
    } else if (!this.aHasDim && !this.aHasEmit && !this.aHasPreset && !isPixel && this.lightless) {
      dim = 0;
    }
    if (this.aClosed) dim = 0;
    if (isPixel) dim *= this.hadDim[0] || this.closedMaster ? vis[masterVb + V.Intensity] : this.closedMaster ? 0 : 1;
    else this.closedMaster = this.aClosed;
    vis[vb + V.Intensity] = dim;
    vis[vb + V.R] = r;
    vis[vb + V.G] = g;
    vis[vb + V.B] = b;
    if (this.aStrobeNoSpeed) vis[vb + V.StrobeHz] = this.aStrobeSpeedSet ? this.aStrobeSpeed : 10;
    else if (this.aStrobeSpeedSet && this.elems[e].strobeSpeedOnly && this.aStrobeSpeed > 0) {
      vis[vb + V.StrobeHz] = this.aStrobeSpeed;
      vis[vb + V.StrobeMode] = 1;
    }
    this.hadDim[e] = this.aHasDim || (this.aHasEmit && !this.aHasPreset) ? 1 : 0;
    this.hadColor[e] = ownColor ? 1 : 0;
  }

  private decodeChannel(ch: CChan, el: CElem, dmx: Uint8Array, off: number, vis: Float32Array, vb: number): void {
    const o = off + ch.offset;
    let v = dmx[o];
    let ci: number;
    if (ch.lut) ci = ch.lut[v];
    else {
      for (let k = 0; k < ch.fineCount; k++) v = v * 256 + dmx[off + ch.fineOffsets[k]];
      ci = this.search(ch, v);
    }
    if (ci < 0) return;
    const c = ch.caps[ci];
    const t = c.e > c.s ? (v - c.s) / (c.e - c.s) : 0;
    const a = c.a0 + (c.a1 - c.a0) * t;
    switch (c.t) {
      case CT.Intensity:
        this.aDim *= a < 0 ? 0 : a;
        this.aHasDim = true;
        break;
      case CT.ColorIntensity: {
        if (c.name === "UV") {
          vis[vb + V.UV] = a;
          break;
        }
        if (ch.cmy >= 0) {
          // subtractive flag
          const col = c.col!;
          // cyan removes red etc.: filter = 1 - level * (1 - flag colour)
          this.aFilt[0] *= 1 - a * (1 - col[0]);
          this.aFilt[1] *= 1 - a * (1 - col[1]);
          this.aFilt[2] *= 1 - a * (1 - col[2]);
          this.aHasFilt = true;
          break;
        }
        const col = c.col!;
        this.aEmit[0] += a * col[0];
        this.aEmit[1] += a * col[1];
        this.aEmit[2] += a * col[2];
        this.aHasEmit = true;
        break;
      }
      case CT.Shutter:
        switch (c.shutter) {
          case SH.Open:
            break;
          case SH.Closed:
            this.aClosed = true;
            break;
          default:
            if (c.hasA) vis[vb + V.StrobeHz] = a;
            else this.aStrobeNoSpeed = true;
            vis[vb + V.StrobeMode] = strobeMode(c);
        }
        break;
      case CT.StrobeSpeed:
        if (c.hasA) {
          this.aStrobeSpeed = a;
          this.aStrobeSpeedSet = true;
        }
        break;
      case CT.ColorPreset:
        if (c.col) {
          this.aPreset[0] = c.col[0];
          this.aPreset[1] = c.col[1];
          this.aPreset[2] = c.col[2];
          this.aHasPreset = true;
        }
        break;
      case CT.ColorTemp:
        if (c.hasA) {
          kelvinToRgb(a, this.ktmp, 0);
          this.aFilt[0] *= this.ktmp[0];
          this.aFilt[1] *= this.ktmp[1];
          this.aFilt[2] *= this.ktmp[2];
          this.aHasFilt = true;
        }
        break;
      case CT.Pan:
        vis[vb + V.Pan] = a - ch.centre;
        break;
      case CT.Tilt:
        vis[vb + V.Tilt] = a - ch.centre;
        break;
      case CT.PanCont:
        if (c.hasA) vis[vb + V.PanCont] = a;
        break;
      case CT.TiltCont:
        if (c.hasA) vis[vb + V.TiltCont] = a;
        break;
      case CT.PTSpeed:
        if (c.hasA) vis[vb + V.PTSpeed] = a;
        break;
      case CT.WheelSlot:
        if (c.wheel && c.hasA) this.decodeSlot(c.wheel, el, a, vis, vb);
        break;
      case CT.WheelShake:
        if (c.wheel && c.hasA) {
          this.decodeSlot(c.wheel, el, a, vis, vb);
          if (c.wheel === el.goboWheel || c.wheel.role === WR.Gobo) {
            const sp = c.hasB ? c.b0 + (c.b1 - c.b0) * t : 0.5;
            vis[vb + V.GoboShake] = 0.2 + 0.8 * (sp < 0 ? 0 : sp > 1 ? 1 : sp);
          }
        }
        break;
      case CT.WheelSlotRot:
        vis[vb + V.GoboRot] = c.hasA ? a : 0;
        break;
      case CT.WheelRot:
        // continuous wheel spin: colour wheels have no visual field; gobo wheel scrolling is approximated
        if (c.hasA && c.wheel && c.wheel.role === WR.Gobo && c.wheel.goboSlots.length) {
          const s = c.wheel.goboSlots[0];
          vis[vb + (c.wheel === el.gobo2Wheel ? V.Gobo2 : V.Gobo)] = 1;
          if (c.wheel !== el.gobo2Wheel) vis[vb + V.GoboHash] = c.wheel.goboHash[s - 1];
        }
        break;
      case CT.Effect:
        vis[vb + V.Macro] = c.ordinal;
        if (c.hasA) vis[vb + V.MacroSpeed] = a;
        break;
      case CT.EffectSpeed:
        if (c.hasA) vis[vb + V.MacroSpeed] = a;
        break;
      case CT.Speed:
        if (ch.isFan) vis[vb + V.Fan] = c.hasA ? a : 0;
        else if (c.hasA) vis[vb + V.MacroSpeed] = a;
        break;
      case CT.EffectParam:
        if (c.hasA) vis[vb + V.FxSize] = (a - ch.pMin) / (ch.pMax - ch.pMin);
        break;
      case CT.Zoom:
        if (c.hasA) vis[vb + V.BeamAngle] = a;
        break;
      case CT.Focus:
        if (c.hasA) vis[vb + V.Focus] = a;
        break;
      case CT.Iris:
        if (c.hasA) vis[vb + V.Iris] = a;
        break;
      case CT.Frost:
        if (c.hasA) vis[vb + V.Frost] = a;
        break;
      case CT.Prism:
        vis[vb + V.PrismFacets] = c.facets || 3;
        if (c.hasA) vis[vb + V.PrismRot] = a;
        break;
      case CT.PrismRot:
        vis[vb + V.PrismRot] = c.hasA ? a : 0;
        break;
      case CT.Fog:
        if (c.hasA && a > vis[vb + V.Fog]) vis[vb + V.Fog] = a;
        break;
      case CT.Rotation:
        vis[vb + V.FxRot] = c.hasA ? a : 0;
        break;
      case CT.MediaClip:
        vis[vb + V.MediaClip] = Math.round(a);
        break;
      case CT.MediaSpeed:
        vis[vb + V.MediaSpeed] = a;
        break;
      case CT.MediaFx:
        vis[vb + V.MediaFx] = a;
        break;
      default:
        if (ch.isFan && c.hasA) vis[vb + V.Fan] = a;
    }
  }

  private decodeSlot(w: CWheel, el: CElem, s: number, vis: Float32Array, vb: number): void {
    const n = w.kind.length;
    if (!n) return;
    switch (w.role) {
      case WR.Color: {
        // fractional slot = split colour between two slots
        let s0 = Math.floor(s);
        let f = s - s0;
        if (s0 < 1) {
          s0 = 1;
          f = 0;
        }
        if (s0 >= n) {
          s0 = n;
          f = 0;
        }
        const i0 = (s0 - 1) * 3;
        const i1 = f > 0.01 ? (s0 % n) * 3 : i0;
        const c = w.colors;
        this.aFilt[0] *= c[i0] + (c[i1] - c[i0]) * f;
        this.aFilt[1] *= c[i0 + 1] + (c[i1 + 1] - c[i0 + 1]) * f;
        this.aFilt[2] *= c[i0 + 2] + (c[i1 + 2] - c[i0 + 2]) * f;
        this.aHasFilt = true;
        if (w.kind[s0 - 1] === SK.Closed && f < 0.01) this.aClosed = true;
        break;
      }
      case WR.Gobo: {
        let k = Math.round(s);
        if (k < 1) k = 1;
        if (k > n) k = n;
        const kind = w.kind[k - 1];
        const isGobo = kind === SK.Gobo || kind === SK.Anim;
        if (w === el.gobo2Wheel) vis[vb + V.Gobo2] = isGobo ? w.ordinal[k - 1] : 0;
        else {
          vis[vb + V.Gobo] = isGobo ? w.ordinal[k - 1] : 0;
          vis[vb + V.GoboHash] = isGobo ? w.goboHash[k - 1] : 0;
        }
        if (kind === SK.Closed) this.aClosed = true;
        break;
      }
      case WR.Prism: {
        const k = Math.max(1, Math.min(n, Math.round(s)));
        vis[vb + V.PrismFacets] = w.kind[k - 1] === SK.Prism ? w.facets[k - 1] : 0;
        break;
      }
      case WR.Frost: {
        const k = Math.max(1, Math.min(n, Math.round(s)));
        vis[vb + V.Frost] = w.kind[k - 1] === SK.Frost ? 1 : 0;
        break;
      }
    }
  }

  private search(ch: CChan, v: number): number {
    const st = ch.starts;
    let l = 0, h = st.length - 1, r = -1;
    while (l <= h) {
      const m = (l + h) >> 1;
      if (st[m] <= v) {
        r = m;
        l = m + 1;
      } else h = m - 1;
    }
    if (r < 0) return -1;
    return v <= ch.caps[r].e ? r : -1;
  }
}

function strobeMode(c: CCap): number {
  switch (c.shutter) {
    case SH.Strobe:
      return c.random ? 2 : 1;
    case SH.Pulse:
    case SH.RampUpDown:
      return 3;
    case SH.RampUp:
      return 4;
    case SH.RampDown:
      return 5;
    case SH.Lightning:
    case SH.Spikes:
    case SH.Burst:
      return 2;
  }
  return 1;
}

/**
 * Compile the codec of a patched fixture (once per patch). `fixture` supplies the per-fixture
 * options (invert/swap pan & tilt).
 */
export function compileCodec(lf: LayoutFixture, fixture: Fixture): FixtureCodec {
  return new Codec(lf, fixture);
}
