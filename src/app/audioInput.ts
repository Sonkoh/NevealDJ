/**
 * Audio sources for Autoshow. Whatever the source, mono PCM ends in the engine worker, which analyses it:
 *  system = what the computer plays (native loopback on desktop, screen-share audio in a browser),
 *  input  = microphone or line input, file = audio files played by the app, test = built-in synthetic track.
 */
import { create } from "zustand";
import { platform } from "../platform/index.ts";
import { sendToEngine } from "./engineBridge.ts";

export type AudioSource = "system" | "input" | "file" | "test";

export interface AudioInputState {
  source: AudioSource | null;
  status: "off" | "starting" | "on" | "error";
  /** i18n key of the problem, and technical detail */
  error?: string;
  detail?: string;
  /** device or track name */
  name: string;
  inputs: { id: string; label: string }[];
  inputId: string;
  /** player (file / test) */
  playing: boolean;
  position: number;
  length: number;
  tracks: string[];
  track: number;
}

export const useAudio = create<AudioInputState>(() => ({ source: null, status: "off", name: "", inputs: [], inputId: "", playing: false, position: 0, length: 0, tracks: [], track: 0 }));

const WORKLET = `
class NevealTap extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(512); this.n = 0; this.p = null; this.port.onmessage = (e) => { this.p = e.data; }; }
  process(inputs) {
    const ch = inputs[0], k = ch.length;
    if (!this.p) return true;
    for (let i = 0; i < 128; i++) {
      let s = 0;
      for (let c = 0; c < k; c++) s += ch[c][i];
      this.b[this.n++] = k ? s / k : 0;
      if (this.n === 512) { this.p.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(512); this.n = 0; }
    }
    return true;
  }
}
registerProcessor("neveal-tap", NevealTap);`;

/** everything to undo when the source changes */
let cleanup: (() => void)[] = [];
/** newest start request: older ones that finish late are discarded */
let token = 0;
let player: HTMLAudioElement | null = null;
let files: File[] = [];

const off = (): void => {
  for (const f of cleanup.reverse()) {
    try { f(); } catch (e) { console.warn("[audio] cleanup", e); }
  }
  cleanup = [];
  player = null;
};

export function stopAudio(): void {
  token++;
  off();
  sendToEngine({ t: "auto.noaudio" });
  useAudio.setState({ source: null, status: "off", error: undefined, detail: undefined, name: "", playing: false, position: 0, length: 0 });
}

let tapNode: AudioWorkletNode | null = null;
/** sends the music that is already playing to another port, without a cut; false = it does not come through Web Audio */
export function retap(port: MessagePort): boolean {
  tapNode?.port.postMessage(port, [port]);
  return !!tapNode;
}

/** connects a Web Audio node to the analyser inside the engine worker (direct port, does not wait for the UI) */
async function tap(ctx: AudioContext, make: () => AudioNode): Promise<void> {
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const node = new AudioWorkletNode(ctx, "neveal-tap", { numberOfInputs: 1, numberOfOutputs: 1 });
  const pipe = new MessageChannel();
  tapNode = node;
  cleanup.push(() => { tapNode = null; });
  node.port.postMessage(pipe.port1, [pipe.port1]);
  sendToEngine({ t: "auto.audio", rate: ctx.sampleRate, analog: useAudio.getState().source === "input", port: pipe.port2 }, [pipe.port2]);
  make().connect(node);
  // a silent path to the output keeps the graph running
  node.connect(ctx.destination);
}

function context(): AudioContext {
  const ctx = new AudioContext({ latencyHint: "interactive" });
  cleanup.push(() => void ctx.close());
  return ctx;
}

async function fromStream(stream: MediaStream, my: number): Promise<void> {
  cleanup.push(() => stream.getTracks().forEach((k) => k.stop()));
  stream.getAudioTracks()[0]?.addEventListener("ended", () => { if (my === token) fail("audio.err.lost", ""); });
  const ctx = context();
  await tap(ctx, () => ctx.createMediaStreamSource(stream));
  await ctx.resume();
}

function fail(error: string, detail: string): void {
  off();
  sendToEngine({ t: "auto.noaudio" });
  useAudio.setState({ status: "error", error, detail, playing: false });
}

async function begin(source: AudioSource, run: (my: number) => Promise<string>, errorKey: string): Promise<boolean> {
  const my = ++token;
  off();
  useAudio.setState({ source, status: "starting", error: undefined, detail: undefined, playing: false, position: 0, length: 0 });
  try {
    const name = await run(my);
    if (my !== token) return false;
    useAudio.setState({ status: "on", name });
    return true;
  } catch (e) {
    if (my === token) fail(errorKey, e instanceof Error ? e.message : String(e));
    return false;
  }
}

