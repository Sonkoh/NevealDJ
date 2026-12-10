/**
 * Per-screen playback runtime (clip switching with crossfades, clip clocks) shared by the main-window
 * MediaEngine and output windows, plus the BroadcastChannel protocol used to stream it to outputs.
 */
import type { MediaItem } from "../show/types.ts";
import type { ScreenDraw } from "./Compositor.ts";
import { BLEND_INDEX, FIT_INDEX } from "./Compositor.ts";
import { fxIndex } from "./fx.ts";
import { MAX_LAYERS, type MediaLayerCfg, type ScreenOutputEx } from "./model.ts";

export interface LayerRt {
  cur: MediaItem | null;
  curT: number;
  prev: MediaItem | null;
  prevT: number;
  /** crossfade progress 0..1 (1 = done) */
  x: number;
  /** cur was triggered this frame */
  restart: boolean;
}

export function newLayerRt(): LayerRt {
  return { cur: null, curT: 0, prev: null, prevT: 0, x: 1, restart: false };
}

/** smooth "cue fade" feel */
export function ease(x: number): number {
  return x * x * (3 - 2 * x);
}

/** advance a layer towards `target` (switch = crossfade over xfade seconds) */
export function stepLayer(L: LayerRt, target: MediaItem | null, dt: number, speed: number, xfade: number): void {
  L.restart = false;
  const tid = target ? target.id : null;
  const cid = L.cur ? L.cur.id : null;
  if (tid !== cid) {
    L.prev = L.cur;
    L.prevT = L.curT;
    L.cur = target;
    L.curT = 0;
    L.x = xfade > 0.001 ? 0 : 1;
    L.restart = true;
  } else if (target !== L.cur) {
    L.cur = target; // same item, edited params
  }
  L.curT += dt * speed;
  L.prevT += dt * speed;
  if (L.x < 1) {
    L.x = Math.min(1, L.x + dt / Math.max(0.001, xfade));
    if (L.x >= 1) L.prev = null;
  } else L.prev = null;
}

/** fill a ScreenDraw from layer config + layer runtimes + screen values */
export function fillScreenDraw(
  d: ScreenDraw,
  w: number,
  h: number,
  cfg: MediaLayerCfg[],
  rts: LayerRt[],
  dimmer: number,
  r: number,
  g: number,
  b: number,
  speed: number,
  fx: number,
  fxAmt: number,
): void {
  d.w = w;
  d.h = h;
  d.dimmer = dimmer;
  d.r = r;
  d.g = g;
  d.b = b;
  d.fx = fx;
  d.fxAmt = fxAmt;
  let n = 0;
  const cnt = Math.min(cfg.length, MAX_LAYERS);
  for (let i = 0; i < cnt; i++) {
    const c = cfg[i];
    const L = rts[i];
    if (!c.enabled || !L) continue;
    const D = d.layers[n++];
    D.a = L.prev;
    D.aT = L.prevT;
    D.b = L.cur;
    D.bT = L.curT;
    D.x = ease(L.x);
    D.bRestart = L.restart;
    D.blend = BLEND_INDEX[c.blend] ?? 0;
    D.opacity = c.opacity;
    D.fx = fxIndex(c.fx);
    D.fxAmt = c.fxAmount;
    D.fit = FIT_INDEX[c.fit] ?? 0;
    D.rate = speed;
  }
  d.n = n;
}

// ------------------------------------------------------------------ main window -> output windows protocol

export const MEDIA_CHANNEL = "neveal-media";

export interface SnapshotScreen {
  id: string;
  name: string;
  resX: number;
  resY: number;
  layers: MediaLayerCfg[];
  fx: string;
  xfade: number;
}

export interface MediaSnapshot {
  rev: number;
  media: MediaItem[];
  screens: SnapshotScreen[];
  outputs: ScreenOutputEx[];
  bpm: number;
  xfade: number;
}

export type ChannelMsg =
  | { t: "hello"; outputId: string }
  | { t: "alive"; outputId: string }
  | { t: "bye"; outputId: string }
  | { t: "snapshot"; snap: MediaSnapshot }
  /** packed runtime state, see STATE_* layout; rev = snapshot revision the indices refer to */
  | { t: "state"; rev: number; data: Float32Array }
  | { t: "identify"; outputId: string };

/** state header: [wallTime, beat, bpm] */
export const STATE_HEAD = 3;
/** per screen: dimmer, r, g, b, fxAmt, speed, then per layer: curIdx, curT, prevIdx, prevT, x */
export const SCREEN_STRIDE = 6 + MAX_LAYERS * 5;
/** per media item (snapshot order): video time, rate (0 = not playing) */
export const MEDIA_STRIDE = 2;

export function stateSize(nScreens: number, nMedia: number): number {
  return STATE_HEAD + nScreens * SCREEN_STRIDE + nMedia * MEDIA_STRIDE;
}
