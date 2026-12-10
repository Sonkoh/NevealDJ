/**
 * Open Fixture Library (OFL) JSON -> normalized `FixtureProfile`.
 *
 * Handles the whole OFL fixture format (schema 12.x):
 *  - availableChannels / templateChannels ($pixelKey), fineChannelAliases (16/24 bit) and
 *    dmxValueResolution, defaultValue / highlightValue (number or "50%"), `capability` vs `capabilities`
 *  - every entity string (%, deg, Hz, bpm, rpm, s, ms, K, m, lm, m^3/min and keywords)
 *  - wheels & wheel slots, wheel name resolution (capability.wheel ?? channel name, with fallbacks)
 *  - matrix (pixelCount or pixelKeys, pixelGroups incl. constraint objects) and modes with
 *    `matrixChannels` insert blocks (all repeatFor orders, perPixel / perChannel)
 *  - null channels, switchChannels aliases (resolved to the target of the capability that contains
 *    the switching channel's default value), channel aliases.
 *
 * Neveal extensions (only used by built-in profiles, ignored by OFL tools):
 *  - top-level `manufacturer`: display name (the library build script also injects it into OFL files)
 *  - top-level `neveal`: { kind?: VisualKind } forced visual kind
 *  - capability types `NevealMediaClip` (clipStart/clipEnd numbers), `NevealMediaSpeed`
 *    (speedStart/speedEnd percent, 100% = normal speed), `NevealMediaFx` (amountStart/amountEnd percent).
 *
 * The parser never throws: anything unknown becomes a Generic capability, and a catastrophic error
 * yields a minimal generic profile.
 *
 * Elements: element 0 = master / non-pixel channels, element k (1-based) = matrix pixel k in the
 * matrix's XYZ order (X fastest, then Y, then Z). Template channels resolved for a pixel belong to
 * that pixel's element; channels resolved for a pixel group covering every pixel belong to element 0;
 * channels of a partial group belong to its first pixel (`element`) and drive all its pixels
 * (`elements`).
 */
import type {
  Capability,
  FixturePhysical,
  FixtureProfile,
  LightSource,
  MatrixInfo,
  ModeChannel,
  ProfileMode,
  VisualKind,
  Wheel,
  WheelSlot,
} from "./types.ts";

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

// ================================================================================================
// Entities
// ================================================================================================

interface Ent {
  n: number;
  unit: string; // "", "%", "Hz", "bpm", "rpm", "s", "ms", "deg", "K", "m", "lm", "m^3/min"
  kw?: string;
}

const ENT_RE = /^(-?\d+(?:\.\d+)?)\s*(%|Hz|bpm|rpm|ms|s|deg|K|m\^3\/min|m|lm)?$/;

function ent(v: unknown): Ent | null {
  if (typeof v === "number") return Number.isFinite(v) ? { n: v, unit: "" } : null;
  if (typeof v !== "string") return null;
  const s = v.trim();
  const m = ENT_RE.exec(s);
  if (m) return { n: Number(m[1]), unit: m[2] ?? "" };
  return { n: NaN, unit: "", kw: s };
}

/** strobe-like speed -> Hz. slow = 1 Hz, fast = 20 Hz. */
function speedHz(v: unknown): number | undefined {
  const e = ent(v);
  if (!e) return undefined;
  if (e.kw !== undefined) {
    const k = e.kw.toLowerCase();
    if (k === "stop") return 0;
    if (k.startsWith("slow")) return 1;
    if (k.startsWith("fast")) return 20;
    return undefined;
  }
  switch (e.unit) {
    case "Hz": case "": return Math.abs(e.n);
    case "bpm": case "rpm": return Math.abs(e.n) / 60;
    case "%": return 1 + 19 * clamp(Math.abs(e.n) / 100, 0, 1);
    case "s": return e.n > 0 ? 1 / e.n : 0;
    case "ms": return e.n > 0 ? 1000 / e.n : 0;
  }
  return undefined;
}

/** rotation speed -> rev/s signed (+CW). slow = 0.1 rps, fast = 2 rps. */
function rotSpeed(v: unknown): number | undefined {
  const e = ent(v);
  if (!e) return undefined;
  if (e.kw !== undefined) {
    const k = e.kw.toLowerCase();
    if (k === "stop") return 0;
    const sign = k.includes("ccw") || k.includes("reverse") ? -1 : 1;
    if (k.startsWith("slow")) return 0.1 * sign;
    if (k.startsWith("fast")) return 2 * sign;
    return undefined;
  }
  switch (e.unit) {
    case "Hz": case "": return e.n;
    case "rpm": case "bpm": return e.n / 60;
    case "%": return (2 * e.n) / 100;
  }
  return undefined;
}

/** relative speed (pan/tilt speed, effect speed) -> "fastness" 0 (slow) .. 1 (fast). */
function fastness(v: unknown): number | undefined {
  const e = ent(v);
  if (!e) return undefined;
  if (e.kw !== undefined) {
    const k = e.kw.toLowerCase();
    if (k === "stop") return 0;
    if (k.startsWith("slow")) return 0;
    if (k.startsWith("fast")) return 1;
    return undefined;
  }
  switch (e.unit) {
    case "%": return clamp(Math.abs(e.n) / 100, 0, 1);
    case "Hz": case "": return clamp(Math.abs(e.n) / 20, 0, 1);
    case "bpm": case "rpm": return clamp(Math.abs(e.n) / 600, 0, 1);
  }
  return undefined;
}

/** duration -> "fastness" (instant = 1, long = 0). */
function durationFastness(v: unknown): number | undefined {
  const e = ent(v);
  if (!e) return undefined;
  if (e.kw !== undefined) {
    const k = e.kw.toLowerCase();
    if (k === "instant") return 1;
    if (k === "short") return 0.75;
    if (k === "long") return 0;
    return undefined;
  }
  switch (e.unit) {
    case "s": return 1 / (1 + Math.max(0, e.n));
    case "ms": return 1 / (1 + Math.max(0, e.n) / 1000);
    case "%": return 1 - clamp(e.n / 100, 0, 1);
  }
  return undefined;
}

