/**
 * Media engine (main window). One shared offscreen WebGL2 context composes every screen's content into
 * a per-screen canvas handed to the visualizer (viz.setScreenSource), runs pixel mapping (GPU sampling +
 * async readback -> `pixelmap` engine message) and streams playback state to fullscreen output windows
 * over BroadcastChannel("neveal-media").
 *
 * Screen control: the screen's control fixture (neveal:led-screen, see model.ts for the matching rule)
 * drives A.MediaClip (clip k of the screen's bank, crossfaded), A.Dimmer (master), A.ColorR/G/B (tint),
 * A.MediaSpeed (playback speed) and A.MediaFx (screen FX amount). Screens without a control fixture play
 * the clip last triggered from the media workspace (default clip 1) at full brightness.
 *
 * Ticks from requestAnimationFrame AND from engine frames (so pixel mapping keeps running when the window
 * is hidden), throttled to <= 60 fps; static content (images, static generators) is only re-rendered when
 * an input changed.
 */
import { A, L_STRIDE } from "../core/attributes.ts";
import type { PatchLayout } from "../core/layout.ts";
import type { MediaItem, PixelMap, Show, StageObject } from "../show/types.ts";
import type { CreateMediaEngine, MediaEngine, MediaHost } from "./api.ts";
import { getSharedCompositor, newScreenDraw, type Compositor, type ScreenDraw } from "./Compositor.ts";
import { FX, fxIndex } from "./fx.ts";
import type { Target } from "./gl.ts";
import {
  bankForScreen,
  bankLayers,
  cappedRes,
  defaultRects,
  DEFAULT_XFADE,
  getScreens,
  matchScreenFixtures,
  MAX_LAYERS,
  mediaById,
  PREVIEW_MAX,
  screenInfo,
  type MediaLayerCfg,
  type ScreenOutputEx,
} from "./model.ts";
import { buildPoints, SRGB_TO_LINEAR, type PixelPoints } from "./pixelmap.ts";
import { setMediaControl, useMediaLive, type ScreenStatus } from "./registry.ts";
import { fillScreenDraw, MEDIA_CHANNEL, MEDIA_STRIDE, newLayerRt, SCREEN_STRIDE, STATE_HEAD, stateSize, stepLayer, type ChannelMsg, type LayerRt, type MediaSnapshot } from "./runtime.ts";

interface Preview {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

interface ScreenRt {
  id: string;
  obj: StageObject;
  resX: number;
  resY: number;
  w: number;
  h: number;
  cfg: MediaLayerCfg[];
  clips: (MediaItem | null)[];
  fixed: (MediaItem | null)[];
  fx: number;
  fxAmount: number;
  xfade: number;
  fixtureId: string | null;
  elem: number;
  /** from the control fixture: dimmer, r, g, b, clip, speed, fx */
  vals: Float32Array;
  previewClip: number;
  layers: LayerRt[];
  draw: ScreenDraw;
  target: Target | null;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  sig: number;
  previews: Preview[];
  visible: boolean;
  usedByMap: boolean;
  /** current effective values */
  dimmer: number;
  clip: number;
}

interface MapMedia {
  item: MediaItem;
  target: Target;
  t: number;
}

function hmix(acc: number, v: number): number {
  return Math.imul(acc ^ (Math.round(v * 4096) | 0), 16777619) >>> 0;
}

class MediaEngineImpl implements MediaEngine {
  host: MediaHost;
  comp: Compositor | null;
  show: Show;
  layout: PatchLayout | null;
  screens = new Map<string, ScreenRt>();
  order: ScreenRt[] = [];
  mediaIndex = new Map<string, number>();
  rev = 0;
  t0 = performance.now() / 1000;
  lastTick = -1;
  wall = 0;
  beat = 0;
  raf = 0;
  disposed = false;
  unsub: () => void;
  channel: BroadcastChannel | null = null;
  alive = new Map<string, number>();
  lastState = 0;
  stateBuf = new Float32Array(16);
  snapshot: MediaSnapshot | null = null;
  // pixel mapping
  points: PixelPoints | null = null;
  pointsDirty = true;
  readBytes = new Uint8Array(4);
  lastSample = 0;
  sentNonEmpty = false;
  lastEngineFrame = -10;
  mapMedia = new Map<string, MapMedia>();
  // status
  lastStatus = 0;
  lastHouse = 0;
  frames = 0;
  fps = 0;
  fpsT = 0;
  rendered = 0;
  vizTimer = 0;
  cost = 0;
  costAcc = 0;
  costN = 0;

