/**
 * Custom deferred pipeline on top of three.js (used as a thin WebGL2 wrapper):
 *   G-buffer (MRT albedo/normal/emissive/linear-depth + hardware depth)
 *   -> base (ambient + emissive) into HDR
 *   -> deferred spot cones (additive, early-z against the shared depth)
 *   -> low-res: depth downsample, smoke fog, volumetric beams (one instanced draw)
 *   -> bilateral upsample + blend (dst * T + inscatter)
 *   -> lasers (additive ribbons, hardware depth test)
 *   -> dual-filter bloom -> ACES tonemap -> FXAA -> canvas, then overlays.
 */
import * as THREE from "three";
import {
  ADAPT_FS, BASE_FS, BEAM_VS, BLOOM_DOWN_FS, BLOOM_UP_FS, DEPTH_DOWN_FS, FOG_FS, FS_VS, FXAA_FS, GBUF_FS, GBUF_VS,
  LASER_FS, LASER_VS, LIGHT_FS, TONEMAP_FS, VOLCOMP_FS, VOLUME_FS,
} from "./shaders.ts";
import type { BeamBuffer, LaserBuffer } from "./beams.ts";

export type QualityName = "low" | "medium" | "high" | "ultra";

export interface QualitySettings {
  renderScale: number;
  dprCap: number;
  volDiv: number;
  steps: number;
  fogSteps: number;
  bloomLevels: number;
  haze: [number, number, number];
  maxBeams: number;
  fxaa: boolean;
}

export const QUALITY: Record<QualityName, QualitySettings> = {
  low: { renderScale: 0.75, dprCap: 1, volDiv: 4, steps: 6, fogSteps: 6, bloomLevels: 3, haze: [32, 12, 32], maxBeams: 800, fxaa: true },
  medium: { renderScale: 0.9, dprCap: 1.25, volDiv: 2, steps: 8, fogSteps: 8, bloomLevels: 4, haze: [48, 16, 48], maxBeams: 1600, fxaa: true },
  high: { renderScale: 1, dprCap: 1.5, volDiv: 2, steps: 12, fogSteps: 10, bloomLevels: 5, haze: [64, 24, 64], maxBeams: 3000, fxaa: true },
  ultra: { renderScale: 1, dprCap: 2, volDiv: 2, steps: 16, fogSteps: 14, bloomLevels: 6, haze: [96, 32, 96], maxBeams: 6000, fxaa: true },
};

type U = { value: unknown };

function raw(vs: string, fs: string, uniforms: Record<string, U>, extra?: Partial<THREE.ShaderMaterialParameters>, defines?: Record<string, string | number>): THREE.RawShaderMaterial {
  return new THREE.RawShaderMaterial({
    vertexShader: vs,
    fragmentShader: fs,
    uniforms,
    glslVersion: THREE.GLSL3,
    depthTest: false,
    depthWrite: false,
    defines: defines ?? {},
    ...extra,
  });
}

