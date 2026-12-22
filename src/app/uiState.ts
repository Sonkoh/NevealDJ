/**
 * Small shell-level runtime state that is not part of the show document:
 * blackout, output panic, engine/viz status, throttled viz stats, DMX output status.
 */
import { create } from "zustand";
import type { VizStats } from "../viz/api.ts";

export type ModuleStatus = "loading" | "ok" | "missing" | "error";

export interface DmxStatusInfo {
  ok: boolean;
  /** short text per output (from platform.dmxStatus) */
  outputs: { id: string; ok: boolean; text: string; fps?: number }[];
  /** true when running without a desktop backend (browser dev) */
  simulated: boolean;
  raw?: unknown;
}

export interface UiState {
  blackout: boolean;
  /** white light only while its button is held */
  white: boolean;
  /** "Blackout all outputs": send zeros on every DMX output, regardless of the engine */
  dmxPanic: boolean;
  /** effects speed multiplier (sent with master) */
  fxSpeed: number;
  engine: ModuleStatus;
  engineError?: string;
  viz: ModuleStatus;
  vizError?: string;
  vizStats: VizStats | null;
  dmx: DmxStatusInfo | null;
  /** last frame time from the engine (performance.now ms) for the "engine alive" indicator */
  lastFrameAt: number;
}

export const useUi = create<UiState>(() => ({
  blackout: false,
  white: false,
  dmxPanic: false,
  fxSpeed: 1,
  engine: "loading",
  viz: "loading",
  vizStats: null,
  dmx: null,
  lastFrameAt: 0,
}));

let before = false, holding = false;
/** blackout only while a button is held; afterwards everything is as it was */
export function holdBlackout(on: boolean): void {
  if (on === holding) return;
  holding = on;
  if (on) before = useUi.getState().blackout;
  useUi.setState({ blackout: on || before });
}
export function holdWhite(on: boolean): void {
  if (useUi.getState().white !== on) useUi.setState({ white: on });
}
export function toggleBlackout(): void {
  useUi.setState((s) => ({ blackout: !s.blackout }));
}
