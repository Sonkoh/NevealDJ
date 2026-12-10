/**
 * Media sources: video / image textures and text canvases, shared by every screen of one compositor.
 * One HTMLVideoElement per video media item (screens using the same item share its playback).
 */
import { platform } from "../platform/index.ts";
import type { MediaItem } from "../show/types.ts";
import { createTexture } from "./gl.ts";

/** turn MediaItem.src (desktop file path stored in the show, or a URL) into a loadable URL */
export function resolveMediaUrl(src: string): string {
  if (/^(blob:|data:|https?:|asset:|tauri:)/i.test(src)) return src;
  if (!platform.isDesktop) return src;
  try {
    return platform.mediaUrl(src);
  } catch {
    return src;
  }
}

export interface TexSource {
  tex: WebGLTexture;
  w: number;
  h: number;
  /** increments every time new pixels were uploaded (for change detection) */
  version: number;
  ready: boolean;
}

export interface VideoSource extends TexSource {
  el: HTMLVideoElement;
  url: string;
  lastUsed: number;
  lastUploadTime: number;
  uploadedFrame: number;
  usedThisFrame: boolean;
  rate: number;
  error: boolean;
}

export interface ImageSource extends TexSource {
  img: HTMLImageElement;
  url: string;
  error: boolean;
}

export interface TextSource extends TexSource {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  text: string;
  aspect: number;
}

