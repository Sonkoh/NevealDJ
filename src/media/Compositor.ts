/**
 * WebGL2 media compositor. Renders a "screen" (stack of layers, each a crossfade between two media items,
 * with FX, opacity and blend mode, then a screen FX + dimmer + tint) into a render target.
 * Used by the main-window MediaEngine (offscreen context), the thumbnail renderer and output windows.
 * No per-frame allocations: callers pass preallocated ScreenDraw/LayerDraw structs.
 */
import type { MediaItem } from "../show/types.ts";
import { FRAG_HEAD, GLSL_LIB, VERT_QUAD, VERT_RECT } from "./glsl.ts";
import { GENERATOR_BY_ID, resolveParams, type GeneratorDef, type ResolvedParams } from "./generators.ts";
import { FX } from "./fx.ts";
import { compile, createTarget, deleteTarget, resizeTarget, uni, TargetPool, type Prog, type Target } from "./gl.ts";
import { MediaSources } from "./sources.ts";

export const BLEND_INDEX: Record<string, number> = { normal: 0, add: 1, multiply: 2, screen: 3 };
export const FIT_INDEX: Record<string, number> = { cover: 0, contain: 1, stretch: 2 };

export interface LayerDraw {
  /** outgoing item (crossfade from) */
  a: MediaItem | null;
  aT: number;
  /** current item */
  b: MediaItem | null;
  bT: number;
  /** weight of b (0..1) */
  x: number;
  /** b was just triggered (restart videos) */
  bRestart: boolean;
  blend: number;
  opacity: number;
  fx: number;
  fxAmt: number;
  fit: number;
  /** playback speed (videos) */
  rate: number;
}

export interface ScreenDraw {
  w: number;
  h: number;
  layers: LayerDraw[];
  n: number;
  fx: number;
  fxAmt: number;
  dimmer: number;
  r: number;
  g: number;
  b: number;
}

export function newLayerDraw(): LayerDraw {
  return { a: null, aT: 0, b: null, bT: 0, x: 1, bRestart: false, blend: 0, opacity: 1, fx: 0, fxAmt: 0, fit: 0, rate: 1 };
}

export function newScreenDraw(nLayers = 4): ScreenDraw {
  const layers: LayerDraw[] = [];
  for (let i = 0; i < nLayers; i++) layers.push(newLayerDraw());
  return { w: 16, h: 16, layers, n: 0, fx: 0, fxAmt: 0, dimmer: 1, r: 1, g: 1, b: 1 };
}

interface Resolved {
  tex: WebGLTexture | null;
  w: number;
  h: number;
  gen: boolean;
  temp: Target | null;
}

const LAYER_UNIFORMS = /* glsl */ `
uniform sampler2D uA;
uniform sampler2D uB;
uniform vec4 uXfA;
uniform vec4 uXfB;
uniform float uMix;
uniform float uAmt;
uniform float uOpacity;
uniform int uBlend;
vec4 sA(vec2 uv) {
  if (uXfA.w < 0.5) return vec4(0.0);
  vec2 t = (uv - 0.5) * uXfA.xy + 0.5;
  if (uXfA.z > 0.5 && (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0)) return vec4(0.0);
  return texture(uA, t);
}
vec4 sB(vec2 uv) {
  if (uXfB.w < 0.5) return vec4(0.0);
  vec2 t = (uv - 0.5) * uXfB.xy + 0.5;
  if (uXfB.z > 0.5 && (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0)) return vec4(0.0);
  return texture(uB, t);
}
vec4 src(vec2 uv) {
  vec4 a = sA(uv); vec4 b = sB(uv);
  vec4 m = mix(vec4(a.rgb * a.a, a.a), vec4(b.rgb * b.a, b.a), uMix);
  return vec4(m.rgb / max(m.a, 1e-4), m.a);
}
`;

const LAYER_MAIN = /* glsl */ `
void main() {
  vec4 c = fx(vUv);
  float a = clamp(c.a * uOpacity, 0.0, 1.0);
  if (uBlend == 0) outColor = vec4(c.rgb, a);
  else if (uBlend == 2) outColor = vec4(mix(vec3(1.0), c.rgb, a), a);
  else outColor = vec4(c.rgb * a, a);
}`;

const SCREEN_UNIFORMS = /* glsl */ `
uniform sampler2D uAcc;
uniform float uAmt;
uniform vec3 uTint;
vec4 src(vec2 uv) { return texture(uAcc, uv); }
`;

