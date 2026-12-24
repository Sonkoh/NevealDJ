/**
 * Neveal Debug (development only), inside the engine worker: a copy of the music that the engine hears, on its way to
 * the debug program, and the change of the whole engine for one with newer code while the show goes on. The new
 * engine first listens, faster than real time, to the last seconds that the old one heard, so that it takes over with
 * the tempo, the bar and the section already known.
 */
import { A, L_STRIDE } from "../core/attributes.ts";
import type { AutoShow } from "../auto/auto.ts";

export const PCM_CHANNEL = "neveal-debug-pcm";
/** samples per second that are sent: enough up to 11 kHz */
export const PCM_RATE = 22050;
/** seconds of music that a new engine hears before it begins */
const PAST = 40;

export type TapOrder =
  /** the past and, from now on, everything that arrives goes to this port */
  | { t: "debug.tee"; port: MessagePort }
  | { t: "debug.warm"; port: MessagePort }
  /** the music comes directly from here */
  | { t: "debug.port"; port: MessagePort }
  | { t: "debug.fade"; to: number; seconds: number; wait: number }
  | { t: "debug.live" };
interface Past { rate: number; analog: boolean; list: Float32Array[] }

export function tapAudio(auto: AutoShow): void {
  const out = new BroadcastChannel(PCM_CHANNEL), feed = auto.feed.bind(auto), handle = auto.handle.bind(auto), render = auto.render.bind(auto);
  const scope = self as unknown as { postMessage(m: object): void; addEventListener(t: "message", f: (e: MessageEvent<TapOrder>) => void): void };
  let rate = 48000, analog = false, pos = 0, sum = 0, n = 0, buf = new Int16Array(2205), fill = 0, wanted = false, live = true;
  let past: Float32Array[] = [], kept = 0, tee: MessagePort | null = null;
  let gain = 1, goal = 1, speed = 1, wait = 0;
  out.onmessage = (e: MessageEvent<boolean>) => { if (typeof e.data === "boolean") wanted = e.data; };
  // whoever asked before this was ready asks again
  out.postMessage("ready");

  auto.handle = (m) => {
    if (m.t === "auto.audio") { rate = m.rate; analog = !!m.analog; past = []; kept = 0; }
    handle(m);
  };
  auto.feed = (pcm, now) => {
    past.push(pcm); kept += pcm.length;
    while (kept - past[0].length > PAST * rate) kept -= past.shift()!.length;
    tee?.postMessage(pcm);
    if (wanted && live) for (let i = 0; i < pcm.length; i++) {
      // the mean of the samples that fall in each new one
      sum += pcm[i]; n++; pos += PCM_RATE;
      if (pos < rate) continue;
      pos -= rate;
      buf[fill++] = Math.max(-1, Math.min(1, sum / n)) * 32767;
      sum = n = 0;
      if (fill === buf.length) { out.postMessage(buf); buf = new Int16Array(2205); fill = 0; }
    }
    feed(pcm, now);
  };
  auto.render = (o, now, dt) => {
    render(o, now, dt);
    if (wait > 0) wait -= dt;
    else if (gain !== goal) gain = goal > gain ? Math.min(goal, gain + dt / speed) : Math.max(goal, gain - dt / speed);
    if (gain < 1 && auto.renderer) for (const f of auto.renderer.rig.fixtures) if (f.role !== "smoke") for (let e = f.base; e < f.base + f.count; e++) o[e * L_STRIDE + A.Dimmer] *= gain;
  };

  const warm = (p: Past): void => {
    const all = p.list.reduce((s, c) => s + c.length, 0), pcm = new Float32Array(all), block = Math.round(p.rate / 60), steps = Math.floor(all / block);
    let at = 0;
    for (const c of p.list) { pcm.set(c, at); at += c.length; }
    auto.handle({ t: "auto.audio", rate: p.rate, analog: p.analog });
    const t0 = performance.now() / 1000 - steps / 60, scratch = new Float32Array((auto.renderer?.rig.fixtures.reduce((m, f) => Math.max(m, f.base + f.count), 0) ?? 0) * L_STRIDE);
    for (let i = 0; i < steps; i++) {
      auto.feed(pcm.slice(i * block, (i + 1) * block), t0 + i / 60);
      render(scratch, t0 + i / 60, 1 / 60);
    }
  };
  scope.addEventListener("message", (e) => {
    const m = e.data;
    if (m.t === "debug.tee") { m.port.postMessage({ rate, analog, list: past } satisfies Past); tee = m.port; }
    else if (m.t === "debug.warm") {
      live = false; gain = goal = 0;
      m.port.onmessage = (k: MessageEvent<Past | Float32Array>) => {
        if (k.data instanceof Float32Array) { auto.feed(k.data, performance.now() / 1000); return; }
        const t = performance.now();
        warm(k.data);
        scope.postMessage({ t: "debug.warmed", seconds: k.data.list.reduce((s, c) => s + c.length, 0) / k.data.rate, ms: Math.round(performance.now() - t) });
      };
    } else if (m.t === "debug.port") m.port.onmessage = (k: MessageEvent<Float32Array>) => auto.feed(k.data, performance.now() / 1000);
    else if (m.t === "debug.fade") { goal = m.to; speed = Math.max(0.01, m.seconds); wait = m.wait; }
    else if (m.t === "debug.live") live = true;
  });
  scope.postMessage({ t: "debug.ready" });
}
