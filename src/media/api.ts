/**
 * Media engine contract (implementation: src/media/MediaEngine.ts by the media module).
 * The UI shell calls createMediaEngine(host) once after the visualizer exists, and
 * media.onFrame(...) for every engine frame.
 */
import type { Visualizer } from "../viz/api.ts";
import type { Show } from "../show/types.ts";
import type { PatchLayout } from "../core/layout.ts";
import type { ToEngine } from "../engine/protocol.ts";

export interface MediaHost {
  viz: Visualizer;
  sendToEngine(msg: ToEngine, transfer?: Transferable[]): void;
  getShow(): Show;
  subscribeShow(cb: (s: Show) => void): () => void;
  getLayout(): PatchLayout | null;
}

export interface MediaEngine {
  /** called at engine rate; read screen fixtures' logical/visual values (Dimmer, RGB tint, MediaClip, MediaSpeed, MediaFx). Buffers are only valid during the call. */
  onFrame(logical: Float32Array, visual: Float32Array, layout: PatchLayout): void;
  dispose(): void;
}

export type CreateMediaEngine = (host: MediaHost) => MediaEngine;