const ADD: Partial<THREE.ShaderMaterialParameters> = {
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

export interface FrameParams {
  mode: "build" | "program" | "show";
  time: number;
  frame: number;
  hazeGlobal: number;
  near: number;
  exposure: number;
  dt: number;
}

export class Pipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly gl: WebGL2RenderingContext;
  q: QualitySettings = QUALITY.high;
  // common uniforms (shared objects)
  readonly common = {
    uCamPos: { value: new THREE.Vector3() },
    uCamFwd: { value: new THREE.Vector3() },
    uCamRight: { value: new THREE.Vector3() },
    uCamUp: { value: new THREE.Vector3() },
    uTanHalf: { value: new THREE.Vector2(1, 1) },
    uFrame: { value: 0 },
    uTime: { value: 0 },
    tHaze: { value: null as THREE.Texture | null },
    tGobo: { value: null as THREE.Texture | null },
    uHazeMin: { value: new THREE.Vector3() },
    uHazeMax: { value: new THREE.Vector3(1, 1, 1) },
    uHazeInvSize: { value: new THREE.Vector3(1, 1, 1) },
    uHazeGlobal: { value: 0.1 },
    uHazeScale: { value: 1 },
  };
  readonly gbufMat: THREE.RawShaderMaterial;
  readonly gbufUniforms = { uGrid: { value: 0 } };
  private lightMat: THREE.RawShaderMaterial;
  private volMat: THREE.RawShaderMaterial;
  private laserMat: THREE.RawShaderMaterial;
  private lightScene = new THREE.Scene();
  private volScene = new THREE.Scene();
  private laserScene = new THREE.Scene();
  private fsScene = new THREE.Scene();
  private fsMesh: THREE.Mesh;
  private fsCam = new THREE.Camera();
  private mDepthDown: THREE.RawShaderMaterial;
  private mFog: THREE.RawShaderMaterial;
  private mBase: THREE.RawShaderMaterial;
  private mVolComp: THREE.RawShaderMaterial;
  private mBloomDown: THREE.RawShaderMaterial;
  private mBloomUp: THREE.RawShaderMaterial;
  private mTone: THREE.RawShaderMaterial;
  private mFxaa: THREE.RawShaderMaterial;
  private mAdapt: THREE.RawShaderMaterial;
  private adapt: THREE.WebGLRenderTarget[];
  private adaptIdx = 0;
  private adaptInit = true;
  // targets
  private gbuf: THREE.WebGLRenderTarget | null = null;
  private depthTex: THREE.DepthTexture | null = null;
  private hdr: THREE.WebGLRenderTarget | null = null;
  private depthHalf: THREE.WebGLRenderTarget | null = null;
  private vol: THREE.WebGLRenderTarget | null = null;
  private bloom: THREE.WebGLRenderTarget[] = [];
  private ldr: THREE.WebGLRenderTarget | null = null;
  rw = 0;
  rh = 0;
  cw = 0;
  ch = 0;
  private vw = 0;
  private volPixH = 1;
  private vh = 0;
  // GPU timer
  private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
  private queryPool: WebGLQuery[] = [];
  private queryPending: WebGLQuery[] = [];
  private queryActive: WebGLQuery | null = null;
  gpuMs = -1;
  private clearCol = new THREE.Color(0, 0, 0);

  constructor(canvas: HTMLCanvasElement, beams: BeamBuffer, lasers: LaserBuffer) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: true, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.renderer.setPixelRatio(1);
    this.gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.gl.getExtension("EXT_color_buffer_float");
    this.gl.getExtension("OES_texture_float_linear");
    const te = this.gl.getExtension("EXT_disjoint_timer_query_webgl2") as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
    this.timerExt = te;
    const c = this.common;

    this.gbufMat = raw(GBUF_VS, GBUF_FS, { uCamPos: c.uCamPos, uTime: c.uTime, uGrid: this.gbufUniforms.uGrid }, { depthTest: true, depthWrite: true, side: THREE.FrontSide });

    const tDepth = { value: null as THREE.Texture | null };
    const tNormal = { value: null as THREE.Texture | null };
    const tAlbedo = { value: null as THREE.Texture | null };
    const tEmissive = { value: null as THREE.Texture | null };
    const tDepthHalf = { value: null as THREE.Texture | null };
    this.lightMat = raw(BEAM_VS, LIGHT_FS, {
      tGobo: c.tGobo, tDepth, tNormal, tAlbedo, uInvRes: { value: new THREE.Vector2() }, uCamPos: c.uCamPos, uCamFwd: c.uCamFwd, uLightScale: { value: 3 },
    }, { ...ADD, side: THREE.BackSide, depthTest: true, depthWrite: false, depthFunc: THREE.GreaterEqualDepth });
    this.volMat = raw(BEAM_VS, VOLUME_FS, {
      tGobo: c.tGobo, tDepthHalf, tHaze: c.tHaze, uHazeMin: c.uHazeMin, uHazeInvSize: c.uHazeInvSize, uHazeGlobal: c.uHazeGlobal, uHazeScale: c.uHazeScale,
      uScatter: { value: 0.1 }, uFrame: c.uFrame, uInvRes: { value: new THREE.Vector2() }, uCamPos: c.uCamPos, uCamFwd: c.uCamFwd, uG: { value: 0.45 }, uPixAngle: { value: 0.002 },
    }, { ...ADD, side: THREE.BackSide }, { STEPS: 12, VOLUME: 1 });
    const lightMesh = new THREE.Mesh(beams.geo, this.lightMat);
    const volMesh = new THREE.Mesh(beams.geo, this.volMat);
    for (const m of [lightMesh, volMesh]) {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
    }
    this.lightScene.add(lightMesh);
    this.volScene.add(volMesh);

    this.laserMat = raw(LASER_VS, LASER_FS, {
      uRes: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, tHaze: c.tHaze, uHazeMin: c.uHazeMin, uHazeInvSize: c.uHazeInvSize, uHazeGlobal: c.uHazeGlobal, uHazeScale: c.uHazeScale,
    }, { ...ADD, depthTest: true, depthWrite: false, side: THREE.DoubleSide });
    const laserMesh = new THREE.Mesh(lasers.geo, this.laserMat);
    laserMesh.frustumCulled = false;
    this.laserScene.add(laserMesh);

    const tri = new THREE.BufferGeometry();
    tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mDepthDown = raw(FS_VS, DEPTH_DOWN_FS, { tDepth, uSrcTexel: { value: new THREE.Vector2() }, uFactor: { value: 2 } });
    const view = { uCamPos: c.uCamPos, uCamFwd: c.uCamFwd, uCamRight: c.uCamRight, uCamUp: c.uCamUp, uTanHalf: c.uTanHalf };
    this.mFog = raw(FS_VS, FOG_FS, {
      ...view, tDepthHalf, tHaze: c.tHaze, uHazeMin: c.uHazeMin, uHazeMax: c.uHazeMax, uHazeInvSize: c.uHazeInvSize, uHazeGlobal: c.uHazeGlobal, uHazeScale: c.uHazeScale,
      uFogColor: { value: new THREE.Vector3(0.02, 0.022, 0.026) }, uExtinction: { value: 1.1 }, uFrame: c.uFrame,
    }, undefined, { FOG_STEPS: 10 });
    this.mBase = raw(FS_VS, BASE_FS, {
      ...view, tAlbedo, tNormal, tEmissive, tDepth,
      uSky: { value: new THREE.Vector3() }, uGround: { value: new THREE.Vector3() }, uKeyDir: { value: new THREE.Vector3(0.3, 0.8, 0.5).normalize() }, uKeyColor: { value: new THREE.Vector3() },
      uBgTop: { value: new THREE.Vector3() }, uBgBottom: { value: new THREE.Vector3() },
    });
    this.mVolComp = raw(FS_VS, VOLCOMP_FS, { tVol: { value: null }, tDepth, tDepthHalf, uLowRes: { value: new THREE.Vector2() } }, {
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mBloomDown = raw(FS_VS, BLOOM_DOWN_FS, { tSrc: { value: null }, uSrcTexel: { value: new THREE.Vector2() }, uPrefilter: { value: 0 }, uThreshold: { value: 1.5 } });
    this.mBloomUp = raw(FS_VS, BLOOM_UP_FS, { tSrc: { value: null }, uSrcTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } }, ADD);
    this.mAdapt = raw(FS_VS, ADAPT_FS, { tHdr: { value: null }, tPrev: { value: null }, uRate: { value: 0.05 }, uInit: { value: 1 }, uKey: { value: 0.35 } });
    this.adapt = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, format: THREE.RedFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }));
    this.mTone = raw(FS_VS, TONEMAP_FS, { tExp: { value: null }, tHdr: { value: null }, tBloom: { value: null }, uBloom: { value: 0.12 }, uExposure: { value: 1 }, uFrame: c.uFrame });
    this.mFxaa = raw(FS_VS, FXAA_FS, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uEnabled: { value: 1 } });
    this.fsMesh = new THREE.Mesh(tri, this.mBase);
    this.fsMesh.frustumCulled = false;
    this.fsScene.add(this.fsMesh);
    this.shared = { tDepth, tNormal, tAlbedo, tEmissive, tDepthHalf };
  }

  private shared: { tDepth: U; tNormal: U; tAlbedo: U; tEmissive: U; tDepthHalf: U };

  /** screen material variant (own uniforms per screen, shares common) */
  makeScreenMaterial(): THREE.RawShaderMaterial {
    const c = this.common;
    return raw(GBUF_VS, GBUF_FS, {
      uCamPos: c.uCamPos, uTime: c.uTime, uGrid: this.gbufUniforms.uGrid,
      tMedia: { value: null }, uHasMedia: { value: 0 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uPixels: { value: new THREE.Vector2(1024, 576) },
    }, { depthTest: true, depthWrite: true, side: THREE.FrontSide }, { SCREEN: 1 });
  }

  setQuality(q: QualitySettings): void {
    this.q = q;
    this.volMat.defines.STEPS = q.steps;
    this.volMat.needsUpdate = true;
    this.mFog.defines.FOG_STEPS = q.fogSteps;
    this.mFog.needsUpdate = true;
    this.cw = 0; // force target re-creation
  }

  private disposeTargets(): void {
    this.gbuf?.dispose();
    this.hdr?.dispose();
    this.depthTex?.dispose();
    this.depthHalf?.dispose();
    this.vol?.dispose();
    for (const b of this.bloom) b.dispose();
    this.ldr?.dispose();
    this.bloom = [];
  }

  /** canvas pixel size (already DPR-scaled & capped) */
  setSize(cw: number, ch: number): void {
    cw = Math.max(1, Math.floor(cw));
    ch = Math.max(1, Math.floor(ch));
    if (cw === this.cw && ch === this.ch && this.gbuf) return;
    this.cw = cw;
    this.ch = ch;
    this.renderer.setSize(cw, ch, false);
    const rw = Math.max(1, Math.round(cw * this.q.renderScale));
    const rh = Math.max(1, Math.round(ch * this.q.renderScale));
    this.rw = rw;
    this.rh = rh;
    this.disposeTargets();
    const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    const dt = new THREE.DepthTexture(rw, rh, THREE.FloatType);
    dt.format = THREE.DepthFormat;
    this.depthTex = dt;
    const g = new THREE.WebGLRenderTarget(rw, rh, { ...nearest, count: 4, type: THREE.UnsignedByteType, depthBuffer: true, depthTexture: dt });
    g.textures[2].type = THREE.HalfFloatType;
    g.textures[3].type = THREE.FloatType;
    g.textures[3].format = THREE.RedFormat;
    this.gbuf = g;
    this.hdr = new THREE.WebGLRenderTarget(rw, rh, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, type: THREE.HalfFloatType, depthBuffer: true, depthTexture: dt });
    const vd = this.q.volDiv;
    const vw = Math.max(1, Math.ceil(rw / vd)), vh = Math.max(1, Math.ceil(rh / vd));
    this.vw = vw;
    this.vh = vh;
    this.depthHalf = new THREE.WebGLRenderTarget(vw, vh, { ...nearest, type: THREE.FloatType, format: THREE.RedFormat, depthBuffer: false });
    this.vol = new THREE.WebGLRenderTarget(vw, vh, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, type: THREE.HalfFloatType, depthBuffer: false });
    let bw = rw, bh = rh;
    for (let i = 0; i < this.q.bloomLevels; i++) {
      bw = Math.max(1, bw >> 1);
      bh = Math.max(1, bh >> 1);
      this.bloom.push(new THREE.WebGLRenderTarget(bw, bh, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, type: THREE.HalfFloatType, depthBuffer: false }));
    }
    this.ldr = new THREE.WebGLRenderTarget(rw, rh, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, type: THREE.UnsignedByteType, depthBuffer: false });
    const s = this.shared;
    s.tAlbedo.value = g.textures[0];
    s.tNormal.value = g.textures[1];
    s.tEmissive.value = g.textures[2];
    s.tDepth.value = g.textures[3];
    s.tDepthHalf.value = this.depthHalf.texture;
    (this.lightMat.uniforms.uInvRes.value as THREE.Vector2).set(1 / rw, 1 / rh);
    (this.volMat.uniforms.uInvRes.value as THREE.Vector2).set(1 / vw, 1 / vh);
    this.volPixH = vh;
    (this.mDepthDown.uniforms.uSrcTexel.value as THREE.Vector2).set(1 / rw, 1 / rh);
    this.mDepthDown.uniforms.uFactor.value = vd;
    this.mVolComp.uniforms.tVol.value = this.vol.texture;
    (this.mVolComp.uniforms.uLowRes.value as THREE.Vector2).set(vw, vh);
    (this.laserMat.uniforms.uRes.value as THREE.Vector2).set(rw / 2, rh / 2);
    this.mTone.uniforms.tHdr.value = this.hdr.texture;
    this.mTone.uniforms.tBloom.value = this.bloom.length ? this.bloom[0].texture : null;
    this.mFxaa.uniforms.tSrc.value = this.ldr.texture;
    (this.mFxaa.uniforms.uTexel.value as THREE.Vector2).set(1 / rw, 1 / rh);
    this.mFxaa.uniforms.uEnabled.value = this.q.fxaa ? 1 : 0;
  }

  private fs(mat: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.fsMesh.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.fsScene, this.fsCam);
  }

  private clear(target: THREE.WebGLRenderTarget | null, r: number, g: number, b: number, a: number, depth: boolean): void {
    this.renderer.setRenderTarget(target);
    this.clearCol.setRGB(r, g, b, THREE.LinearSRGBColorSpace);
    this.renderer.setClearColor(this.clearCol, a);
    this.renderer.clear(true, depth, false);
  }

  beginGpuTimer(): void {
    const te = this.timerExt;
    if (!te || this.queryActive) return;
    const gl = this.gl;
    // collect finished queries
    while (this.queryPending.length) {
      const q = this.queryPending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const disjoint = gl.getParameter(te.GPU_DISJOINT_EXT);
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      if (!disjoint) this.gpuMs = this.gpuMs < 0 ? ns / 1e6 : this.gpuMs * 0.9 + (ns / 1e6) * 0.1;
      this.queryPending.shift();
      this.queryPool.push(q);
    }
    if (this.queryPending.length > 4) return;
    const q = this.queryPool.pop() ?? gl.createQuery();
    if (!q) return;
    gl.beginQuery(te.TIME_ELAPSED_EXT, q);
    this.queryActive = q;
  }

  endGpuTimer(): void {
    const te = this.timerExt;
    if (!te || !this.queryActive) return;
    this.gl.endQuery(te.TIME_ELAPSED_EXT);
    this.queryPending.push(this.queryActive);
    this.queryActive = null;
  }

  render(camera: THREE.PerspectiveCamera, gScene: THREE.Scene, beamCount: number, laserCount: number, p: FrameParams, overlay: THREE.Scene | null): void {
    const r = this.renderer;
    const c = this.common;
    if (!this.gbuf || !this.hdr || !this.vol || !this.depthHalf || !this.ldr) return;
    c.uFrame.value = p.frame % 64;
    c.uTime.value = p.time;
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    c.uCamPos.value.set(e[12], e[13], e[14]);
    c.uCamRight.value.set(e[0], e[1], e[2]).normalize();
    c.uCamUp.value.set(e[4], e[5], e[6]).normalize();
    c.uCamFwd.value.set(-e[8], -e[9], -e[10]).normalize();
    const ty = Math.tan((camera.fov * Math.PI) / 360);
    c.uTanHalf.value.set(ty * camera.aspect, ty);
    this.volMat.uniforms.uPixAngle.value = (2 * ty) / this.volPixH;
    (this.laserMat.uniforms.uNear as U).value = camera.near;

    // mode look
    const build = p.mode === "build";
    this.gbufUniforms.uGrid.value = build ? 1 : 0;
    const bu = this.mBase.uniforms;
    if (build) {
      (bu.uSky.value as THREE.Vector3).set(0.2, 0.21, 0.24);
      (bu.uGround.value as THREE.Vector3).set(0.07, 0.065, 0.06);
      (bu.uKeyColor.value as THREE.Vector3).set(0.55, 0.52, 0.48);
      (bu.uBgTop.value as THREE.Vector3).set(0.035, 0.04, 0.05);
      (bu.uBgBottom.value as THREE.Vector3).set(0.012, 0.013, 0.016);
    } else {
      const k = p.mode === "show" ? 0.3 : 1;
      (bu.uSky.value as THREE.Vector3).set(0.11 * k, 0.12 * k, 0.15 * k);
      (bu.uGround.value as THREE.Vector3).set(0.03 * k, 0.03 * k, 0.034 * k);
      (bu.uKeyColor.value as THREE.Vector3).set(0.12 * k, 0.12 * k, 0.13 * k);
      (bu.uBgTop.value as THREE.Vector3).set(0.004, 0.0045, 0.006);
      (bu.uBgBottom.value as THREE.Vector3).set(0.001, 0.001, 0.0012);
    }
    const fk = build ? 0.14 : p.mode === "show" ? 0.025 : 0.05;
    (this.mFog.uniforms.uFogColor.value as THREE.Vector3).set(fk, fk * 1.03, fk * 1.12);
    this.mTone.uniforms.uExposure.value = p.exposure;

    // 1. G-buffer
    this.clear(this.gbuf, 0, 0, 0, 0, true);
    r.render(gScene, camera);
    // 2. base -> HDR
    this.fs(this.mBase, this.hdr);
    // 3. deferred spots (early-z: cone back faces behind the surface)
    if (beamCount > 0) {
      r.setRenderTarget(this.hdr);
      r.render(this.lightScene, camera);
    }
    // 4. low-res volumetrics
    this.fs(this.mDepthDown, this.depthHalf);
    this.fs(this.mFog, this.vol);
    if (beamCount > 0) {
      r.setRenderTarget(this.vol);
      r.render(this.volScene, camera);
    }
    // 5. composite volumetrics
    this.fs(this.mVolComp, this.hdr);
    // 6. lasers
    if (laserCount > 0) {
      r.setRenderTarget(this.hdr);
      r.render(this.laserScene, camera);
    }
    // 7. bloom
    const bl = this.bloom;
    if (bl.length) {
      const d = this.mBloomDown.uniforms;
      for (let i = 0; i < bl.length; i++) {
        const src = i === 0 ? this.hdr : bl[i - 1];
        d.tSrc.value = src.texture;
        (d.uSrcTexel.value as THREE.Vector2).set(1 / src.width, 1 / src.height);
        d.uPrefilter.value = i === 0 ? 1 : 0;
        this.fs(this.mBloomDown, bl[i]);
      }
      const u = this.mBloomUp.uniforms;
      for (let i = bl.length - 2; i >= 0; i--) {
        u.tSrc.value = bl[i + 1].texture;
        (u.uSrcTexel.value as THREE.Vector2).set(1 / bl[i + 1].width, 1 / bl[i + 1].height);
        this.fs(this.mBloomUp, bl[i]);
      }
    }
    // 8. auto exposure (only ever darkens: keeps big rigs pointed at the camera readable)
    const ad = this.mAdapt.uniforms;
    ad.tHdr.value = this.hdr.texture;
    ad.tPrev.value = this.adapt[this.adaptIdx].texture;
    ad.uInit.value = this.adaptInit ? 1 : 0;
    ad.uRate.value = 1 - Math.exp(-p.dt * 2.5);
    this.adaptInit = false;
    this.adaptIdx ^= 1;
    this.fs(this.mAdapt, this.adapt[this.adaptIdx]);
    this.mTone.uniforms.tExp.value = this.adapt[this.adaptIdx].texture;
    // 9. tonemap + FXAA -> canvas
    this.fs(this.mTone, this.ldr);
    this.fs(this.mFxaa, null);
    if (overlay) {
      r.setRenderTarget(null);
      r.clearDepth();
      r.render(overlay, camera);
    }
  }

  dispose(): void {
    this.disposeTargets();
    for (const a of this.adapt) a.dispose();
    this.renderer.dispose();
  }
}
