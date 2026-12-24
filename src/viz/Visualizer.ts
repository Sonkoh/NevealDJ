/**
 * Visualizer implementation (see api.ts and DESIGN.md "Visualizer — performance design").
 */
import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import type { CameraPreset, CreateVisualizer, PickHit, TransformTool, ViewMode, Visualizer, VisualizerEvents, VizStats } from "./api.ts";
import type { PatchLayout } from "../core/layout.ts";
import type { Show, StageObject, Transform, Vec3 } from "../show/types.ts";
import { V, V_STRIDE } from "../core/attributes.ts";
import { World } from "./world.ts";
import { Batch } from "./batches.ts";
import { buildStageObject, type ScreenInfo } from "./stage.ts";
import { FixtureSystem, K } from "./fixtures.ts";
import { BeamBuffer, LaserBuffer } from "./beams.ts";
import { HazeSim, HAZE_FMAX } from "./haze.ts";
import { buildGoboTexture } from "./gobos.ts";
import { Pipeline, QUALITY, type QualityName, type QualitySettings } from "./pipeline.ts";
import { CameraController } from "./camera.ts";
import { solveAim } from "./kinematics.ts";
import { m34TS } from "./math.ts";

interface ScreenRec {
  info: ScreenInfo;
  batch: Batch;
  mat: THREE.RawShaderMaterial;
  avg: Float32Array;
}

interface SourceRec {
  source: TexImageSource;
  tex: THREE.Texture;
  dynamic: boolean;
  lastSample: number;
  avg: Float32Array;
}

const _ro = new Float32Array(3);
const _rd = new Float32Array(3);
const _hitN = new Float32Array(3);
const _tmpM = new Float32Array(12);
const _v3 = new THREE.Vector3();

