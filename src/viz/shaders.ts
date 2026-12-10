/**
 * GLSL ES 3.00 sources (RawShaderMaterial, glslVersion GLSL3 => three prepends "#version 300 es").
 */

const P = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2DArray;
precision highp sampler3D;
`;

// ------------------------------------------------------------------------------------------------
// G-buffer
// ------------------------------------------------------------------------------------------------

export const GBUF_VS = P + /* glsl */ `
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec3 normal;
in vec4 iR0;
in vec4 iR1;
in vec4 iR2;
in vec4 iAlb;
in vec4 iEm;
out vec3 vN;
out vec3 vW;
out vec4 vAlb;
out vec4 vEm;
out float vZ;
#ifdef SCREEN
in vec2 uv;
out vec2 vUv;
#endif
void main() {
  vec4 p = vec4(position, 1.0);
  vec3 w = vec3(dot(iR0, p), dot(iR1, p), dot(iR2, p));
  vec3 c0 = vec3(iR0.x, iR1.x, iR2.x);
  vec3 c1 = vec3(iR0.y, iR1.y, iR2.y);
  vec3 c2 = vec3(iR0.z, iR1.z, iR2.z);
  vN = mat3(cross(c1, c2), cross(c2, c0), cross(c0, c1)) * normal;
  vW = w;
  vAlb = iAlb;
  vEm = iEm;
#ifdef SCREEN
  vUv = uv;
#endif
  vec4 vp = viewMatrix * vec4(w, 1.0);
  vZ = -vp.z;
  gl_Position = projectionMatrix * vp;
}
`;

export const GBUF_FS = P + /* glsl */ `
uniform vec3 uCamPos;
uniform float uGrid;
uniform float uTime;
#ifdef SCREEN
uniform sampler2D tMedia;
uniform float uHasMedia;
uniform vec3 uTint;
uniform vec2 uPixels; // LED pixel count (w, h)
in vec2 vUv;
#endif
in vec3 vN;
in vec3 vW;
in vec4 vAlb;
in vec4 vEm;
in float vZ;
layout(location = 0) out vec4 oAlb;
layout(location = 1) out vec4 oNrm;
layout(location = 2) out vec4 oEm;
layout(location = 3) out vec4 oDepth;

float gridLine(vec2 p, float spacing, float width) {
  vec2 g = abs(fract(p / spacing - 0.5) - 0.5) * spacing;
  vec2 fw = fwidth(p);
  vec2 l = 1.0 - smoothstep(vec2(width) * 0.5, vec2(width) * 0.5 + fw * 1.5, g);
  // fade out where the grid would alias
  float fade = 1.0 - smoothstep(spacing * 0.25, spacing * 0.6, max(fw.x, fw.y));
  return max(l.x, l.y) * fade;
}

#ifdef SCREEN
vec3 testPattern(vec2 uv) {
  // colour bars + moving gradient + grid, so an unassigned screen still reads as an LED wall
  float bar = floor(uv.x * 7.0);
  vec3 bars = vec3(mod(bar + 1.0, 2.0) < 1.0 ? 0.0 : 1.0, mod(floor((bar + 1.0) / 2.0), 2.0) < 1.0 ? 0.0 : 1.0, mod(floor((bar + 1.0) / 4.0), 2.0) < 1.0 ? 0.0 : 1.0);
  vec3 grad = 0.5 + 0.5 * cos(6.2831 * (uv.x * 0.7 + uTime * 0.08 + vec3(0.0, 0.33, 0.67)));
  vec3 c = uv.y > 0.32 ? bars * 0.75 : grad * 0.6;
  vec2 g = abs(fract(uv * vec2(16.0, 9.0)) - 0.5);
  c = mix(c, vec3(0.9), step(0.47, max(g.x, g.y)) * 0.6);
  float circ = abs(length((uv - 0.5) * vec2(16.0 / 9.0, 1.0)) - 0.38);
  c = mix(c, vec3(1.0), (1.0 - smoothstep(0.004, 0.01, circ)) * 0.8);
  return c * c;
}
#endif

