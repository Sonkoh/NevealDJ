/**
 * Live thumbnails for the media UI, rendered with the shared media compositor. Only thumbnails visible
 * on screen (IntersectionObserver) are rendered; animated generators refresh at ~12 fps, static content
 * only on change. Video thumbnails use a poster frame from a private <video> element (so thumbnails
 * never disturb screen playback).
 */
import type { MediaItem } from "../show/types.ts";
import { getSharedCompositor } from "./Compositor.ts";
import type { Target } from "./gl.ts";
import { resolveMediaUrl } from "./sources.ts";

interface Thumb {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  item: MediaItem;
  visible: boolean;
  lastItem: MediaItem | null;
  lastVersion: number;
  t0: number;
  poster: HTMLVideoElement | null;
}

const thumbs = new Set<Thumb>();
let raf = 0;
let target: Target | null = null;
let lastRender = 0;
let observer: IntersectionObserver | null = null;
const byCanvas = new Map<Element, Thumb>();

function obs(): IntersectionObserver | null {
  if (observer || typeof IntersectionObserver === "undefined") return observer;
  observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const th = byCanvas.get(e.target);
      if (th) th.visible = e.isIntersecting;
    }
  });
  return observer;
}

function videoPoster(th: Thumb): void {
  const src = th.item.src;
  if (!src) return;
  const v = document.createElement("video");
  v.muted = true;
  v.preload = "auto";
  const url = resolveMediaUrl(src);
  if (!/^(blob:|data:)/.test(url)) v.crossOrigin = "anonymous";
  v.onloadeddata = () => {
    try {
      v.currentTime = Math.min(1, (v.duration || 2) * 0.1);
    } catch {
      /* noop */
    }
  };
  v.onseeked = () => {
    const c = th.canvas;
    const vw = v.videoWidth || 1;
    const vh = v.videoHeight || 1;
    const s = Math.max(c.width / vw, c.height / vh);
    th.ctx.fillStyle = "#000";
    th.ctx.fillRect(0, 0, c.width, c.height);
    try {
      th.ctx.drawImage(v, (c.width - vw * s) / 2, (c.height - vh * s) / 2, vw * s, vh * s);
    } catch {
      /* tainted / unsupported */
    }
    v.removeAttribute("src");
    v.load();
    th.poster = null;
  };
  v.src = url;
  th.poster = v;
}

function loop(): void {
  raf = 0;
  if (!thumbs.size) return;
  raf = requestAnimationFrame(loop);
  const now = performance.now() / 1000;
  if (now - lastRender < 1 / 12) return;
  lastRender = now;
  const comp = getSharedCompositor();
  if (!comp) return;
  for (const th of thumbs) {
    if (!th.visible) continue;
    const it = th.item;
    if (it.kind === "video") {
      if (th.lastItem !== it) {
        th.lastItem = it;
        videoPoster(th);
      }
      continue;
    }
    const ver = comp.itemVersion(it);
    if (th.lastItem === it && ver === th.lastVersion && !comp.itemAnimated(it)) continue;
    // images: make sure loading has started (version changes on load)
    th.lastItem = it;
    th.lastVersion = ver;
    const w = th.canvas.width;
    const h = th.canvas.height;
    if (!target || target.w !== w || target.h !== h) {
      if (target) comp.deleteTarget(target);
      target = comp.createTarget(w, h);
    }
    comp.setFrame(now, now * 2);
    comp.renderItem(it, now - th.t0, target, w, h, 0);
    comp.present(target, th.ctx);
    if (it.kind === "image" && ver === 0) th.lastItem = null; // retry until loaded
  }
}

/** register a thumbnail canvas; returns { update(item), dispose() } */
export function registerThumb(canvas: HTMLCanvasElement, item: MediaItem): { update(item: MediaItem): void; dispose(): void } {
  const ctx = canvas.getContext("2d", { alpha: false })!;
  const th: Thumb = { canvas, ctx, item, visible: true, lastItem: null, lastVersion: -1, t0: performance.now() / 1000, poster: null };
  thumbs.add(th);
  byCanvas.set(canvas, th);
  const o = obs();
  if (o) {
    th.visible = false;
    o.observe(canvas);
  }
  if (!raf) raf = requestAnimationFrame(loop);
  return {
    update(next) {
      th.item = next;
    },
    dispose() {
      thumbs.delete(th);
      byCanvas.delete(canvas);
      o?.unobserve(canvas);
      if (th.poster) {
        th.poster.removeAttribute("src");
        th.poster.load();
      }
    },
  };
}
