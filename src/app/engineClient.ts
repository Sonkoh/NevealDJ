/**
 * Engine client (UI shell): owns the engine Web Worker and routes its frames to the visualizer,
 * the engine bridge listeners, the media engine and the DMX output. Keeps the worker in sync with
 * the show (patch, cue lists, masters, tempo) and publishes throttled live state in `useLive`.
 *
 * Nothing here touches React state per frame: live snapshots are pushed at ~10 Hz.
 */
import { buildLayout, type PatchLayout } from "../core/layout.ts";
import type { FromEngine, ToEngine } from "../engine/protocol.ts";
import type { MediaEngine } from "../media/api.ts";
import type { Show } from "../show/types.ts";
import { platform } from "../platform/index.ts";
import { emitAuto, emitEngineFrame, sendToEngine, setEngineSink, useLive, type EngineFrame } from "./engineBridge.ts";
import { useApp } from "./store.ts";
import { getViz } from "./vizBridge.ts";
import { getProfiles } from "./profiles.ts";
import { useUi } from "./uiState.ts";

let media: MediaEngine | null = null;
/** element count of the layout last given to the visualizer (frames with another count are skipped) */
let vizElementCount = -1;

export function setMediaEngine(m: MediaEngine | null): void {
  media = m;
}
export function setVizElementCount(n: number): void {
  vizElementCount = n;
}

/** compute the patch layout for a show (main thread); null when a profile is missing */
export function computeLayout(show: Show): PatchLayout | null {
  try {
    return buildLayout(show.fixtures, getProfiles(show.profiles));
  } catch (e) {
    console.error("[engineClient] layout failed", e);
    return null;
  }
}

const LIVE_MS = 100;

const spawn = (): Worker => new Worker(new URL("../engine/worker.ts", import.meta.url), { type: "module" });
/** the worker in use, and how to give its place to another one that runs newer code (only Neveal Debug does it) */
export const engineSlot: { worker: Worker | null; create: () => Worker; use: (k: Worker) => void } = { worker: null, create: spawn, use: () => {} };

