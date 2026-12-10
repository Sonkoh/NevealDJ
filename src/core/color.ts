/**
 * Colour helpers shared by the codec, the engine and the UI.
 *
 * Conventions:
 *  - All colours are LINEAR RGB, roughly 0..1 per channel (sRGB hex strings are converted with the
 *    sRGB transfer function).
 *  - Hot-path helpers never allocate: they write into caller-provided typed arrays at an offset.
 *  - The additive emitter solver and the nearest-palette search are compiled once (per emitter set
 *    / per palette) and then evaluated per tick without allocation.
 */

// ------------------------------------------------------------------------------------------------
// sRGB <-> linear
// ------------------------------------------------------------------------------------------------

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearToSrgb(c: number): number {
  if (c <= 0) return 0;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** Parse "#rrggbb" / "#rgb" into linear RGB written at out[off..off+2]. Invalid input -> white. */
export function hexToLinear(hex: string, out: ArrayLike<number> & { [i: number]: number }, off = 0): void {
  let h = hex.trim();
  if (h.charAt(0) === "#") h = h.slice(1);
  if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
  const n = parseInt(h, 16);
  if (h.length !== 6 || !Number.isFinite(n)) {
    out[off] = 1;
    out[off + 1] = 1;
    out[off + 2] = 1;
    return;
  }
  out[off] = srgbToLinear(((n >> 16) & 255) / 255);
  out[off + 1] = srgbToLinear(((n >> 8) & 255) / 255);
  out[off + 2] = srgbToLinear((n & 255) / 255);
}

/** Linear RGB (0..1) -> "#rrggbb" (allocates a string; UI use only). */
export function linearToHex(r: number, g: number, b: number): string {
  const c = (v: number) => {
    const s = Math.round(Math.min(1, Math.max(0, linearToSrgb(v))) * 255);
    return (s < 16 ? "0" : "") + s.toString(16);
  };
  return "#" + c(r) + c(g) + c(b);
}

// ------------------------------------------------------------------------------------------------
// Colour temperature
// ------------------------------------------------------------------------------------------------

/**
 * Black-body approximation (Tanner Helland fit) -> linear RGB normalised so the max channel = 1.
 * Valid ~1000K..40000K. Written at out[off..off+2].
 */
export function kelvinToRgb(kelvin: number, out: ArrayLike<number> & { [i: number]: number }, off = 0): void {
  const t = Math.min(40000, Math.max(1000, kelvin)) / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  r = srgbToLinear(Math.min(255, Math.max(0, r)) / 255);
  g = srgbToLinear(Math.min(255, Math.max(0, g)) / 255);
  b = srgbToLinear(Math.min(255, Math.max(0, b)) / 255);
  const m = Math.max(r, g, b, 1e-6);
  out[off] = r / m;
  out[off + 1] = g / m;
  out[off + 2] = b / m;
}

// ------------------------------------------------------------------------------------------------
// HSV
// ------------------------------------------------------------------------------------------------

/** RGB -> HSV (h 0..1, s 0..1, v = max channel), written at out[off..off+2]. */
export function rgbToHsv(r: number, g: number, b: number, out: ArrayLike<number> & { [i: number]: number }, off = 0): void {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-9) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  out[off] = h;
  out[off + 1] = max > 1e-9 ? d / max : 0;
  out[off + 2] = max;
}

/** HSV (h 0..1 wraps, s 0..1, v) -> RGB written at out[off..off+2]. */
export function hsvToRgb(h: number, s: number, v: number, out: ArrayLike<number> & { [i: number]: number }, off = 0): void {
  h = h - Math.floor(h);
  const i = Math.floor(h * 6);
  const f = h * 6 - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  let r: number, g: number, b: number;
  switch (i % 6) {
    case 0: r = v; g = t; b = p; break;
    case 1: r = q; g = v; b = p; break;
    case 2: r = p; g = v; b = t; break;
    case 3: r = p; g = q; b = v; break;
    case 4: r = t; g = p; b = v; break;
    default: r = v; g = p; b = q; break;
  }
  out[off] = r;
  out[off + 1] = g;
  out[off + 2] = b;
}

// ------------------------------------------------------------------------------------------------
// Emitters
// ------------------------------------------------------------------------------------------------

/** OFL ColorIntensity colour names. */
export type EmitterName =
  | "Red" | "Green" | "Blue" | "Cyan" | "Magenta" | "Yellow" | "Amber" | "White"
  | "Warm White" | "Cold White" | "UV" | "Lime" | "Indigo";

const EMITTER_HEX: Record<string, string> = {
  Red: "#ff0000",
  Green: "#00ff00",
  Blue: "#0000ff",
  Cyan: "#00ffff",
  Magenta: "#ff00ff",
  Yellow: "#ffff00",
  Amber: "#ffbf00",
  Lime: "#bfff00",
  Indigo: "#4b0082",
  UV: "#3a0080",
};