  constructor(host: MediaHost) {
    this.host = host;
    this.comp = getSharedCompositor();
    this.show = host.getShow();
    this.layout = host.getLayout();
    if (this.comp) this.comp.sources.onChange = () => this.markAllDirty();
    this.rebuild(this.show);
    this.unsub = host.subscribeShow((s) => {
      if (s !== this.show) this.onShow(s);
    });
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(MEDIA_CHANNEL);
      this.channel.onmessage = (e: MessageEvent<ChannelMsg>) => this.onChannel(e.data);
    }
    const loop = () => {
      if (this.disposed) return;
      this.tick();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    setMediaControl({
      triggerClip: (id, k, sp) => this.triggerClip(id, k, sp !== false),
      addPreview: (id, c) => this.addPreview(id, c),
      stats: () => ({ screens: this.order.length, rendered: this.rendered, pixels: this.points?.count ?? 0, fps: this.fps, ms: this.cost }),
    });
  }

  // ------------------------------------------------------------------ show structure

  private onShow(s: Show): void {
    const p = this.show;
    this.show = s;
    if (
      s.stage !== p.stage ||
      s.fixtures !== p.fixtures ||
      s.media !== p.media ||
      s.mediaBanks !== p.mediaBanks ||
      s.screenBanks !== p.screenBanks ||
      s.outputs !== p.outputs ||
      s.pixelMaps !== p.pixelMaps ||
      s.settings.bpm !== p.settings.bpm
    )
      this.rebuild(s);
  }

  private rebuild(show: Show): void {
    this.rev++;
    this.mediaIndex.clear();
    show.media.forEach((m, i) => this.mediaIndex.set(m.id, i));
    const fixtures = matchScreenFixtures(show);
    const seen = new Set<string>();
    const order: ScreenRt[] = [];
    const usedByMap = new Set<string>();
    for (const m of show.pixelMaps) if (m.enabled && m.source.kind === "screen") usedByMap.add(m.source.screenId);
    for (const obj of getScreens(show)) {
      seen.add(obj.id);
      const info = screenInfo(obj);
      const [w, h] = cappedRes(info.resX, info.resY, PREVIEW_MAX);
      let s = this.screens.get(obj.id);
      if (!s) {
        const canvas = document.createElement("canvas");
        s = {
          id: obj.id,
          obj,
          resX: info.resX,
          resY: info.resY,
          w: 0,
          h: 0,
          cfg: [],
          clips: [],
          fixed: [],
          fx: 0,
          fxAmount: 0,
          xfade: DEFAULT_XFADE,
          fixtureId: null,
          elem: -1,
          vals: new Float32Array([0, 1, 1, 1, 0, 1, 0]),
          previewClip: 1,
          layers: Array.from({ length: MAX_LAYERS }, newLayerRt),
          draw: newScreenDraw(MAX_LAYERS),
          target: null,
          canvas,
          ctx: null,
          sig: 0,
          previews: [],
          visible: true,
          usedByMap: false,
          dimmer: 0,
          clip: 0,
        };
        this.screens.set(obj.id, s);
      }
      s.obj = obj;
      s.resX = info.resX;
      s.resY = info.resY;
      if (s.w !== w || s.h !== h) {
        s.w = w;
        s.h = h;
        s.canvas.width = w;
        s.canvas.height = h;
        s.ctx = s.canvas.getContext("2d", { alpha: false });
      }
      const bank = bankForScreen(show, obj.id);
      s.cfg = bankLayers(bank);
      s.clips = (bank?.clips ?? []).map((id) => mediaById(show, id));
      s.fixed = s.cfg.map((l) => (l.source === "clip" ? null : mediaById(show, l.source)));
      s.fx = fxIndex(bank?.fx);
      s.fxAmount = bank?.fxAmount ?? 0;
      s.xfade = bank?.crossfade ?? DEFAULT_XFADE;
      const f = fixtures.get(obj.id) ?? null;
      s.fixtureId = f ? f.id : null;
      s.visible = !obj.hidden;
      s.usedByMap = usedByMap.has(obj.id);
      s.sig = 0;
      order.push(s);
    }
    for (const [id, s] of this.screens) {
      if (seen.has(id)) continue;
      try {
        this.host.viz.setScreenSource(id, null);
      } catch {
        /* viz gone */
      }
      if (s.target && this.comp) this.comp.deleteTarget(s.target);
      this.screens.delete(id);
    }
    this.order = order;
    this.remapElems();
    this.pointsDirty = true;
    // media-source pixel maps
    const keepMaps = new Set<string>();
    for (const m of show.pixelMaps) {
      if (!m.enabled || m.source.kind !== "media") continue;
      const item = mediaById(show, m.source.mediaId);
      if (!item) continue;
      keepMaps.add(m.id);
      const mm = this.mapMedia.get(m.id);
      if (mm) mm.item = item;
      else if (this.comp) this.mapMedia.set(m.id, { item, target: this.comp.createTarget(256, 256), t: 0 });
    }
    for (const [id, mm] of this.mapMedia) {
      if (keepMaps.has(id)) continue;
      this.comp?.deleteTarget(mm.target);
      this.mapMedia.delete(id);
    }
    this.registerSources();
    clearTimeout(this.vizTimer);
    this.vizTimer = window.setTimeout(() => this.registerSources(), 0);
    this.comp?.pool.trim();
    this.comp?.sources.housekeeping(this.wall, new Set(show.media.map((m) => m.id)));
    this.snapshot = this.makeSnapshot(show);
    this.post({ t: "snapshot", snap: this.snapshot });
  }