export function startEngineClient(): () => void {
  let worker: Worker | null = null;
  try {
    worker = spawn();
  } catch (e) {
    console.error("[engineClient] cannot start worker", e);
    useUi.setState({ engine: "error", engineError: String(e) });
    return () => {};
  }
  let w = worker;
  const post = (msg: ToEngine, transfer?: Transferable[]) => {
    try {
      w.postMessage(msg, transfer ?? []);
    } catch (e) {
      console.error("[engineClient] postMessage failed", msg.t, e);
    }
  };

  // ---------------------------------------------------------------- live snapshots (double buffered)
  let lastLive = 0;
  let logicalBufs: [Float32Array, Float32Array] | null = null;
  let dmxBufs: [Uint8Array, Uint8Array] | null = null;
  let flip = 0;
  let dmxOut = new Uint8Array(0);
  let zeroDmx = new Uint8Array(0);
  const errored = new Set<string>();
  const guard = (name: string, fn: () => void) => {
    try {
      fn();
    } catch (e) {
      if (!errored.has(name)) {
        errored.add(name);
        console.error(`[engineClient] ${name} failed (further errors suppressed)`, e);
      }
    }
  };

  const onFrame = (f: EngineFrame) => {
    const layout = useLive.getState().layout;
    const matches = !!layout && layout.elementCount === f.elementCount;
    const viz = getViz();
    if (viz && f.elementCount === vizElementCount) guard("viz.pushVisual", () => viz.pushVisual(f.visual, f.time));
    guard("frame listeners", () => emitEngineFrame(f));
    if (media && matches && layout) guard("media.onFrame", () => media!.onFrame(f.logical, f.visual, layout));

    // DMX output (copy: the frame buffers go back to the worker right after)
    const n = f.dmx.length;
    if (useUi.getState().dmxPanic) {
      if (zeroDmx.length !== n) zeroDmx = new Uint8Array(n);
      guard("platform.sendDmx", () => platform.sendDmx(f.universes, zeroDmx));
    } else {
      if (dmxOut.length !== n) dmxOut = new Uint8Array(n);
      dmxOut.set(f.dmx);
      guard("platform.sendDmx", () => platform.sendDmx(f.universes, dmxOut));
    }

    const now = performance.now();
    if (now - lastLive >= LIVE_MS) {
      lastLive = now;
      if (!logicalBufs || logicalBufs[0].length !== f.logical.length) logicalBufs = [new Float32Array(f.logical.length), new Float32Array(f.logical.length)];
      if (!dmxBufs || dmxBufs[0].length !== n) dmxBufs = [new Uint8Array(n), new Uint8Array(n)];
      flip ^= 1;
      const lg = logicalBufs[flip];
      lg.set(f.logical);
      const dm = dmxBufs[flip];
      dm.set(f.dmx);
      useLive.setState({
        logical: lg,
        dmx: { universes: f.universes, data: dm },
        playbacks: f.playbacks,
        beat: f.beat,
        beatPhase: f.beatPhase,
        engineCost: f.cost,
      });
      useUi.setState({ lastFrameAt: now });
    }
  };

  const onMessage = (ev: MessageEvent<FromEngine>) => {
    const msg = ev.data;
    if (msg.t === "frame") {
      if (useUi.getState().engine !== "ok") useUi.setState({ engine: "ok", engineError: undefined });
      onFrame(msg);
      post({ t: "recycle", logical: msg.logical.buffer as ArrayBuffer, visual: msg.visual.buffer as ArrayBuffer, dmx: msg.dmx.buffer as ArrayBuffer }, [msg.logical.buffer as ArrayBuffer, msg.visual.buffer as ArrayBuffer, msg.dmx.buffer as ArrayBuffer]);
    } else if (msg.t === "auto.report" || msg.t === "auto.saved") {
      emitAuto(msg);
    } else if (msg.t === "ready") {
      useUi.setState({ engine: "ok", engineError: undefined });
    } else if (msg.t === "error") {
      console.error("[engine]", msg.message);
      useUi.setState({ engineError: msg.message });
    }
  };
  const onError = (e: ErrorEvent) => {
    console.error("[engineClient] worker error", e.message || e);
    useUi.setState({ engine: useUi.getState().engine === "ok" ? "ok" : "error", engineError: e.message || "worker error" });
  };

  const use = (k: Worker): void => {
    w.onmessage = w.onerror = null;
    w = engineSlot.worker = k;
    k.onmessage = onMessage;
    k.onerror = onError;
  };
  engineSlot.use = use;
  use(w);

  setEngineSink(post);

  // ---------------------------------------------------------------- show -> engine sync
  const sendPatch = (s: Show) => {
    const layout = computeLayout(s);
    post({ t: "patch", fixtures: s.fixtures, profiles: s.profiles });
    useLive.setState({ layout });
  };
  const sendCuelists = (s: Show) => post({ t: "cuelists", cuelists: s.cuelists, executors: s.executors });
  const sendMaster = () => {
    const ui = useUi.getState();
    post({ t: "master", grand: useApp.getState().show.settings.grandMaster, blackout: ui.blackout, white: ui.white, fxSpeed: ui.fxSpeed });
  };
  const sendTempo = (bpm: number, beatAt?: number) => post({ t: "tempo", bpm, beatAt });

  const s0 = useApp.getState().show;
  sendPatch(s0);
  sendCuelists(s0);
  sendMaster();
  sendTempo(s0.settings.bpm);

  const unsubApp = useApp.subscribe((st, prev) => {
    const s = st.show;
    const p = prev.show;
    if (s === p) return;
    if (s.fixtures !== p.fixtures || s.profiles !== p.profiles) sendPatch(s);
    if (s.cuelists !== p.cuelists || s.executors !== p.executors) sendCuelists(s);
    if (s.settings.grandMaster !== p.settings.grandMaster) sendMaster();
    if (s.settings.bpm !== p.settings.bpm) sendTempo(s.settings.bpm, tapBeatAt ?? undefined);
    tapBeatAt = null;
  });
  const unsubUi = useUi.subscribe((u, pu) => {
    if (u.blackout !== pu.blackout || u.white !== pu.white || u.fxSpeed !== pu.fxSpeed) sendMaster();
  });

  return () => {
    unsubApp();
    unsubUi();
    setEngineSink(null);
    w.terminate();
  };
}

// ------------------------------------------------------------------ tap tempo

let taps: number[] = [];
let tapBeatAt: number | null = null;

/** register a TAP; after 2+ taps sets the show BPM (averaged over the last taps) and aligns the beat phase */
export function tapTempo(): number | null {
  const now = performance.now();
  if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
  taps.push(now);
  if (taps.length > 8) taps.shift();
  if (taps.length < 2) return null;
  const span = taps[taps.length - 1] - taps[0];
  const bpm = Math.round((60000 / (span / (taps.length - 1))) * 10) / 10;
  if (bpm < 30 || bpm > 300) return null;
  if (useApp.getState().show.settings.bpm === bpm) {
    sendToEngine({ t: "tempo", bpm, beatAt: now });
    return bpm;
  }
  tapBeatAt = now;
  useApp.getState().updateShow((s) => ({ ...s, settings: { ...s.settings, bpm } }), "bpm", { history: false });
  return bpm;
}
