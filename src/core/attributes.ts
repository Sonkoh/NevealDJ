/**
 * Neveal 3 attribute model.
 *
 * The user never works with 0-255 channels. Every fixture element (a fixture head or a pixel)
 * exposes LOGICAL attributes in real units (degrees, Hz, 0..1, RGB). The engine merges
 * programmer / playbacks / effects into a dense Float32Array of logical values, then the codec
 * ENCODES them to DMX for the fixture's real channel layout, and DECODES the DMX back into a
 * VISUAL state (what the real fixture physically does given that DMX). The visualizer only ever
 * sees the visual state, so it shows exactly what the real rig would show (e.g. a fixture with
 * only a colour wheel snaps to the nearest wheel colour).
 *
 * Layout: element `e`, attribute `a` lives at `e * L_STRIDE + a` (logical) or
 * `e * V_STRIDE + v` (visual).
 *
 * Rules: plain `as const` objects (no TS enums) so Node can run this file with type stripping.
 */

export const L_STRIDE = 32;

/** Logical attribute indices (programmer / cue / effect space). */
export const A = {
  Dimmer: 0, // 0..1
  ColorR: 1, // 0..1 target colour (linear), what the user picked
  ColorG: 2,
  ColorB: 3,
  ColorWheel: 4, // 0 = auto (derive from RGB), k>0 = k-th COLOR slot of first colour wheel (1-based, open slots excluded)
  CTC: 5, // colour temperature in Kelvin, 0 = not used
  UV: 6, // 0..1
  Pan: 7, // degrees, 0 = centre of pan range, signed
  Tilt: 8, // degrees, 0 = centre of tilt range (beam straight out of the base), signed
  PTSpeed: 9, // 0..1, 1 = fastest (default)
  Strobe: 10, // Hz, 0 = no strobe (shutter open)
  Shutter: 11, // 1 = open, 0 = closed
  Zoom: 12, // full beam angle in degrees, 0 = fixture default
  Focus: 13, // 0..1
  Iris: 14, // 0..1, 1 = fully open
  Frost: 15, // 0..1
  Gobo: 16, // 0 = open, k>0 = k-th GOBO slot of first gobo wheel (1-based, open slots excluded)
  GoboRot: 17, // rev/s signed (positive = CW). Indexed rotation not modelled.
  GoboShake: 18, // 0..1 (0 = off)
  Gobo2: 19, // second gobo wheel, same semantics as Gobo
  Prism: 20, // 0 = out, k>0 = k-th Prism capability (1-based)
  PrismRot: 21, // rev/s signed
  Fog: 22, // 0..1 fog/haze output
  Fan: 23, // 0..1 fan speed for smoke machines
  Macro: 24, // 0 = none, k>0 = k-th built-in Effect/program capability (1-based)
  MacroSpeed: 25, // 0..1
  ColorSpin: 26, // colour wheel continuous rotation rev/s signed, 0 = stopped
  FxSize: 27, // 0..1 size/spread for lasers & effect fixtures
  FxRot: 28, // rev/s signed rotation for lasers & effect fixtures
  MediaClip: 29, // screens: clip index in assigned media bank, 0 = none
  MediaSpeed: 30, // screens: playback speed multiplier 0..4 (1 = normal)
  MediaFx: 31, // screens: effect amount 0..1
} as const;
export type AttrId = (typeof A)[keyof typeof A];

/** Attribute families (used for UI grouping, presets and "release family"). */
export type AttrFamily = "intensity" | "color" | "position" | "beam" | "gobo" | "fx" | "control" | "media";

export interface AttrMeta {
  id: AttrId;
  key: keyof typeof A;
  family: AttrFamily;
  /** default (home) value */
  def: number;
  min: number;
  max: number;
  unit: "" | "%" | "°" | "Hz" | "K" | "rps" | "x" | "#";
  /** true = intensity-like, merged HTP between playbacks; everything else is LTP */
  htp?: boolean;
  /** discrete index attribute (gobo, prism, macro...) - never crossfaded, snaps at 50% of fade */
  discrete?: boolean;
  /** i18n key for label, e.g. attr.dimmer */
  label: string;
}

function m(key: keyof typeof A, family: AttrFamily, def: number, min: number, max: number, unit: AttrMeta["unit"], extra: Partial<AttrMeta> = {}): AttrMeta {
  return { id: A[key], key, family, def, min, max, unit, label: "attr." + key.charAt(0).toLowerCase() + key.slice(1), ...extra };
}