  private registerSources(): void {
    if (this.disposed) return;
    for (const s of this.order) {
      try {
        this.host.viz.setScreenSource(s.id, s.canvas);
      } catch (e) {
        console.warn("[media] setScreenSource failed", e);
      }
    }
  }

  private remapElems(): void {
    const layout = this.layout;
    const fixtures = this.show.fixtures;
    const valid = !!layout && layout.fixtures.length === fixtures.length;
    for (const s of this.order) {
      const lf = valid && s.fixtureId ? layout!.byId.get(s.fixtureId) : undefined;
      s.elem = lf ? lf.elementBase : -1;
    }
  }

  private markAllDirty(): void {
    for (const s of this.order) s.sig = 0;
  }

  private makeSnapshot(show: Show): MediaSnapshot {
    return {
      rev: this.rev,
      media: show.media,
      screens: this.order.map((s) => ({ id: s.id, name: s.obj.name, resX: s.resX, resY: s.resY, layers: s.cfg, fx: FX[s.fx]?.id ?? "none", xfade: s.xfade })),
      // rects resolved (defaults filled in) so output windows need no stage data
      outputs: (show.outputs as ScreenOutputEx[]).map((o) => ({ ...o, rects: { ...defaultRects(show, o), ...(o.rects ?? {}) } })),
      bpm: show.settings.bpm,
      xfade: DEFAULT_XFADE,
    };
  }

  // ------------------------------------------------------------------ engine frames

  onFrame(logical: Float32Array, _visual: Float32Array, layout: PatchLayout): void {
    if (this.disposed) return;
    this.lastEngineFrame = performance.now() / 1000 - this.t0;
    if (layout !== this.layout) {
      this.layout = layout;
      this.remapElems();
      this.pointsDirty = true;
    }
    const n = logical.length;
    for (let i = 0; i < this.order.length; i++) {
      const s = this.order[i];
      if (s.elem < 0) continue;
      const o = s.elem * L_STRIDE;
      if (o + L_STRIDE > n) continue;
      const v = s.vals;
      v[0] = logical[o + A.Dimmer];
      v[1] = logical[o + A.ColorR];
      v[2] = logical[o + A.ColorG];
      v[3] = logical[o + A.ColorB];
      v[4] = logical[o + A.MediaClip];
      v[5] = logical[o + A.MediaSpeed];
      v[6] = logical[o + A.MediaFx];
    }
    this.tick();
  }

  // ------------------------------------------------------------------ frame

