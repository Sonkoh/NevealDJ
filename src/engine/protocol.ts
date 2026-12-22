/**
 * Main thread <-> engine worker protocol.
 *
 * The engine runs in a dedicated Web Worker (not throttled when the window is hidden / minimized,
 * and immune to UI jank). It owns: programmer merge state, playbacks (cue lists), effects,
 * grand master, and DMX encoding/decoding. It ticks at a fixed rate (default 60 Hz) and posts a
 * `frame` with transferable buffers. The main thread returns the buffers with `recycle` so the
 * worker can reuse them (no GC churn).
 *
 * Element addressing: global element indices from core/layout.ts `buildLayout`, which both sides
 * build identically from the same fixtures + profiles.
 *
 * The PROGRAMMER is authoritative on the main thread (store); the worker receives deltas.
 */
import type { CueList, EffectInstance, Executor, Fixture, FixtureValues } from "../show/types.ts";
import type { AutoMsg } from "../auto/auto.ts";
import type { AutoReport, Scene } from "../auto/types.ts";

export type ToEngine =
  | { t: "patch"; fixtures: Fixture[]; profiles: Record<string, unknown> /* raw OFL json by id */ }
  | { t: "cuelists"; cuelists: CueList[]; executors: Executor[] }
  /** set programmer values: for each element in `elems`, attr = values[i] (values.length == elems.length) */
  | { t: "prog.set"; elems: Int32Array; attr: number; values: Float32Array }
  /** set many attributes at once (fixtures values map, e.g. applying a preset) */
  | { t: "prog.setMany"; values: FixtureValues }
  /** remove attributes from programmer for elements (attrs empty = all attrs) */
  | { t: "prog.release"; elems: Int32Array; attrs: number[] }
  | { t: "prog.clear" }
  /** full replacement of programmer effects */
  | { t: "prog.effects"; effects: EffectInstance[] }
  /** programmer fade time (s) applied to new programmer values (0 = snap) */
  | { t: "prog.fade"; seconds: number }
  | { t: "pb.go"; cuelistId: string }
  | { t: "pb.back"; cuelistId: string }
  | { t: "pb.goto"; cuelistId: string; cueIndex: number; fade?: number }
  | { t: "pb.off"; cuelistId: string }
  | { t: "pb.flash"; cuelistId: string; down: boolean }
  | { t: "pb.pause"; cuelistId: string }
  | { t: "pb.fader"; cuelistId: string; level: number /* 0..1 */ }
  | { t: "pb.offAll" }
  | { t: "master"; grand: number; blackout: boolean; white?: boolean /* everything that lights, in white */; fxSpeed?: number /* effect speed multiplier */ }
  | { t: "tempo"; bpm: number; /** performance.now()-based timestamp of a beat (for phase alignment), optional */ beatAt?: number }
  /** highlight/locate: elements forced to full white open, centred (attrs) */
  | { t: "highlight"; elems: Int32Array }
  /** external overrides (e.g. pixel mapping) applied after everything else, before grand master:
   * dense RGB per element for `elems` (rgb.length == elems.length*3), mixed by `amount` */
  | { t: "pixelmap"; elems: Int32Array; rgb: Float32Array; amount: number }
  | AutoMsg
  | { t: "rate"; hz: number }
  | { t: "recycle"; logical: ArrayBuffer; visual: ArrayBuffer; dmx: ArrayBuffer };

export interface PlaybackStatus {
  cuelistId: string;
  active: boolean;
  /** index of current cue (-1 = none) */
  cueIndex: number;
  /** 0..1 progress of the running fade (1 = done) */
  progress: number;
  level: number; // fader 0..1
  flash: boolean;
  paused: boolean;
}

export type FromEngine =
  | { t: "ready" }
  | {
      t: "frame";
      /** worker clock seconds */
      time: number;
      /** current BPM phase 0..1 within beat, and beat counter (for UI beat indicator) */
      beat: number;
      beatPhase: number;
      elementCount: number;
      /** merged logical output, elementCount * L_STRIDE */
      logical: Float32Array;
      /** decoded visual state, elementCount * V_STRIDE */
      visual: Float32Array;
      /** universes.length * 512 bytes, in the order of `universes` */
      dmx: Uint8Array;
      universes: number[];
      playbacks: PlaybackStatus[];
      /** engine tick cost in ms (for the perf HUD) */
      cost: number;
    }
  | { t: "auto.report"; report: AutoReport }
  | { t: "auto.saved"; scenes: Scene[]; taste: number[] }
  | { t: "error"; message: string };
