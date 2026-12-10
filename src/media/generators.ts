/**
 * Procedural media generators (GLSL fragment shaders with parameters).
 * Each generator defines `vec4 gen(vec2 uv)` (uv 0..1, origin bottom-left) using:
 *   uRes (px), uTime (clip time s, speed scaled), uBeat (global beats), uP[8] numeric params,
 *   uC[3] colour params (sRGB 0..1), uTex/uTexAspect (text canvas for text generators).
 * Output colours are display-referred (sRGB) with straight alpha (alpha < 1 = transparent for overlays).
 */
import type { MediaItem } from "../show/types.ts";

export interface GenParamDef {
  key: string;
  type: "number" | "color" | "text" | "select";
  def: number | string;
  min?: number;
  max?: number;
  step?: number;
  /** numeric -> index in uP[], color -> index in uC[] */
  slot?: number;
  options?: { value: number; label: string /* i18n key */ }[];
}

export interface GeneratorDef {
  id: string;
  params: GenParamDef[];
  /** GLSL source defining vec4 gen(vec2 uv) */
  frag: string;
  /** true when the output changes over time for these params (static ones are rendered only on change) */
  animated(p: ResolvedParams): boolean;
  /** text generators: string drawn into the text canvas (recomputed every frame, canvas redrawn on change) */
  text?(p: ResolvedParams, clipTime: number): string;
}

export interface ResolvedParams {
  nums: Float32Array; // 8
  cols: Float32Array; // 9
  text: string;
  get(key: string): number;
}

const C = (slot: number, def: string, key: string): GenParamDef => ({ key, type: "color", def, slot });
const N = (slot: number, key: string, def: number, min: number, max: number, step = 0.01): GenParamDef => ({ key, type: "number", def, min, max, step, slot });

const TEXT_FRAG = /* glsl */ `
vec4 gen(vec2 uv) {
  float asp = uRes.x / uRes.y;
  float th = clamp(uP[1], 0.02, 1.0);
  float tw = th * uTexAspect / asp;
  if (uP[0] == 0.0 && tw > 0.96) { th *= 0.96 / tw; tw = 0.96; }
  float lx;
  if (uP[0] == 0.0) lx = uv.x - 0.5 + tw * 0.5;
  else { float period = tw + 0.25; lx = mod(uv.x + uTime * uP[0], period); }
  float ly = (uv.y - (uP[3] - th * 0.5)) / th;
  float m = 0.0;
  if (lx >= 0.0 && lx <= tw && ly >= 0.0 && ly <= 1.0) m = texture(uTex, vec2(lx / tw, ly)).a;
  return vec4(mix(uC[1], uC[0], m), mix(uP[2], 1.0, m));
}`;