/** generic 0..1 entity (percent, brightness, fog output, frost, iris, distance, parameter...). */
function unit01(v: unknown, keywords: Record<string, number>): number | undefined {
  const e = ent(v);
  if (!e) return undefined;
  if (e.kw !== undefined) {
    const k = keywords[e.kw] ?? keywords[e.kw.toLowerCase()];
    return k;
  }
  switch (e.unit) {
    case "%": return e.n / 100;
    case "lm": return 1;
    case "m^3/min": return 1;
    case "m": return clamp(e.n / 20, 0, 1);
    case "": return e.n;
  }
  return undefined;
}

const KW_BRIGHT = { off: 0, dark: 0.1, bright: 1 };
const KW_PERCENT = { off: 0, low: 0.25, high: 1 };
const KW_FOG = { off: 0, weak: 0.3, strong: 1 };
const KW_DIST = { near: 0, far: 1 };
const KW_IRIS = { closed: 0, open: 1 };
const KW_INSERT = { out: 0, in: 1 };
const KW_PARAM = { off: 0, low: 0.25, high: 1, slow: 0, fast: 1, small: 0, big: 1, instant: 0, short: 0.25, long: 1 };
const KW_TIME = { instant: 0, short: 0.25, long: 1 };

function kelvin(v: unknown): number | undefined {
  const e = ent(v);
  if (!e) return undefined;
  if (e.kw !== undefined) {
    switch (e.kw.toLowerCase()) {
      case "warm": return 3000;
      case "cto": return 3200;
      case "default": return 6500;
      case "cold": return 8000;
      case "ctb": return 8000;
    }
    return undefined;
  }
  if (e.unit === "K" || e.unit === "") return e.n;
  if (e.unit === "%") return 6500 + 35 * clamp(e.n, -100, 100);
  return undefined;
}

/** angle entity: returns degrees, or {pct} when given as percent / keyword. */
function angleEnt(v: unknown, kw: Record<string, number>): { deg?: number; pct?: number } | undefined {
  const e = ent(v);
  if (!e) return undefined;
  if (e.kw !== undefined) {
    const k = kw[e.kw.toLowerCase()];
    return k === undefined ? undefined : { pct: k };
  }
  if (e.unit === "deg" || e.unit === "") return { deg: e.n };
  if (e.unit === "%") return { pct: e.n / 100 };
  return undefined;
}
const KW_BEAM = { closed: 0, narrow: 0, wide: 1 };

/**
 * Reads `key` or `keyStart`/`keyEnd` and maps both through fn. Returns undefined if missing or
 * unparseable.
 */
function pair<T>(j: Json, key: string, fn: (v: unknown) => T | undefined): [T, T] | undefined {
  if (j[key] !== undefined) {
    const a = fn(j[key]);
    return a === undefined ? undefined : [a, a];
  }
  if (j[key + "Start"] !== undefined) {
    const a = fn(j[key + "Start"]);
    const b = fn(j[key + "End"] ?? j[key + "Start"]);
    if (a === undefined || b === undefined) return undefined;
    return [a, b];
  }
  return undefined;
}

// ================================================================================================
// Gobo hash
// ================================================================================================

/** stable small int 1..15 from a string (FNV-1a). */
export function goboHashOf(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 15) + 1;
}

// ================================================================================================
// Matrix
// ================================================================================================

interface MatrixModel {
  /** pixel keys in element order (XYZ: x fastest) */
  keys: string[];
  /** key -> [x, y, z] 0-based grid position */
  pos: Map<string, [number, number, number]>;
  count: [number, number, number];
  /** pixel group key -> member pixel keys */
  groups: Map<string, string[]>;
  info: MatrixInfo;
}

function buildMatrix(m: Json): MatrixModel | undefined {
  // structure [z][y][x]
  let structure: (string | null)[][][] = [];
  if (Array.isArray(m.pixelCount)) {
    const [xc, yc, zc] = (m.pixelCount as unknown[]).map((n) => Math.max(1, Math.floor(Number(n) || 1)));
    const defined = [xc > 1, yc > 1, zc > 1].filter(Boolean).length;
    for (let z = 0; z < zc; z++) {
      const layer: string[][] = [];
      for (let y = 0; y < yc; y++) {
        const row: string[] = [];
        for (let x = 0; x < xc; x++) {
          let key: string;
          if (defined <= 1) key = String(x + y + z + 1);
          else if (defined === 2) {
            const parts: number[] = [];
            if (xc > 1) parts.push(x + 1);
            if (yc > 1) parts.push(y + 1);
            if (zc > 1) parts.push(z + 1);
            key = `(${parts.join(", ")})`;
          } else key = `(${x + 1}, ${y + 1}, ${z + 1})`;
          row.push(key);
        }
        layer.push(row);
      }
      structure.push(layer);
    }
  } else if (Array.isArray(m.pixelKeys)) {
    structure = (m.pixelKeys as unknown[]).map((layer) =>
      Array.isArray(layer)
        ? layer.map((row) => (Array.isArray(row) ? row.map((k) => (typeof k === "string" ? k : null)) : []))
        : [],
    );
  } else return undefined;

  const zc = Math.max(1, structure.length);
  let yc = 1;
  let xc = 1;
  for (const layer of structure) {
    yc = Math.max(yc, layer.length);
    for (const row of layer) xc = Math.max(xc, row.length);
  }
  const keys: string[] = [];
  const pos = new Map<string, [number, number, number]>();
  for (let z = 0; z < structure.length; z++)
    for (let y = 0; y < structure[z].length; y++)
      for (let x = 0; x < structure[z][y].length; x++) {
        const k = structure[z][y][x];
        if (k && !pos.has(k)) {
          keys.push(k);
          pos.set(k, [x, y, z]);
        }
      }
  if (!keys.length) return undefined;

  const groups = new Map<string, string[]>();
  if (isObj(m.pixelGroups)) {
    for (const [g, def] of Object.entries(m.pixelGroups)) groups.set(g, resolveGroup(def, keys, pos));
  }

  const positions: [number, number, number][] = keys.map((k) => {
    const [x, y, z] = pos.get(k)!;
    return [(x + 0.5) / xc - 0.5, 0.5 - (y + 0.5) / yc, (z + 0.5) / zc - 0.5];
  });
  return {
    keys,
    pos,
    count: [xc, yc, zc],
    groups,
    info: { pixelCount: [xc, yc, zc], pixelKeys: keys, positions },
  };
}

