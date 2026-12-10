/**
 * Access from the media UI to the running media engine (created by the UI shell through
 * createMediaEngine) plus low-frequency live status for React (updated ~4 Hz, only on change).
 */
import { create } from "zustand";

export interface ScreenStatus {
  clip: number;
  dimmer: number;
  fixtureId: string | null;
  /** element index of the control fixture (master) or -1 */
  elem: number;
  w: number;
  h: number;
}

export interface MediaControl {
  /** fire clip k (1-based) on a screen: remembers k as local preview clip (screens without control fixture) and,
   * when sendProg (default true) and a control fixture exists, sets its MediaClip (+Dimmer if dark) via prog.set */
  triggerClip(screenId: string, k: number, sendProg?: boolean): void;
  /** register a canvas that mirrors a screen's composed output (UI preview) */
  addPreview(screenId: string, canvas: HTMLCanvasElement): () => void;
  /** pixel-map readback cost / counts for the UI */
  stats(): { screens: number; rendered: number; pixels: number; fps: number; /** avg main-thread ms per media tick */ ms: number };
}

export interface MediaLiveState {
  screens: Record<string, ScreenStatus>;
  /** output ids whose window reported alive in the last seconds */
  outputsAlive: Record<string, boolean>;
  engineRunning: boolean;
}

export const useMediaLive = create<MediaLiveState>(() => ({ screens: {}, outputsAlive: {}, engineRunning: false }));

let control: MediaControl | null = null;

export function setMediaControl(c: MediaControl | null): void {
  control = c;
  useMediaLive.setState({ engineRunning: !!c });
}

export function getMediaControl(): MediaControl | null {
  return control;
}