export const GENERATORS: GeneratorDef[] = [
  {
    id: "solid",
    params: [C(0, "#ff2a6d", "color")],
    frag: `vec4 gen(vec2 uv) { return vec4(uC[0], 1.0); }`,
    animated: () => false,
  },
  {
    id: "gradient",
    params: [C(0, "#7c5cff", "color1"), C(1, "#22d3ee", "color2"), N(0, "angle", 90, 0, 360, 1), N(1, "speed", 0, -2, 2), { key: "radial", type: "select", def: 0, slot: 2, options: [{ value: 0, label: "media.opt.linear" }, { value: 1, label: "media.opt.radial" }] }],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  vec2 p = uv - 0.5; p.x *= uRes.x / uRes.y;
  float t;
  if (uP[2] > 0.5) t = length(p) * 2.0;
  else { float a = radians(uP[0]); t = dot(p, vec2(cos(a), sin(a))) + 0.5; }
  t -= uTime * uP[1];
  float f = 1.0 - abs(fract(t * 0.5) * 2.0 - 1.0);
  return vec4(mix(uC[0], uC[1], smoothstep(0.0, 1.0, f)), 1.0);
}`,
    animated: (p) => p.get("speed") !== 0,
  },
  {
    id: "plasma",
    params: [C(0, "#ff00aa", "color1"), C(1, "#2200ff", "color2"), C(2, "#00ffd5", "color3"), N(0, "speed", 0.6, 0, 4), N(1, "scale", 1, 0.1, 5), N(2, "rainbow", 0, 0, 1)],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0) * uP[1] * 6.0;
  float t = uTime * uP[0];
  float v = sin(p.x + t) + sin(p.y * 1.3 + t * 1.1) + sin((p.x + p.y) * 0.7 + t * 0.7) + sin(length(p + vec2(sin(t * 0.3) * 3.0, cos(t * 0.4) * 3.0)) + t);
  v = clamp(v * 0.2 + 0.5, 0.0, 1.0);
  vec3 pal = v < 0.5 ? mix(uC[0], uC[1], v * 2.0) : mix(uC[1], uC[2], v * 2.0 - 1.0);
  vec3 rb = hsv2rgb(vec3(v * 1.5 + t * 0.05, 0.85, 1.0));
  return vec4(mix(pal, rb, uP[2]), 1.0);
}`,
    animated: (p) => p.get("speed") !== 0,
  },
  {
    id: "clouds",
    params: [C(0, "#05040f", "color1"), C(1, "#8f7bff", "color2"), N(0, "scale", 1, 0.1, 5), N(1, "speed", 0.3, 0, 3), N(2, "contrast", 0.4, 0, 1)],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0) * uP[0] * 4.0;
  float t = uTime * uP[1];
  float n = fbm(p + vec2(t * 0.6, t * 0.2) + fbm(p * 0.5 - t * 0.15) * 1.5);
  n = clamp((n - 0.5) * (1.0 + uP[2] * 4.0) + 0.5, 0.0, 1.0);
  return vec4(mix(uC[0], uC[1], n), 1.0);
}`,
    animated: (p) => p.get("speed") !== 0,
  },
  {
    id: "bars",
    params: [C(0, "#ffffff", "color1"), C(1, "#000000", "color2"), N(0, "count", 6, 1, 64, 1), N(1, "width", 0.3, 0.02, 1), N(2, "speed", 0.5, -4, 4), N(3, "angle", 0, 0, 360, 1), N(4, "softness", 0.05, 0, 1)],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  vec2 p = uv - 0.5; p.x *= uRes.x / uRes.y;
  float a = radians(uP[3]);
  float x = dot(p, vec2(cos(a), sin(a)));
  float f = fract(x * uP[0] - uTime * uP[2]);
  float e = max(uP[4] * 0.5 * uP[1], 0.002);
  float m = smoothstep(0.0, e, f) * (1.0 - smoothstep(uP[1] - e, uP[1], f));
  return vec4(mix(uC[1], uC[0], m), 1.0);
}`,
    animated: (p) => p.get("speed") !== 0,
  },
  {
    id: "checker",
    params: [C(0, "#ffffff", "color1"), C(1, "#000000", "color2"), N(0, "cells", 6, 1, 64, 1), N(1, "speed", 0, -4, 4), { key: "beatFlip", type: "select", def: 1, slot: 2, options: [{ value: 0, label: "media.opt.off" }, { value: 1, label: "media.opt.on" }] }],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  vec2 p = uv * vec2(uRes.x / uRes.y, 1.0) * uP[0] + vec2(uTime * uP[1], 0.0);
  float c = mod(floor(p.x) + floor(p.y), 2.0);
  if (uP[2] > 0.5) c = mod(c + floor(uBeat), 2.0);
  return vec4(mix(uC[1], uC[0], c), 1.0);
}`,
    animated: (p) => p.get("speed") !== 0 || p.get("beatFlip") > 0.5,
  },
  {
    id: "pulse",
    params: [C(0, "#00e5ff", "color1"), C(1, "#000000", "color2"), N(0, "rings", 2, 0.5, 12, 0.5), N(1, "perBeat", 1, 0.25, 4, 0.25), N(2, "width", 0.3, 0.02, 1), N(3, "fade", 0.5, 0, 1)],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float r = length(p) * 2.0;
  float f = fract(r * uP[0] - uBeat * uP[1]);
  float m = exp(-f * (2.0 + 30.0 * (1.0 - uP[2])));
  m *= 1.0 - smoothstep(0.3, 2.0, r) * uP[3];
  return vec4(mix(uC[1], uC[0], clamp(m, 0.0, 1.0)), 1.0);
}`,
    animated: () => true,
  },
  {
    id: "tunnel",
    params: [C(0, "#ff7b00", "color1"), C(1, "#1a0033", "color2"), N(0, "speed", 1, -4, 4), N(1, "twist", 0.5, -3, 3), N(2, "segments", 8, 1, 32, 1)],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float r = length(p) + 1e-3;
  float a = atan(p.y, p.x) / TAU;
  float z = 0.3 / r + uTime * uP[0];
  float ang = a + z * uP[1] * 0.2;
  float chk = mod(floor(z * 4.0) + floor(ang * uP[2]), 2.0);
  vec3 col = mix(uC[1], uC[0], chk) * smoothstep(0.0, 0.45, r);
  return vec4(col, 1.0);
}`,
    animated: (p) => p.get("speed") !== 0,
  },
  {
    id: "starfield",
    params: [C(0, "#ffffff", "color1"), C(1, "#000008", "color2"), N(0, "speed", 1, 0, 6), N(1, "density", 0.5, 0.05, 1), N(2, "bgAlpha", 1, 0, 1)],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float acc = 0.0;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float z = fract(fi * 0.2 + uTime * uP[0] * 0.08);
    float sc = mix(24.0, 1.5, z);
    vec2 q = p * sc + fi * 13.1;
    vec2 id = floor(q); vec2 f = fract(q) - 0.5;
    vec2 h = hash22(id + fi * 7.0);
    if (h.x < uP[1]) {
      vec2 o = (h - 0.5) * 0.6;
      float d = length(f - o);
      float s = smoothstep(0.04 + 0.12 * z, 0.0, d) * smoothstep(0.0, 0.3, z) * (1.0 - smoothstep(0.85, 1.0, z));
      acc += s;
    }
  }
  acc = clamp(acc, 0.0, 1.0);
  return vec4(mix(uC[1], uC[0], acc), mix(uP[2], 1.0, acc));
}`,
    animated: (p) => p.get("speed") !== 0,
  },
  {
    id: "spectrum",
    params: [N(0, "speed", 0.5, -4, 4), N(1, "scale", 1, 0.1, 6), N(2, "saturation", 1, 0, 1), N(3, "wave", 0.5, 0, 2), N(4, "angle", 0, 0, 360, 1)],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  vec2 p = uv - 0.5; p.x *= uRes.x / uRes.y;
  float a = radians(uP[4]);
  float x = dot(p, vec2(cos(a), sin(a)));
  float y = dot(p, vec2(-sin(a), cos(a)));
  float h = x * uP[1] + sin(y * 6.0 + uTime * uP[0] * 2.0) * uP[3] * 0.2 - uTime * uP[0] * 0.25;
  return vec4(hsv2rgb(vec3(h, uP[2], 1.0)), 1.0);
}`,
    animated: (p) => p.get("speed") !== 0,
  },
  {
    id: "marquee",
    params: [
      { key: "text", type: "text", def: "NEVEAL" },
      C(0, "#ffffff", "color1"),
      C(1, "#000000", "color2"),
      N(0, "speed", 0.25, -2, 2),
      N(1, "size", 0.5, 0.05, 1),
      N(2, "bgAlpha", 1, 0, 1),
      N(3, "posY", 0.5, 0, 1),
    ],
    frag: TEXT_FRAG,
    animated: (p) => p.get("speed") !== 0,
    text: (p) => p.text || " ",
  },
  {
    id: "clock",
    params: [
      { key: "mode", type: "select", def: 0, slot: 4, options: [{ value: 0, label: "media.opt.clock" }, { value: 1, label: "media.opt.countdown" }, { value: 2, label: "media.opt.timer" }] },
      N(5, "duration", 300, 1, 36000, 1),
      C(0, "#ffffff", "color1"),
      C(1, "#000000", "color2"),
      N(1, "size", 0.5, 0.05, 1),
      N(2, "bgAlpha", 1, 0, 1),
      N(3, "posY", 0.5, 0, 1),
    ],
    frag: TEXT_FRAG,
    animated: () => true,
    text: (p, t) => {
      const mode = p.get("mode");
      const pad = (n: number) => (n < 10 ? "0" : "") + n;
      if (mode === 0) {
        const d = new Date();
        return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
      }
      let s = mode === 1 ? Math.max(0, Math.ceil(p.get("duration") - t)) : Math.floor(t);
      const h = Math.floor(s / 3600);
      s -= h * 3600;
      const m = Math.floor(s / 60);
      s -= m * 60;
      return (h > 0 ? h + ":" + pad(m) : pad(m)) + ":" + pad(s);
    },
  },
  {
    id: "strobe",
    params: [C(0, "#ffffff", "color1"), C(1, "#000000", "color2"), N(0, "perBeat", 1, 0.25, 4, 0.25), N(1, "length", 0.25, 0.02, 1), N(2, "decay", 0.5, 0, 1)],
    frag: /* glsl */ `