function constraintOk(c: string, n: number): boolean {
  if (c === "even") return n % 2 === 0;
  if (c === "odd") return n % 2 === 1;
  let m = /^=(\d+)$/.exec(c);
  if (m) return n === Number(m[1]);
  m = /^>=(\d+)$/.exec(c);
  if (m) return n >= Number(m[1]);
  m = /^<=(\d+)$/.exec(c);
  if (m) return n <= Number(m[1]);
  m = /^(\d+)n(?:\+(\d+))?$/.exec(c);
  if (m) {
    const d = Number(m[1]);
    const r = Number(m[2] ?? 0);
    return d > 0 && n % d === r % d;
  }
  return true;
}

function resolveGroup(def: unknown, keys: string[], pos: Map<string, [number, number, number]>): string[] {
  if (def === "all") return keys.slice();
  if (Array.isArray(def)) return def.filter((k): k is string => typeof k === "string" && pos.has(k));
  if (isObj(def)) {
    const axes: ["x" | "y" | "z", number][] = [["x", 0], ["y", 1], ["z", 2]];
    const names = Array.isArray(def.name) ? (def.name as unknown[]).filter((s): s is string => typeof s === "string") : [];
    const regs: RegExp[] = [];
    for (const n of names) {
      try {
        regs.push(new RegExp(n));
      } catch {
        /* ignore invalid regex */
      }
    }
    return keys.filter((k) => {
      const p = pos.get(k)!;
      for (const [ax, i] of axes) {
        const cs = def[ax];
        if (Array.isArray(cs)) for (const c of cs) if (typeof c === "string" && !constraintOk(c, p[i] + 1)) return false;
      }
      for (const r of regs) if (!r.test(k)) return false;
      return true;
    });
  }
  return [];
}

function pixelOrder(mx: MatrixModel, repeatFor: unknown): string[] {
  if (Array.isArray(repeatFor)) return repeatFor.filter((k): k is string => typeof k === "string");
  if (repeatFor === "eachPixelGroup") return [...mx.groups.keys()];
  if (repeatFor === "eachPixelABC") return mx.keys.slice().sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const m = typeof repeatFor === "string" ? /^eachPixel([XYZ])([XYZ])([XYZ])$/.exec(repeatFor) : null;
  if (!m) return mx.keys.slice();
  const ax = (c: string) => (c === "X" ? 0 : c === "Y" ? 1 : 2);
  const a1 = ax(m[1]), a2 = ax(m[2]), a3 = ax(m[3]);
  return mx.keys.slice().sort((ka, kb) => {
    const pa = mx.pos.get(ka)!, pb = mx.pos.get(kb)!;
    return pa[a3] - pb[a3] || pa[a2] - pb[a2] || pa[a1] - pb[a1];
  });
}

// ================================================================================================
// Channels
// ================================================================================================

interface ChanDef {
  key: string;
  name: string;
  json: Json;
  fine: string[];
  /** bytes of the values written in the JSON (dmxValueResolution) */
  srcBytes: number;
  pixelKey?: string;
}

interface Ctx {
  wheels: Record<string, Wheel>;
  wheelNames: string[];
  /** Pan/Tilt caps that were given in percent: fixed up once the kind/range is known */
  pctPanTilt: { cap: Capability; pct: [number, number] }[];
}

function resolutionBytes(v: unknown): number | undefined {
  if (v === "8bit") return 1;
  if (v === "16bit") return 2;
  if (v === "24bit") return 3;
  return undefined;
}

/** convert a DMX value given in `from` bytes resolution to `to` bytes. `end` fills low bytes. */
function scaleDmx(v: number, from: number, to: number, end: boolean): number {
  if (from === to) return v;
  if (to > from) {
    const f = Math.pow(256, to - from);
    return end ? v * f + (f - 1) : v * f;
  }
  return Math.floor(v / Math.pow(256, from - to));
}

function dmxValue(v: unknown, bytes: number): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, Math.floor(v));
  if (typeof v === "string") {
    const m = /^(\d+(?:\.\d+)?)%$/.exec(v.trim());
    if (m) return Math.round((Number(m[1]) / 100) * (Math.pow(256, bytes) - 1));
  }
  return undefined;
}

function resolveWheelName(ctx: Ctx, capWheel: unknown, channelName: string, slotType?: string): string {
  let w = Array.isArray(capWheel) ? str(capWheel[0]) : str(capWheel);
  if (w && ctx.wheels[w]) return w;
  if (!w && ctx.wheels[channelName]) return channelName;
  const names = ctx.wheelNames;
  if (!names.length) return w ?? channelName;
  if (names.length === 1) return names[0];
  const cn = (w ?? channelName).toLowerCase();
  // containment either way
  for (const n of names) {
    const l = n.toLowerCase();
    if (cn.includes(l) || l.includes(cn)) return n;
  }
  // role keyword match
  const role = /colou?r/.test(cn) ? "Color" : /gobo/.test(cn) ? "Gobo" : /prism/.test(cn) ? "Prism" : slotType;
  if (role) {
    const rotating = /rot/.test(cn);
    let first: string | undefined;
    for (const n of names) {
      if (!ctx.wheels[n].slots.some((s) => s.type === role)) continue;
      if (!first) first = n;
      if (rotating && /rot/i.test(n)) return n;
    }
    if (first) return first;
  }
  return w ?? channelName;
}

