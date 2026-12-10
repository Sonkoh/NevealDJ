/**
 * Fixture capability analysis for the programmer UI: which logical attributes exist on which
 * element of a fixture (derived from the profile mode channels), plus wheel slots, prisms and
 * macros to render as pickers. Cached per (profile mode) object.
 */
import { A, FAMILY_ATTRS } from "../../../core/attributes.ts";
import type { AttrFamily } from "../../../core/attributes.ts";
import type { LayoutFixture } from "../../../core/layout.ts";
import type { FixtureProfile, ProfileMode, Wheel, WheelSlot } from "../../../core/profile/types.ts";

export interface SlotInfo {
  /** 1-based logical index (A.ColorWheel / A.Gobo / A.Prism / A.Macro value) */
  k: number;
  name: string;
  colors: string[];
  /** gobo image hash 1..15 */
  hash: number;
  ct?: number;
  facets?: number;
}

export interface FixtureCaps {
  /** per fixture-relative element: bitmask of supported attribute ids (bit a = attr a) */
  elemMask: Uint32Array;
  /** union of all elements */
  mask: number;
  colorWheel: SlotInfo[];
  gobos: SlotInfo[];
  gobos2: SlotInfo[];
  prisms: SlotInfo[];
  macros: SlotInfo[];
  maintenance: string[];
  mixing: boolean;
  zoom: [number, number] | null;
  ctc: [number, number] | null;
  strobeMax: number;
}

export const hasBit = (mask: number, attr: number): boolean => ((mask >>> attr) & 1) === 1;
const bit = (attr: number): number => (1 << attr) >>> 0;

const MIX_COLORS = new Set(["Red", "Green", "Blue", "Cyan", "Magenta", "Yellow", "Amber", "Lime", "Indigo"]);
const STROBE_EFFECTS = new Set(["Strobe", "Pulse", "RampUp", "RampDown", "RampUpDown", "Lightning", "Spikes", "Burst"]);

function hashName(s: string): number {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (Math.abs(h) % 15) + 1;
}

function wheelKind(w: Wheel | undefined): "color" | "gobo" | "prism" | "other" {
  if (!w) return "other";
  let c = 0, g = 0, p = 0;
  for (const s of w.slots) {
    if (s.type === "Color") c++;
    else if (s.type === "Gobo" || s.type === "AnimationGoboStart") g++;
    else if (s.type === "Prism") p++;
  }
  if (c >= g && c > 0) return "color";
  if (g > 0) return "gobo";
  if (p > 0) return "prism";
  return "other";
}

function slotName(s: WheelSlot, i: number): string {
  return s.name ?? (s.type + " " + (i + 1));
}

const cache = new WeakMap<ProfileMode, FixtureCaps>();

export function fixtureCaps(lf: LayoutFixture): FixtureCaps {
  return modeCaps(lf.profile, lf.mode, lf.elementCount);
}