  private tick(): void {
    const now = performance.now() / 1000 - this.t0;
    if (this.lastTick >= 0 && now - this.lastTick < 1 / 64) return;
    const dt = this.lastTick < 0 ? 0 : Math.min(0.1, now - this.lastTick);
    this.lastTick = now;
    this.wall = now;
    const c0 = performance.now();
    this.beat += (dt * Math.max(1, this.show.settings.bpm || 120)) / 60;
    const comp = this.comp;
    if (comp && comp.gl.isContextLost()) return;
    if (comp) comp.setFrame(now, this.beat);
    this.frames++;
    if (now - this.fpsT >= 1) {
      this.fps = this.frames / (now - this.fpsT);
      this.frames = 0;
      this.fpsT = now;
    }
    let rendered = 0;
    for (let i = 0; i < this.order.length; i++) {
      const s = this.order[i];
      // effective values
      let dimmer = 1;
      let r = 1;
      let g = 1;
      let b = 1;
      let clip = s.previewClip;
      let speed = 1;
      let fxa = s.fxAmount;
      if (s.elem >= 0) {
        const v = s.vals;
        dimmer = v[0];
        r = v[1];
        g = v[2];
        b = v[3];
        clip = Math.round(v[4]);
        speed = v[5];
        if (v[6] > fxa) fxa = v[6];
      }
      s.dimmer = dimmer;
      s.clip = clip;
      const clipItem = clip >= 1 && clip <= s.clips.length ? s.clips[clip - 1] : null;
      for (let l = 0; l < s.cfg.length && l < MAX_LAYERS; l++) {
        const target = s.cfg[l].source === "clip" ? clipItem : s.fixed[l];
        stepLayer(s.layers[l], target, dt, speed, s.xfade);
      }
      if (!comp) continue;
      const used = s.visible || s.usedByMap || s.previews.length > 0;
      if (!used) continue;
      fillScreenDraw(s.draw, s.w, s.h, s.cfg, s.layers, dimmer, r, g, b, speed, s.fx, fxa);
      // change detection
      let animated = comp.fxAnimated(s.fx, fxa);
      let sig = hmix(2166136261, this.rev);
      sig = hmix(sig, s.w);
      sig = hmix(sig, s.h);
      sig = hmix(sig, dimmer);
      sig = hmix(sig, r);
      sig = hmix(sig, g);
      sig = hmix(sig, b);
      sig = hmix(sig, fxa);
      const d = s.draw;
      for (let l = 0; l < d.n; l++) {
        const L = d.layers[l];
        if (L.x < 1 && L.a) animated = true;
        if (comp.itemAnimated(L.b) || (L.x < 1 && comp.itemAnimated(L.a)) || comp.fxAnimated(L.fx, L.fxAmt)) animated = true;
        sig = hmix(sig, L.b ? (this.mediaIndex.get(L.b.id) ?? -2) : -1);
        sig = hmix(sig, L.a ? (this.mediaIndex.get(L.a.id) ?? -2) : -1);
        sig = hmix(sig, L.x);
        sig = hmix(sig, comp.itemVersion(L.b));
        sig = hmix(sig, comp.itemVersion(L.a));
        if (L.b && L.b.kind === "video" && speed < 0.05) sig = hmix(sig, L.bT);
      }
      if (!animated && sig === s.sig && s.target) continue;
      s.sig = sig;
      if (!s.target) s.target = comp.createTarget(s.w, s.h);
      comp.renderScreen(d, s.target);
      if (s.visible && s.ctx) comp.present(s.target, s.ctx);
      for (let p = 0; p < s.previews.length; p++) comp.present(s.target, s.previews[p].ctx);
      rendered++;
    }
    this.rendered = rendered;
    if (comp) {
      this.renderMapMedia(dt);
      this.pixelTick(now);
    }
    if (now - this.lastState >= 1 / 30 - 0.005) {
      this.lastState = now;
      this.sendState(now);
    }
    if (now - this.lastStatus >= 0.25) {
      this.lastStatus = now;
      this.publishStatus(now);
    }
    if (now - this.lastHouse >= 1 && comp) {
      this.lastHouse = now;
      comp.sources.housekeeping(now, null);
    }
    this.costAcc += performance.now() - c0;
    this.costN++;
    if (this.costN >= 60) {
      this.cost = this.costAcc / this.costN;
      this.costAcc = 0;
      this.costN = 0;
    }
  }

  // ------------------------------------------------------------------ pixel mapping

  private renderMapMedia(dt: number): void {
    const comp = this.comp!;
    for (const mm of this.mapMedia.values()) {
      mm.t += dt;
      if (mm.t > dt && !comp.itemAnimated(mm.item) && mm.item.kind !== "image") continue;
      comp.renderItem(mm.item, mm.t, mm.target, 256, 256, 2);
    }
  }