function parseCapability(j: Json, start: number, end: number, ch: ChanDef, ctx: Ctx): Capability {
  const type = str(j.type) ?? "Generic";
  const cap: Capability = { dmxStart: start, dmxEnd: end, type };
  const comment = str(j.comment);
  if (comment) cap.comment = comment;
  switch (type) {
    case "NoFunction":
    case "Generic":
    case "BeamPosition":
      break;
    case "ShutterStrobe": {
      cap.shutterEffect = str(j.shutterEffect) ?? "Open";
      const s = pair(j, "speed", speedHz);
      if (s) cap.speed = s;
      if (j.randomTiming === true) cap.randomTiming = true;
      const d = pair(j, "duration", (v) => unit01(v, KW_TIME));
      if (d) cap.percent = d;
      break;
    }
    case "StrobeSpeed": {
      const s = pair(j, "speed", speedHz);
      if (s) cap.speed = s;
      break;
    }
    case "StrobeDuration":
    case "EffectDuration":
    case "Time": {
      const d = pair(j, type === "Time" ? "time" : "duration", (v) => unit01(v, KW_TIME));
      if (d) cap.percent = d;
      break;
    }
    case "Intensity":
      cap.brightness = pair(j, "brightness", (v) => unit01(v, KW_BRIGHT)) ?? [0, 1];
      break;
    case "ColorIntensity":
      cap.color = str(j.color) ?? "White";
      cap.brightness = pair(j, "brightness", (v) => unit01(v, KW_BRIGHT)) ?? [0, 1];
      break;
    case "ColorPreset": {
      const cols = (j.colors ?? j.colorsStart) as unknown;
      if (Array.isArray(cols)) cap.colors = cols.filter((c): c is string => typeof c === "string");
      const k = pair(j, "colorTemperature", kelvin);
      if (k) cap.colorTemperature = k;
      break;
    }
    case "ColorTemperature": {
      const k = pair(j, "colorTemperature", kelvin);
      if (k) cap.colorTemperature = k;
      break;
    }
    case "Pan":
    case "Tilt": {
      const a = pair(j, "angle", (v) => angleEnt(v, {}));
      if (a && a[0].deg !== undefined && a[1].deg !== undefined) cap.angle = [a[0].deg, a[1].deg];
      else {
        const p: [number, number] = [a?.[0].pct ?? 0, a?.[1].pct ?? 1];
        cap.angle = [p[0] * (type === "Pan" ? 540 : 270), p[1] * (type === "Pan" ? 540 : 270)];
        ctx.pctPanTilt.push({ cap, pct: p });
      }
      break;
    }
    case "PanContinuous":
    case "TiltContinuous":
    case "Rotation":
    case "Prism":
    case "PrismRotation":
    case "WheelRotation":
    case "WheelSlotRotation": {
      const s = pair(j, "speed", rotSpeed);
      if (s) cap.speed = s;
      const a = pair(j, "angle", (v) => angleEnt(v, {}));
      if (a) cap.angle = [a[0].deg ?? (a[0].pct ?? 0) * 360, a[1].deg ?? (a[1].pct ?? 0) * 360];
      if (type === "WheelRotation" || type === "WheelSlotRotation") {
        cap.wheel = resolveWheelName(ctx, j.wheel, ch.name, "Gobo");
        const sl = pair(j, "slotNumber", (v) => (typeof v === "number" ? v : undefined));
        if (sl) cap.slot = sl;
      }
      break;
    }
    case "PanTiltSpeed": {
      const s = pair(j, "speed", fastness) ?? pair(j, "duration", durationFastness);
      if (s) cap.percent = s;
      break;
    }
    case "WheelSlot": {
      const sl = pair(j, "slotNumber", (v) => (typeof v === "number" ? v : undefined));
      if (sl) cap.slot = sl;
      cap.wheel = resolveWheelName(ctx, j.wheel, ch.name);
      break;
    }
    case "WheelShake": {
      const sl = pair(j, "slotNumber", (v) => (typeof v === "number" ? v : undefined));
      if (sl) cap.slot = sl;
      cap.wheel = resolveWheelName(ctx, j.wheel, ch.name, "Gobo");
      const s = pair(j, "shakeSpeed", fastness);
      cap.percent = s ?? [0.5, 0.5];
      if (j.isShaking === "wheel") cap.effectName = "wheel";
      break;
    }
    case "Effect": {
      const name = str(j.effectName) ?? str(j.effectPreset);
      if (name) cap.effectName = name;
      const s = pair(j, "speed", fastness);
      if (s) cap.percent = s;
      break;
    }
    case "IrisEffect":
    case "FrostEffect":
      cap.effectName = str(j.effectName);
      break;
    case "EffectSpeed":
    case "Speed": {
      const s = pair(j, "speed", fastness);
      if (s) cap.percent = s;
      const r = pair(j, "speed", rotSpeed);
      if (r) cap.speed = r;
      break;
    }
    case "EffectParameter":
    case "Maintenance": {
      const p = pair(j, "parameter", (v) => unit01(v, KW_PARAM));
      if (p) cap.percent = p;
      break;
    }
    case "SoundSensitivity":
      cap.percent = pair(j, "soundSensitivity", (v) => unit01(v, KW_PERCENT)) ?? [0, 1];
      break;
    case "BeamAngle":
    case "Zoom": {
      const a = pair(j, "angle", (v) => angleEnt(v, KW_BEAM));
      if (a) {
        if (a[0].deg !== undefined && a[1].deg !== undefined) cap.angle = [a[0].deg, a[1].deg];
        else cap.percent = [a[0].pct ?? (a[0].deg !== undefined ? 0 : 0), a[1].pct ?? 1];
      }
      break;
    }
    case "Focus":
      cap.percent = pair(j, "distance", (v) => unit01(v, KW_DIST)) ?? [0, 1];
      break;
    case "Iris":
      cap.percent = pair(j, "openPercent", (v) => unit01(v, KW_IRIS)) ?? [1, 0];
      break;
    case "Frost":
      cap.percent = pair(j, "frostIntensity", (v) => unit01(v, KW_PERCENT)) ?? [0, 1];
      break;
    case "BladeInsertion":
      cap.percent = pair(j, "insertion", (v) => unit01(v, KW_INSERT)) ?? [0, 1];
      break;
    case "BladeRotation":
    case "BladeSystemRotation": {
      const a = pair(j, "angle", (v) => angleEnt(v, {}));
      if (a) cap.angle = [a[0].deg ?? 0, a[1].deg ?? 0];
      break;
    }
    case "Fog":
    case "FogOutput": {
      cap.percent = pair(j, "fogOutput", (v) => unit01(v, KW_FOG)) ?? [0, 1];
      const ft = str(j.fogType);
      if (ft) cap.effectName = ft;
      break;
    }
    case "FogType":
      cap.effectName = str(j.fogType);
      break;
    case "NevealMediaClip": {
      const a = typeof j.clipStart === "number" ? j.clipStart : typeof j.clip === "number" ? j.clip : 1;
      const b = typeof j.clipEnd === "number" ? j.clipEnd : a;
      cap.slot = [a, b];
      break;
    }
    case "NevealMediaSpeed":
      cap.percent = pair(j, "speed", (v) => unit01(v, {})) ?? [0, 4];
      break;
    case "NevealMediaFx":
      cap.percent = pair(j, "amount", (v) => unit01(v, {})) ?? [0, 1];
      break;
    default:
      cap.type = "Generic";
      if (!cap.comment) cap.comment = type;
  }
  return cap;
}

