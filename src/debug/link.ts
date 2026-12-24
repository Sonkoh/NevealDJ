/**
 * Neveal Debug (development only): sends picture, sound and state of the show to the separate debug program, and obeys
 * its order to reload with the new code. The release build does not contain any of this.
 */
import { A, L_STRIDE } from "../core/attributes.ts";
import { startInput, startSystem, startTest, stopAudio, useAudio } from "../app/audioInput.ts";
import { autoDoc, runShow, useAuto } from "../app/autoshow.ts";
import { useLive } from "../app/engineBridge.ts";
import { restoreAutosave, serializeShow, validateShow } from "../app/fileOps.ts";
import { useApp } from "../app/store.ts";
import { getViz, onVizEvent, onVizReady } from "../app/vizBridge.ts";
import { PCM_CHANNEL, PCM_RATE } from "./tap.ts";

const URL_ = "ws://127.0.0.1:4777/app", KEEP = "neveal.debug.keep", FPS = 5, WIDTH = 640;
let ws: WebSocket | null = null;
const isOpen = (): boolean => ws?.readyState === WebSocket.OPEN;
const send = (m: object): void => { if (isOpen()) ws!.send(JSON.stringify(m)); };
/** binary messages: one byte with the kind, the time, and the data */
function sendBytes(kind: number, data: ArrayBuffer): void {
  if (!isOpen() || ws!.bufferedAmount > 4_000_000) return;
  const b = new Uint8Array(9 + data.byteLength);
  b[0] = kind; new DataView(b.buffer).setFloat64(1, Date.now(), true); b.set(new Uint8Array(data), 9);
  ws!.send(b);
}

// ---------------------------------------------------------------- picture
let lastShot = 0, waiting = 0;
const jpeg = new Worker(new URL("./jpeg.worker.ts", import.meta.url), { type: "module" });
jpeg.onmessage = (e: MessageEvent<ArrayBuffer>) => { waiting = 0; sendBytes(1, e.data); };
function shot(src: HTMLCanvasElement): void {
  const now = performance.now();
  // one at a time; one that never came back does not stop the rest
  if (!isOpen() || (waiting && now - waiting < 1500) || now - lastShot < 1000 / FPS || !src.width || !src.height) return;
  lastShot = waiting = now;
  const k = WIDTH / Math.max(src.width, src.height);
  void createImageBitmap(src, { resizeWidth: Math.round(src.width * k), resizeHeight: Math.round(src.height * k), resizeQuality: "medium" }).then((b) => jpeg.postMessage(b, [b]), () => {});
}

// ---------------------------------------------------------------- state
const r2 = (v: number): number => Math.round(v * 100) / 100;
function lights(): object[] {
  const { logical, layout } = useLive.getState(), show = useApp.getState().show;
  if (!logical || !layout) return [];
  return layout.fixtures.flatMap((l) => {
    const f = show.fixtures[l.index], o = l.elementBase * L_STRIDE;
    if (!f || o + L_STRIDE > logical.length) return [];
    // fixtures with cells: the brightest one speaks for all
    let best = o, v = logical[o + A.Dimmer];
    if (l.elementCount > 1) { v = -1; for (let e = 1; e < l.elementCount; e++) { const q = o + e * L_STRIDE; if (logical[q + A.Dimmer] > v) { v = logical[q + A.Dimmer]; best = q; } } v *= logical[o + A.Dimmer]; }
    const hex = "#" + [A.ColorR, A.ColorG, A.ColorB].map((c) => Math.round(Math.max(0, Math.min(1, logical[best + c])) * 255).toString(16).padStart(2, "0")).join("");
    return [{ name: f.name, kind: l.profile?.kind, pos: f.transform.position.map(r2), rot: f.transform.rotation.map(Math.round), dim: r2(v), color: hex, pan: Math.round(logical[o + A.Pan]), tilt: Math.round(logical[o + A.Tilt]), zoom: r2(logical[o + A.Zoom]), strobe: r2(logical[o + A.Strobe]) }];
  });
}
function state(): object {
  const { report: r, running } = useAuto.getState(), a = useAudio.getState(), st = useApp.getState();
  return {
    t: "state", at: Date.now(), show: st.show.name, workspace: st.workspace, running, viewer: !!getViz(),
    audio: { source: a.source, status: a.status, name: a.name, playing: a.playing, position: r2(a.position), length: r2(a.length), error: a.detail },
    params: autoDoc(st.show).params, fps: Math.round(getViz()?.getStats().fps ?? 0), engineMs: r2(useLive.getState().engineCost),
    auto: r && { ...r, bands: Array.from(r.bands, r2), history: undefined, suggestions: r.suggestions.map((s) => s.id) },
  };
}

