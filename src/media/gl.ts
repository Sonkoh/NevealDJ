/** Minimal WebGL2 helpers for the media compositor. */

export interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

export interface Prog {
  p: WebGLProgram;
  u: Map<string, WebGLUniformLocation | null>;
}

export function compile(gl: WebGL2RenderingContext, vs: string, fs: string, name: string): Prog {
  const mk = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      const log = gl.getShaderInfoLog(s);
      const numbered = src.split("\n").map((l, i) => i + 1 + ": " + l).join("\n");
      console.error(`[media] shader ${name} failed:\n${log}\n${numbered}`);
    }
    return s;
  };
  const p = gl.createProgram()!;
  const v = mk(gl.VERTEX_SHADER, vs);
  const f = mk(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) console.error(`[media] program ${name} link failed: ${gl.getProgramInfoLog(p)}`);
  gl.deleteShader(v);
  gl.deleteShader(f);
  return { p, u: new Map() };
}

export function uni(gl: WebGL2RenderingContext, prog: Prog, name: string): WebGLUniformLocation | null {
  let l = prog.u.get(name);
  if (l === undefined) {
    l = gl.getUniformLocation(prog.p, name);
    prog.u.set(name, l);
  }
  return l;
}

export function createTexture(gl: WebGL2RenderingContext, w: number, h: number, filter: number = gl.LINEAR): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (w > 0 && h > 0) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  return t;
}

export function createTarget(gl: WebGL2RenderingContext, w: number, h: number): Target {
  const tex = createTexture(gl, w, h);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { tex, fbo, w, h };
}

export function resizeTarget(gl: WebGL2RenderingContext, t: Target, w: number, h: number): void {
  if (t.w === w && t.h === h) return;
  gl.bindTexture(gl.TEXTURE_2D, t.tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  t.w = w;
  t.h = h;
}

export function deleteTarget(gl: WebGL2RenderingContext, t: Target): void {
  gl.deleteTexture(t.tex);
  gl.deleteFramebuffer(t.fbo);
}

/** pool of temporary render targets keyed by size; acquire/release within one frame */
export class TargetPool {
  gl: WebGL2RenderingContext;
  free: Target[] = [];
  all: Target[] = [];
  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
  }
  acquire(w: number, h: number): Target {
    for (let i = 0; i < this.free.length; i++) {
      const t = this.free[i];
      if (t.w === w && t.h === h) {
        this.free[i] = this.free[this.free.length - 1];
        this.free.pop();
        return t;
      }
    }
    const t = createTarget(this.gl, w, h);
    this.all.push(t);
    return t;
  }
  release(t: Target): void {
    this.free.push(t);
  }
  /** delete free targets that are not of the given sizes (call rarely, e.g. on show change) */
  trim(): void {
    for (const t of this.free) {
      deleteTarget(this.gl, t);
      this.all.splice(this.all.indexOf(t), 1);
    }
    this.free.length = 0;
  }
  dispose(): void {
    for (const t of this.all) deleteTarget(this.gl, t);
    this.all.length = 0;
    this.free.length = 0;
  }
}