/** numbers for "k-th Prism / Effect capability" selection. */
function assignOrdinals(caps: Capability[]): void {
  let effect = 0;
  let prism = 0;
  let prevPrism: Capability | undefined;
  let preset = 0;
  for (const c of caps) {
    if (c.type === "Effect") c.ordinal = ++effect;
    else if (c.type === "ColorPreset") c.ordinal = ++preset;
    else if (c.type === "Prism") {
      // rotating variants of the previous prism (same comment family) share its ordinal
      const facets = (s?: string) => (s ? /(\d+)\s*-?\s*facet/i.exec(s)?.[1] ?? "" : "");
      const variant = prevPrism && (c.speed || c.angle) && facets(c.comment) === facets(prevPrism.comment);
      c.ordinal = variant ? prevPrism!.ordinal : ++prism;
      prevPrism = c;
    }
  }
}

// ================================================================================================
// Main parse
// ================================================================================================

const KIND_DIMS: Record<VisualKind, [number, number, number]> = {
  "moving-head": [0.35, 0.5, 0.3],
  scanner: [0.3, 0.25, 0.7],
  par: [0.25, 0.3, 0.2],
  "wash-bar": [1, 0.12, 0.12],
  "pixel-bar": [1, 0.1, 0.1],
  matrix: [0.5, 0.5, 0.1],
  strobe: [0.5, 0.2, 0.15],
  blinder: [0.5, 0.3, 0.15],
  flower: [0.35, 0.3, 0.3],
  laser: [0.25, 0.12, 0.3],
  smoke: [0.3, 0.25, 0.6],
  hazer: [0.4, 0.3, 0.6],
  fan: [0.6, 0.6, 0.3],
  dimmer: [0.3, 0.35, 0.3],
  screen: [1, 1, 0.1],
  generic: [0.3, 0.3, 0.3],
};

const KIND_BEAM: Record<VisualKind, number> = {
  "moving-head": 15,
  scanner: 15,
  par: 25,
  "wash-bar": 40,
  "pixel-bar": 20,
  matrix: 30,
  strobe: 90,
  blinder: 50,
  flower: 10,
  laser: 1,
  smoke: 0,
  hazer: 0,
  fan: 0,
  dimmer: 25,
  screen: 120,
  generic: 25,
};

const KINDS: readonly VisualKind[] = Object.keys(KIND_DIMS) as VisualKind[];

interface Features {
  pan: boolean;
  tilt: boolean;
  emitters: boolean;
  colorWheel: boolean;
  intensity: boolean;
  fog: boolean;
  haze: boolean;
  rotation: boolean;
  media: boolean;
  maxChannels: number;
  colorPresets: number;
}

export function parseOfl(id: string, raw: unknown): FixtureProfile {
  try {
    return parseInner(id, raw);
  } catch (e) {
    return fallbackProfile(id, raw);
  }
}

function manufacturerFromId(id: string, j: Json): string {
  const m = str(j.manufacturer);
  if (m) return m;
  const mm = /^ofl:([^/]+)\//.exec(id);
  if (mm) return mm[1].split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  if (id.startsWith("neveal:")) return "Neveal";
  return "Generic";
}

function fallbackProfile(id: string, raw: unknown): FixtureProfile {
  const j = isObj(raw) ? raw : {};
  return {
    id,
    manufacturer: manufacturerFromId(id, j),
    name: str(j.name) ?? id,
    categories: ["Other"],
    kind: "generic",
    physical: {
      dims: KIND_DIMS.generic,
      beamAngle: [25, 25],
      panRange: 0,
      tiltRange: 0,
      source: "led",
      output: 1,
    },
    wheels: {},
    modes: [{ name: "Default", channelCount: 1, channels: [], elementCount: 1 }],
    movable: false,
  };
}