/**
 * Linear RGB contribution of a fully-on emitter (max channel normalised to 1).
 * Unknown names -> white.
 */
export function emitterColor(name: string, out: ArrayLike<number> & { [i: number]: number }, off = 0): void {
  if (name === "White") {
    out[off] = 1; out[off + 1] = 1; out[off + 2] = 1;
    return;
  }
  if (name === "Warm White") return kelvinToRgb(3000, out, off);
  if (name === "Cold White") return kelvinToRgb(6500, out, off);
  const hex = EMITTER_HEX[name];
  if (!hex) {
    out[off] = 1; out[off + 1] = 1; out[off + 2] = 1;
    return;
  }
  hexToLinear(hex, out, off);
  const m = Math.max(out[off], out[off + 1], out[off + 2], 1e-6);
  out[off] /= m;
  out[off + 1] /= m;
  out[off + 2] /= m;
}

/** Extraction priority tier: lower first. Whites first (max brightness), then amber/lime, ... */
function emitterTier(name: string): number {
  switch (name) {
    case "White": case "Warm White": case "Cold White": return 0;
    case "Amber": case "Lime": return 1;
    case "Cyan": case "Magenta": case "Yellow": return 2;
    case "Red": case "Green": case "Blue": return 3;
    default: return 4;
  }
}

/**
 * Additive colour solver for an arbitrary emitter set. Compile once per emitter set; `solve` is
 * allocation free. Greedy extraction by tier: whites (the most efficient emitters) are extracted
 * first, then amber / lime, secondary emitters, primaries, then anything else (indigo...).
 * Within a tier the emitter that can take the largest share of the remaining colour goes first.
 * The result reproduces the target as closely as the emitter gamut allows (sum of emitters ≈ target).
 * UV is never part of the solve (it is driven by its own attribute).
 */
export class EmitterSolver {
  readonly names: readonly string[];
  /** emitter colours, 3 per emitter */
  readonly colors: Float32Array;
  private readonly tiers: Uint8Array;
  private readonly used: Uint8Array;
  private readonly maxTier: number;

  constructor(names: readonly string[]) {
    this.names = names;
    this.colors = new Float32Array(names.length * 3);
    this.tiers = new Uint8Array(names.length);
    this.used = new Uint8Array(names.length);
    let mt = 0;
    for (let i = 0; i < names.length; i++) {
      emitterColor(names[i], this.colors, i * 3);
      this.tiers[i] = names[i] === "UV" ? 255 : emitterTier(names[i]);
      if (this.tiers[i] !== 255 && this.tiers[i] > mt) mt = this.tiers[i];
    }
    this.maxTier = mt;
  }

  /**
   * Solve emitter levels (0..1) for target linear RGB; writes `names.length` values at out[off..].
   * UV slots get 0.
   */
  solve(r: number, g: number, b: number, out: Float32Array, off = 0): void {
    const n = this.names.length;
    const c = this.colors;
    const used = this.used;
    used.fill(0);
    let rr = r > 0 ? r : 0;
    let rg = g > 0 ? g : 0;
    let rb = b > 0 ? b : 0;
    for (let i = 0; i < n; i++) out[off + i] = 0;
    for (let tier = 0; tier <= this.maxTier; tier++) {
      for (;;) {
        let best = -1;
        let bestLevel = 0;
        let bestYield = 0;
        for (let i = 0; i < n; i++) {
          if (used[i] || this.tiers[i] !== tier) continue;
          const cr = c[i * 3], cg = c[i * 3 + 1], cb = c[i * 3 + 2];
          // max level so that no channel of the residual goes negative
          let level = 1;
          if (cr > 1e-4) level = Math.min(level, rr / cr);
          if (cg > 1e-4) level = Math.min(level, rg / cg);
          if (cb > 1e-4) level = Math.min(level, rb / cb);
          if (level < 0) level = 0;
          const y = level * (cr + cg + cb);
          if (best < 0 || y > bestYield) {
            best = i;
            bestLevel = level;
            bestYield = y;
          }
        }
        if (best < 0) break;
        used[best] = 1;
        // all emitters with the same name share the level
        out[off + best] = bestLevel;
        rr -= bestLevel * c[best * 3];
        rg -= bestLevel * c[best * 3 + 1];
        rb -= bestLevel * c[best * 3 + 2];
        if (rr < 0) rr = 0;
        if (rg < 0) rg = 0;
        if (rb < 0) rb = 0;
      }
    }
  }
}

// ------------------------------------------------------------------------------------------------
// CMY (subtractive)
// ------------------------------------------------------------------------------------------------