vec4 gen(vec2 uv) {
  float ph = fract(uBeat * uP[0]);
  float e = ph / max(uP[1], 1e-3);
  float v = e < 1.0 ? mix(1.0, 1.0 - e, uP[2]) : 0.0;
  return vec4(mix(uC[1], uC[0], v), 1.0);
}`,
    animated: () => true,
  },
];

export const GENERATOR_BY_ID: Map<string, GeneratorDef> = new Map(GENERATORS.map((g) => [g.id, g]));

export function hexToRgb(hex: string, out: Float32Array, o: number): void {
  let h = hex.trim().replace("#", "");
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h.slice(0, 6), 16);
  if (!Number.isFinite(n)) {
    out[o] = out[o + 1] = out[o + 2] = 1;
    return;
  }
  out[o] = ((n >> 16) & 255) / 255;
  out[o + 1] = ((n >> 8) & 255) / 255;
  out[o + 2] = (n & 255) / 255;
}

/** default params object for a generator (for new media items) */
export function defaultParams(g: GeneratorDef): Record<string, number | string> {
  const r: Record<string, number | string> = {};
  for (const p of g.params) r[p.key] = p.def;
  return r;
}

/** resolve a media item's params into uniform arrays (call on change only; result is cached by the caller) */
export function resolveParams(g: GeneratorDef, params: Record<string, number | string> | undefined): ResolvedParams {
  const nums = new Float32Array(8);
  const cols = new Float32Array(9);
  let text = "";
  const vals = new Map<string, number>();
  for (const p of g.params) {
    const v = params?.[p.key] ?? p.def;
    if (p.type === "color") hexToRgb(typeof v === "string" ? v : String(p.def), cols, (p.slot ?? 0) * 3);
    else if (p.type === "text") text = String(v);
    else {
      const n = typeof v === "number" ? v : parseFloat(String(v));
      const nn = Number.isFinite(n) ? n : (p.def as number);
      vals.set(p.key, nn);
      if (p.slot != null) nums[p.slot] = nn;
    }
  }
  return { nums, cols, text, get: (k) => vals.get(k) ?? 0 };
}

export function isGenerator(m: MediaItem | null | undefined): boolean {
  return !!m && m.kind === "generator" && !!m.generator && GENERATOR_BY_ID.has(m.generator);
}