void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  // near-black paints still reflect a little (stage blacks are ~3-5 %)
  vec3 alb = vAlb.rgb * 0.92 + 0.022;
  vec3 em = vEm.rgb;
  float matId = vEm.a;
  float sel = 0.0;
  if (matId >= 1.5) { sel = 1.0; matId -= 2.0; }
  if (matId > 0.5) {
    // floor: subtle tile variation + build-mode grid
    vec2 cell = floor(vW.xz);
    float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
    alb *= 0.92 + 0.16 * h;
    if (uGrid > 0.5) {
      float minor = gridLine(vW.xz, 1.0, 0.015);
      float major = gridLine(vW.xz, 5.0, 0.04);
      vec2 ax = abs(vW.xz);
      vec2 fw = fwidth(vW.xz);
      float axisX = 1.0 - smoothstep(0.03, 0.03 + fw.y * 1.5, ax.y);
      float axisZ = 1.0 - smoothstep(0.03, 0.03 + fw.x * 1.5, ax.x);
      alb = mix(alb, vec3(0.16, 0.17, 0.2), minor * 0.5);
      alb = mix(alb, vec3(0.3, 0.32, 0.38), major * 0.8);
      em += vec3(0.5, 0.06, 0.05) * axisX * 0.4 + vec3(0.05, 0.12, 0.6) * axisZ * 0.4;
    }
  }
#ifdef SCREEN
  vec3 media = uHasMedia > 0.5 ? texture(tMedia, vUv).rgb : testPattern(vUv);
  if (uHasMedia > 0.5) media = media * media; // approx sRGB -> linear
  // LED pixel structure (only visible up close)
  vec2 pp = vUv * uPixels;
  vec2 pf = abs(fract(pp) - 0.5);
  float pfw = max(fwidth(pp.x), fwidth(pp.y));
  float led = mix(1.0 - smoothstep(0.28, 0.45, max(pf.x, pf.y)) * 0.85, 1.0, smoothstep(0.25, 0.6, pfw));
  em += media * uTint * led;
  alb = vec3(0.02);