export const ATTRS: readonly AttrMeta[] = [
  m("Dimmer", "intensity", 0, 0, 1, "%", { htp: true }),
  m("ColorR", "color", 1, 0, 1, ""),
  m("ColorG", "color", 1, 0, 1, ""),
  m("ColorB", "color", 1, 0, 1, ""),
  m("ColorWheel", "color", 0, 0, 64, "#", { discrete: true }),
  m("CTC", "color", 0, 0, 10000, "K"),
  m("UV", "color", 0, 0, 1, "%"),
  m("Pan", "position", 0, -270, 270, "°"),
  m("Tilt", "position", 0, -135, 135, "°"),
  m("PTSpeed", "position", 1, 0, 1, "%"),
  m("Strobe", "beam", 0, 0, 30, "Hz"),
  m("Shutter", "beam", 1, 0, 1, "", { discrete: true }),
  m("Zoom", "beam", 0, 0, 90, "°"),
  m("Focus", "beam", 0.5, 0, 1, "%"),
  m("Iris", "beam", 1, 0, 1, "%"),
  m("Frost", "beam", 0, 0, 1, "%"),
  m("Gobo", "gobo", 0, 0, 64, "#", { discrete: true }),
  m("GoboRot", "gobo", 0, -3, 3, "rps"),
  m("GoboShake", "gobo", 0, 0, 1, "%"),
  m("Gobo2", "gobo", 0, 0, 64, "#", { discrete: true }),
  m("Prism", "beam", 0, 0, 16, "#", { discrete: true }),
  m("PrismRot", "beam", 0, -3, 3, "rps"),
  m("Fog", "fx", 0, 0, 1, "%", { htp: true }),
  m("Fan", "fx", 0, 0, 1, "%"),
  m("Macro", "control", 0, 0, 128, "#", { discrete: true }),
  m("MacroSpeed", "control", 0.5, 0, 1, "%"),
  m("ColorSpin", "color", 0, -3, 3, "rps"),
  m("FxSize", "fx", 0.5, 0, 1, "%"),
  m("FxRot", "fx", 0, -3, 3, "rps"),
  m("MediaClip", "media", 0, 0, 256, "#", { discrete: true }),
  m("MediaSpeed", "media", 1, 0, 4, "x"),
  m("MediaFx", "media", 0, 0, 1, "%"),
];

/** Default logical values, indexed by attribute id. */
export const ATTR_DEFAULTS: Float32Array = (() => {
  const d = new Float32Array(L_STRIDE);
  for (const a of ATTRS) d[a.id] = a.def;
  return d;
})();

export const HTP_MASK: Uint8Array = (() => {
  const d = new Uint8Array(L_STRIDE);
  for (const a of ATTRS) if (a.htp) d[a.id] = 1;
  return d;
})();

export const DISCRETE_MASK: Uint8Array = (() => {
  const d = new Uint8Array(L_STRIDE);
  for (const a of ATTRS) if (a.discrete) d[a.id] = 1;
  return d;
})();

export const FAMILY_ATTRS: Record<AttrFamily, AttrId[]> = (() => {
  const r: Record<AttrFamily, AttrId[]> = { intensity: [], color: [], position: [], beam: [], gobo: [], fx: [], control: [], media: [] };
  for (const a of ATTRS) r[a.family].push(a.id);
  return r;
})();

// ---------------------------------------------------------------------------------------------
// VISUAL state: decoded from DMX, consumed by the visualizer (which adds physics: motor inertia,
// strobe phase, wheel rotation phase, lamp warm-up...).
// ---------------------------------------------------------------------------------------------

export const V_STRIDE = 32;

export const V = {
  Intensity: 0, // 0..1 dimmer result incl. closed shutter (NOT strobe - the viz animates strobe)
  R: 1, // emitted colour, linear, roughly 0..1 per channel (white+RGB may exceed 1)
  G: 2,
  B: 3,
  Pan: 4, // degrees centred (target; viz applies motor dynamics)
  Tilt: 5,
  StrobeHz: 6, // 0 = none
  StrobeMode: 7, // 0 none, 1 regular, 2 random, 3 pulse, 4 ramp-up, 5 ramp-down
  BeamAngle: 8, // full angle in degrees (zoom result)
  Gobo: 9, // 0 = open, k = k-th gobo slot
  GoboRot: 10, // rev/s
  GoboShake: 11,
  PrismFacets: 12, // 0 = no prism, else facet count (3 default)
  PrismRot: 13, // rev/s
  Frost: 14,
  Iris: 15, // 1 = open
  Focus: 16,
  Fog: 17, // 0..1 output
  PTSpeed: 18, // 0..1, 1 = fastest
  PanCont: 19, // continuous pan rev/s (scanners, flowers, derbies)
  TiltCont: 20,
  Macro: 21, // active built-in program index (0 none) - viz may animate something generic
  MacroSpeed: 22,
  FxSize: 23,
  FxRot: 24,
  MediaClip: 25,
  MediaSpeed: 26,
  UV: 27,
  Fan: 28,
  Gobo2: 29,
  GoboHash: 30, // stable small int (1..15) identifying the gobo image to draw for current gobo slot, 0 = open
  MediaFx: 31,
} as const;
export type VisualId = (typeof V)[keyof typeof V];