export class MediaSources {
  gl: WebGL2RenderingContext;
  videos = new Map<string, VideoSource>();
  images = new Map<string, ImageSource>();
  texts = new Map<string, TextSource>();
  frame = 0;
  /** called when an async load finished (image loaded, video ready) so static screens re-render */
  onChange: (() => void) | null = null;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
  }

  private upload(tex: WebGLTexture, src: TexImageSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  image(item: MediaItem): ImageSource | null {
    if (!item.src) return null;
    const url = resolveMediaUrl(item.src);
    let s = this.images.get(item.id);
    if (s && s.url !== url) {
      this.gl.deleteTexture(s.tex);
      this.images.delete(item.id);
      s = undefined;
    }
    if (!s) {
      const img = new Image();
      if (!/^(blob:|data:)/.test(url)) img.crossOrigin = "anonymous";
      const src: ImageSource = { img, url, tex: createTexture(this.gl, 1, 1), w: 1, h: 1, version: 0, ready: false, error: false };
      img.onload = () => {
        if (this.images.get(item.id) !== src) return;
        src.w = img.naturalWidth || 1;
        src.h = img.naturalHeight || 1;
        try {
          this.upload(src.tex, img);
          src.ready = true;
        } catch (e) {
          console.warn("[media] image upload failed", item.name, e);
          src.error = true;
        }
        src.version++;
        this.onChange?.();
      };
      img.onerror = () => {
        src.error = true;
        console.warn("[media] image load failed", item.name, url);
      };
      img.src = url;
      this.images.set(item.id, src);
      s = src;
    }
    return s;
  }

  video(item: MediaItem, now: number): VideoSource | null {
    if (!item.src) return null;
    const url = resolveMediaUrl(item.src);
    let s = this.videos.get(item.id);
    if (s && s.url !== url) {
      this.dropVideo(item.id);
      s = undefined;
    }
    if (!s) {
      const el = document.createElement("video");
      el.muted = true;
      el.loop = true;
      el.playsInline = true;
      el.preload = "auto";
      if (!/^(blob:|data:)/.test(url)) el.crossOrigin = "anonymous";
      const src: VideoSource = { el, url, tex: createTexture(this.gl, 1, 1), w: 1, h: 1, version: 0, ready: false, lastUsed: now, lastUploadTime: -1, uploadedFrame: -1, usedThisFrame: false, rate: 1, error: false };
      el.onloadeddata = () => {
        src.w = el.videoWidth || 1;
        src.h = el.videoHeight || 1;
        src.ready = true;
        this.onChange?.();
      };
      el.onerror = () => {
        src.error = true;
        console.warn("[media] video load failed", item.name, url);
      };
      el.src = url;
      this.videos.set(item.id, src);
      s = src;
    }
    s.lastUsed = now;
    if (s.el.paused && !s.error && s.rate > 0) s.el.play().catch(() => {});
    return s;
  }

  /** set playback rate (0 = paused) */
  setVideoRate(v: VideoSource, rate: number): void {
    if (rate < 0.05) {
      if (!v.el.paused) v.el.pause();
      v.rate = 0;
      return;
    }
    const r = Math.min(16, Math.max(0.0625, rate));
    if (Math.abs(v.el.playbackRate - r) > 0.001) v.el.playbackRate = r;
    v.rate = r;
    if (v.el.paused && !v.error) v.el.play().catch(() => {});
  }

  /** restart a video from the beginning (clip trigger) */
  restartVideo(v: VideoSource): void {
    try {
      v.el.currentTime = 0;
    } catch {
      /* not seekable yet */
    }
  }

  /** follow a remote time (output windows sync to the main window) */
  syncVideo(v: VideoSource, time: number): void {
    if (!v.ready || v.el.seeking) return;
    const d = v.el.duration;
    let diff = Math.abs(v.el.currentTime - time);
    if (Number.isFinite(d) && d > 0) diff = Math.min(diff, d - diff);
    if (diff > 0.25) {
      try {
        v.el.currentTime = time;
      } catch {
        /* noop */
      }
    }
  }

  /** upload the current video frame if it changed (once per compositor frame) */
  updateVideo(v: VideoSource): void {
    if (v.uploadedFrame === this.frame) return;
    v.uploadedFrame = this.frame;
    const el = v.el;
    if (el.readyState < 2) return;
    if (el.currentTime === v.lastUploadTime && v.version > 0) return;
    v.lastUploadTime = el.currentTime;
    try {
      this.upload(v.tex, el);
      v.w = el.videoWidth || v.w;
      v.h = el.videoHeight || v.h;
      v.version++;
    } catch (e) {
      if (!v.error) console.warn("[media] video upload failed", e);
      v.error = true;
    }
  }

  text(key: string, text: string): TextSource {
    let s = this.texts.get(key);
    if (!s) {
      const canvas = document.createElement("canvas");
      canvas.width = 4;
      canvas.height = 4;
      const ctx = canvas.getContext("2d")!;
      s = { canvas, ctx, text: "\u0000", aspect: 1, tex: createTexture(this.gl, 1, 1), w: 1, h: 1, version: 0, ready: false };
      this.texts.set(key, s);
    }
    if (s.text !== text) {
      s.text = text;
      const H = 160;
      const font = `700 ${Math.round(H * 0.78)}px "Inter", "Segoe UI", system-ui, sans-serif`;
      s.ctx.font = font;
      const w = Math.max(8, Math.ceil(s.ctx.measureText(text).width + H * 0.2));
      if (s.canvas.width !== w || s.canvas.height !== H) {
        s.canvas.width = Math.min(w, 8192);
        s.canvas.height = H;
      }
      const ctx = s.ctx;
      ctx.clearRect(0, 0, s.canvas.width, H);
      ctx.font = font;
      ctx.fillStyle = "#fff";
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.fillText(text, s.canvas.width / 2, H * 0.53);
      this.upload(s.tex, s.canvas);
      s.w = s.canvas.width;
      s.h = H;
      s.aspect = s.w / H;
      s.version++;
      s.ready = true;
    }
    return s;
  }

  private dropVideo(id: string): void {
    const s = this.videos.get(id);
    if (!s) return;
    s.el.pause();
    s.el.removeAttribute("src");
    s.el.load();
    this.gl.deleteTexture(s.tex);
    this.videos.delete(id);
  }

  /** pause videos unused for a while; drop resources of items that no longer exist */
  housekeeping(now: number, existing: Set<string> | null): void {
    for (const [id, v] of this.videos) {
      if (existing && !existing.has(id)) {
        this.dropVideo(id);
        continue;
      }
      if (now - v.lastUsed > 0.75 && !v.el.paused) v.el.pause();
    }
    if (existing) {
      for (const [id, s] of this.images) {
        if (!existing.has(id)) {
          this.gl.deleteTexture(s.tex);
          this.images.delete(id);
        }
      }
    }
  }

  dispose(): void {
    for (const id of [...this.videos.keys()]) this.dropVideo(id);
    for (const s of this.images.values()) this.gl.deleteTexture(s.tex);
    for (const s of this.texts.values()) this.gl.deleteTexture(s.tex);
    this.images.clear();
    this.texts.clear();
  }
}