  private sourceTex(m: PixelMap): WebGLTexture | null {
    if (m.source.kind === "screen") return this.screens.get(m.source.screenId)?.target?.tex ?? null;
    return this.mapMedia.get(m.id)?.target.tex ?? null;
  }

  private pixelTick(now: number): void {
    const comp = this.comp!;
    const engineAlive = now - this.lastEngineFrame < 1;
    if (this.pointsDirty) {
      this.pointsDirty = false;
      const layout = this.layout;
      if (layout && layout.fixtures.length === this.show.fixtures.length) {
        this.points = buildPoints(this.show, layout, (m) => (m.source.kind === "screen" ? this.screens.has(m.source.screenId) : this.mapMedia.has(m.id)));
      } else this.points = null;
      const pts = this.points;
      if (pts && pts.count) {
        comp.setSamplePoints(pts.uv, pts.count);
        const need = Math.max(1, Math.ceil(pts.count / 1024)) * Math.min(1024, pts.count) * 4;
        if (this.readBytes.length < need) this.readBytes = new Uint8Array(need);
      }
    }
    const pts = this.points;
    if (!pts || pts.count === 0) {
      if (this.sentNonEmpty && engineAlive) {
        this.host.sendToEngine({ t: "pixelmap", elems: new Int32Array(0), rgb: new Float32Array(0), amount: 0 });
        this.sentNonEmpty = false;
      }
      return;
    }
    if (comp.samplePending) {
      if (comp.samplePoll(this.readBytes) && engineAlive) this.emitPixels(pts);
      return;
    }
    if (now - this.lastSample < 1 / 30 - 0.005) return; // tolerance for 60 Hz tick jitter
    this.lastSample = now;
    if (!comp.sampleBegin()) return;
    for (let i = 0; i < pts.ranges.length; i++) {
      const rg = pts.ranges[i];
      const tex = this.sourceTex(rg.map);
      if (tex && rg.count) comp.sampleDraw(tex, rg.first, rg.count);
    }
    comp.sampleEnd();
  }

  private emitPixels(pts: PixelPoints): void {
    const n = pts.count;
    const bytes = this.readBytes;
    const rgb = new Float32Array(n * 3);
    const gain = pts.gain;
    const lut = SRGB_TO_LINEAR;
    for (let i = 0; i < n; i++) {
      const g = gain[i];
      const o = i * 4;
      rgb[i * 3] = lut[bytes[o]] * g;
      rgb[i * 3 + 1] = lut[bytes[o + 1]] * g;
      rgb[i * 3 + 2] = lut[bytes[o + 2]] * g;
    }
    const elems = pts.elems.slice();
    this.host.sendToEngine({ t: "pixelmap", elems, rgb, amount: pts.amount }, [elems.buffer, rgb.buffer]);
    this.sentNonEmpty = true;
  }

  // ------------------------------------------------------------------ outputs

  private post(msg: ChannelMsg): void {
    try {
      this.channel?.postMessage(msg);
    } catch (e) {
      console.warn("[media] channel post failed", e);
    }
  }

  private onChannel(m: ChannelMsg): void {
    if (m.t === "hello" || m.t === "alive") {
      const first = !this.alive.has(m.outputId);
      this.alive.set(m.outputId, this.wall);
      if (m.t === "hello" || first) {
        if (!this.snapshot) this.snapshot = this.makeSnapshot(this.show);
        this.post({ t: "snapshot", snap: this.snapshot });
      }
    } else if (m.t === "bye") this.alive.delete(m.outputId);
  }