/** Subtractive CMY flag levels for a target colour (white lamp). out[off..off+2] = C, M, Y (0..1). */
export function solveCmy(r: number, g: number, b: number, out: Float32Array, off = 0): void {
  out[off] = 1 - Math.min(1, Math.max(0, r));
  out[off + 1] = 1 - Math.min(1, Math.max(0, g));
  out[off + 2] = 1 - Math.min(1, Math.max(0, b));
}

// ------------------------------------------------------------------------------------------------
// Nearest palette colour (colour wheels, colour presets)
// ------------------------------------------------------------------------------------------------

/**
 * Perceptual-ish palette matcher. Compare hue (weighted by both saturations, so hue does not matter
 * for greys) and saturation of brightness-normalised colours. Brightness is ignored on purpose:
 * dimming is done by the dimmer, a dark-red request should still pick the red filter.
 */
export class PaletteMatcher {
  readonly count: number;
  private readonly hsv: Float32Array;
  private readonly scratch = new Float32Array(3);

  /** palette: linear RGB, 3 floats per entry */
  constructor(palette: Float32Array) {
    this.count = Math.floor(palette.length / 3);
    this.hsv = new Float32Array(this.count * 3);
    for (let i = 0; i < this.count; i++) {
      const r = palette[i * 3], g = palette[i * 3 + 1], b = palette[i * 3 + 2];
      rgbToHsv(r, g, b, this.hsv, i * 3);
    }
  }

  /** index of the nearest palette entry (-1 if empty). Black targets return -1. */
  nearest(r: number, g: number, b: number): number {
    if (this.count === 0) return -1;
    const s = this.scratch;
    rgbToHsv(r, g, b, s, 0);
    if (s[2] < 1e-5) return -1;
    const th = s[0], ts = s[1];
    let best = -1;
    let bestD = Infinity;
    const p = this.hsv;
    for (let i = 0; i < this.count; i++) {
      const ph = p[i * 3], ps = p[i * 3 + 1], pv = p[i * 3 + 2];
      if (pv < 1e-5) continue; // never pick black / closed by colour
      let dh = Math.abs(th - ph);
      if (dh > 0.5) dh = 1 - dh;
      dh *= 2; // 0..1
      const w = Math.sqrt(ts * ps);
      const ds = ts - ps;
      const d = dh * dh * w * 3 + ds * ds;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }
}

/** Common colour names -> hex, used when wheel slots / presets have no colour data. */
const NAMED: Record<string, string> = {
  red: "#ff0000", "deep red": "#c00000", "dark red": "#a00000", "light red": "#ff4040",
  green: "#00ff00", "light green": "#80ff80", "dark green": "#008000", "deep green": "#00a000",
  blue: "#0000ff", "light blue": "#4080ff", "dark blue": "#0000a0", "deep blue": "#0010c0", "congo blue": "#200080",
  cyan: "#00ffff", turquoise: "#00e0c0", aqua: "#00ffff", teal: "#008080",
  magenta: "#ff00ff", pink: "#ff70b0", purple: "#8000ff", violet: "#8000ff", lavender: "#b080ff", lilac: "#c080ff",
  yellow: "#ffff00", amber: "#ffbf00", orange: "#ff8000", gold: "#ffc000",
  white: "#ffffff", uv: "#3a0080", "ultra violet": "#3a0080", "ultraviolet": "#3a0080", "black light": "#3a0080",
  cto: "#ffc080", ctb: "#c0d8ff", "warm white": "#ffd8a0", "cold white": "#f0f4ff",
  lime: "#bfff00", "light pink": "#ffc0d0", "light yellow": "#ffff80", "dark yellow": "#e0c000",
  indigo: "#4b0082", salmon: "#ff8070", rose: "#ff4080", brown: "#804000", mint: "#80ffc0",
};

/**
 * Best-effort colour from a free text name (e.g. "Dark Blue", "CTO 3200", "Red/Green"). Returns true
 * and writes linear RGB if something was recognised.
 */
export function colorFromName(name: string, out: ArrayLike<number> & { [i: number]: number }, off = 0): boolean {
  const n = name.toLowerCase().trim();
  if (NAMED[n]) {
    hexToLinear(NAMED[n], out, off);
    return true;
  }
  // longest matching key contained in the name
  let bestKey = "";
  for (const k in NAMED) if (k.length > bestKey.length && n.includes(k)) bestKey = k;
  if (bestKey) {
    hexToLinear(NAMED[bestKey], out, off);
    return true;
  }
  const km = /(\d{4,5})\s*k\b/.exec(n);
  if (km) {
    kelvinToRgb(Number(km[1]), out, off);
    return true;
  }
  return false;
}
