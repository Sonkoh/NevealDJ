/**
 * Global access to the single Visualizer instance and its events, so panels (programmer aim tool,
 * build tools, media) can use it without prop drilling. The UI shell creates the visualizer and
 * forwards its VisualizerEvents into emitVizEvent().
 */
import type { Visualizer, VisualizerEvents } from "../viz/api.ts";

let viz: Visualizer | null = null;
type EvName = keyof VisualizerEvents;
type EvArgs<K extends EvName> = Parameters<NonNullable<VisualizerEvents[K]>>;
const listeners: { [K in EvName]?: Set<(...a: EvArgs<K>) => void> } = {};
const vizListeners = new Set<(v: Visualizer | null) => void>();

export function setViz(v: Visualizer | null): void {
  viz = v;
  vizListeners.forEach((cb) => cb(v));
}
export function getViz(): Visualizer | null {
  return viz;
}
export function onVizReady(cb: (v: Visualizer | null) => void): () => void {
  vizListeners.add(cb);
  if (viz) cb(viz);
  return () => vizListeners.delete(cb);
}

export function onVizEvent<K extends EvName>(name: K, cb: (...a: EvArgs<K>) => void): () => void {
  const set = (listeners[name] ??= new Set() as never) as Set<(...a: EvArgs<K>) => void>;
  set.add(cb);
  return () => set.delete(cb);
}

export function emitVizEvent<K extends EvName>(name: K, ...args: EvArgs<K>): void {
  const set = listeners[name] as Set<(...a: EvArgs<K>) => void> | undefined;
  set?.forEach((cb) => cb(...args));
}

/** VisualizerEvents object that forwards everything to the bus (pass to createVisualizer). */
export const vizEventForwarder: VisualizerEvents = {
  onSelect: (...a) => emitVizEvent("onSelect", ...a),
  onTransformCommit: (...a) => emitVizEvent("onTransformCommit", ...a),
  onTransformLive: (...a) => emitVizEvent("onTransformLive", ...a),
  onPlace: (...a) => emitVizEvent("onPlace", ...a),
  onAim: (...a) => emitVizEvent("onAim", ...a),
  onStats: (...a) => emitVizEvent("onStats", ...a),
  onFrame: (...a) => emitVizEvent("onFrame", ...a),
  onCameraChange: (...a) => emitVizEvent("onCameraChange", ...a),
};