function parseInner(id: string, raw: unknown): FixtureProfile {
  if (!isObj(raw)) return fallbackProfile(id, raw);
  const j = raw;

  // ---------------------------------------------------------------- wheels
  const wheels: Record<string, Wheel> = {};
  if (isObj(j.wheels)) {
    for (const [wname, wj] of Object.entries(j.wheels)) {
      const slotsRaw = isObj(wj) && Array.isArray(wj.slots) ? (wj.slots as unknown[]) : [];
      const slots: WheelSlot[] = slotsRaw.map((s, i) => {
        const sj = isObj(s) ? s : {};
        const slot: WheelSlot = { type: str(sj.type) ?? "Open" };
        const name = str(sj.name);
        if (name) slot.name = name;
        if (Array.isArray(sj.colors)) slot.colors = sj.colors.filter((c): c is string => typeof c === "string");
        const k = kelvin(sj.colorTemperature);
        if (k !== undefined) slot.colorTemperature = k;
        if (typeof sj.facets === "number") slot.facets = sj.facets;
        if (slot.type === "Prism" && slot.facets === undefined) {
          const fm = name ? /(\d+)/.exec(name) : null;
          slot.facets = fm ? Math.max(2, Number(fm[1])) : 3;
        }
        if (slot.type === "Gobo" || slot.type === "AnimationGoboStart") {
          slot.goboHash = goboHashOf(str(sj.resource) ?? name ?? `${wname}#${i + 1}`);
        }
        return slot;
      });
      wheels[wname] = { name: wname, slots };
    }
  }
  const ctx: Ctx = { wheels, wheelNames: Object.keys(wheels), pctPanTilt: [] };

  // ---------------------------------------------------------------- matrix
  const mx = isObj(j.matrix) ? buildMatrix(j.matrix) : undefined;
  const pixelElement = new Map<string, number>();
  if (mx) mx.keys.forEach((k, i) => pixelElement.set(k, i + 1));

  // ---------------------------------------------------------------- channel definitions
  const chans = new Map<string, ChanDef>();
  const fineAlias = new Map<string, { coarse: string; level: number }>();
  const switchAlias = new Map<string, string | null>();

  const addChannel = (key: string, cj: Json, pixelKey?: string, templateKey?: string): void => {
    const sub = (s: string) => (pixelKey !== undefined ? s.split("$pixelKey").join(pixelKey) : s);
    const name = sub(str(cj.name) ?? templateKey ?? key);
    const fine = Array.isArray(cj.fineChannelAliases)
      ? (cj.fineChannelAliases as unknown[]).filter((s): s is string => typeof s === "string").map(sub)
      : [];
    const srcBytes = resolutionBytes(cj.dmxValueResolution) ?? 1 + fine.length;
    const def: ChanDef = { key, name, json: cj, fine, srcBytes, pixelKey };
    chans.set(key, def);
    fine.forEach((f, i) => fineAlias.set(f, { coarse: key, level: i + 1 }));
    // switching channels: alias -> target of the capability containing the default value
    const caps = Array.isArray(cj.capabilities) ? (cj.capabilities as unknown[]).filter(isObj) : [];
    if (caps.some((c) => isObj(c.switchChannels))) {
      const dv = dmxValue(cj.defaultValue, srcBytes) ?? 0;
      let chosen = caps[0];
      for (const c of caps) {
        const r = c.dmxRange;
        if (Array.isArray(r) && Number(r[0]) <= dv && dv <= Number(r[1])) {
          chosen = c;
          break;
        }
      }
      const aliases = new Set<string>();
      for (const c of caps) if (isObj(c.switchChannels)) for (const a of Object.keys(c.switchChannels)) aliases.add(a);
      for (const a of aliases) {
        const target = isObj(chosen.switchChannels) ? chosen.switchChannels[a] : undefined;
        // fall back to the first capability that defines this alias
        let t: unknown = target;
        if (t === undefined) for (const c of caps) if (isObj(c.switchChannels) && a in c.switchChannels) { t = c.switchChannels[a]; break; }
        switchAlias.set(sub(a), typeof t === "string" ? sub(t) : null);
      }
    }
  };

  if (isObj(j.availableChannels)) for (const [k, cj] of Object.entries(j.availableChannels)) if (isObj(cj)) addChannel(k, cj);
  if (isObj(j.templateChannels) && mx) {
    const allKeys = [...mx.keys, ...mx.groups.keys()];
    for (const [tk, cj] of Object.entries(j.templateChannels)) {
      if (!isObj(cj)) continue;
      for (const pk of allKeys) {
        const key = tk.split("$pixelKey").join(pk);
        if (!chans.has(key)) addChannel(key, cj, pk, tk);
      }
    }
  }

  // elements of a pixel / group key: [] = master
  const allPixelSet = mx ? mx.keys.length : 0;
  const elementsOfKey = (pk: string | undefined): number[] => {
    if (pk === undefined || !mx) return [];
    const e = pixelElement.get(pk);
    if (e !== undefined) return [e];
    const g = mx.groups.get(pk);
    if (!g || g.length === 0 || g.length >= allPixelSet) return [];
    return g.map((k) => pixelElement.get(k)!).filter((n) => n !== undefined).sort((a, b) => a - b);
  };

  // parsed capabilities cache per (channel key, mode bytes)
  const capCache = new Map<string, { caps: Capability[]; def: number; hi?: number }>();
  const channelCaps = (cd: ChanDef, bytes: number) => {
    const ck = cd.key + "\u0000" + bytes;
    const hit = capCache.get(ck);
    if (hit) return hit;
    const maxV = Math.pow(256, bytes) - 1;
    const caps: Capability[] = [];
    if (isObj(cd.json.capability)) {
      caps.push(parseCapability(cd.json.capability, 0, maxV, cd, ctx));
    } else if (Array.isArray(cd.json.capabilities)) {
      for (const c of cd.json.capabilities) {
        if (!isObj(c)) continue;
        const r = Array.isArray(c.dmxRange) ? c.dmxRange : [0, Math.pow(256, cd.srcBytes) - 1];
        const a = Math.max(0, Number(r[0]) || 0);
        const b = Math.max(a, Number(r[1]) || 0);
        const s = clamp(scaleDmx(a, cd.srcBytes, bytes, false), 0, maxV);
        const e = clamp(scaleDmx(b, cd.srcBytes, bytes, true), s, maxV);
        caps.push(parseCapability(c, s, e, cd, ctx));
      }
    }
    if (!caps.length) caps.push({ dmxStart: 0, dmxEnd: maxV, type: "Generic" });
    caps.sort((a, b) => a.dmxStart - b.dmxStart);
    assignOrdinals(caps);
    const dvSrc = dmxValue(cd.json.defaultValue, cd.srcBytes);
    const def = dvSrc === undefined ? 0 : clamp(scaleDmx(dvSrc, cd.srcBytes, bytes, false), 0, maxV);
    const hvSrc = dmxValue(cd.json.highlightValue, cd.srcBytes);
    const res = { caps, def, hi: hvSrc === undefined ? undefined : clamp(scaleDmx(hvSrc, cd.srcBytes, bytes, false), 0, maxV) };
    capCache.set(ck, res);
    return res;
  };

  // ---------------------------------------------------------------- modes
  const modes: ProfileMode[] = [];
  const modesRaw = Array.isArray(j.modes) ? (j.modes as unknown[]) : [];
  for (let mi = 0; mi < modesRaw.length; mi++) {
    const mj = isObj(modesRaw[mi]) ? (modesRaw[mi] as Json) : {};
    const flat: (string | null)[] = [];
    const items = Array.isArray(mj.channels) ? (mj.channels as unknown[]) : [];
    for (const it of items) {
      if (typeof it === "string") flat.push(it);
      else if (isObj(it) && it.insert === "matrixChannels" && mx) {
        const keys = pixelOrder(mx, it.repeatFor);
        const tcs = Array.isArray(it.templateChannels) ? (it.templateChannels as unknown[]) : [];
        const res = (t: unknown, pk: string) => (typeof t === "string" ? t.split("$pixelKey").join(pk) : null);
        if (it.channelOrder === "perChannel") {
          for (const t of tcs) for (const pk of keys) flat.push(res(t, pk));
        } else {
          for (const pk of keys) for (const t of tcs) flat.push(res(t, pk));
        }
      } else flat.push(null);
    }
    // resolve switch aliases
    for (let i = 0; i < flat.length; i++) {
      const k = flat[i];
      if (k !== null && !chans.has(k) && !fineAlias.has(k) && switchAlias.has(k)) flat[i] = switchAlias.get(k) ?? null;
    }
    // positions of fine aliases in this mode
    const finePos = new Map<string, number>();
    for (let i = 0; i < flat.length; i++) {
      const k = flat[i];
      if (k !== null && fineAlias.has(k) && !chans.has(k)) finePos.set(k, i);
    }
    const channels: ModeChannel[] = [];
    let hasPixel = false;
    const used = new Set<string>();
    for (let i = 0; i < flat.length; i++) {
      const k = flat[i];
      if (k === null) continue;
      const cd = chans.get(k);
      if (!cd || used.has(k)) continue;
      used.add(k);
      const fine: number[] = [];
      for (const f of cd.fine) {
        const p = finePos.get(f);
        if (p === undefined) break;
        fine.push(p);
      }
      const bytes = 1 + fine.length;
      const { caps, def, hi } = channelCaps(cd, bytes);
      const els = elementsOfKey(cd.pixelKey);
      if (els.length) hasPixel = true;
      const mc: ModeChannel = {
        offset: i,
        fine,
        name: cd.name,
        element: els.length ? els[0] : 0,
        defaultValue: def,
        maxValue: Math.pow(256, bytes) - 1,
        capabilities: caps,
      };
      if (els.length > 1) mc.elements = els;
      if (hi !== undefined) mc.highlightValue = hi;
      channels.push(mc);
    }
    const name = str(mj.name) ?? `Mode ${mi + 1}`;
    const mode: ProfileMode = {
      name,
      channelCount: flat.length,
      channels,
      elementCount: hasPixel && mx ? 1 + mx.keys.length : 1,
    };
    const sn = str(mj.shortName);
    if (sn) mode.shortName = sn;
    modes.push(mode);
  }
  if (!modes.length) modes.push({ name: "Default", channelCount: 1, channels: [], elementCount: 1 });
  // unique mode names (layout looks modes up by name)
  const seen = new Set<string>();
  for (const m of modes) {
    let n = m.name;
    for (let k = 2; seen.has(n); k++) n = `${m.name} (${k})`;
    m.name = n;
    seen.add(n);
  }

  // ---------------------------------------------------------------- features
  const feat: Features = {
    pan: false, tilt: false, emitters: false, colorWheel: false, intensity: false, fog: false, haze: false,
    rotation: false, media: false, maxChannels: 0, colorPresets: 0,
  };
  let panRange = 0;
  let tiltRange = 0;
  let zoomMin = Infinity;
  let zoomMax = -Infinity;
  for (const m of modes) {
    feat.maxChannels = Math.max(feat.maxChannels, m.channelCount);
    for (const c of m.channels) {
      let panLo = Infinity, panHi = -Infinity, tiltLo = Infinity, tiltHi = -Infinity;
      for (const cap of c.capabilities) {
        switch (cap.type) {
          case "Pan":
            feat.pan = true;
            if (cap.angle) { panLo = Math.min(panLo, cap.angle[0], cap.angle[1]); panHi = Math.max(panHi, cap.angle[0], cap.angle[1]); }
            break;
          case "Tilt":
            feat.tilt = true;
            if (cap.angle) { tiltLo = Math.min(tiltLo, cap.angle[0], cap.angle[1]); tiltHi = Math.max(tiltHi, cap.angle[0], cap.angle[1]); }
            break;
          case "ColorIntensity":
            if (cap.color !== "UV") feat.emitters = true;
            break;
          case "ColorPreset":
            feat.colorPresets++;
            break;
          case "WheelSlot":
            if (cap.wheel && wheels[cap.wheel]?.slots.some((s) => s.type === "Color")) feat.colorWheel = true;
            break;
          case "Intensity":
            feat.intensity = true;
            break;
          case "Fog":
          case "FogOutput":
            feat.fog = true;
            if (cap.effectName === "Haze") feat.haze = true;
            break;
          case "FogType":
            if (cap.effectName === "Haze") feat.haze = true;
            break;
          case "Rotation":
            feat.rotation = true;
            break;
          case "NevealMediaClip":
            feat.media = true;
            break;
          case "Zoom":
          case "BeamAngle":
            if (cap.angle) {
              zoomMin = Math.min(zoomMin, cap.angle[0], cap.angle[1]);
              zoomMax = Math.max(zoomMax, cap.angle[0], cap.angle[1]);
            }
            break;
        }
      }
      if (panHi > panLo) panRange = Math.max(panRange, panHi - panLo);
      if (tiltHi > tiltLo) tiltRange = Math.max(tiltRange, tiltHi - tiltLo);
    }
  }

  const categories = Array.isArray(j.categories) ? (j.categories as unknown[]).filter((c): c is string => typeof c === "string") : [];
  if (!categories.length) categories.push("Other");
  const phys = isObj(j.physical) ? j.physical : {};
  const dimsRaw = Array.isArray(phys.dimensions) ? (phys.dimensions as unknown[]).map((n) => Number(n) / 1000) : undefined;
  const dimsOk = dimsRaw && dimsRaw.length === 3 && dimsRaw.every((n) => Number.isFinite(n) && n > 0);

  const kind = inferKind(j, categories, feat, mx, dimsOk ? (dimsRaw as [number, number, number]) : undefined, str(j.name) ?? "");

  // percent-based pan/tilt fix-up with the kind default range
  const defPan = kind === "scanner" ? 180 : 540;
  const defTilt = kind === "scanner" ? 90 : 270;
  for (const { cap, pct } of ctx.pctPanTilt) {
    const range = cap.type === "Pan" ? defPan : defTilt;
    cap.angle = [pct[0] * range, pct[1] * range];
    if (cap.type === "Pan") panRange = Math.max(panRange, Math.abs(cap.angle[1] - cap.angle[0]));
    else tiltRange = Math.max(tiltRange, Math.abs(cap.angle[1] - cap.angle[0]));
  }
  if (feat.pan && panRange <= 0) panRange = defPan;
  if (feat.tilt && tiltRange <= 0) tiltRange = defTilt;

  // ---------------------------------------------------------------- physical
  const lens = isObj(phys.lens) ? phys.lens : {};
  let beam: [number, number];
  if (Array.isArray(lens.degreesMinMax) && lens.degreesMinMax.length === 2) {
    const a = Number(lens.degreesMinMax[0]) || 0;
    const b = Number(lens.degreesMinMax[1]) || 0;
    beam = [Math.min(a, b), Math.max(a, b)];
    if (beam[1] <= 0) beam = [KIND_BEAM[kind], KIND_BEAM[kind]];
    else if (beam[0] <= 0) beam[0] = Math.min(beam[1], Math.max(0.5, beam[1] * 0.5));
  } else if (zoomMax > 0 && Number.isFinite(zoomMin)) {
    beam = [Math.max(0.5, zoomMin), zoomMax];
  } else beam = [KIND_BEAM[kind], KIND_BEAM[kind]];

  const bulb = isObj(phys.bulb) ? phys.bulb : {};
  const power = typeof phys.power === "number" && phys.power > 0 ? phys.power : undefined;
  const physical: FixturePhysical = {
    dims: dimsOk ? (dimsRaw as [number, number, number]) : KIND_DIMS[kind],
    beamAngle: beam,
    panRange: feat.pan ? panRange : 0,
    tiltRange: feat.tilt ? tiltRange : 0,
    source: inferSource(str(bulb.type), kind, categories),
    output: power ? clamp(power / 120, 0.2, 4) : 1,
  };
  if (typeof phys.weight === "number") physical.weight = phys.weight;
  if (power) physical.power = power;

  const profile: FixtureProfile = {
    id,
    manufacturer: manufacturerFromId(id, j),
    name: str(j.name) ?? id,
    categories,
    kind,
    physical,
    wheels,
    modes,
    movable: modes.some((m) => {
      let p = false, t = false;
      for (const c of m.channels) for (const cap of c.capabilities) {
        if (cap.type === "Pan") p = true;
        else if (cap.type === "Tilt") t = true;
      }
      return p && t;
    }),
  };
  const sn = str(j.shortName);
  if (sn) profile.shortName = sn;
  if (mx) profile.matrix = mx.info;
  return profile;
}

