/**
 * Platform bridge: Tauri desktop backend when available, browser fallbacks otherwise
 * (so the whole app runs in a normal browser for development and tests, without DMX output).
 */
import { Channel, invoke, convertFileSrc } from "@tauri-apps/api/core";
import { availableMonitors, getCurrentWindow, primaryMonitor, PhysicalPosition, PhysicalSize, type Monitor } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import type { DmxOutput } from "../show/types.ts";

export interface DmxOutputStatus {
  id: string;
  ok: boolean;
  message: string;
  fps: number;
  framesSent: number;
}

export interface SerialPortInfo {
  name: string;
  description: string;
  vid: number | null;
  pid: number | null;
  serialNumber: string | null;
  manufacturer: string | null;
  /** FTDI / DMX-looking USB device */
  likelyDmx: boolean;
}

export interface MonitorInfo {
  name: string;
  /** desktop: physical pixels in the virtual desktop; browser: CSS pixels */
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  primary: boolean;
}

export interface OutputWindowOptions {
  /** window label, should start with `output-` (capability scope) */
  label: string;
  title: string;
  /** hash route (`#/output/<id>`) or a full/relative URL */
  url: string;
  /** monitor name (from listMonitors) or index as a string */
  monitorName?: string;
  fullscreen: boolean;
}

export interface PickedMedia {
  /** desktop: absolute path; browser: file name */
  path: string;
  /** URL usable by <video>/<img>/textures (asset protocol on desktop, blob: URL in the browser) */
  url: string;
  name: string;
}

export type MediaKind = "video" | "image" | "any";

const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const SHOW_EXT = "neveal";
const AUTOSAVE_KEY = "neveal3.autosave";
const VIDEO_EXT = ["mp4", "webm", "mov", "m4v", "mkv", "ogv"];
const IMAGE_EXT = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "avif"];

// ---------------------------------------------------------------------------------------------
// DMX frames: raw body `u16 LE count` + count × (u16 LE universe, 512 bytes).
// At most one invoke in flight; while busy, only the LATEST frame is kept and sent next.
// ---------------------------------------------------------------------------------------------

const UNI_BYTES = 514;
const bodies: (Uint8Array | null)[] = [null, null];
let inFlight: Uint8Array | null = null;
let pending: Uint8Array | null = null;
let lastDmxError = 0;

function buildBody(target: number, universes: number[], data: Uint8Array): Uint8Array {
  const n = Math.min(universes.length, 0xffff);
  const size = 2 + n * UNI_BYTES;
  let body = bodies[target];
  if (!body || body.length !== size) {
    body = new Uint8Array(size);
    bodies[target] = body;
  }
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  dv.setUint16(0, n, true);
  for (let i = 0; i < n; i++) {
    const off = 2 + i * UNI_BYTES;
    dv.setUint16(off, universes[i] & 0xffff, true);
    const src = data.subarray(i * 512, i * 512 + 512);
    body.set(src, off + 2);
    if (src.length < 512) body.fill(0, off + 2 + src.length, off + UNI_BYTES);
  }
  return body;
}

function fire(body: Uint8Array): void {
  inFlight = body;
  invoke("dmx_frame", body)
    .catch((e: unknown) => {
      const now = Date.now();
      if (now - lastDmxError > 5000) {
        lastDmxError = now;
        console.warn("[platform] dmx_frame failed:", e);
      }
    })
    .finally(() => {
      inFlight = null;
      const next = pending;
      pending = null;
      if (next) fire(next);
    });
}

function sendDmx(universes: number[], data: Uint8Array): void {
  if (!isDesktop) return;
  // build into the buffer that is not currently being sent
  const target = inFlight === bodies[0] ? 1 : 0;
  const body = buildBody(target, universes, data);
  if (inFlight) pending = body;
  else fire(body);
}

async function configureDmx(outputs: DmxOutput[], rateHz: number): Promise<void> {
  if (!isDesktop) return;
  await invoke("dmx_configure", { outputs, rateHz: Math.round(rateHz) });
}

async function dmxStatus(): Promise<DmxOutputStatus[]> {
  if (!isDesktop) return [];
  return invoke<DmxOutputStatus[]>("dmx_status");
}

/**
 * Captures what the computer is playing (desktop, Windows): mono blocks through `onBlock`; `null` = the stream broke.
 */
async function startSystemAudio(onBlock: (pcm: Float32Array | null) => void, device?: string): Promise<{ rate: number; device: string }> {
  if (!isDesktop) throw new Error("desktop only");
  const channel = new Channel<ArrayBuffer>();
  // small blocks can arrive as a plain array of bytes
  channel.onmessage = (b) => {
    const buf = b instanceof ArrayBuffer ? b : new Uint8Array(b as unknown as number[]).buffer;
    onBlock(buf.byteLength ? new Float32Array(buf) : null);
  };
  return invoke("audio_loopback_start", { device: device ?? null, channel });
}
async function stopSystemAudio(): Promise<void> {
  if (isDesktop) await invoke("audio_loopback_stop");
}