const SCREEN_MAIN = /* glsl */ `
void main() { vec4 c = fx(vUv); outColor = vec4(clamp(c.rgb, 0.0, 1.0) * uTint, 1.0); }`;

const GEN_UNIFORMS = /* glsl */ `
uniform float uP[8];
uniform vec3 uC[3];
uniform sampler2D uTex;
uniform float uTexAspect;
`;

const BLIT_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
void main() { outColor = vec4(texture(uSrc, vUv).rgb, 1.0); }`;

const SAMPLE_VERT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 aUv;
uniform int uTW;
uniform vec2 uSize;
out vec2 vUv;
void main() {
  int id = gl_VertexID;
  float x = float(id % uTW) + 0.5;
  float y = float(id / uTW) + 0.5;
  gl_Position = vec4(x / uSize.x * 2.0 - 1.0, y / uSize.y * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  vUv = aUv;
}`;

const SAMPLE_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
void main() {
  if (vUv.x < 0.0 || vUv.x > 1.0 || vUv.y < 0.0 || vUv.y > 1.0) { outColor = vec4(0.0); return; }
  outColor = vec4(texture(uSrc, vUv).rgb, 1.0);
}`;

export const SAMPLE_TW = 1024;

export class Compositor {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement | OffscreenCanvas;
  sources: MediaSources;
  pool: TargetPool;
  time = 0;
  beat = 0;
  private genProgs = new Map<string, Prog>();
  private layerProgs: (Prog | null)[] = [];
  private screenProgs: (Prog | null)[] = [];
  private blitProg: Prog | null = null;
  private sampleProg: Prog | null = null;
  private paramCache = new WeakMap<object, ResolvedParams>();
  private black: WebGLTexture;
  private resA: Resolved = { tex: null, w: 1, h: 1, gen: false, temp: null };
  private resB: Resolved = { tex: null, w: 1, h: 1, gen: false, temp: null };
  private thumbDraw = newScreenDraw(1);
  private nowS = 0;
  // pixel sampling
  private sampleVao: WebGLVertexArrayObject | null = null;
  private sampleVbo: WebGLBuffer | null = null;
  private sampleTarget: Target | null = null;
  private samplePbo: WebGLBuffer | null = null;
  private sampleFence: WebGLSync | null = null;
  private sampleBytes = 0;
  private sampleCount = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.canvas = gl.canvas;
    this.sources = new MediaSources(gl);
    this.pool = new TargetPool(gl);
    this.black = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.black);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }

  /** set per-frame globals: wall time (s) and beat counter */
  setFrame(time: number, beat: number): void {
    this.time = time;
    this.beat = beat;
    this.nowS = time;
    this.sources.frame++;
  }

  params(item: MediaItem, g: GeneratorDef): ResolvedParams {
    let p = this.paramCache.get(item);
    if (!p) {
      p = resolveParams(g, item.params);
      this.paramCache.set(item, p);
    }
    return p;
  }

  /** content changes over time (video playing / animated generator) */
  itemAnimated(item: MediaItem | null): boolean {
    if (!item) return false;
    if (item.kind === "video") return true;
    if (item.kind === "image") return false;
    const g = item.generator ? GENERATOR_BY_ID.get(item.generator) : undefined;
    return !!g && g.animated(this.params(item, g));
  }

  /** async-loaded content version (image loads) for static change detection */
  itemVersion(item: MediaItem | null): number {
    if (!item) return 0;
    if (item.kind === "image") return this.sources.images.get(item.id)?.version ?? 0;
    if (item.kind === "video") return this.sources.videos.get(item.id)?.version ?? 0;
    return 0;
  }

  fxAnimated(fx: number, amt: number): boolean {
    return amt > 0.004 && !!FX[fx]?.animated;
  }

  // ------------------------------------------------------------------ programs

  private genProg(g: GeneratorDef): Prog {
    let p = this.genProgs.get(g.id);
    if (!p) {
      p = compile(this.gl, VERT_QUAD, FRAG_HEAD + GEN_UNIFORMS + GLSL_LIB + g.frag + "\nvoid main() { outColor = gen(vUv); }", "gen:" + g.id);
      this.genProgs.set(g.id, p);
    }
    return p;
  }

  private layerProg(fx: number): Prog {
    let p = this.layerProgs[fx];
    if (!p) {
      p = compile(this.gl, VERT_QUAD, FRAG_HEAD + LAYER_UNIFORMS + GLSL_LIB + FX[fx].glsl + LAYER_MAIN, "layer:" + FX[fx].id);
      this.layerProgs[fx] = p;
    }
    return p;
  }

  private screenProg(fx: number): Prog {
    let p = this.screenProgs[fx];
    if (!p) {
      p = compile(this.gl, VERT_QUAD, FRAG_HEAD + SCREEN_UNIFORMS + GLSL_LIB + FX[fx].glsl + SCREEN_MAIN, "screen:" + FX[fx].id);
      this.screenProgs[fx] = p;
    }
    return p;
  }

  // ------------------------------------------------------------------ rendering

  private renderGenerator(item: MediaItem, g: GeneratorDef, t: number, target: Target): void {
    const gl = this.gl;
    const prm = this.params(item, g);
    const prog = this.genProg(g);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
    gl.disable(gl.BLEND);
    gl.useProgram(prog.p);
    gl.uniform2f(uni(gl, prog, "uRes"), target.w, target.h);
    gl.uniform1f(uni(gl, prog, "uTime"), t);
    gl.uniform1f(uni(gl, prog, "uBeat"), this.beat);
    gl.uniform1fv(uni(gl, prog, "uP"), prm.nums);
    gl.uniform3fv(uni(gl, prog, "uC"), prm.cols);
    if (g.text) {
      const ts = this.sources.text(item.id, g.text(prm, t));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, ts.tex);
      gl.uniform1i(uni(gl, prog, "uTex"), 0);
      gl.uniform1f(uni(gl, prog, "uTexAspect"), ts.aspect);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private resolve(item: MediaItem | null, t: number, restart: boolean, rate: number, w: number, h: number, out: Resolved): void {
    out.tex = null;
    out.temp = null;
    out.gen = false;
    out.w = w;
    out.h = h;
    if (!item) return;
    if (item.kind === "generator") {
      const g = item.generator ? GENERATOR_BY_ID.get(item.generator) : undefined;
      if (!g) return;
      const tg = this.pool.acquire(w, h);
      this.renderGenerator(item, g, t, tg);
      out.tex = tg.tex;
      out.temp = tg;
      out.gen = true;
    } else if (item.kind === "image") {
      const s = this.sources.image(item);
      if (s && s.ready) {
        out.tex = s.tex;
        out.w = s.w;
        out.h = s.h;
      }
    } else if (item.kind === "video") {
      const v = this.sources.video(item, this.nowS);
      if (v) {
        if (restart) this.sources.restartVideo(v);
        this.sources.setVideoRate(v, rate);
        this.sources.updateVideo(v);
        if (v.version > 0) {
          out.tex = v.tex;
          out.w = v.w;
          out.h = v.h;
        }
      }
    }
  }

  private setXf(prog: Prog, name: string, r: Resolved, fit: number, sw: number, sh: number): void {
    const gl = this.gl;
    if (!r.tex) {
      gl.uniform4f(uni(gl, prog, name), 1, 1, 0, 0);
      return;
    }
    if (r.gen || fit === 2) {
      gl.uniform4f(uni(gl, prog, name), 1, 1, 0, 1);
      return;
    }
    const sa = sw / sh;
    const ta = r.w / r.h;
    let sx = 1;
    let sy = 1;
    if (fit === 0) {
      if (ta > sa) sx = sa / ta;
      else sy = ta / sa;
    } else {
      if (ta > sa) sy = ta / sa;
      else sx = sa / ta;
    }
    gl.uniform4f(uni(gl, prog, name), sx, sy, fit === 1 ? 1 : 0, 1);
  }

  renderScreen(d: ScreenDraw, out: Target): void {
    const gl = this.gl;
    const w = d.w;
    const h = d.h;
    resizeTarget(gl, out, w, h);
    const acc = this.pool.acquire(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const A = this.resA;
    const B = this.resB;
    for (let i = 0; i < d.n; i++) {
      const L = d.layers[i];
      if (L.opacity <= 0.001) continue;
      const useA = L.a !== null && L.x < 0.999;
      const useB = L.b !== null && L.x > 0.001;
      if (!useA && !useB) continue;
      this.resolve(useA ? L.a : null, L.aT, false, L.rate, w, h, A);
      this.resolve(useB ? L.b : null, L.bT, L.bRestart, L.rate, w, h, B);
      if (!A.tex && !B.tex) {
        if (A.temp) this.pool.release(A.temp);
        if (B.temp) this.pool.release(B.temp);
        continue;
      }
      const prog = this.layerProg(L.fx < FX.length ? L.fx : 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(prog.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, A.tex ?? this.black);
      gl.uniform1i(uni(gl, prog, "uA"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, B.tex ?? this.black);
      gl.uniform1i(uni(gl, prog, "uB"), 1);
      this.setXf(prog, "uXfA", A, L.fit, w, h);
      this.setXf(prog, "uXfB", B, L.fit, w, h);
      gl.uniform1f(uni(gl, prog, "uMix"), useA ? (useB ? L.x : 0) : 1);
      gl.uniform1f(uni(gl, prog, "uAmt"), L.fxAmt);
      gl.uniform1f(uni(gl, prog, "uOpacity"), L.opacity);
      gl.uniform1i(uni(gl, prog, "uBlend"), L.blend);
      gl.uniform2f(uni(gl, prog, "uRes"), w, h);
      gl.uniform1f(uni(gl, prog, "uTime"), this.time);
      gl.uniform1f(uni(gl, prog, "uBeat"), this.beat);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      switch (L.blend) {
        case 1:
          gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
          break;
        case 2:
          gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.ZERO, gl.ONE);
          break;
        case 3:
          gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ZERO, gl.ONE);
          break;
        default:
          gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
      if (A.temp) this.pool.release(A.temp);
      if (B.temp) this.pool.release(B.temp);
    }
    // screen pass: FX + dimmer + tint
    const sp = this.screenProg(d.fx < FX.length ? d.fx : 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(sp.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, acc.tex);
    gl.uniform1i(uni(gl, sp, "uAcc"), 0);
    gl.uniform1f(uni(gl, sp, "uAmt"), d.fxAmt);
    const dim = Math.max(0, Math.min(1, d.dimmer));
    gl.uniform3f(uni(gl, sp, "uTint"), d.r * dim, d.g * dim, d.b * dim);
    gl.uniform2f(uni(gl, sp, "uRes"), w, h);
    gl.uniform1f(uni(gl, sp, "uTime"), this.time);
    gl.uniform1f(uni(gl, sp, "uBeat"), this.beat);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.pool.release(acc);
  }

  /** render a single media item (thumbnails, pixel-map media sources) */
  renderItem(item: MediaItem, t: number, out: Target, w: number, h: number, fit = 0): void {
    const d = this.thumbDraw;
    d.w = w;
    d.h = h;
    d.n = 1;
    d.fx = 0;
    d.fxAmt = 0;
    d.dimmer = 1;
    d.r = d.g = d.b = 1;
    const L = d.layers[0];
    L.a = null;
    L.b = item;
    L.bT = t;
    L.x = 1;
    L.bRestart = false;
    L.blend = 0;
    L.opacity = 1;
    L.fx = 0;
    L.fxAmt = 0;
    L.fit = fit;
    L.rate = 1;
    this.renderScreen(d, out);
    L.b = null;
  }

  createTarget(w: number, h: number): Target {
    return createTarget(this.gl, w, h);
  }

  deleteTarget(t: Target): void {
    deleteTarget(this.gl, t);
  }

  private blit(): Prog {
    if (!this.blitProg) this.blitProg = compile(this.gl, VERT_RECT, BLIT_FRAG, "blit");
    return this.blitProg;
  }

  /** draw a target into the default framebuffer at a pixel rect (origin top-left of the canvas) */
  drawToCanvas(src: Target, x: number, y: number, w: number, h: number): void {
    const gl = this.gl;
    const cw = gl.drawingBufferWidth;
    const ch = gl.drawingBufferHeight;
    const prog = this.blit();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.useProgram(prog.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(uni(gl, prog, "uSrc"), 0);
    const x0 = (x / cw) * 2 - 1;
    const x1 = ((x + w) / cw) * 2 - 1;
    const y1 = 1 - (y / ch) * 2;
    const y0 = 1 - ((y + h) / ch) * 2;
    gl.uniform4f(uni(gl, prog, "uRect"), x0, y0, x1, y1);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  clearCanvas(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /**
   * copy a target into a 2D canvas (canvas sources handed to the visualizer / UI previews).
   * Blits into the top-left of this context's own canvas, then drawImage's that region.
   */
  present(src: Target, ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D): void {
    const gl = this.gl;
    const c = this.canvas;
    if (c.width < src.w || c.height < src.h) {
      c.width = Math.max(c.width, src.w);
      c.height = Math.max(c.height, src.h);
    }
    const H = gl.drawingBufferHeight;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, src.w, src.h, 0, H - src.h, src.w, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    const dc = ctx.canvas;
    ctx.drawImage(c as CanvasImageSource, 0, 0, src.w, src.h, 0, 0, dc.width, dc.height);
  }

  // ------------------------------------------------------------------ pixel sampling

  /** upload sample uv coordinates (2 floats per point, 0..1 source uv) */
  setSamplePoints(uv: Float32Array, count: number): void {
    const gl = this.gl;
    if (!this.sampleProg) {
      this.sampleProg = compile(gl, SAMPLE_VERT, SAMPLE_FRAG, "sample");
      this.sampleVao = gl.createVertexArray();
      this.sampleVbo = gl.createBuffer();
      this.samplePbo = gl.createBuffer();
    }
    this.cancelSample();
    gl.bindVertexArray(this.sampleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sampleVbo);
    gl.bufferData(gl.ARRAY_BUFFER, uv.subarray(0, Math.max(2, count * 2)), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.sampleProg.p, "aUv");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.sampleCount = count;
    const tw = Math.max(1, Math.min(SAMPLE_TW, count));
    const th = Math.max(1, Math.ceil(count / SAMPLE_TW));
    if (!this.sampleTarget) this.sampleTarget = createTarget(gl, tw, th);
    else resizeTarget(gl, this.sampleTarget, tw, th);
    gl.bindTexture(gl.TEXTURE_2D, this.sampleTarget.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.sampleBytes = tw * th * 4;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.samplePbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, this.sampleBytes, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  }

  get samplePending(): boolean {
    return this.sampleFence !== null;
  }

  /** begin a sampling pass (clears the sample target) */
  sampleBegin(): boolean {
    if (!this.sampleProg || !this.sampleTarget || this.sampleFence || this.sampleCount === 0) return false;
    const gl = this.gl;
    const t = this.sampleTarget;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.viewport(0, 0, t.w, t.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    gl.useProgram(this.sampleProg.p);
    gl.uniform1i(uni(gl, this.sampleProg, "uTW"), SAMPLE_TW);
    gl.uniform2f(uni(gl, this.sampleProg, "uSize"), t.w, t.h);
    gl.uniform1i(uni(gl, this.sampleProg, "uSrc"), 0);
    gl.bindVertexArray(this.sampleVao);
    return true;
  }

  /** sample `count` points starting at `first` from a source texture */
  sampleDraw(src: WebGLTexture, first: number, count: number): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.drawArrays(gl.POINTS, first, count);
  }

  /** read back asynchronously (PBO + fence); poll with samplePoll */
  sampleEnd(): void {
    const gl = this.gl;
    gl.bindVertexArray(null);
    const t = this.sampleTarget!;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.samplePbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, this.sampleBytes, gl.STREAM_READ); // orphan: fresh storage per readback
    gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.sampleFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
  }

  /** copy finished readback into `out` (RGBA bytes, length >= count*4); false while still pending */
  samplePoll(out: Uint8Array): boolean {
    const gl = this.gl;
    const f = this.sampleFence;
    if (!f) return false;
    if (gl.getSyncParameter(f, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
    gl.deleteSync(f);
    this.sampleFence = null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.samplePbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out, 0, Math.min(out.length, this.sampleBytes));
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return true;
  }

  private cancelSample(): void {
    if (this.sampleFence) {
      this.gl.deleteSync(this.sampleFence);
      this.sampleFence = null;
    }
  }

  dispose(): void {
    const gl = this.gl;
    this.cancelSample();
    this.sources.dispose();
    this.pool.dispose();
    for (const p of this.genProgs.values()) gl.deleteProgram(p.p);
    for (const p of this.layerProgs) if (p) gl.deleteProgram(p.p);
    for (const p of this.screenProgs) if (p) gl.deleteProgram(p.p);
    if (this.blitProg) gl.deleteProgram(this.blitProg.p);
    if (this.sampleProg) gl.deleteProgram(this.sampleProg.p);
    if (this.sampleTarget) deleteTarget(gl, this.sampleTarget);
    if (this.sampleVbo) gl.deleteBuffer(this.sampleVbo);
    if (this.samplePbo) gl.deleteBuffer(this.samplePbo);
    if (this.sampleVao) gl.deleteVertexArray(this.sampleVao);
    gl.deleteTexture(this.black);
  }
}

let shared: Compositor | null = null;

/** the main window's single offscreen media context (engine + thumbnails) */
export function getSharedCompositor(): Compositor | null {
  if (shared) return shared;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true, premultipliedAlpha: false, powerPreference: "high-performance" });
  if (!gl) {
    console.error("[media] WebGL2 not available for the media compositor");
    return null;
  }
  shared = new Compositor(gl);
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    console.warn("[media] media context lost");
  });
  return shared;
}