// ---------------------------------------------------------------- reload with the new code, keeping what was going on
function reload(): void {
  const st = useApp.getState(), a = useAudio.getState();
  sessionStorage.setItem(KEEP, JSON.stringify({ show: serializeShow(st.show), path: st.filePath, dirty: st.dirty, workspace: st.workspace, running: useAuto.getState().running, source: a.source, name: a.name }));
  send({ t: "reloading" });
  stopAudio();
  // nothing to ask: the work is kept
  useApp.setState({ dirty: false });
  setTimeout(() => location.reload(), 150);
}
async function restore(): Promise<void> {
  const raw = sessionStorage.getItem(KEEP);
  sessionStorage.removeItem(KEEP);
  if (!raw) {
    // first start: the stage of the last session, instead of an empty one
    const s = useApp.getState();
    if (!s.dirty && s.show.fixtures.length === 0) await restoreAutosave();
    return;
  }
  const k = JSON.parse(raw) as { show: string; path: string | null; dirty: boolean; workspace: "build"; running: boolean; source: string | null; name: string };
  const show = validateShow(JSON.parse(k.show));
  useApp.getState().loadShow(show, k.path);
  useApp.getState().setWorkspace(k.workspace);
  useApp.setState({ dirty: k.dirty });
  const off = onVizReady((v) => { if (v && show.settings.camera) v.setCamera(show.settings.camera); });
  setTimeout(off, 5000);
  if (k.running) runShow(true);
  if (k.source === "system") await startSystem();
  else if (k.source === "input") await startInput();
  else if (k.source === "test") await startTest(Number(k.name.split("#")[1]) || undefined);
  else if (k.source === "file") send({ t: "note", text: "Al recargar se ha perdido el archivo de música: hay que volver a elegirlo en Autoshow." });
}

export function startDebugLink(): void {
  const pcm = new BroadcastChannel(PCM_CHANNEL);
  pcm.onmessage = (e: MessageEvent<Int16Array | string>) => { if (e.data === "ready") pcm.postMessage(isOpen()); else if (e.data instanceof Int16Array) sendBytes(2, e.data.buffer as ArrayBuffer); };
  onVizEvent("onFrame", shot);
  let section = "", drops = "";
  useAuto.subscribe(({ report: r }) => {
    if (!r) return;
    const s = r.section, k = r.sceneId;
    if (s !== section) { section = s; send({ t: "event", at: Date.now(), kind: "section", text: s }); }
    if (k !== drops) { drops = k; send({ t: "event", at: Date.now(), kind: "scene", text: r.scene ? `${r.scene.dim}/${r.scene.form} (${k})` : k }); }
  });
  setInterval(() => send(state()), 250);
  setInterval(() => send({ t: "lights", at: Date.now(), list: lights() }), 500);
  // problems of the program, also the ones it writes in its console
  const error = console.error.bind(console);
  console.error = (...a: unknown[]) => { error(...a); send({ t: "event", at: Date.now(), kind: "error", text: a.map((x) => (x instanceof Error ? x.stack ?? x.message : String(x))).join(" ").slice(0, 1500) }); };
  addEventListener("error", (e) => send({ t: "event", at: Date.now(), kind: "error", text: `${e.message} ${e.filename}:${e.lineno}` }));
  addEventListener("unhandledrejection", (e) => send({ t: "event", at: Date.now(), kind: "error", text: String((e.reason as Error)?.stack ?? e.reason).slice(0, 1500) }));

  const connect = (): void => {
    const s = (ws = new WebSocket(URL_));
    s.binaryType = "arraybuffer";
    s.onopen = () => { pcm.postMessage(true); send({ t: "hello", rate: PCM_RATE }); };
    s.onmessage = (e: MessageEvent<string>) => {
      const m = JSON.parse(e.data) as { t: string; source?: string };
      if (m.t === "reload") reload();
      else if (m.t === "test") void startTest();
      else if (m.t === "system") void startSystem();
      else if (m.t === "run") runShow(true);
      else if (m.t === "stop") runShow(false);
    };
    s.onclose = () => { pcm.postMessage(false); setTimeout(connect, 2000); };
  };
  connect();
  void restore().catch((e: unknown) => console.error("[debug] restore", e));
}