function inferSource(bulb: string | undefined, kind: VisualKind, categories: string[]): LightSource {
  if (kind === "smoke" || kind === "hazer" || kind === "fan" || kind === "screen") return "none";
  if (kind === "laser" || categories.includes("Laser")) return "laser";
  if (bulb) {
    if (/led|cob/i.test(bulb)) return "led";
    if (/halogen|tungsten|incandescent|quartz|par ?\d+|\bgx|\bgy|hpl|\bfel\b|\bcp\d+/i.test(bulb)) return "halogen";
    if (/msd|msr|hmi|hri|hid|metal|discharge|platinum|osram|philips|\blamp|sirius|\d+r\b|arc|xenon|plasma/i.test(bulb)) return "discharge";
  }
  if (kind === "dimmer") return "halogen";
  return "led";
}

function inferKind(j: Json, categories: string[], f: Features, mx: MatrixModel | undefined, dims: [number, number, number] | undefined, name: string): VisualKind {
  const nev = isObj(j.neveal) ? j.neveal : undefined;
  const forced = nev ? str(nev.kind) : undefined;
  if (forced && (KINDS as readonly string[]).includes(forced)) return forced as VisualKind;
  if (f.media) return "screen";
  const pixels = mx ? mx.keys.length : 0;
  const oneD = mx ? [mx.count[0] > 1, mx.count[1] > 1, mx.count[2] > 1].filter(Boolean).length <= 1 : false;
  const wide = dims ? dims[0] >= 0.5 && dims[0] >= 3 * Math.max(dims[1], dims[2]) : false;
  // a moving body wins over any other category listed first (e.g. ["Strobe", "Moving Head"])
  if (f.pan && f.tilt) {
    if (categories.includes("Moving Head")) return "moving-head";
    if (categories.includes("Scanner") || categories.includes("Barrel Scanner")) return "scanner";
  }
  for (const c of categories) {
    switch (c) {
      case "Moving Head": return "moving-head";
      case "Scanner":
      case "Barrel Scanner": return "scanner";
      case "Laser": return "laser";
      case "Smoke": return f.haze ? "hazer" : "smoke";
      case "Hazer": return "hazer";
      case "Fan": return "fan";
      case "Pixel Bar": return "pixel-bar";
      case "Matrix": return pixels > 1 && oneD ? "pixel-bar" : "matrix";
      case "Flower": return "flower";
      case "Effect":
        if (f.pan && f.tilt) return "moving-head";
        if (f.rotation || /derby|flower|moon|beam|gobo|centre|center|ball|galax/i.test(name)) return "flower";
        return "flower";
      case "Strobe": return "strobe";
      case "Blinder": return "blinder";
      case "Dimmer":
        if (f.emitters || f.colorWheel) continue;
        return "dimmer";
      case "Color Changer":
        if (pixels > 1) return oneD ? "pixel-bar" : "matrix";
        if (f.pan && f.tilt) return "moving-head";
        return wide ? "wash-bar" : "par";
      default:
        continue;
    }
  }
  if (f.pan && f.tilt) return "moving-head";
  if (f.fog) return f.haze ? "hazer" : "smoke";
  if (pixels > 1) return oneD ? "pixel-bar" : "matrix";
  if (f.emitters) return wide ? "wash-bar" : "par";
  if (f.intensity && f.maxChannels <= 2) return "dimmer";
  return "generic";
}