let restarts = 0;
export function startSystem(): Promise<boolean> {
  return begin("system", async (my) => {
    if (!platform.isDesktop) {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (!stream.getAudioTracks().length) {
        stream.getTracks().forEach((k) => k.stop());
        throw new Error("no audio track shared");
      }
      await fromStream(stream, my);
      return stream.getAudioTracks()[0].label;
    }
    let ready = false;
    const early: Float32Array[] = [];
    const send = (pcm: Float32Array) => sendToEngine({ t: "auto.pcm", pcm }, [pcm.buffer as ArrayBuffer]);
    const info = await platform.startSystemAudio((pcm) => {
      if (my !== token) return;
      if (!pcm) {
        // the output device changed or was unplugged: follow the new default one
        if (restarts++ < 5) setTimeout(() => { if (my === token) void startSystem(); }, 700);
        else fail("audio.err.lost", "");
      } else if (ready) { restarts = 0; send(pcm); }
      else early.push(pcm);
    });
    if (my !== token) return "";
    cleanup.push(() => void platform.stopSystemAudio());
    sendToEngine({ t: "auto.audio", rate: info.rate });
    ready = true;
    early.forEach(send);
    return info.device;
  }, "audio.err.system");
}

export function startInput(id = useAudio.getState().inputId): Promise<boolean> {
  return begin("input", async (my) => {
    const md = navigator.mediaDevices;
    const stream = await md.getUserMedia({ audio: { ...(id ? { deviceId: { exact: id } } : {}), echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (my !== token) { stream.getTracks().forEach((k) => k.stop()); return ""; }
    await fromStream(stream, my);
    // names are only available after the permission
    const inputs = (await md.enumerateDevices()).filter((d) => d.kind === "audioinput").map((d) => ({ id: d.deviceId, label: d.label || d.deviceId.slice(0, 8) }));
    const track = stream.getAudioTracks()[0];
    useAudio.setState({ inputs, inputId: id || (track?.getSettings().deviceId ?? "") });
    return track?.label ?? "";
  }, "audio.err.input");
}

async function play(url: string, my: number, onEnd: () => void): Promise<void> {
  const el = new Audio();
  el.src = url;
  const ctx = context();
  player = el;
  cleanup.push(() => { el.pause(); el.removeAttribute("src"); el.load(); URL.revokeObjectURL(url); });
  const upd = () => { if (my === token) useAudio.setState({ playing: !el.paused, position: el.currentTime, length: Number.isFinite(el.duration) ? el.duration : 0 }); };
  for (const e of ["play", "pause", "timeupdate", "durationchange", "seeked"]) el.addEventListener(e, upd);
  el.addEventListener("ended", () => { if (my === token) onEnd(); });
  await tap(ctx, () => {
    const src = ctx.createMediaElementSource(el);
    src.connect(ctx.destination);
    return src;
  });
  await ctx.resume();
  await el.play();
}

export function startFiles(list?: File[], index = 0): Promise<boolean> {
  if (list) files = list;
  const file = files[index];
  if (!file) return Promise.resolve(false);
  useAudio.setState({ tracks: files.map((f) => f.name.replace(/\.[^.]+$/, "")), track: index });
  return begin("file", async (my) => {
    await play(URL.createObjectURL(file), my, () => void startFiles(undefined, (index + 1) % files.length));
    return file.name.replace(/\.[^.]+$/, "");
  }, "audio.err.file");
}

/** built-in synthetic track (intro, groove, break, build-up, drop...) to try the section without music */
export function startTest(seed = 1 + Math.floor(Math.random() * 5000)): Promise<boolean> {
  return begin("test", async (my) => {
    const w = new Worker(new URL("../auto/testTrack.ts", import.meta.url), { type: "module" });
    cleanup.push(() => w.terminate());
    const wav = await new Promise<ArrayBuffer>((ok, no) => {
      w.onmessage = (e: MessageEvent<ArrayBuffer>) => ok(e.data);
      w.onerror = (e) => no(new Error(e.message || "worker"));
      w.postMessage(seed);
    });
    if (my !== token) return "";
    await play(URL.createObjectURL(new Blob([wav], { type: "audio/wav" })), my, () => void startTest(seed + 1));
    return "Neveal #" + seed;
  }, "audio.err.file");
}

export function togglePlay(): void {
  if (!player) return;
  if (player.paused) void player.play();
  else player.pause();
}
export function seek(s: number): void {
  if (player) player.currentTime = s;
}
export function nextTrack(dir = 1): void {
  const s = useAudio.getState();
  if (s.source === "test") void startTest();
  else if (files.length) void startFiles(undefined, (s.track + dir + files.length) % files.length);
}