export function modeCaps(profile: FixtureProfile, mode: ProfileMode, elementCount: number): FixtureCaps {
  const hit = cache.get(mode);
  if (hit) return hit;
  const n = Math.max(1, elementCount);
  const em = new Uint32Array(n);
  const or = (e: number, attr: number) => {
    const i = e >= 0 && e < n ? e : 0;
    em[i] = (em[i] | bit(attr)) >>> 0;
  };
  const caps: FixtureCaps = {
    elemMask: em, mask: 0, colorWheel: [], gobos: [], gobos2: [], prisms: [], macros: [], maintenance: [],
    mixing: false, zoom: null, ctc: null, strobeMax: 0,
  };
  const goboWheels: string[] = [];
  let colorWheelName: string | null = null;
  const prismSeen = new Set<string>();
  const macroSeen = new Set<string>();
  const emittersPerElem: Map<number, Set<string>> = new Map();
  let zMin = Infinity, zMax = -Infinity, ctMin = Infinity, ctMax = -Infinity;

  for (const ch of mode.channels) {
    const e = ch.element;
    const lname = ch.name.toLowerCase();
    if (/\bfan\b|ventil/.test(lname)) or(e, A.Fan);
    if (profile.kind === "screen" || /media|clip/.test(lname)) {
      if (/clip/.test(lname)) or(e, A.MediaClip);
      else if (/speed/.test(lname) && /media|clip/.test(lname)) or(e, A.MediaSpeed);
      else if (/fx|effect/.test(lname) && /media/.test(lname)) or(e, A.MediaFx);
    }
    for (const c of ch.capabilities) {
      switch (c.type) {
        case "Intensity":
          or(e, A.Dimmer);
          break;
        case "ColorIntensity": {
          const col = c.color ?? "";
          if (col === "UV") or(e, A.UV);
          else {
            let set = emittersPerElem.get(e);
            if (!set) emittersPerElem.set(e, (set = new Set()));
            set.add(col);
            if (MIX_COLORS.has(col)) {
              or(e, A.ColorR); or(e, A.ColorG); or(e, A.ColorB);
              caps.mixing = true;
            }
          }
          break;
        }
        case "ColorPreset":
          or(e, A.ColorR); or(e, A.ColorG); or(e, A.ColorB);
          if (c.colorTemperature) { or(e, A.CTC); ctMin = Math.min(ctMin, c.colorTemperature[0], c.colorTemperature[1]); ctMax = Math.max(ctMax, c.colorTemperature[0], c.colorTemperature[1]); }
          break;
        case "ColorTemperature":
          or(e, A.CTC);
          if (c.colorTemperature) { ctMin = Math.min(ctMin, c.colorTemperature[0], c.colorTemperature[1]); ctMax = Math.max(ctMax, c.colorTemperature[0], c.colorTemperature[1]); }
          break;
        case "WheelSlot": {
          const wname = c.wheel ?? ch.name;
          const w = profile.wheels[wname];
          const kind = wheelKind(w);
          if (kind === "color") {
            or(e, A.ColorR); or(e, A.ColorG); or(e, A.ColorB); or(e, A.ColorWheel);
            if (colorWheelName === null) colorWheelName = wname;
            if (w) for (const s of w.slots) if (s.colorTemperature) { or(e, A.CTC); ctMin = Math.min(ctMin, s.colorTemperature); ctMax = Math.max(ctMax, s.colorTemperature); }
          } else if (kind === "gobo") {
            if (!goboWheels.includes(wname)) goboWheels.push(wname);
            or(e, goboWheels.indexOf(wname) === 0 ? A.Gobo : A.Gobo2);
          } else if (kind === "prism") {
            or(e, A.Prism);
          }
          if (w) for (const s of w.slots) {
            if (s.type === "Frost") or(e, A.Frost);
            if (s.type === "Iris") or(e, A.Iris);
          }
          break;
        }
        case "WheelRotation": {
          const w = profile.wheels[c.wheel ?? ch.name];
          if (wheelKind(w) === "color") or(e, A.ColorSpin);
          else or(e, A.GoboRot);
          break;
        }
        case "WheelSlotRotation":
          or(e, A.GoboRot);
          break;
        case "WheelShake":
          or(e, A.GoboShake);
          break;
        case "Pan":
        case "PanContinuous":
          or(e, A.Pan);
          break;
        case "Tilt":
        case "TiltContinuous":
          or(e, A.Tilt);
          break;
        case "PanTiltSpeed":
          or(e, A.PTSpeed);
          break;
        case "ShutterStrobe": {
          const se = c.shutterEffect ?? "";
          if (se === "Open" || se === "Closed") or(e, A.Shutter);
          if (STROBE_EFFECTS.has(se)) {
            or(e, A.Strobe); or(e, A.Shutter);
            if (c.speed) caps.strobeMax = Math.max(caps.strobeMax, c.speed[0], c.speed[1]);
          }
          break;
        }
        case "StrobeSpeed":
          or(e, A.Strobe);
          if (c.speed) caps.strobeMax = Math.max(caps.strobeMax, c.speed[0], c.speed[1]);
          break;
        case "Zoom":
        case "BeamAngle":
          or(e, A.Zoom);
          if (c.angle) { zMin = Math.min(zMin, c.angle[0], c.angle[1]); zMax = Math.max(zMax, c.angle[0], c.angle[1]); }
          break;
        case "Focus":
          or(e, A.Focus);
          break;
        case "Iris":
          or(e, A.Iris);
          break;
        case "Frost":
          or(e, A.Frost);
          break;
        case "Prism": {
          or(e, A.Prism);
          const k = c.ordinal ?? caps.prisms.length + 1;
          const key = String(k);
          if (!prismSeen.has(key) && !(c.comment ?? "").toLowerCase().includes("out")) {
            prismSeen.add(key);
            caps.prisms.push({ k, name: c.comment || "Prism " + k, colors: [], hash: 0 });
          }
          break;
        }
        case "PrismRotation":
          or(e, A.PrismRot);
          break;
        case "Fog":
        case "FogOutput":
          or(e, A.Fog);
          break;
        case "Effect": {
          or(e, A.Macro);
          const k = c.ordinal ?? caps.macros.length + 1;
          const key = String(k);
          if (!macroSeen.has(key)) {
            macroSeen.add(key);
            caps.macros.push({ k, name: c.effectName || c.comment || "Macro " + k, colors: [], hash: 0 });
          }
          break;
        }
        case "EffectSpeed":
          or(e, A.MacroSpeed);
          break;
        case "EffectParameter":
          or(e, A.FxSize);
          break;
        case "Rotation":
          or(e, A.FxRot);
          break;
        case "Maintenance": {
          const nm = c.comment || ch.name;
          if (!caps.maintenance.includes(nm)) caps.maintenance.push(nm);
          break;
        }
        default:
          break;
      }
    }
  }

  // white emitters: warm + cold => CTC
  for (const [e, set] of emittersPerElem) {
    if ((set.has("Warm White") && set.has("Cold White")) || (caps.mixing && (set.has("White") || set.has("Warm White") || set.has("Cold White")))) {
      or(e, A.CTC);
      ctMin = Math.min(ctMin, 2700); ctMax = Math.max(ctMax, 6500);
    }
  }

  // wheels -> slot lists
  if (colorWheelName) {
    const w = profile.wheels[colorWheelName];
    let k = 0;
    w?.slots.forEach((s, i) => {
      if (s.type !== "Color") return;
      k++;
      caps.colorWheel.push({ k, name: slotName(s, i), colors: s.colors ?? [], hash: 0, ct: s.colorTemperature });
    });
  }
  goboWheels.slice(0, 2).forEach((wn, wi) => {
    const w = profile.wheels[wn];
    const out = wi === 0 ? caps.gobos : caps.gobos2;
    let k = 0;
    w?.slots.forEach((s, i) => {
      if (s.type !== "Gobo" && s.type !== "AnimationGoboStart") return;
      k++;
      const nm = slotName(s, i);
      out.push({ k, name: nm, colors: [], hash: s.goboHash ?? hashName(nm) });
    });
  });
  if (caps.prisms.length === 0) {
    // prism as wheel slots
    for (const wn in profile.wheels) {
      const w = profile.wheels[wn];
      if (wheelKind(w) !== "prism") continue;
      let k = 0;
      w.slots.forEach((s) => {
        if (s.type !== "Prism") return;
        k++;
        caps.prisms.push({ k, name: s.name ?? (s.facets ? s.facets + "x" : "Prism " + k), colors: [], hash: 0, facets: s.facets });
      });
      break;
    }
  }
  caps.macros.sort((a, b) => a.k - b.k);
  caps.prisms.sort((a, b) => a.k - b.k);
  if (zMin < zMax) caps.zoom = [zMin, zMax];
  if (ctMin < ctMax) caps.ctc = [ctMin, ctMax];

  // derived: dimmer on master + every colour element for light emitting fixtures
  const emits = !(profile.kind === "smoke" || profile.kind === "hazer" || profile.kind === "fan");
  if (emits) {
    or(0, A.Dimmer);
    for (let e = 1; e < n; e++) if (hasBit(em[e], A.ColorR)) or(e, A.Dimmer);
  }
  if (profile.kind === "screen") {
    or(0, A.Dimmer); or(0, A.ColorR); or(0, A.ColorG); or(0, A.ColorB);
    or(0, A.MediaClip); or(0, A.MediaSpeed); or(0, A.MediaFx);
  }
  if (profile.kind === "smoke" || profile.kind === "hazer") or(0, A.Fog);

  let m = 0;
  for (let e = 0; e < n; e++) m = (m | em[e]) >>> 0;
  caps.mask = m;
  cache.set(mode, caps);
  return caps;
}

/** union mask of attribute ids for a family */
export function familyMask(f: AttrFamily): number {
  let m = 0;
  for (const a of FAMILY_ATTRS[f]) m = (m | bit(a)) >>> 0;
  return m;
}

export function maskOf(attrs: readonly number[]): number {
  let m = 0;
  for (const a of attrs) m = (m | bit(a)) >>> 0;
  return m;
}
