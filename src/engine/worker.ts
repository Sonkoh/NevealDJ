/**
 * Engine worker entry. Wraps the pure `Engine` with:
 *  - a drift-free tick loop (default 60 Hz, changed with the `rate` message): ticks are scheduled on
 *    an absolute timeline (start + n * period) so timer jitter does not accumulate; after a long stall
 *    the timeline resynchronises instead of bursting,
 *  - frame posting with transferable buffers taken from a small pool that is refilled by the main
 *    thread's `recycle` messages (allocation only when the pool is empty or the patch size changed).
 * Must not import UI code (React, i18n).
 */
import { Engine } from "./Engine.ts";
import { AutoShow, type AutoMsg } from "../auto/auto.ts";
import { defaultParams } from "../auto/types.ts";
import { openSongs } from "./songStore.ts";
import type { FromEngine, ToEngine } from "./protocol.ts";

interface WorkerScope {
  postMessage(msg: FromEngine, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<ToEngine>) => void) | null;
}
const scope = self as unknown as WorkerScope;

interface BufferSet {
  logical: ArrayBuffer;
  visual: ArrayBuffer;
  dmx: ArrayBuffer;
}

const POOL_MAX = 4;
const pool: BufferSet[] = [];
const engine = new Engine();
engine.onError = (message) => scope.postMessage({ t: "error", message });

const auto = new AutoShow(defaultParams());
engine.base = auto;
auto.onTempo = (bpm, beat) => engine.followClock(bpm, beat);
auto.onScenes = (scenes, taste) => scope.postMessage({ t: "auto.saved", scenes, taste });
openSongs(auto.memory);
if (import.meta.env.VITE_NEVEAL_DEBUG) void import("../debug/tap.ts").then((m) => m.tapAudio(auto));
const REPORT_MS = 66;
let lastReport = 0;
/** analysis is wanted (audio connected) even while the show is stopped */
let listening = false;

let period = 1000 / 60;
let next = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function takeSet(lb: number, vb: number, db: number): BufferSet {
  while (pool.length) {
    const s = pool.pop()!;
    if (s.logical.byteLength === lb && s.visual.byteLength === vb && s.dmx.byteLength === db) return s;
    // wrong size (patch changed): drop it
  }
  return { logical: new ArrayBuffer(lb), visual: new ArrayBuffer(vb), dmx: new ArrayBuffer(db) };
}

function tick(): void {
  const t = performance.now();
  try {
    const f = engine.tick(t / 1000);
    const set = takeSet(f.logical.byteLength, f.visual.byteLength, f.dmx.byteLength);
    const logical = new Float32Array(set.logical);
    const visual = new Float32Array(set.visual);
    const dmx = new Uint8Array(set.dmx);
    logical.set(f.logical);
    visual.set(f.visual);
    dmx.set(f.dmx);
    scope.postMessage(
      {
        t: "frame",
        time: f.time,
        beat: f.beat,
        beatPhase: f.beatPhase,
        elementCount: f.elementCount,
        logical,
        visual,
        dmx,
        universes: f.universes,
        playbacks: f.playbacks,
        cost: f.cost,
      },
      [set.logical, set.visual, set.dmx],
    );
    if ((auto.active || listening) && t - lastReport >= REPORT_MS) {
      lastReport = t;
      scope.postMessage({ t: "auto.report", report: auto.report() });
    }
  } catch (e) {
    scope.postMessage({ t: "error", message: `tick: ${(e as Error).message ?? String(e)}` });
  }
  schedule();
}

function schedule(): void {
  const now = performance.now();
  next += period;
  // more than 4 frames late (tab throttling, debugger, GC): resync instead of catching up
  if (now - next > period * 4) next = now + period;
  timer = setTimeout(tick, Math.max(0, next - now));
}

function start(): void {
  if (timer !== null) clearTimeout(timer);
  next = performance.now();
  timer = setTimeout(tick, 0);
}

scope.onmessage = (ev: MessageEvent<ToEngine>) => {
  const msg = ev.data;
  switch (msg.t) {
    case "rate": {
      const hz = Math.max(1, Math.min(240, msg.hz || 60));
      period = 1000 / hz;
      start();
      break;
    }
    case "recycle":
      if (pool.length < POOL_MAX) pool.push({ logical: msg.logical, visual: msg.visual, dmx: msg.dmx });
      break;
    default:
      if (msg.t.startsWith("auto.")) {
        if (msg.t === "auto.audio") listening = true;
        else if (msg.t === "auto.noaudio") listening = false;
        auto.handle(msg as AutoMsg);
        // the last state after stopping (the periodic report ends with the show)
        if (msg.t === "auto.run" || msg.t === "auto.noaudio") scope.postMessage({ t: "auto.report", report: auto.report() });
      } else engine.handle(msg);
  }
};

scope.postMessage({ t: "ready" });
start();