/**
 * Panic button: every output immediately sends zeros. `hold: true` keeps outputs at zero (new frames are
 * ignored) until `blackoutAll(false)`; no argument = momentary (the next engine frame overrides it).
 */
async function blackoutAll(hold?: boolean): Promise<void> {
  if (!isDesktop) return;
  await invoke("dmx_blackout_all", hold === undefined ? {} : { hold });
}

async function listSerialPorts(): Promise<SerialPortInfo[]> {
  if (!isDesktop) return [];
  return invoke<SerialPortInfo[]>("list_serial_ports");
}

// ---------------------------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------------------------

function baseName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

function withShowExt(name: string): string {
  return /\.(neveal|json)$/i.test(name) ? name : `${name}.${SHOW_EXT}`;
}

/** Browser helper: lets the user pick one file (resolves null on cancel when the browser reports it). */
function browserPickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    let done = false;
    const finish = (f: File | null) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(f);
    };
    input.addEventListener("change", () => finish(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

function browserDownload(text: string, name: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Saves a show. Desktop: native save dialog (skipped when `currentPath` is set and not `saveAs`) and an
 * atomic write. Browser: file download. Returns the path (desktop) / file name (browser), or null if cancelled.
 */
async function saveShowDialog(
  json: string,
  suggestedName: string,
  currentPath?: string | null,
  saveAs?: boolean,
): Promise<string | null> {
  const name = withShowExt(suggestedName.trim() || "show");
  if (!isDesktop) {
    browserDownload(json, baseName(currentPath && !saveAs ? currentPath : name));
    return currentPath && !saveAs ? currentPath : name;
  }
  let path: string | null = currentPath && !saveAs ? currentPath : null;
  if (!path) {
    path = await saveDialog({
      defaultPath: currentPath ?? name,
      filters: [{ name: "Neveal show", extensions: [SHOW_EXT] }],
    });
    if (!path) return null;
    path = withShowExt(path);
  }
  await invoke("save_text_file", { path, contents: json });
  return path;
}

async function openShowDialog(): Promise<{ path: string; json: string } | null> {
  if (!isDesktop) {
    const file = await browserPickFile(`.${SHOW_EXT},.json,application/json`);
    if (!file) return null;
    return { path: file.name, json: await file.text() };
  }
  const picked = await openDialog({
    multiple: false,
    directory: false,
    filters: [
      { name: "Neveal show", extensions: [SHOW_EXT, "json"] },
      { name: "All files", extensions: ["*"] },
    ],
  });
  if (!picked || Array.isArray(picked)) return null;
  const json = await invoke<string>("read_text_file", { path: picked });
  return { path: picked, json };
}

async function pickMediaFile(kind: MediaKind = "any"): Promise<PickedMedia | null> {
  const exts = kind === "video" ? VIDEO_EXT : kind === "image" ? IMAGE_EXT : [...VIDEO_EXT, ...IMAGE_EXT];
  if (!isDesktop) {
    const accept = kind === "video" ? "video/*" : kind === "image" ? "image/*" : "video/*,image/*";
    const file = await browserPickFile(accept);
    if (!file) return null;
    return { path: file.name, url: URL.createObjectURL(file), name: file.name };
  }
  const label = kind === "video" ? "Video" : kind === "image" ? "Image" : "Media";
  const picked = await openDialog({ multiple: false, directory: false, filters: [{ name: label, extensions: exts }] });
  if (!picked || Array.isArray(picked)) return null;
  return { path: picked, url: mediaUrl(picked), name: baseName(picked) };
}

/** URL for a local media path (e.g. one stored in a show file). Desktop only; returns the input in a browser. */
function mediaUrl(path: string): string {
  return isDesktop ? convertFileSrc(path) : path;
}

let appDataDirCache: Promise<string> | null = null;
function appDataDir(): Promise<string> {
  appDataDirCache ??= invoke<string>("app_data_dir").catch((e: unknown) => {
    appDataDirCache = null;
    throw e;
  });
  return appDataDirCache;
}

async function autosavePath(): Promise<string> {
  const dir = await appDataDir();
  const sep = dir.includes("\\") ? "\\" : "/";
  return `${dir.replace(/[\\/]+$/, "")}${sep}autosave.${SHOW_EXT}`;
}

/** Autosave: desktop `<appdata>/autosave.neveal`, browser localStorage. Never throws. */
async function appDataAutosave(json: string): Promise<void> {
  try {
    if (!isDesktop) {
      localStorage.setItem(AUTOSAVE_KEY, json);
      return;
    }
    await invoke("save_text_file", { path: await autosavePath(), contents: json });
  } catch (e) {
    console.warn("[platform] autosave failed:", e);
  }
}

/** Reads the last autosave (null when there is none). */
async function loadAutosave(): Promise<string | null> {
  try {
    if (!isDesktop) return localStorage.getItem(AUTOSAVE_KEY);
    return await invoke<string>("read_text_file", { path: await autosavePath() });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Monitors & output windows
// ---------------------------------------------------------------------------------------------

function monitorInfo(m: Monitor, index: number, primary: Monitor | null): MonitorInfo {
  const isPrimary = primary
    ? m.name === primary.name && m.position.x === primary.position.x && m.position.y === primary.position.y
    : index === 0;
  return {
    name: m.name ?? `Monitor ${index + 1}`,
    x: m.position.x,
    y: m.position.y,
    width: m.size.width,
    height: m.size.height,
    scale: m.scaleFactor,
    primary: isPrimary,
  };
}

async function listMonitors(): Promise<MonitorInfo[]> {
  if (!isDesktop) {
    const s = window.screen as Screen & { availLeft?: number; availTop?: number };
    return [
      {
        name: "Screen",
        x: s.availLeft ?? 0,
        y: s.availTop ?? 0,
        width: s.width,
        height: s.height,
        scale: window.devicePixelRatio || 1,
        primary: true,
      },
    ];
  }
  const [all, primary] = await Promise.all([availableMonitors(), primaryMonitor().catch(() => null)]);
  return all.map((m, i) => monitorInfo(m, i, primary));
}

function findMonitor(list: MonitorInfo[], nameOrIndex?: string): MonitorInfo | undefined {
  if (nameOrIndex == null || nameOrIndex === "") return undefined;
  const byName = list.find((m) => m.name === nameOrIndex);
  if (byName) return byName;
  const idx = Number(nameOrIndex);
  return Number.isInteger(idx) ? list[idx] : undefined;
}

function resolveWindowUrl(url: string): string {
  return url.startsWith("#") ? `index.html${url}` : url;
}

const browserWindows = new Map<string, Window>();

function waitCreated(w: WebviewWindow): Promise<void> {
  return new Promise((resolve, reject) => {
    void w.once("tauri://created", () => resolve());
    void w.once("tauri://error", (e) => reject(new Error(`cannot create window: ${JSON.stringify(e.payload)}`)));
  });
}

async function placeWindow(w: WebviewWindow, mon: MonitorInfo | undefined, fullscreen: boolean): Promise<void> {
  if (mon) {
    if (fullscreen) await w.setFullscreen(false);
    await w.setPosition(new PhysicalPosition(mon.x, mon.y));
    await w.setSize(new PhysicalSize(mon.width, mon.height));
  }
  await w.show();
  if (fullscreen) await w.setFullscreen(true);
}

/**
 * Opens (or re-places) an output window. Desktop: borderless webview window on the chosen monitor, then
 * fullscreen (or borderless covering the monitor when `fullscreen` is false). Browser: `window.open` popup.
 */
async function openOutputWindow(opts: OutputWindowOptions): Promise<void> {
  const monitors = await listMonitors();
  const mon = findMonitor(monitors, opts.monitorName);
  if (!isDesktop) {
    const url = opts.url.startsWith("#") ? `${location.pathname}${location.search}${opts.url}` : opts.url;
    const w = mon?.width ?? 1280;
    const h = mon?.height ?? 720;
    const features = `popup,left=${mon?.x ?? 80},top=${mon?.y ?? 80},width=${Math.min(w, 1280)},height=${Math.min(h, 720)}`;
    const win = window.open(url, opts.label, features);
    if (win) {
      browserWindows.set(opts.label, win);
      win.document.title = opts.title;
    }
    return;
  }
  const existing = await WebviewWindow.getByLabel(opts.label);
  if (existing) {
    await placeWindow(existing, mon, opts.fullscreen);
    await existing.setFocus();
    return;
  }
  const borderless = opts.fullscreen || !!mon;
  const win = new WebviewWindow(opts.label, {
    url: resolveWindowUrl(opts.url),
    title: opts.title,
    visible: false,
    decorations: !borderless,
    width: 1280,
    height: 720,
    focus: true,
    dragDropEnabled: false,
  });
  await waitCreated(win);
  await placeWindow(win, mon, opts.fullscreen);
}

async function closeOutputWindow(label: string): Promise<void> {
  if (!isDesktop) {
    browserWindows.get(label)?.close();
    browserWindows.delete(label);
    return;
  }
  const w = await WebviewWindow.getByLabel(label);
  if (w) await w.close();
}

export const platform = {
  isDesktop,
  /** the app window, controlled by our own title bar (null in the browser) */
  mainWindow: isDesktop ? getCurrentWindow() : null,
  sendDmx,
  configureDmx,
  dmxStatus,
  blackoutAll,
  startSystemAudio,
  stopSystemAudio,
  listSerialPorts,
  saveShowDialog,
  openShowDialog,
  pickMediaFile,
  mediaUrl,
  appDataAutosave,
  loadAutosave,
  listMonitors,
  openOutputWindow,
  closeOutputWindow,
};

export type Platform = typeof platform;