/** ray (world) vs owner OBB; returns t or -1, local face normal written to _hitN (world) */
function rayOwner(world: World, o: number, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
  const iv = world.ownerInv, io = o * 12;
  const b = world.ownerBox, bo = o * 6;
  if (b[bo] === b[bo + 3] && b[bo + 1] === b[bo + 4]) return -1;
  const lox = iv[io] * ox + iv[io + 1] * oy + iv[io + 2] * oz + iv[io + 3];
  const loy = iv[io + 4] * ox + iv[io + 5] * oy + iv[io + 6] * oz + iv[io + 7];
  const loz = iv[io + 8] * ox + iv[io + 9] * oy + iv[io + 10] * oz + iv[io + 11];
  const ldx = iv[io] * dx + iv[io + 1] * dy + iv[io + 2] * dz;
  const ldy = iv[io + 4] * dx + iv[io + 5] * dy + iv[io + 6] * dz;
  const ldz = iv[io + 8] * dx + iv[io + 9] * dy + iv[io + 10] * dz;
  let tmin = -Infinity, tmax = Infinity, axis = -1, sgn = 0;
  const lo = [lox, loy, loz], ld = [ldx, ldy, ldz];
  for (let a = 0; a < 3; a++) {
    const mn = b[bo + a], mx = b[bo + 3 + a];
    if (Math.abs(ld[a]) < 1e-9) {
      if (lo[a] < mn || lo[a] > mx) return -1;
      continue;
    }
    let t1 = (mn - lo[a]) / ld[a], t2 = (mx - lo[a]) / ld[a];
    let s = -1;
    if (t1 > t2) {
      const x = t1; t1 = t2; t2 = x; s = 1;
    }
    if (t1 > tmin) { tmin = t1; axis = a; sgn = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  if (tmax < 0) return -1;
  const t = tmin >= 0 ? tmin : tmax;
  // normal: local axis -> world (via owner rotation, approximately for non-uniform scale)
  const m = world.ownerM, mo = o * 12;
  if (axis < 0) { _hitN[0] = 0; _hitN[1] = 1; _hitN[2] = 0; return t; }
  const nx = m[mo + axis] * sgn, ny = m[mo + 4 + axis] * sgn, nz = m[mo + 8 + axis] * sgn;
  const l = Math.hypot(nx, ny, nz) || 1;
  _hitN[0] = nx / l; _hitN[1] = ny / l; _hitN[2] = nz / l;
  return t;
}

class VisualizerImpl implements Visualizer {
  private canvas: HTMLCanvasElement;
  private ev: VisualizerEvents;
  private pipe: Pipeline;
  private world: World;
  private fixtures = new FixtureSystem();
  private beams: BeamBuffer;
  private lasers = new LaserBuffer(2048);
  private haze = new HazeSim();
  private cam: CameraController;
  private show: Show | null = null;
  private layout: PatchLayout | null = null;
  private vis = new Float32Array(0);
  private mode: ViewMode = "build";
  private tool: TransformTool = "select";
  private snap = { enabled: false, grid: 0.5, angle: 15 };
  private qName: QualityName = "high";
  private q: QualitySettings = QUALITY.high;
  private hazeLevel = 0.15;
  /** bounds of everything except floors (camera presets, haze grid) */
  private stageBounds = new Float32Array([-10, 0, -10, 10, 8, 10]);
  private selF = new Set<string>();
  private selS = new Set<string>();
  private fixtureOwner = new Map<string, number>();
  private stageOwner = new Map<string, number>();
  private stageById = new Map<string, StageObject>();
  private screens: ScreenRec[] = [];
  private sources = new Map<string, SourceRec>();
  private overlay = new THREE.Scene();
  private tc: TransformControls;
  private proxy = new THREE.Object3D();
  private ghost: THREE.Group;
  private ghostSpec: { size: Vec3; kind: "fixture" | "stage"; hang: boolean } | null = null;
  private crosshair: THREE.Group;
  private aimMode = false;
  /** frame of the light show (stage objects of type "area"), as lines over the picture */
  private areas: { id: string; o: StageObject; line: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial> }[] = [];
  private areaShown = true;
  private marquee: HTMLDivElement;
  private raf = 0;
  private last = 0;
  private time = 0;
  private frameNo = 0;
  private stats: VizStats = { fps: 0, frameMs: 0, drawCalls: 0, beams: 0, triangles: 0 };
  private fpsAcc = 0;
  private fpsFrames = 0;
  private cpuAcc = 0;
  private statsT = 0;
  private camChangeT = 0;
  private camDirty = false;
  private povFixture: string | null = null;
  private disposed = false;
  private ro: ResizeObserver | null = null;
  // drag state
  private drag: { kind: "none" | "orbit" | "pan" | "fly" | "marquee" | "click" | "aim"; x0: number; y0: number; x: number; y: number; button: number; shift: boolean; ctrl: boolean; id: number } = { kind: "none", x0: 0, y0: 0, x: 0, y: 0, button: 0, shift: false, ctrl: false, id: -1 };
  private dragStart: { proxy: THREE.Matrix4; items: { kind: "fixture" | "stage"; id: string; m: THREE.Matrix4; owner: number }[] } | null = null;
  private live: { fixtures: Record<string, Transform>; stage: Record<string, Transform> } | null = null;

  constructor(canvas: HTMLCanvasElement, events: VisualizerEvents) {
    this.canvas = canvas;
    this.ev = events;
    this.beams = new BeamBuffer(this.q.maxBeams + 64);
    this.pipe = new Pipeline(canvas, this.beams, this.lasers);
    this.pipe.common.tGobo.value = buildGoboTexture();
    this.world = new World(this.pipe.gbufMat);
    this.cam = new CameraController(1);
    this.cam.set([14, 9, 22], [0, 2.5, -2]);
    this.pipe.setQuality(this.q);

    // overlays
    this.tc = new TransformControls(this.cam.camera, canvas);
    this.tc.setSize(0.9);
    this.overlay.add(this.tc.getHelper());
    this.overlay.add(this.proxy);
    this.tc.addEventListener("dragging-changed", (e) => {
      if ((e as unknown as { value: boolean }).value) this.onDragStart();
      else this.onDragEnd();
    });
    this.tc.addEventListener("objectChange", () => this.onDragMove());
    this.ghost = new THREE.Group();
    const gbox = new THREE.BoxGeometry(1, 1, 1);
    gbox.translate(0, 0.5, 0);
    this.ghost.add(new THREE.Mesh(gbox, new THREE.MeshBasicMaterial({ color: 0x3fa9ff, transparent: true, opacity: 0.18, depthTest: false })));
    this.ghost.add(new THREE.LineSegments(new THREE.EdgesGeometry(gbox), new THREE.LineBasicMaterial({ color: 0x7cc4ff, depthTest: false })));
    this.ghost.visible = false;
    this.overlay.add(this.ghost);
    this.crosshair = new THREE.Group();
    const cm = new THREE.LineBasicMaterial({ color: 0xffb020, depthTest: false });
    const cg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.6, 0, 0), new THREE.Vector3(0.6, 0, 0), new THREE.Vector3(0, 0, -0.6), new THREE.Vector3(0, 0, 0.6), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.6, 0)]);
    this.crosshair.add(new THREE.LineSegments(cg, cm));
    const ring = new THREE.RingGeometry(0.32, 0.36, 40);
    ring.rotateX(-Math.PI / 2);
    this.crosshair.add(new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0xffb020, depthTest: false, side: THREE.DoubleSide })));
    this.crosshair.visible = false;
    this.overlay.add(this.crosshair);

    this.marquee = document.createElement("div");
    Object.assign(this.marquee.style, { position: "fixed", border: "1px solid #5fb0ff", background: "rgba(80,160,255,0.12)", pointerEvents: "none", display: "none", zIndex: "50" });
    document.body.appendChild(this.marquee);

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onContextMenu);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    if (typeof ResizeObserver !== "undefined") {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(canvas);
    }
    this.resize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------------ show structure

  setShow(show: Show, layout: PatchLayout): void {
    this.show = show;
    this.layout = layout;
    const w = this.world;
    w.reset();
    this.fixtureOwner.clear();
    this.stageOwner.clear();
    this.stageById.clear();
    const infos: ScreenInfo[] = [];
    for (let i = 0; i < show.stage.length; i++) {
      const o = show.stage[i];
      this.stageById.set(o.id, o);
      if (o.hidden) continue;
      const lt = this.live?.stage[o.id];
      const owner = w.addOwner({ kind: "stage", id: o.id, index: i, type: o.type, pickable: o.type !== "area", hangable: false }, lt ?? o.transform, true);
      this.stageOwner.set(o.id, owner);
      const info = buildStageObject(w, o, owner);
      if (info) infos.push(info);
    }
    this.buildAreas(show);
    this.fixtures.build(w, show, layout);
    for (let i = 0; i < this.fixtures.n; i++) this.fixtureOwner.set(this.fixtures.ids[i], this.fixtures.owner[i]);
    this.applySelectionFlags();
    w.computeBounds();
    this.configureHaze();
    this.buildScreens(infos);
    this.beams.setCapacity(this.q.maxBeams + this.screens.length + 64);
    this.updateGizmo();
  }

  private buildAreas(show: Show): void {
    for (const a of this.areas) { this.overlay.remove(a.line); a.line.geometry.dispose(); a.line.material.dispose(); }
    this.areas = show.stage.filter((o) => o.type === "area" && !o.hidden).map((o) => {
      const box = new THREE.BoxGeometry(Number(o.params.w) || 1, Number(o.params.h) || 1, Number(o.params.d) || 1).translate(0, (Number(o.params.h) || 1) / 2, 0);
      const line = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: o.color ?? "#ff9f0a", transparent: true }));
      box.dispose();
      this.overlay.add(line);
      return { id: o.id, o, line };
    });
  }

  /** follows gizmo drags; brighter while selected */
  private updateAreas(): void {
    for (const a of this.areas) {
      const l = a.line, t = this.live?.stage[a.id] ?? a.o.transform, D = Math.PI / 180;
      l.visible = this.areaShown;
      l.material.opacity = this.mode !== "build" ? 0.2 : this.selS.has(a.id) ? 1 : 0.55;
      l.position.set(...t.position);
      l.rotation.set(t.rotation[0] * D, t.rotation[1] * D, t.rotation[2] * D, "XYZ");
      l.scale.set(...(t.scale ?? [1, 1, 1]));
    }
  }

  private configureHaze(): void {
    // haze grid bounds: everything except the floor, padded, capped
    const w = this.world;
    let x0 = Infinity, y1 = 6, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < w.owners.length; i++) {
      if (w.owners[i].type === "floor") continue;
      const m = w.ownerM, mo = i * 12, b = w.ownerBox, bo = i * 6;
      if (b[bo] === b[bo + 3]) continue;
      for (let c = 0; c < 8; c++) {
        const lx = c & 1 ? b[bo + 3] : b[bo], ly = c & 2 ? b[bo + 4] : b[bo + 1], lz = c & 4 ? b[bo + 5] : b[bo + 2];
        const px = m[mo] * lx + m[mo + 1] * ly + m[mo + 2] * lz + m[mo + 3];
        const py = m[mo + 4] * lx + m[mo + 5] * ly + m[mo + 6] * lz + m[mo + 7];
        const pz = m[mo + 8] * lx + m[mo + 9] * ly + m[mo + 10] * lz + m[mo + 11];
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); y1 = Math.max(y1, py);
      }
    }
    if (!Number.isFinite(x0)) { x0 = -10; x1 = 10; z0 = -10; z1 = 10; }
    const sb = this.stageBounds;
    sb[0] = x0; sb[1] = 0; sb[2] = z0; sb[3] = x1; sb[4] = y1; sb[5] = z1;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const hx = Math.min(45, (x1 - x0) / 2 + 3), hz = Math.min(45, (z1 - z0) / 2 + 3);
    const min = [cx - hx, 0, cz - hz], max = [cx + hx, Math.min(30, y1 + 2), cz + hz];
    const d = this.q.haze;
    this.haze.configure(min, max, d[0], d[1], d[2]);
    const c = this.pipe.common;
    c.uHazeMin.value.set(min[0], min[1], min[2]);
    c.uHazeMax.value.set(max[0], max[1], max[2]);
    c.uHazeInvSize.value.set(1 / (max[0] - min[0]), 1 / (max[1] - min[1]), 1 / (max[2] - min[2]));
    c.tHaze.value = this.haze.texture;
  }

  private buildScreens(infos: ScreenInfo[]): void {
    for (const s of this.screens) {
      this.world.scene.remove(s.batch.mesh);
      s.batch.dispose();
      s.mat.dispose();
    }
    this.screens = [];
    for (const info of infos) {
      const mat = this.pipe.makeScreenMaterial();
      const batch = new Batch("screen", this.world.geos.panel, mat, 1);
      m34TS(_tmpM, 0, 0, info.h / 2, 0.004, info.w, info.h, 1);
      batch.add(info.owner, _tmpM, 0, 0.02, 0.02, 0.02, 0.4, 0, 0, 0, 0);
      batch.markDynamicStart();
      batch.refreshStatic(this.world.ownerM, this.world.ownerSel);
      batch.commit();
      const pitch = Math.max(0.5, info.pitch) / 1000;
      (mat.uniforms.uPixels.value as THREE.Vector2).set(Math.round(info.w / pitch), Math.round(info.h / pitch));
      this.world.scene.add(batch.mesh);
      const rec: ScreenRec = { info, batch, mat, avg: new Float32Array([0.25, 0.25, 0.28]) };
      this.screens.push(rec);
      this.bindScreenSource(rec);
    }
  }

  private bindScreenSource(rec: ScreenRec): void {
    const src = this.sources.get(rec.info.id);
    rec.mat.uniforms.tMedia.value = src ? src.tex : null;
    rec.mat.uniforms.uHasMedia.value = src ? 1 : 0;
  }

  setScreenSource(screenId: string, source: TexImageSource | null): void {
    const old = this.sources.get(screenId);
    if (old && old.source === source) return;
    if (old) {
      old.tex.dispose();
      this.sources.delete(screenId);
    }
    if (source) {
      const isVideo = typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement;
      const tex = isVideo ? new THREE.VideoTexture(source as HTMLVideoElement) : new THREE.Texture(source as HTMLCanvasElement);
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;
      const dynamic = !(typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) && !(typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap);
      this.sources.set(screenId, { source, tex, dynamic: dynamic && !isVideo, lastSample: 0, avg: new Float32Array([0.3, 0.3, 0.3]) });
    }
    for (const s of this.screens) if (s.info.id === screenId) this.bindScreenSource(s);
  }

  private sampleCanvas: HTMLCanvasElement | null = null;
  private sampleCtx: CanvasRenderingContext2D | null = null;

  /** cheap average colour of a media source (2 Hz, 4x4 downsample) for the screen's light spill */
  private sampleAvg(src: SourceRec): void {
    try {
      if (!this.sampleCanvas) {
        this.sampleCanvas = document.createElement("canvas");
        this.sampleCanvas.width = 4;
        this.sampleCanvas.height = 4;
        this.sampleCtx = this.sampleCanvas.getContext("2d", { willReadFrequently: true });
      }
      const ctx = this.sampleCtx;
      if (!ctx) return;
      ctx.drawImage(src.source as CanvasImageSource, 0, 0, 4, 4);
      const d = ctx.getImageData(0, 0, 4, 4).data;
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < 64; i += 4) {
        r += (d[i] / 255) ** 2.2; g += (d[i + 1] / 255) ** 2.2; b += (d[i + 2] / 255) ** 2.2;
      }
      src.avg[0] = r / 16; src.avg[1] = g / 16; src.avg[2] = b / 16;
    } catch {
      // tainted / not ready: keep previous estimate
    }
  }

  // ------------------------------------------------------------------ state setters

  pushVisual(visual: Float32Array, _engineTime: number): void {
    if (this.vis.length !== visual.length) this.vis = new Float32Array(visual.length);
    this.vis.set(visual);
  }

  setSelection(fixtureIds: string[], stageIds: string[]): void {
    this.selF = new Set(fixtureIds);
    this.selS = new Set(stageIds);
    this.applySelectionFlags();
    this.updateGizmo();
  }

  private applySelectionFlags(): void {
    const w = this.world;
    for (let i = 0; i < w.owners.length; i++) {
      const o = w.owners[i];
      w.ownerSel[i] = (o.kind === "fixture" ? this.selF.has(o.id) : this.selS.has(o.id)) ? 1 : 0;
    }
    w.refreshStatic();
    for (const s of this.screens) {
      s.batch.refreshStatic(w.ownerM, w.ownerSel);
    }
  }

  setMode(mode: ViewMode, area = false): void {
    this.mode = mode;
    this.areaShown = area || mode === "build";
    this.updateGizmo();
  }

  setTool(tool: TransformTool): void {
    this.tool = tool;
    this.updateGizmo();
  }

  setSnap(snap: { enabled: boolean; grid: number; angle: number }): void {
    this.snap = { ...snap };
    this.tc.setTranslationSnap(snap.enabled && snap.grid > 0 ? snap.grid : null);
    this.tc.setRotationSnap(snap.enabled && snap.angle > 0 ? (snap.angle * Math.PI) / 180 : null);
    this.tc.setScaleSnap(snap.enabled ? 0.1 : null);
  }

  beginPlace(ghost: { size: Vec3; kind: "fixture" | "stage"; hang: boolean } | null): void {
    this.ghostSpec = ghost;
    if (!ghost) this.ghost.visible = false;
  }

  setAimMode(on: boolean): void {
    this.aimMode = on;
    if (!on) this.crosshair.visible = false;
  }

  setQuality(q: "low" | "medium" | "high" | "ultra"): void {
    if (!QUALITY[q]) return;
    this.qName = q;
    this.q = QUALITY[q];
    this.pipe.setQuality(this.q);
    this.beams.setCapacity(this.q.maxBeams + this.screens.length + 64);
    if (this.show) this.configureHaze();
    this.resize();
  }

  setHaze(level: number): void {
    this.hazeLevel = Math.max(0, Math.min(1, level));
  }

  // ------------------------------------------------------------------ camera

  private stageCentre(out: number[]): void {
    const b = this.stageBounds;
    out[0] = (b[0] + b[3]) / 2;
    out[1] = Math.max(1, (b[4] - b[1]) * 0.3);
    out[2] = (b[2] + b[5]) / 2;
  }

  setCameraPreset(p: CameraPreset, fixtureId?: string): void {
    this.povFixture = null;
    const b = this.stageBounds;
    const c = [0, 0, 0];
    this.stageCentre(c);
    // size of the "interesting" area (exclude huge floors)
    const sx = Math.min(60, b[3] - b[0]), sz = Math.min(60, b[5] - b[2]);
    const r = Math.max(8, Math.max(sx, sz) * 0.75);
    switch (p) {
      case "top":
        this.cam.transitionTo([c[0], r * 2.2, c[2] + 0.01], [c[0], 0, c[2]]);
        break;
      case "front":
        this.cam.transitionTo([c[0], c[1] + 1.5, c[2] + r * 1.7], [c[0], c[1] + 1.5, c[2]]);
        break;
      case "side":
        this.cam.transitionTo([c[0] + r * 1.7, c[1] + 1.5, c[2]], [c[0], c[1] + 1.5, c[2]]);
        break;
      case "audience":
        this.cam.transitionTo([c[0] + 1.5, 1.7, c[2] + r * 1.3], [c[0], 4, c[2] - r * 0.3]);
        break;
      case "fixture-pov":
        if (fixtureId && this.fixtureOwner.has(fixtureId)) this.povFixture = fixtureId;
        break;
      default:
        this.cam.transitionTo([c[0] + r * 0.9, c[1] + r * 0.55, c[2] + r * 1.25], [c[0], c[1], c[2]]);
    }
  }

  setCamera(cam: { position: Vec3; target: Vec3 }): void {
    this.povFixture = null;
    this.cam.set(cam.position, cam.target);
  }

  // ------------------------------------------------------------------ picking

  private rayFromClient(x: number, y: number): boolean {
    const r = this.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const nx = ((x - r.left) / r.width) * 2 - 1;
    const ny = -(((y - r.top) / r.height) * 2 - 1);
    const cam = this.cam.camera;
    cam.updateMatrixWorld();
    _v3.set(nx, ny, 0.5).unproject(cam);
    const p = cam.position;
    _ro[0] = p.x; _ro[1] = p.y; _ro[2] = p.z;
    const dx = _v3.x - p.x, dy = _v3.y - p.y, dz = _v3.z - p.z;
    const l = Math.hypot(dx, dy, dz) || 1;
    _rd[0] = dx / l; _rd[1] = dy / l; _rd[2] = dz / l;
    return true;
  }

  /** filter: 0 = everything, 1 = fixtures only, 2 = surfaces (stage + ground) */
  private raycast(x: number, y: number, filter: number): PickHit | null {
    if (!this.rayFromClient(x, y)) return null;
    const w = this.world;
    let best = Infinity, bo = -1;
    let bn0 = 0, bn1 = 1, bn2 = 0;
    for (let i = 0; i < w.owners.length; i++) {
      const o = w.owners[i];
      if (!o.pickable) continue;
      if (filter === 1 && o.kind !== "fixture") continue;
      if (filter === 2 && o.kind !== "stage") continue;
      const t = rayOwner(w, i, _ro[0], _ro[1], _ro[2], _rd[0], _rd[1], _rd[2]);
      if (t >= 0 && t < best) {
        best = t; bo = i; bn0 = _hitN[0]; bn1 = _hitN[1]; bn2 = _hitN[2];
      }
    }
    if (bo >= 0) {
      const o = w.owners[bo];
      return { kind: o.kind, id: o.id, point: [_ro[0] + _rd[0] * best, _ro[1] + _rd[1] * best, _ro[2] + _rd[2] * best], normal: [bn0, bn1, bn2] };
    }
    if (filter === 1) return null;
    // ground plane y = 0
    if (_rd[1] < -1e-6) {
      const t = -_ro[1] / _rd[1];
      return { kind: "ground", point: [_ro[0] + _rd[0] * t, 0, _ro[2] + _rd[2] * t], normal: [0, 1, 0] };
    }
    return null;
  }

  pick(clientX: number, clientY: number): PickHit | null {
    return this.raycast(clientX, clientY, 0);
  }

  pickRect(x0: number, y0: number, x1: number, y1: number): { fixtures: string[]; stage: string[] } {
    const out = { fixtures: [] as string[], stage: [] as string[] };
    const r = this.canvas.getBoundingClientRect();
    const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
    const cam = this.cam.camera;
    cam.updateMatrixWorld();
    const w = this.world;
    for (let i = 0; i < w.owners.length; i++) {
      const o = w.owners[i];
      if (!o.pickable || o.type === "floor") continue;
      const b = w.ownerBox, bo = i * 6, m = w.ownerM, mo = i * 12;
      const lx = (b[bo] + b[bo + 3]) / 2, ly = (b[bo + 1] + b[bo + 4]) / 2, lz = (b[bo + 2] + b[bo + 5]) / 2;
      _v3.set(m[mo] * lx + m[mo + 1] * ly + m[mo + 2] * lz + m[mo + 3], m[mo + 4] * lx + m[mo + 5] * ly + m[mo + 6] * lz + m[mo + 7], m[mo + 8] * lx + m[mo + 9] * ly + m[mo + 10] * lz + m[mo + 11]);
      _v3.project(cam);
      if (_v3.z > 1 || _v3.z < -1) continue;
      const sx = r.left + ((_v3.x + 1) / 2) * r.width, sy = r.top + ((1 - _v3.y) / 2) * r.height;
      if (sx >= ax && sx <= bx && sy >= ay && sy <= by) (o.kind === "fixture" ? out.fixtures : out.stage).push(o.id);
    }
    return out;
  }

  aimAngles(fixtureId: string, point: Vec3, currentPan: number, currentTilt: number): { pan: number; tilt: number } | null {
    const lf = this.layout?.byId.get(fixtureId);
    const f = this.show?.fixtures.find((x) => x.id === fixtureId);
    if (!lf || !f) return null;
    const i = lf.index;
    const k = this.fixtures.kind[i];
    if (k !== K.MH && k !== K.SCAN) return null;
    const t = this.live?.fixtures[fixtureId] ?? f.transform;
    return solveAim(
      {
        position: t.position, rotation: t.rotation, pivotY: this.fixtures.pivot[i], panRange: this.fixtures.panRange[i], tiltRange: this.fixtures.tiltRange[i],
        invertPan: f.invertPan, invertTilt: f.invertTilt, swapPanTilt: f.swapPanTilt, scanner: k === K.SCAN,
      },
      point, currentPan, currentTilt,
    );
  }

  // ------------------------------------------------------------------ gizmo

  private updateGizmo(): void {
    const tc = this.tc;
    if (tc.dragging) return;
    const ok = this.mode === "build" && this.tool !== "select" && (this.selF.size > 0 || this.selS.size > 0);
    const items: { t: Transform }[] = [];
    if (ok && this.show) {
      for (const f of this.show.fixtures) if (this.selF.has(f.id)) items.push({ t: this.live?.fixtures[f.id] ?? f.transform });
      for (const o of this.show.stage) if (this.selS.has(o.id) && !o.locked && !o.hidden) items.push({ t: this.live?.stage[o.id] ?? o.transform });
    }
    if (!ok || items.length === 0) {
      tc.detach();
      return;
    }
    const p = this.proxy;
    if (items.length === 1) {
      const t = items[0].t;
      p.position.set(t.position[0], t.position[1], t.position[2]);
      p.rotation.set((t.rotation[0] * Math.PI) / 180, (t.rotation[1] * Math.PI) / 180, (t.rotation[2] * Math.PI) / 180, "XYZ");
    } else {
      let x = 0, y = 0, z = 0;
      for (const it of items) { x += it.t.position[0]; y += it.t.position[1]; z += it.t.position[2]; }
      p.position.set(x / items.length, y / items.length, z / items.length);
      p.rotation.set(0, 0, 0);
    }
    p.scale.set(1, 1, 1);
    p.updateMatrixWorld(true);
    tc.setMode(this.tool === "move" ? "translate" : this.tool === "rotate" ? "rotate" : "scale");
    tc.setSpace(items.length === 1 && this.tool !== "move" ? "local" : "world");
    tc.attach(p);
  }

  private onDragStart(): void {
    if (!this.show) return;
    this.proxy.updateMatrixWorld(true);
    const items: { kind: "fixture" | "stage"; id: string; m: THREE.Matrix4; owner: number }[] = [];
    const mk = (t: Transform): THREE.Matrix4 => {
      const m = new THREE.Matrix4();
      const s = t.scale ?? [1, 1, 1];
      m.compose(new THREE.Vector3(...t.position), new THREE.Quaternion().setFromEuler(new THREE.Euler((t.rotation[0] * Math.PI) / 180, (t.rotation[1] * Math.PI) / 180, (t.rotation[2] * Math.PI) / 180, "XYZ")), new THREE.Vector3(s[0], s[1], s[2]));
      return m;
    };
    for (const f of this.show.fixtures) if (this.selF.has(f.id)) items.push({ kind: "fixture", id: f.id, m: mk(f.transform), owner: this.fixtureOwner.get(f.id) ?? -1 });
    for (const o of this.show.stage) if (this.selS.has(o.id) && !o.locked && !o.hidden) items.push({ kind: "stage", id: o.id, m: mk(o.transform), owner: this.stageOwner.get(o.id) ?? -1 });
    this.dragStart = { proxy: this.proxy.matrixWorld.clone(), items };
  }

  private computeLive(): { fixtures: Record<string, Transform>; stage: Record<string, Transform> } | null {
    const ds = this.dragStart;
    if (!ds) return null;
    this.proxy.updateMatrixWorld(true);
    const delta = new THREE.Matrix4().copy(this.proxy.matrixWorld).multiply(new THREE.Matrix4().copy(ds.proxy).invert());
    const out = { fixtures: {} as Record<string, Transform>, stage: {} as Record<string, Transform> };
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3(), eul = new THREE.Euler();
    const r = (v: number): number => Math.round(v * 1e4) / 1e4;
    for (const it of ds.items) {
      const m = new THREE.Matrix4().multiplyMatrices(delta, it.m);
      m.decompose(pos, quat, scl);
      eul.setFromQuaternion(quat, "XYZ");
      const t: Transform = { position: [r(pos.x), r(pos.y), r(pos.z)], rotation: [r((eul.x * 180) / Math.PI), r((eul.y * 180) / Math.PI), r((eul.z * 180) / Math.PI)] };
      if (it.kind === "stage") {
        if (Math.abs(scl.x - 1) > 1e-4 || Math.abs(scl.y - 1) > 1e-4 || Math.abs(scl.z - 1) > 1e-4) t.scale = [r(scl.x), r(scl.y), r(scl.z)];
        out.stage[it.id] = t;
      } else out.fixtures[it.id] = t;
    }
    return out;
  }

  private onDragMove(): void {
    const live = this.computeLive();
    if (!live || !this.dragStart) return;
    this.live = live;
    const w = this.world;
    for (const it of this.dragStart.items) {
      if (it.owner < 0) continue;
      const t = it.kind === "fixture" ? live.fixtures[it.id] : live.stage[it.id];
      if (t) w.setOwnerTransform(it.owner, t, it.kind === "stage");
    }
    w.refreshStatic();
    for (const s of this.screens) s.batch.refreshStatic(w.ownerM, w.ownerSel);
    this.ev.onTransformLive?.(live);
  }

  private onDragEnd(): void {
    const live = this.computeLive();
    this.dragStart = null;
    if (live) this.ev.onTransformCommit?.(live);
    // keep `live` until the next setShow so the scene does not snap back while the store updates
    this.live = null;
  }

  // ------------------------------------------------------------------ input

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.tc.dragging || (this.tc.object && this.tc.axis !== null)) return;
    this.povFixture = null;
    const d = this.drag;
    d.x0 = d.x = e.clientX;
    d.y0 = d.y = e.clientY;
    d.button = e.button;
    d.shift = e.shiftKey;
    d.ctrl = e.ctrlKey || e.metaKey;
    d.id = e.pointerId;
    if (e.button === 2) {
      d.kind = "fly";
      this.cam.flying = true;
    } else if (e.button === 1) {
      d.kind = e.shiftKey ? "pan" : "orbit";
      e.preventDefault();
    } else if (e.button === 0) {
      if (e.altKey) d.kind = "orbit";
      else if (this.aimMode) {
        d.kind = "aim";
        const hit = this.raycast(e.clientX, e.clientY, 2);
        if (hit) this.ev.onAim?.(hit.point, "start");
      } else d.kind = "click";
    } else return;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    const d = this.drag;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    switch (d.kind) {
      case "orbit":
        this.cam.orbit(dx, dy);
        return;
      case "pan":
        this.cam.pan(dx, dy, this.canvas.clientHeight);
        return;
      case "fly":
        this.cam.look(dx, dy);
        return;
      case "aim": {
        const hit = this.raycast(e.clientX, e.clientY, 2);
        if (hit) {
          this.crosshair.visible = true;
          this.crosshair.position.set(hit.point[0], hit.point[1] + 0.01, hit.point[2]);
          this.ev.onAim?.(hit.point, "move");
        }
        return;
      }
      case "click":
        if (Math.hypot(d.x - d.x0, d.y - d.y0) > 5) {
          if (this.mode === "show" || this.ghostSpec) {
            d.kind = "orbit";
          } else {
            const hit = this.raycast(d.x0, d.y0, this.mode === "build" ? 0 : 1);
            if (hit && hit.kind !== "ground" && !(hit.kind === "stage" && this.stageById.get(hit.id ?? "")?.locked)) d.kind = "orbit";
            else d.kind = "marquee";
          }
        }
        return;
      case "marquee": {
        const s = this.marquee.style;
        s.display = "block";
        s.left = Math.min(d.x0, d.x) + "px";
        s.top = Math.min(d.y0, d.y) + "px";
        s.width = Math.abs(d.x - d.x0) + "px";
        s.height = Math.abs(d.y - d.y0) + "px";
        return;
      }
      default:
        break;
    }
    // hover
    if (this.ghostSpec && this.mode === "build") this.updateGhost(e.clientX, e.clientY);
    else this.ghost.visible = false;
    if (this.aimMode) {
      const hit = this.raycast(e.clientX, e.clientY, 2);
      this.crosshair.visible = !!hit;
      if (hit) this.crosshair.position.set(hit.point[0], hit.point[1] + 0.01, hit.point[2]);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const d = this.drag;
    if (d.id !== e.pointerId && d.kind !== "none") return;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    switch (d.kind) {
      case "fly":
        this.cam.flying = false;
        this.cam.clearKeys();
        break;
      case "aim": {
        const hit = this.raycast(e.clientX, e.clientY, 2);
        this.ev.onAim?.(hit ? hit.point : [0, 0, 0], "end");
        break;
      }
      case "click":
        this.handleClick(e.clientX, e.clientY, d.shift, d.ctrl);
        break;
      case "marquee": {
        this.marquee.style.display = "none";
        const ids = this.pickRect(d.x0, d.y0, d.x, d.y);
        if (this.mode !== "build") ids.stage = [];
        const locked = (id: string): boolean => !!this.stageById.get(id)?.locked;
        ids.stage = ids.stage.filter((id) => !locked(id));
        this.ev.onSelect?.(ids, d.shift ? "add" : d.ctrl ? "toggle" : "replace");
        break;
      }
      default:
        break;
    }
    d.kind = "none";
  };

  private handleClick(x: number, y: number, shift: boolean, ctrl: boolean): void {
    if (this.ghostSpec && this.mode === "build") {
      const hit = this.raycast(x, y, 2);
      if (hit) this.ev.onPlace?.(hit);
      return;
    }
    if (this.mode === "show") return;
    const hit = this.raycast(x, y, this.mode === "build" ? 0 : 1);
    const ids = { fixtures: [] as string[], stage: [] as string[] };
    if (hit && hit.id) {
      if (hit.kind === "fixture") ids.fixtures.push(hit.id);
      else if (hit.kind === "stage" && !this.stageById.get(hit.id)?.locked) ids.stage.push(hit.id);
    }
    if (!ids.fixtures.length && !ids.stage.length && (shift || ctrl)) return;
    this.ev.onSelect?.(ids, shift ? "add" : ctrl ? "toggle" : "replace");
  }

  private updateGhost(x: number, y: number): void {
    const g = this.ghostSpec;
    if (!g) return;
    const hit = this.raycast(x, y, 2);
    if (!hit) {
      this.ghost.visible = false;
      return;
    }
    let px = hit.point[0], py = hit.point[1], pz = hit.point[2];
    let hang = g.hang || hit.normal[1] < -0.5;
    const obj = hit.id ? this.stageById.get(hit.id) : undefined;
    if (obj && obj.type === "truss" && g.kind === "fixture") {
      // snap under the truss bottom chord, on its axis
      const o = this.stageOwner.get(obj.id) ?? -1;
      if (o >= 0) {
        const iv = this.world.ownerInv, m = this.world.ownerM, io = o * 12;
        const lx = iv[io] * px + iv[io + 1] * py + iv[io + 2] * pz + iv[io + 3];
        const b = this.world.ownerBox, bo = o * 6;
        const ly = b[bo + 1];
        px = m[io] * lx + m[io + 1] * ly + m[io + 3];
        py = m[io + 4] * lx + m[io + 5] * ly + m[io + 7];
        pz = m[io + 8] * lx + m[io + 9] * ly + m[io + 11];
        hang = true;
      }
    } else if (this.snap.enabled && this.snap.grid > 0) {
      px = Math.round(px / this.snap.grid) * this.snap.grid;
      pz = Math.round(pz / this.snap.grid) * this.snap.grid;
    }
    this.ghost.visible = true;
    this.ghost.position.set(px, py, pz);
    this.ghost.scale.set(Math.max(0.05, g.size[0]), Math.max(0.05, g.size[1]) * (hang ? -1 : 1), Math.max(0.05, g.size[2]));
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.povFixture = null;
    const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1;
    this.cam.dolly(e.deltaY * k);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    // the keys belong to the camera unless they are being typed somewhere, or are part of another shortcut
    if (!this.cam.flying) {
      const el = e.target as HTMLElement | null, tag = el?.tagName;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !this.canvas.clientWidth) return;
      if (tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      if (tag === "INPUT" && !["checkbox", "radio", "range", "button", "color"].includes((el as HTMLInputElement).type)) return;
      if (document.querySelector('[role="dialog"]')) return;
    }
    if (this.cam.keyDown(e.code) && !e.code.startsWith("Shift")) e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.cam.keyUp(e.code);
  };

  private onBlur = (): void => {
    this.cam.clearKeys();
  };

  // ------------------------------------------------------------------ frame

  resize(): void {
    const c = this.canvas;
    const cssW = Math.max(1, c.clientWidth || c.width || 1);
    const cssH = Math.max(1, c.clientHeight || c.height || 1);
    const dpr = Math.min(this.q.dprCap, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    this.pipe.setSize(cssW * dpr, cssH * dpr);
    this.cam.camera.aspect = cssW / cssH;
    this.cam.camera.updateProjectionMatrix();
    this.cam.changed = true;
  }

  private frame = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const t0 = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 0.1) dt = 0.1;
    this.time += dt;
    this.frameNo++;
    const pipe = this.pipe;
    pipe.beginGpuTimer();
    pipe.renderer.info.reset();

    if (this.cam.update(dt)) this.camDirty = true;
    if (this.cam.changed) {
      this.cam.changed = false;
      this.camDirty = true;
    }

    // fixtures, beams, lasers, haze
    const beams = this.beams;
    beams.begin();
    this.lasers.begin();
    const perCell = this.fixtures.primaryBeams + this.fixtures.cellBeams <= this.q.maxBeams;
    const laserPx = 1.4 * Math.max(1, pipe.rh / 900);
    this.fixtures.update(dt, this.time, this.vis, this.world, beams, this.lasers, this.haze, perCell, laserPx);
    this.updateScreens();
    if (this.povFixture) this.updatePov();
    this.haze.step(dt, 30);
    this.world.commit();
    beams.commit();
    this.lasers.commit();

    const c = pipe.common;
    c.uHazeGlobal.value = (this.hazeLevel + this.haze.hazerLevel * 0.7) * 0.5;
    c.uHazeScale.value = HAZE_FMAX * 0.8;
    this.updateAreas();
    pipe.render(this.cam.camera, this.world.scene, beams.count, this.lasers.count, { mode: this.mode, time: this.time, frame: this.frameNo, hazeGlobal: c.uHazeGlobal.value, near: this.cam.camera.near, exposure: 1, dt }, this.overlay);
    pipe.endGpuTimer();
    this.ev.onFrame?.(this.canvas);

    // stats
    const cpu = performance.now() - t0;
    this.cpuAcc += cpu;
    this.fpsAcc += dt;
    this.fpsFrames++;
    this.statsT += dt;
    const info = pipe.renderer.info.render;
    this.stats.drawCalls = info.calls;
    this.stats.triangles = info.triangles;
    this.stats.beams = beams.count;
    if (this.statsT >= 0.5) {
      this.stats.fps = this.fpsFrames / this.fpsAcc;
      this.stats.frameMs = this.cpuAcc / this.fpsFrames;
      if (pipe.gpuMs >= 0) this.stats.gpuMs = pipe.gpuMs;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
      this.cpuAcc = 0;
      this.statsT = 0;
      this.ev.onStats?.({ ...this.stats });
    }
    this.camChangeT += dt;
    if (this.camDirty && this.camChangeT > 0.2 && this.ev.onCameraChange) {
      this.camChangeT = 0;
      this.camDirty = false;
      const p = this.cam.camera.position, tg = this.cam.target;
      this.ev.onCameraChange({ position: [p.x, p.y, p.z], target: [tg.x, tg.y, tg.z] });
    }
  };

  private updatePov(): void {
    const i = this.layout?.byId.get(this.povFixture ?? "")?.index;
    if (i === undefined) return;
    const b = this.fixtures.beamOut, o = i * 6;
    const cam = this.cam;
    const px = b[o] + b[o + 3] * 0.15, py = b[o + 1] + b[o + 4] * 0.15, pz = b[o + 2] + b[o + 5] * 0.15;
    cam.set([px, py, pz], [px + b[o + 3] * 10, py + b[o + 4] * 10, pz + b[o + 5] * 10]);
  }

  private updateScreens(): void {
    const vis = this.vis;
    const w = this.world;
    for (const s of this.screens) {
      const el = this.fixtures.screenElem.get(s.info.id);
      let level = 1, tr = 1, tg = 1, tb = 1;
      if (el !== undefined && (el + 1) * V_STRIDE <= vis.length) {
        const o = el * V_STRIDE;
        level = vis[o + V.Intensity];
        tr = vis[o + V.R]; tg = vis[o + V.G]; tb = vis[o + V.B];
        if (tr + tg + tb <= 0.001) { tr = tg = tb = 1; }
      }
      const bright = 1.6 * level;
      (s.mat.uniforms.uTint.value as THREE.Vector3).set(tr * bright, tg * bright, tb * bright);
      const src = this.sources.get(s.info.id);
      let avg = s.avg;
      if (src) {
        if (src.dynamic) src.tex.needsUpdate = true;
        if (this.time - src.lastSample > 0.5) {
          src.lastSample = this.time;
          this.sampleAvg(src);
        }
        avg = src.avg;
      }
      // light spill from the screen (one soft wide beam)
      const sl = level * bright;
      if (sl > 0.01) {
        const m = w.ownerM, mo = s.info.owner * 12;
        const cy = s.info.h / 2;
        const px = m[mo + 1] * cy + m[mo + 2] * 0.1 + m[mo + 3];
        const py = m[mo + 5] * cy + m[mo + 6] * 0.1 + m[mo + 7];
        const pz = m[mo + 9] * cy + m[mo + 10] * 0.1 + m[mo + 11];
        const area = s.info.w * s.info.h;
        const k = area * 0.012 * sl;
        this.beams.push(px, py, pz, m[mo + 2], m[mo + 6], m[mo + 10], m[mo], m[mo + 4], m[mo + 8], 20, 1.7, avg[0] * tr * k, avg[1] * tg * k, avg[2] * tb * k, 0, 0, 0, 0, 1, 0.3, 0, 0, 0.6);
      }
    }
  }

  getStats(): VizStats {
    return { ...this.stats };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.onPointerDown);
    c.removeEventListener("pointermove", this.onPointerMove);
    c.removeEventListener("pointerup", this.onPointerUp);
    c.removeEventListener("pointercancel", this.onPointerUp);
    c.removeEventListener("wheel", this.onWheel);
    c.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.ro?.disconnect();
    this.tc.detach();
    this.tc.dispose();
    this.marquee.remove();
    for (const s of this.sources.values()) s.tex.dispose();
    for (const s of this.screens) {
      s.batch.dispose();
      s.mat.dispose();
    }
    this.world.dispose();
    this.haze.texture.dispose();
    this.pipe.dispose();
  }
}

export const createVisualizer: CreateVisualizer = (canvas, events) => new VisualizerImpl(canvas, events);
