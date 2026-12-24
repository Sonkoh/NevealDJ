/** Neveal Debug: the engine is changed for one with the current code. The window, the 3D view and the music do not stop. */
import { retap, useAudio } from "../app/audioInput.ts";
import { autoDoc, findVenue, useAuto } from "../app/autoshow.ts";
import { engineSlot } from "../app/engineClient.ts";
import { useLive } from "../app/engineBridge.ts";
import { useProgrammer } from "../app/programmer.ts";
import { useApp } from "../app/store.ts";
import { useUi } from "../app/uiState.ts";
import type { ToEngine } from "../engine/protocol.ts";
import type { TapOrder } from "./tap.ts";

const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
const say = (k: Worker, m: ToEngine | TapOrder, list: Transferable[] = []): void => k.postMessage(m, list);

/** waits for a message of the new engine; whatever goes wrong in it before that ends the change */
function answer(k: Worker, want: string, seconds: number): Promise<Record<string, number>> {
  return new Promise((ok, no) => {
    const end = (f: () => void): void => { clearTimeout(t); k.removeEventListener("message", msg); k.removeEventListener("error", bad); f(); };
    const msg = (e: MessageEvent<{ t: string; message?: string }>): void => {
      if (e.data.t === want) end(() => ok(e.data as unknown as Record<string, number>));
      else if (e.data.t === "error") end(() => no(new Error(e.data.message)));
    };
    const bad = (e: ErrorEvent): void => end(() => no(new Error(e.message ? `${e.message} ${e.filename}:${e.lineno}` : "el motor nuevo no arranca")));
    const t = setTimeout(() => end(() => no(new Error("el motor nuevo no responde"))), seconds * 1000);
    k.addEventListener("message", msg); k.addEventListener("error", bad);
  });
}

function settle(k: Worker): void {
  const s = useApp.getState().show, ui = useUi.getState();
  say(k, { t: "cuelists", cuelists: s.cuelists, executors: s.executors });
  say(k, { t: "master", grand: s.settings.grandMaster, blackout: ui.blackout, white: ui.white, fxSpeed: ui.fxSpeed });
  say(k, { t: "tempo", bpm: s.settings.bpm });
  const p = useProgrammer.getState();
  if (Object.keys(p.values).length) say(k, { t: "prog.setMany", values: p.values });
  if (p.effects.length) say(k, { t: "prog.effects", effects: p.effects });
  if (p.fade) say(k, { t: "prog.fade", seconds: p.fade });
  for (const b of useLive.getState().playbacks) {
    say(k, { t: "pb.fader", cuelistId: b.cuelistId, level: b.level });
    if (b.active && b.cueIndex >= 0) say(k, { t: "pb.goto", cuelistId: b.cuelistId, cueIndex: b.cueIndex, fade: 0 });
    if (b.paused) say(k, { t: "pb.pause", cuelistId: b.cuelistId });
  }
}

let busy = false;
export async function swapEngine(): Promise<string> {
  const old = engineSlot.worker;
  if (!old || busy) throw new Error("El motor no está listo.");
  busy = true;
  const k = engineSlot.create(), show = useApp.getState().show, doc = autoDoc(show), running = useAuto.getState().running, heard = useAudio.getState().status === "on";
  try {
    await answer(k, "debug.ready", 20);
    const problem = answer(k, "debug.warmed", 40);
    say(k, { t: "patch", fixtures: show.fixtures, profiles: show.profiles });
    say(k, { t: "auto.venue", venue: findVenue(show.stage, show.fixtures) });
    // the past was already learned by the engine that heard it
    say(k, { t: "auto.params", params: { ...doc.params, learn: false } });
    say(k, { t: "auto.load", scenes: doc.scenes, taste: doc.taste });
    if (heard) say(k, { t: "auto.audio", rate: 48000 });
    if (running) say(k, { t: "auto.run", on: true });
    const pipe = new MessageChannel();
    say(k, { t: "debug.warm", port: pipe.port2 }, [pipe.port2]);
    say(old, { t: "debug.tee", port: pipe.port1 }, [pipe.port1]);
    const w = await problem;
    // a dark breath hides the heads while they go to their new places
    say(old, { t: "debug.fade", to: 0, seconds: 0.3, wait: 0 });
    await sleep(340);
    if (useApp.getState().show.fixtures !== show.fixtures) { const s = useApp.getState().show; say(k, { t: "patch", fixtures: s.fixtures, profiles: s.profiles }); }
    settle(k);
    say(k, { t: "auto.params", params: autoDoc(useApp.getState().show).params });
    const r = useAuto.getState().report;
    if (running && r?.sceneId) say(k, { t: "auto.scene", id: r.sceneId });
    if (r?.paused) say(k, { t: "auto.cmd", cmd: "pause" });
    if (r?.locked) say(k, { t: "auto.cmd", cmd: "lock" });
    const music = new MessageChannel();
    if (retap(music.port1)) say(k, { t: "debug.port", port: music.port2 }, [music.port2]);
    engineSlot.use(k);
    say(k, { t: "debug.live" });
    say(k, { t: "debug.fade", to: 1, seconds: 0.35, wait: 0.5 });
    setTimeout(() => old.terminate(), 400);
    return `Motor nuevo en marcha sin reiniciar Neveal (escuchó ${Math.round(w.seconds)} s de música en ${(w.ms / 1000).toFixed(1)} s).`;
  } catch (e) {
    k.terminate();
    // the engine that was playing goes on as if nothing had happened
    say(old, { t: "debug.fade", to: 1, seconds: 0.3, wait: 0 });
    throw e;
  } finally { busy = false; }
}
