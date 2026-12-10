/**
 * Media FX (GLSL). Each FX defines `vec4 fx(vec2 uv)` sampling the input through `vec4 src(vec2 uv)`
 * (provided by the pass: a layer's crossfaded source or the composed screen). Amount uniform: uAmt 0..1
 * (0 = passthrough). uTime = wall time in seconds.
 */
export interface FxDef {
  id: string;
  /** output changes over time even for a static input */
  animated: boolean;
  glsl: string;
}

export const FX: FxDef[] = [
  { id: "none", animated: false, glsl: `vec4 fx(vec2 uv) { return src(uv); }` },
  {
    id: "hue",
    animated: false,
    glsl: /* glsl */ `
vec4 fx(vec2 uv) {
  vec4 c = src(uv);
  vec3 h = rgb2hsv(c.rgb); h.x = fract(h.x + uAmt);
  return vec4(hsv2rgb(h), c.a);
}`,
  },
  {
    id: "kaleido",
    animated: true,
    glsl: /* glsl */ `
vec4 fx(vec2 uv) {
  if (uAmt < 0.005) return src(uv);
  float asp = uRes.x / uRes.y;
  vec2 p = (uv - 0.5) * vec2(asp, 1.0);
  float seg = 3.0 + floor(uAmt * 9.0);
  float r = length(p);
  float a = atan(p.y, p.x) + uTime * 0.15;
  float s = TAU / seg;
  a = mod(a, s); a = abs(a - s * 0.5);
  vec2 q = vec2(cos(a), sin(a)) * r;
  return src(q / vec2(asp, 1.0) + 0.5);
}`,
  },
  {
    id: "mirror",
    animated: false,
    glsl: /* glsl */ `
vec4 fx(vec2 uv) {
  if (uAmt < 0.005) return src(uv);
  vec2 q = uv;
  q.x = q.x > 0.5 ? 1.0 - q.x : q.x;
  if (uAmt > 0.5) q.y = q.y > 0.5 ? 1.0 - q.y : q.y;
  return src(q);
}`,
  },
  {
    id: "pixelate",
    animated: false,
    glsl: /* glsl */ `
vec4 fx(vec2 uv) {
  if (uAmt < 0.005) return src(uv);
  float cells = mix(uRes.y, 6.0, pow(uAmt, 0.35));
  vec2 n = vec2(cells * uRes.x / uRes.y, cells);
  return src((floor(uv * n) + 0.5) / n);
}`,
  },
  {
    id: "rgbsplit",
    animated: true,
    glsl: /* glsl */ `
vec4 fx(vec2 uv) {
  if (uAmt < 0.005) return src(uv);
  vec2 o = vec2(uAmt * 0.035 * (1.0 + 0.3 * sin(uTime * 3.0)), uAmt * 0.008 * cos(uTime * 2.3));
  vec4 c = src(uv);
  return vec4(src(uv + o).r, c.g, src(uv - o).b, c.a);
}`,
  },
  {
    id: "strobe",
    animated: true,
    glsl: /* glsl */ `
vec4 fx(vec2 uv) {
  vec4 c = src(uv);
  if (uAmt < 0.005) return c;
  float hz = 1.0 + uAmt * 19.0;
  float on = step(fract(uTime * hz), 0.35);
  return vec4(c.rgb * on, c.a);
}`,
  },
  {
    id: "invert",
    animated: false,
    glsl: /* glsl */ `
vec4 fx(vec2 uv) { vec4 c = src(uv); return vec4(mix(c.rgb, 1.0 - c.rgb, uAmt), c.a); }`,
  },
  {
    id: "blur",
    animated: false,
    glsl: /* glsl */ `
vec4 fx(vec2 uv) {
  if (uAmt < 0.005) return src(uv);
  vec2 r = vec2(uAmt * 0.02) * vec2(uRes.y / uRes.x, 1.0);
  vec4 s = src(uv) * 0.2;
  s += (src(uv + vec2(r.x, 0.0)) + src(uv - vec2(r.x, 0.0)) + src(uv + vec2(0.0, r.y)) + src(uv - vec2(0.0, r.y))) * 0.12;
  s += (src(uv + r) + src(uv - r) + src(uv + vec2(r.x, -r.y)) + src(uv + vec2(-r.x, r.y))) * 0.08;
  return s;
}`,
  },
  {
    id: "edge",
    animated: true,
    glsl: /* glsl */ `
vec4 fx(vec2 uv) {
  vec4 c = src(uv);
  if (uAmt < 0.005) return c;
  vec2 px = 1.5 / uRes;
  float l = dot(src(uv - vec2(px.x, 0.0)).rgb, vec3(0.333));
  float r = dot(src(uv + vec2(px.x, 0.0)).rgb, vec3(0.333));
  float d = dot(src(uv - vec2(0.0, px.y)).rgb, vec3(0.333));
  float u = dot(src(uv + vec2(0.0, px.y)).rgb, vec3(0.333));
  float e = clamp(length(vec2(r - l, u - d)) * 4.0, 0.0, 1.0);
  vec3 glow = hsv2rgb(vec3(fract(uTime * 0.1 + uv.x * 0.3), 0.8, 1.0)) * e * 1.5;
  return vec4(mix(c.rgb, c.rgb * 0.25 + glow, uAmt), c.a);
}`,
  },
];

export const FX_INDEX: Map<string, number> = new Map(FX.map((f, i) => [f.id, i]));

export function fxIndex(id: string | undefined): number {
  return (id && FX_INDEX.get(id)) || 0;
}
