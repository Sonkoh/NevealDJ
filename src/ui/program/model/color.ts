/** Colour helpers for the programmer UI. Logical ColorR/G/B are LINEAR 0..1; UI pickers work in sRGB. */

export type RGB = [number, number, number];

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
export function linearToSrgb(c: number): number {
  const v = c <= 0 ? 0 : c >= 1 ? 1 : c;
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

export function hsvToRgb(h: number, s: number, v: number): RGB {
  const hh = ((h % 360) + 360) % 360 / 60;
  const i = Math.floor(hh);
  const f = hh - i;
  const p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f));
  switch (i) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return [h, max <= 0 ? 0 : d / max, max];
}

const hx = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0");
export function rgbToHex(r: number, g: number, b: number): string {
  return "#" + hx(r) + hx(g) + hx(b);
}
export function hexToRgb(hex: string): RGB | null {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

/** linear RGB (logical) -> css hex for display */
export function linearToCss(r: number, g: number, b: number): string {
  return rgbToHex(linearToSrgb(r), linearToSrgb(g), linearToSrgb(b));
}
/** sRGB picker colour -> linear logical */
export function srgbToLinearRgb(c: RGB): RGB {
  return [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];
}
export function linearToSrgbRgb(c: RGB): RGB {
  return [linearToSrgb(c[0]), linearToSrgb(c[1]), linearToSrgb(c[2])];
}

/** approximate sRGB colour of a black body at `k` Kelvin (Tanner Helland) */
export function kelvinToRgb(k: number): RGB {
  const t = Math.max(1000, Math.min(40000, k)) / 100;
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
  const c = (v: number) => Math.max(0, Math.min(255, v)) / 255;
  return [c(r), c(g), c(b)];
}

/** quick gel / common colour swatches (sRGB hex) */
export const GELS: { key: string; hex: string }[] = [
  { key: "red", hex: "#ff0000" },
  { key: "orange", hex: "#ff6a00" },
  { key: "amber", hex: "#ffb000" },
  { key: "yellow", hex: "#ffff00" },
  { key: "lime", hex: "#a0ff00" },
  { key: "green", hex: "#00ff00" },
  { key: "cyan", hex: "#00ffff" },
  { key: "lightBlue", hex: "#5fb4ff" },
  { key: "blue", hex: "#0000ff" },
  { key: "congo", hex: "#3a00ff" },
  { key: "lavender", hex: "#b07cff" },
  { key: "magenta", hex: "#ff00ff" },
  { key: "pink", hex: "#ff4fa0" },
  { key: "warmWhite", hex: "#ffd7a0" },
  { key: "white", hex: "#ffffff" },
  { key: "coldWhite", hex: "#dbe8ff" },
];
