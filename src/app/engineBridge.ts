/**
 * Decoupled access to the engine worker for every module.
 * - The engine client (src/app/engineClient.ts, UI-shell owner) creates the worker, calls
 *   setEngineSink(), setLayout() whenever the patch changes and emitEngineFrame() for every frame.
 * - Any module sends messages with sendToEngine() and listens with onEngineFrame().
 * Frame listeners run synchronously at engine rate (~60 Hz): never set React state there directly;
 * write into refs / throttle.
 */
import { create } from "zustand";
import type { FromEngine, PlaybackStatus, ToEngine } from "../engine/protocol.ts";
import type { PatchLayout } from "../core/layout.ts";

export type EngineFrame = Extract<FromEngine, { t: "frame" }>;

let sink: ((msg: ToEngine, transfer?: Transferable[]) => void) | null = null;
const queue: { msg: ToEngine; transfer?: Transferable[] }[] = [];

export function setEngineSink(fn: ((msg: ToEngine, transfer?: Transferable[]) => void) | null): void {
  sink = fn;
  if (sink) while (queue.length) { const q = queue.shift()!; sink(q.msg, q.transfer); }
}

export function sendToEngine(msg: ToEngine, transfer?: Transferable[]): void {
  if (sink) sink(msg, transfer);
  else queue.push({ msg, transfer });
}

const frameListeners = new Set<(f: EngineFrame) => void>();
let lastFrame: EngineFrame | null = null;

/** subscribe to every engine frame. Buffers are only valid during the callback (they are recycled). */
export function onEngineFrame(cb: (f: EngineFrame) => void): () => void {
  frameListeners.add(cb);
  return () => frameListeners.delete(cb);
}

export function emitEngineFrame(f: EngineFrame): void {
  lastFrame = f;
  frameListeners.forEach((cb) => cb(f));
}

export type AutoEvent = Extract<FromEngine, { t: "auto.report" | "auto.saved" }>;
let autoListener: ((m: AutoEvent) => void) | null = null;
/** Autoshow state coming from the worker (about 15 per second) */
export function onAuto(cb: ((m: AutoEvent) => void) | null): void {
  autoListener = cb;
}
export function emitAuto(m: AutoEvent): void {
  autoListener?.(m);
}

/** last frame metadata (buffers may already be recycled - copy what you need inside onEngineFrame) */
export function getLastFrameInfo(): EngineFrame | null {
  return lastFrame;
}

/** Low-frequency live state for React (updated ~10 Hz by the engine client). */
export interface LiveState {
  layout: PatchLayout | null;
  playbacks: PlaybackStatus[];
  beat: number;
  beatPhase: number;
  engineCost: number;
  /** snapshot copy of merged logical output (elementCount*L_STRIDE), refreshed ~10 Hz for UI displays */
  logical: Float32Array | null;
  /** snapshot of DMX universes, refreshed ~10 Hz (for DMX monitor) */
  dmx: { universes: number[]; data: Uint8Array } | null;
}

export const useLive = create<LiveState>(() => ({
  layout: null,
  playbacks: [],
  beat: 0,
  beatPhase: 0,
  engineCost: 0,
  logical: null,
  dmx: null,
}));

export function getLayout(): PatchLayout | null {
  return useLive.getState().layout;
}