#endif
  if (sel > 0.5) {
    vec3 v = normalize(uCamPos - vW);
    float rim = 1.0 - abs(dot(n, v));
    em += vec3(1.0, 0.45, 0.08) * (0.06 + rim * rim * 1.2);
  }
  oAlb = vec4(alb, 1.0);
  oNrm = vec4(n * 0.5 + 0.5, vAlb.a);
  oEm = vec4(em, 1.0);
  oDepth = vec4(vZ, 0.0, 0.0, 1.0);
}
`;

// ------------------------------------------------------------------------------------------------
// Beam instances (shared by deferred spot lights and volumetric beams)
//  bA: pos.xyz, range      bB: dir.xyz, tanCore     bC: rgb flux (cd-ish), goboLayer
//  bD: goboAngle, facets, prismAngle, softness      bE: volumeMul, goboBlur, prismSpread, hotspot
//  bF: u.xyz (beam right axis), spare
// ------------------------------------------------------------------------------------------------

export const BEAM_VS = P + /* glsl */ `
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec4 bA;
in vec4 bB;
in vec4 bC;
in vec4 bD;
in vec4 bE;
in vec4 bF;
out vec3 vW;
flat out vec4 fA;
flat out vec4 fB;
flat out vec4 fC;
flat out vec4 fD;
flat out vec4 fE;
flat out vec3 fU;
flat out vec3 fV;
flat out vec3 fGr; // gobo rotation cos, sin, tanOuter (inflated for thin beams in the volume pass)
flat out vec2 fThin; // x: 1 = thin (inflated) beam, y: energy scale
#ifdef VOLUME
uniform vec3 uCamPos;
uniform float uPixAngle;
#endif
void main() {
  vec3 d = bB.xyz;
  vec3 u = bF.xyz;
  vec3 v = cross(d, u);
  float tanOuter = bB.w * (1.0 + (bD.y > 0.5 ? bE.z : 0.0)) * (1.0 + bD.w * 0.2) + 0.002;
  fThin = vec2(0.0, 1.0);
#ifdef VOLUME
  // keep sub-pixel beams visible at low resolution: widen to >= ~1.5 px, conserving energy
  float dc = length(bA.xyz - uCamPos);
  float tanMin = 1.6 * uPixAngle * (dc / 6.0 + 1.0);
  if (tanOuter < tanMin) {
    float r = tanOuter / tanMin;
    fThin = vec2(1.0, r * r * 3.0);
    tanOuter = tanMin;
  }
#endif
  vec3 w = bA.xyz + (d + (u * position.x + v * position.y) * tanOuter) * (position.z * bA.w);
  vW = w;
  fA = bA; fB = bB; fC = bC; fD = bD; fE = bE; fU = u; fV = v;
  fGr = vec3(cos(bD.x), sin(bD.x), tanOuter);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;

const BEAM_PROFILE = /* glsl */ `
uniform highp sampler2DArray tGobo;
in vec3 vW;
flat in vec4 fA;
flat in vec4 fB;
flat in vec4 fC;
flat in vec4 fD;
flat in vec4 fE;
flat in vec3 fU;
flat in vec3 fV;
flat in vec3 fGr;
flat in vec2 fThin;

float beamSingle(vec2 q) {
  float r2 = dot(q, q);
  float soft = fD.w;
  float lim = 1.0 + soft * 0.2;
  if (r2 >= lim * lim) return 0.0;
  float r = sqrt(r2);
  float m = 1.0 - smoothstep(1.0 - soft, lim, r);
  m *= 1.0 - fE.w * min(r2, 1.0) * 0.8;
  if (fC.w > 0.5) {
    vec2 g = vec2(fGr.x * q.x - fGr.y * q.y, fGr.y * q.x + fGr.x * q.y);
    m *= textureLod(tGobo, vec3(g * 0.5 + 0.5, fC.w), fE.y).r;
  }
  return m;
}

float beamProfile(vec2 q) {
  // single exit point: early returns + loop breaks trigger an HLSL "uninitialized variable" warning on ANGLE/D3D
  int n = clamp(int(fD.y + 0.5), 1, 8);
  float r = 0.0;
  if (n < 2) {
    r = beamSingle(q);
  } else {
    float s = 0.0;
    float stp = 6.2831853 / float(n);
    for (int i = 0; i < 8; i++) {
      if (i < n) {
        float a = fD.z + float(i) * stp;
        s += beamSingle(q - fE.z * vec2(cos(a), sin(a)));
      }
    }
    r = s * (1.6 / float(n));
  }
  return r;
}
`;

export const LIGHT_FS = P + BEAM_PROFILE + /* glsl */ `
uniform sampler2D tDepth;
uniform sampler2D tNormal;
uniform sampler2D tAlbedo;
uniform vec2 uInvRes;
uniform vec3 uCamPos;
uniform vec3 uCamFwd;
uniform float uLightScale;
out vec4 oColor;
void main() {
  vec2 suv = gl_FragCoord.xy * uInvRes;
  float z = texture(tDepth, suv).r;
  if (z <= 0.0) discard;
  vec3 rd = normalize(vW - uCamPos);
  vec3 P = uCamPos + rd * (z / dot(rd, uCamFwd));
  vec3 L = P - fA.xyz;
  float dz = dot(L, fB.xyz);
  if (dz <= 0.02 || dz > fA.w) discard;
  vec2 q = vec2(dot(L, fU), dot(L, fV)) / (dz * fB.w);
  float prof = beamProfile(q);
  if (prof <= 0.0005) discard;
  vec4 nr = texture(tNormal, suv);
  vec3 N = normalize(nr.xyz * 2.0 - 1.0);
  float dist = length(L);
  vec3 Ld = -L / dist;
  float ndl = max(dot(N, Ld), 0.0);
  vec3 H = normalize(Ld - rd);
  float spec = pow(max(dot(N, H), 0.0), 40.0) * nr.a * 4.0;
  // minimum reflectance: black stage paint still shows light pools & gobos
  vec3 alb = texture(tAlbedo, suv).rgb;
  float att = uLightScale / (dz * dz + 1.0) * (1.0 - smoothstep(fA.w * 0.75, fA.w, dz));
  oColor = vec4(fC.rgb * (prof * att * ndl) * (alb + spec), 0.0);
}
`;

export const VOLUME_FS = P + BEAM_PROFILE + /* glsl */ `
uniform sampler2D tDepthHalf;
uniform sampler3D tHaze;
uniform vec3 uHazeMin;
uniform vec3 uHazeInvSize;
uniform float uHazeGlobal;
uniform float uHazeScale;
uniform float uScatter;
uniform float uFrame;
uniform vec2 uInvRes;
uniform vec3 uCamPos;
uniform vec3 uCamFwd;
uniform float uG;
out vec4 oColor;

float hazeAt(vec3 p) {
  vec3 t = (p - uHazeMin) * uHazeInvSize;
  return uHazeGlobal + texture(tHaze, t).r * uHazeScale;
}

void main() {
  vec2 suv = gl_FragCoord.xy * uInvRes;
  float z = texture(tDepthHalf, suv).r;
  vec3 rd = normalize(vW - uCamPos);
  float tMax = z > 0.0 ? z / dot(rd, uCamFwd) : 1e5;
  vec3 A = fA.xyz;
  vec3 D = fB.xyz;
  float range = fA.w;
  float tanO = fGr.z;
  float cos2 = 1.0 / (1.0 + tanO * tanO);
  vec3 co = uCamPos - A;
  float dv = dot(rd, D);
  float cv = dot(co, D);
  float a = dv * dv - cos2;
  if (abs(a) < 1e-6) a = 1e-6;
  float b = 2.0 * (dv * cv - dot(rd, co) * cos2);
  float c = cv * cv - dot(co, co) * cos2;
  float s0, s1;
  if (abs(dv) < 1e-6) {
    if (cv < 0.0 || cv > range) discard;
    s0 = -1e5; s1 = 1e5;
  } else {
    float ta = -cv / dv;
    float tb = (range - cv) / dv;
    s0 = min(ta, tb); s1 = max(ta, tb);
  }
  float t0, t1;
  float disc = b * b - 4.0 * a * c;
  if (disc < 0.0) {
    if (a > 0.0) { t0 = s0; t1 = s1; } else discard;
  } else {
    float sq = sqrt(disc);
    float r1 = (-b - sq) / (2.0 * a);
    float r2 = (-b + sq) / (2.0 * a);
    if (r1 > r2) { float tmp = r1; r1 = r2; r2 = tmp; }
    if (a < 0.0) {
      t0 = max(r1, s0); t1 = min(r2, s1);
    } else {
      float l1 = min(r1, s1);
      float h0 = max(r2, s0);
      bool lOk = l1 > s0;
      bool hOk = s1 > h0;
      if (lOk && hOk) { t0 = s0; t1 = s1; }
      else if (lOk) { t0 = s0; t1 = l1; }
      else if (hOk) { t0 = h0; t1 = s1; }
      else discard;
    }
  }
  t0 = max(t0, 0.05);
  t1 = min(t1, tMax);
  if (t1 <= t0) discard;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float dt = (t1 - t0) / float(STEPS);
  float acc = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float t = t0 + (float(i) + jit) * dt;
    vec3 p = uCamPos + rd * t;
    vec3 L = p - A;
    float dz = dot(L, D);
    if (dz <= 0.0) continue;
    float pr;
    if (fThin.x > 0.5) {
      vec2 q = vec2(dot(L, fU), dot(L, fV)) / (dz * tanO);
      float r2 = dot(q, q);
      pr = r2 < 1.0 ? (1.0 - r2) * (1.0 - r2) * fThin.y : 0.0;
    } else {
      vec2 q = vec2(dot(L, fU), dot(L, fV)) / (dz * fB.w);
      pr = beamProfile(q);
    }
    if (pr > 0.0) {
      acc += pr * hazeAt(p) / (dz * dz * 0.35 + 0.6) * (1.0 - smoothstep(range * 0.7, range, dz));
    }
  }
  // Henyey-Greenstein mixed with isotropic
  float cosT = dot(D, -rd);
  float g = uG;
  float hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * cosT, 1.5);
  float phase = 0.35 + 0.65 * hg;
  oColor = vec4(fC.rgb * (acc * dt * phase * uScatter * fE.x), 0.0);
}
`;

// ------------------------------------------------------------------------------------------------
// Fullscreen passes
// ------------------------------------------------------------------------------------------------

export const FS_VS = P + /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** linear depth downsample (nearest of 4 -> keeps edges for the bilateral upsample) */
export const DEPTH_DOWN_FS = P + /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uSrcTexel;
uniform float uFactor;
in vec2 vUv;
out vec4 oColor;
void main() {
  // pick the max-depth (farthest) sample in the footprint so beams in front of thin geometry are not lost
  vec2 base = (floor(gl_FragCoord.xy) * uFactor + 0.5) * uSrcTexel;
  float z = texture(tDepth, base).r;
  float zMin = z <= 0.0 ? 1e6 : z;
  float best = z;
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    float s = texture(tDepth, base + vec2(float(i), float(j)) * (uFactor - 1.0) * uSrcTexel).r;
    float sv = s <= 0.0 ? 1e6 : s;
    if (sv < zMin) { zMin = sv; best = s; }
  }
  oColor = vec4(best, 0.0, 0.0, 1.0);
}
`;

const VIEW_RAY = /* glsl */ `
uniform vec3 uCamPos;
uniform vec3 uCamFwd;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec2 uTanHalf;
vec3 viewRay(vec2 uv) {
  vec2 ndc = uv * 2.0 - 1.0;
  return normalize(uCamFwd + uCamRight * (ndc.x * uTanHalf.x) + uCamUp * (ndc.y * uTanHalf.y));
}
`;

/** smoke / haze fog (low-res): rgb = in-scattered ambient, a = transmittance */
export const FOG_FS = P + VIEW_RAY + /* glsl */ `
uniform sampler2D tDepthHalf;
uniform sampler3D tHaze;
uniform vec3 uHazeMin;
uniform vec3 uHazeMax;
uniform vec3 uHazeInvSize;
uniform float uHazeGlobal;
uniform float uHazeScale;
uniform vec3 uFogColor;
uniform float uExtinction;
uniform float uFrame;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec3 rd = viewRay(vUv);
  float z = texture(tDepthHalf, vUv).r;
  float tMax = z > 0.0 ? z / dot(rd, uCamFwd) : 150.0;
  // global haze (analytic, homogeneous)
  float gT = exp(-uHazeGlobal * uExtinction * 0.35 * tMax);
  vec3 col = uFogColor * (1.0 - gT) * 0.35;
  float T = gT;
  // smoke grid
  vec3 inv = 1.0 / rd;
  vec3 ta = (uHazeMin - uCamPos) * inv;
  vec3 tb = (uHazeMax - uCamPos) * inv;
  vec3 tmin = min(ta, tb), tmax = max(ta, tb);
  float t0 = max(max(tmin.x, tmin.y), max(tmin.z, 0.0));
  float t1 = min(min(tmax.x, tmax.y), min(tmax.z, tMax));
  if (t1 > t0) {
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float dt = (t1 - t0) / float(FOG_STEPS);
    vec3 acc = vec3(0.0);
    float tr = 1.0;
    for (int i = 0; i < FOG_STEPS; i++) {
      vec3 p = uCamPos + rd * (t0 + (float(i) + jit) * dt);
      float d = texture(tHaze, (p - uHazeMin) * uHazeInvSize).r * uHazeScale;
      float e = exp(-d * uExtinction * dt);
      // light from above reads better than flat ambient: brighter near the top of a cloud
      acc += tr * (1.0 - e) * uFogColor;
      tr *= e;
    }
    col = col * tr + acc * gT;
    T *= tr;
  }
  oColor = vec4(col, T);
}
`;

/** base shading: ambient + emissive + background (full res, into HDR) */
export const BASE_FS = P + VIEW_RAY + /* glsl */ `
uniform sampler2D tAlbedo;
uniform sampler2D tNormal;
uniform sampler2D tEmissive;
uniform sampler2D tDepth;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform vec3 uBgTop;
uniform vec3 uBgBottom;
in vec2 vUv;
out vec4 oColor;
void main() {
  float z = texture(tDepth, vUv).r;
  if (z <= 0.0) {
    vec3 rd = viewRay(vUv);
    oColor = vec4(mix(uBgBottom, uBgTop, smoothstep(-0.2, 0.6, rd.y)), 1.0);
    return;
  }
  vec3 alb = texture(tAlbedo, vUv).rgb;
  vec4 nr = texture(tNormal, vUv);
  vec3 N = normalize(nr.xyz * 2.0 - 1.0);
  vec3 amb = mix(uGround, uSky, N.y * 0.5 + 0.5);
  vec3 key = uKeyColor * max(dot(N, uKeyDir), 0.0);
  vec3 em = texture(tEmissive, vUv).rgb;
  oColor = vec4(alb * (amb + key) + em, 1.0);
}
`;

/** bilateral upsample of low-res volumetrics, blended as dst = dst * T + src */
export const VOLCOMP_FS = P + /* glsl */ `
uniform sampler2D tVol;
uniform sampler2D tDepth;
uniform sampler2D tDepthHalf;
uniform vec2 uLowRes;
in vec2 vUv;
out vec4 oColor;
void main() {
  float zf = texture(tDepth, vUv).r;
  zf = zf <= 0.0 ? 1e4 : zf;
  vec2 lp = vUv * uLowRes - 0.5;
  vec2 b = (floor(lp) + 0.5) / uLowRes;
  vec2 f = fract(lp);
  vec2 tx = 1.0 / uLowRes;
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  // 4x4 tent around the sample: smooths the ray-march dither, depth-aware so edges stay sharp
  for (int j = -1; j <= 2; j++) for (int i = -1; i <= 2; i++) {
    vec2 uv = b + vec2(float(i), float(j)) * tx;
    float zh = texture(tDepthHalf, uv).r;
    zh = zh <= 0.0 ? 1e4 : zh;
    vec2 d = abs(vec2(float(i), float(j)) - f);
    float wb = max(0.0, 1.6 - d.x) * max(0.0, 1.6 - d.y);
    float wd = 1.0 / (0.03 + abs(zh - zf) / zf * 10.0);
    float w = wb * wd + 1e-6;
    acc += texture(tVol, uv) * w;
    wsum += w;
  }
  vec4 v = acc / wsum;
  oColor = vec4(max(v.rgb, 0.0), clamp(v.a, 0.0, 1.0));
}
`;

// ------------------------------------------------------------------------------------------------
// Lasers: instanced screen-space ribbons
//  lA: start.xyz, width(px)   lB: end.xyz, intensity    lC: rgb, spare
// ------------------------------------------------------------------------------------------------

export const LASER_VS = P + /* glsl */ `
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec2 uRes;
uniform float uNear;
in vec3 position; // x: 0..1 along, y: -1..1 side
in vec4 lA;
in vec4 lB;
in vec4 lC;
out vec3 vW;
out float vSide;
out float vAlong;
flat out vec4 fCol;
void main() {
  vec4 v0 = viewMatrix * vec4(lA.xyz, 1.0);
  vec4 v1 = viewMatrix * vec4(lB.xyz, 1.0);
  float nz = -uNear * 1.01;
  // clip segment against the near plane in view space
  if (v0.z > nz && v1.z > nz) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float t0 = 0.0, t1 = 1.0;
  if (v0.z > nz) t0 = (nz - v0.z) / (v1.z - v0.z);
  if (v1.z > nz) t1 = (nz - v0.z) / (v1.z - v0.z);
  vec4 a = mix(v0, v1, t0);
  vec4 b = mix(v0, v1, t1);
  vec4 ca = projectionMatrix * a;
  vec4 cb = projectionMatrix * b;
  vec2 sa = ca.xy / ca.w * uRes;
  vec2 sb = cb.xy / cb.w * uRes;
  vec2 dir = sb - sa;
  float dl = length(dir);
  dir = dl > 1e-4 ? dir / dl : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float along = mix(t0, t1, position.x);
  vec4 c = mix(ca, cb, position.x);
  c.xy += nrm * position.y * lA.w / uRes * c.w;
  gl_Position = c;
  vW = mix(lA.xyz, lB.xyz, along);
  vSide = position.y;
  vAlong = along;
  fCol = vec4(lC.rgb * lB.w, 0.0);
}
`;

export const LASER_FS = P + /* glsl */ `
uniform sampler3D tHaze;
uniform vec3 uHazeMin;
uniform vec3 uHazeInvSize;
uniform float uHazeGlobal;
uniform float uHazeScale;
in vec3 vW;
in float vSide;
in float vAlong;
flat in vec4 fCol;
out vec4 oColor;
void main() {
  float s = 1.0 - abs(vSide);
  s = s * s * (3.0 - 2.0 * s);
  float d = uHazeGlobal + texture(tHaze, (vW - uHazeMin) * uHazeInvSize).r * uHazeScale;
  float vis = 0.04 + d * 2.2;
  float src = 1.0 + 2.0 * (1.0 - smoothstep(0.0, 0.04, vAlong));
  oColor = vec4(fCol.rgb * s * vis * src, 0.0);
}
`;

// ------------------------------------------------------------------------------------------------
// Bloom (dual filter), tonemap, FXAA
// ------------------------------------------------------------------------------------------------

export const BLOOM_DOWN_FS = P + /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uSrcTexel;
uniform float uPrefilter;
uniform float uThreshold;
in vec2 vUv;
out vec4 oColor;
vec3 pf(vec3 c) {
  if (uPrefilter < 0.5) return c;
  c = min(c, vec3(60.0));
  float br = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.6;
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  float w = max(soft, br - uThreshold) / max(br, 1e-4);
  return c * w;
}
void main() {
  vec2 h = uSrcTexel;
  vec3 s = pf(texture(tSrc, vUv).rgb) * 4.0;
  s += pf(texture(tSrc, vUv - h).rgb);
  s += pf(texture(tSrc, vUv + h).rgb);
  s += pf(texture(tSrc, vUv + vec2(h.x, -h.y)).rgb);
  s += pf(texture(tSrc, vUv - vec2(h.x, -h.y)).rgb);
  oColor = vec4(s * 0.125, 1.0);
}
`;