  private sendState(now: number): void {
    if (!this.channel || this.alive.size === 0) return;
    let any = false;
    for (const [id, t] of this.alive) {
      if (now - t < 4) any = true;
      else this.alive.delete(id);
    }
    if (!any) return;
    const media = this.show.media;
    const size = stateSize(this.order.length, media.length);
    if (this.stateBuf.length !== size) this.stateBuf = new Float32Array(size);
    const d = this.stateBuf;
    d[0] = now;
    d[1] = this.beat;
    d[2] = this.show.settings.bpm;
    for (let i = 0; i < this.order.length; i++) {
      const s = this.order[i];
      const o = STATE_HEAD + i * SCREEN_STRIDE;
      d[o] = s.draw.dimmer;
      d[o + 1] = s.draw.r;
      d[o + 2] = s.draw.g;
      d[o + 3] = s.draw.b;
      d[o + 4] = s.draw.fxAmt;
      d[o + 5] = s.draw.layers[0].rate;
      for (let l = 0; l < MAX_LAYERS; l++) {
        const L = s.layers[l];
        const q = o + 6 + l * 5;
        d[q] = L.cur ? (this.mediaIndex.get(L.cur.id) ?? -1) : -1;
        d[q + 1] = L.curT;
        d[q + 2] = L.prev ? (this.mediaIndex.get(L.prev.id) ?? -1) : -1;
        d[q + 3] = L.prevT;
        d[q + 4] = L.x;
      }
    }
    const vids = this.comp?.sources.videos;
    const mo = STATE_HEAD + this.order.length * SCREEN_STRIDE;
    for (let i = 0; i < media.length; i++) {
      const v = vids?.get(media[i].id);
      const playing = !!v && !v.el.paused;
      d[mo + i * MEDIA_STRIDE] = v ? v.el.currentTime : 0;
      d[mo + i * MEDIA_STRIDE + 1] = playing ? v!.rate : 0;
    }
    this.post({ t: "state", rev: this.rev, data: d });
  }

  // ------------------------------------------------------------------ UI hooks

  private publishStatus(now: number): void {
    const cur = useMediaLive.getState();
    let changed = false;
    const next: Record<string, ScreenStatus> = {};
    for (const s of this.order) {
      const prev = cur.screens[s.id];
      const st: ScreenStatus = { clip: s.clip, dimmer: Math.round(s.dimmer * 100) / 100, fixtureId: s.fixtureId, elem: s.elem, w: s.resX, h: s.resY };
      if (!prev || prev.clip !== st.clip || prev.dimmer !== st.dimmer || prev.fixtureId !== st.fixtureId || prev.elem !== st.elem || prev.w !== st.w || prev.h !== st.h) changed = true;
      next[s.id] = prev && !changed ? prev : st;
    }
    if (Object.keys(cur.screens).length !== this.order.length) changed = true;
    const alive: Record<string, boolean> = {};
    let aliveChanged = false;
    for (const [id, t] of this.alive) if (now - t < 4) alive[id] = true;
    const ka = Object.keys(alive);
    const kc = Object.keys(cur.outputsAlive);
    if (ka.length !== kc.length || ka.some((k) => !cur.outputsAlive[k])) aliveChanged = true;
    if (changed || aliveChanged) useMediaLive.setState({ ...(changed ? { screens: next } : {}), ...(aliveChanged ? { outputsAlive: alive } : {}) });
  }

  triggerClip(screenId: string, k: number, sendProg: boolean): void {
    const s = this.screens.get(screenId);
    if (!s) return;
    s.previewClip = k;
    if (sendProg && s.elem >= 0) {
      this.host.sendToEngine({ t: "prog.set", elems: Int32Array.of(s.elem), attr: A.MediaClip, values: Float32Array.of(k) });
      if (s.vals[0] < 0.01) this.host.sendToEngine({ t: "prog.set", elems: Int32Array.of(s.elem), attr: A.Dimmer, values: Float32Array.of(1) });
    }
  }

  addPreview(screenId: string, canvas: HTMLCanvasElement): () => void {
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return () => {};
    const p: Preview = { canvas, ctx };
    let s = this.screens.get(screenId);
    s?.previews.push(p);
    if (s) s.sig = 0;
    return () => {
      s = this.screens.get(screenId);
      if (s) s.previews = s.previews.filter((x) => x !== p);
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.vizTimer);
    this.unsub();
    if (this.sentNonEmpty) this.host.sendToEngine({ t: "pixelmap", elems: new Int32Array(0), rgb: new Float32Array(0), amount: 0 });
    this.channel?.close();
    for (const s of this.order) {
      try {
        this.host.viz.setScreenSource(s.id, null);
      } catch {
        /* noop */
      }
      if (s.target) this.comp?.deleteTarget(s.target);
    }
    for (const mm of this.mapMedia.values()) this.comp?.deleteTarget(mm.target);
    this.screens.clear();
    this.order = [];
    setMediaControl(null);
  }
}

export const createMediaEngine: CreateMediaEngine = (host) => new MediaEngineImpl(host);