export const BLOOM_UP_FS = P + /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uSrcTexel;
uniform float uWeight;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec2 h = uSrcTexel;
  vec3 s = texture(tSrc, vUv + vec2(-h.x * 2.0, 0.0)).rgb;
  s += texture(tSrc, vUv + vec2(-h.x, h.y)).rgb * 2.0;
  s += texture(tSrc, vUv + vec2(0.0, h.y * 2.0)).rgb;
  s += texture(tSrc, vUv + vec2(h.x, h.y)).rgb * 2.0;
  s += texture(tSrc, vUv + vec2(h.x * 2.0, 0.0)).rgb;
  s += texture(tSrc, vUv + vec2(h.x, -h.y)).rgb * 2.0;
  s += texture(tSrc, vUv + vec2(0.0, -h.y * 2.0)).rgb;
  s += texture(tSrc, vUv + vec2(-h.x, -h.y)).rgb * 2.0;
  oColor = vec4(s / 12.0 * uWeight, 1.0);
}
`;

/** auto exposure: log-average luminance of the HDR frame, smoothed over time (1x1 ping-pong) */
export const ADAPT_FS = P + /* glsl */ `
uniform sampler2D tHdr;
uniform sampler2D tPrev;
uniform float uRate;
uniform float uInit;
uniform float uKey;
out vec4 oColor;
void main() {
  float s = 0.0;
  for (int j = 0; j < 9; j++) for (int i = 0; i < 16; i++) {
    vec2 uv = (vec2(float(i), float(j)) + 0.5) / vec2(16.0, 9.0);
    vec3 c = texture(tHdr, uv).rgb;
    s += log(max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-3));
  }
  float avg = exp(s / 144.0);
  float target = clamp(uKey / avg, 0.08, 1.0);
  float prev = uInit > 0.5 ? target : texture(tPrev, vec2(0.5)).r;
  oColor = vec4(prev + (target - prev) * uRate, 0.0, 0.0, 1.0);
}
`;

export const TONEMAP_FS = P + /* glsl */ `
uniform sampler2D tExp;
uniform sampler2D tHdr;
uniform sampler2D tBloom;
uniform float uBloom;
uniform float uExposure;
uniform float uFrame;
in vec2 vUv;
out vec4 oColor;
// ACES fitted (Stephen Hill)
vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 aces(vec3 c) {
  const mat3 i = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 o = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  c = i * c;
  c = RRTAndODTFit(c);
  c = o * c;
  return clamp(c, 0.0, 1.0);
}
vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  vec3 c = texture(tHdr, vUv).rgb + texture(tBloom, vUv).rgb * uBloom;
  c *= uExposure * texture(tExp, vec2(0.5)).r;
  vec2 d = vUv - 0.5;
  c *= 1.0 - dot(d, d) * 0.35;
  c = toSrgb(aces(c));
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uFrame * 7.0, vec2(0.06711056, 0.00583715))));
  c += (n - 0.5) / 255.0;
  oColor = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
}
`;

export const FXAA_FS = P + /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uEnabled;
in vec2 vUv;
out vec4 oColor;
void main() {
  vec4 rgbM = texture(tSrc, vUv);
  if (uEnabled < 0.5) { oColor = vec4(rgbM.rgb, 1.0); return; }
  float lM = rgbM.a;
  float lNW = texture(tSrc, vUv + vec2(-1.0, -1.0) * uTexel).a;
  float lNE = texture(tSrc, vUv + vec2(1.0, -1.0) * uTexel).a;
  float lSW = texture(tSrc, vUv + vec2(-1.0, 1.0) * uTexel).a;
  float lSE = texture(tSrc, vUv + vec2(1.0, 1.0) * uTexel).a;
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  if (lMax - lMin < max(0.0312, lMax * 0.125)) { oColor = vec4(rgbM.rgb, 1.0); return; }
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
  float dirReduce = max((lNW + lNE + lSW + lSE) * 0.25 * 0.125, 1.0 / 128.0);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * uTexel;
  vec3 rgbA = 0.5 * (texture(tSrc, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture(tSrc, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (texture(tSrc, vUv + dir * -0.5).rgb + texture(tSrc, vUv + dir * 0.5).rgb);
  float lB = dot(rgbB, vec3(0.299, 0.587, 0.114));
  oColor = vec4((lB < lMin || lB > lMax) ? rgbA : rgbB, 1.0);
}
`;
