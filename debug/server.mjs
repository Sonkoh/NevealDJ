/**
 * Neveal Debug: a separate program with Claude inside. It receives picture, sound and state of the show from Neveal
 * (development mode, src/debug/link.ts), shows them in its own window, and gives them to Claude as tools. Claude can
 * change the code of the project; the program is reloaded when the change is finished and checked.
 * Only listens on this computer.
 */
import { createServer } from "node:http";
import { spawn, execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { WebSocketServer } from "ws";
import { Brain } from "./brain.mjs";
import { Changes } from "./changes.mjs";
import { check } from "./check.mjs";

const PORT = 4777, HERE = import.meta.dirname, ROOT = resolve(HERE, ".."), DATA = join(HERE, ".data");
mkdirSync(DATA, { recursive: true });
const ORIGINS = { "/app": ["http://localhost:1420", "http://127.0.0.1:1420"], "/ui": [`http://127.0.0.1:${PORT}`] };
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

// ---------------------------------------------------------------- window of the program
/** a window that is behind another one keeps drawing: the show must be seen even if it is covered */
const COVERED = ["--disable-features=CalculateNativeWinOcclusion,msWebOOUI,msPdfOOUI,msSmartScreenProtection", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding"];
function openWindow() {
  if (process.env.NEVEAL_DEBUG_NO_WINDOW) return;
  const url = `http://127.0.0.1:${PORT}/`;
  const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].filter(Boolean).map((p) => join(p, "Microsoft/Edge/Application/msedge.exe")).find(existsSync);
  if (edge) spawn(edge, [`--app=${url}`, `--user-data-dir=${join(DATA, "window")}`, "--window-size=1280,860", "--no-first-run", ...COVERED], { detached: true, stdio: "ignore" }).unref();
  else spawn("explorer", [url], { detached: true, stdio: "ignore" }).unref();
}

// ---------------------------------------------------------------- what is known of the show
let app = null;
const uis = new Set();
const live = { state: null, stateAt: 0, lights: [], events: [] };
const listeners = new Set();
const toUi = (m) => { const s = JSON.stringify(m); for (const u of uis) if (u.readyState === 1) u.send(s); };
const toApp = (m) => { if (app?.readyState !== 1) return false; app.send(JSON.stringify(m)); return true; };

/** the window draws the pictures for Claude: it keeps the last frames and the sound */
let askId = 0;
const asks = new Map();
function capture(o) {
  const ui = [...uis].findLast((u) => u.draws);
  if (!ui) return Promise.reject(new Error("La ventana de Neveal Debug está cerrada."));
  return new Promise((ok, no) => {
    const id = ++askId, t = setTimeout(() => { asks.delete(id); no(new Error("La ventana no respondió.")); }, 20000);
    asks.set(id, (r) => { clearTimeout(t); asks.delete(id); if (r.error) no(new Error(r.error)); else ok(r); });
    ui.send(JSON.stringify({ t: "capture", id, ...o }));
  });
}
/** waits for something to happen in the show */
function waitFor(test, seconds, signal) {
  return new Promise((ok) => {
    const end = (v) => { clearTimeout(t); listeners.delete(f); signal?.removeEventListener("abort", stop); ok(v); };
    const f = (e) => { if (test(e)) end(e); }, stop = () => end(null), t = setTimeout(stop, seconds * 1000);
    listeners.add(f); signal?.addEventListener("abort", stop);
  });
}

// ---------------------------------------------------------------- Neveal in development mode
let neveal = null;
const log = [];
function addLog(text) {
  for (const l of text.replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n|\r/)) if (l.trim()) { log.push(l.slice(0, 400)); toUi({ t: "log", line: l.slice(0, 400) }); }
  if (log.length > 400) log.splice(0, log.length - 400);
}
function startNeveal() {
  if (neveal) return;
  neveal = spawn(process.execPath, [join(ROOT, "node_modules/@tauri-apps/cli/tauri.js"), "dev", ...process.argv.slice(2)], { cwd: ROOT, env: { ...process.env, VITE_NEVEAL_DEBUG: "1", WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: COVERED.join(" "), WEBVIEW2_USER_DATA_FOLDER: join(DATA, "neveal") }, windowsHide: true });
  neveal.stdout.on("data", (d) => addLog(String(d)));
  neveal.stderr.on("data", (d) => addLog(String(d)));
  neveal.on("error", (e) => addLog(String(e)));
  neveal.on("exit", (c) => { neveal = null; addLog(`Neveal se ha cerrado (${c ?? "detenido"}).`); status(); quitIfAlone(); });
  status();
}
/** only the one that was started here, by its own id */
const stopNeveal = () => { if (neveal) execFile("taskkill", ["/PID", String(neveal.pid), "/T", "/F"], () => {}); };

// ---------------------------------------------------------------- changes in the code
const changes = new Changes(ROOT);
let auto = true, applying = false;
async function apply() {
  if (applying) return { ok: false, text: "Ya se está aplicando." };
  applying = true; status();
  try {
    const r = await check(ROOT, []);
    if (!r.ok) return { ok: false, text: "No se aplica: el código tiene errores.\n" + r.text };
    changes.pending = false;
    return toApp({ t: "reload" }) ? { ok: true, text: "Aplicado: Neveal se recarga con el código nuevo y sigue con el mismo show." } : { ok: true, text: "El código está bien, pero Neveal no está conectado. Se usará al abrirlo." };
  } finally { applying = false; status(); }
}

const brain = new Brain({
  root: ROOT, data: DATA, live, changes, capture, waitFor, apply, check: (tests) => check(ROOT, tests),
  connected: () => app?.readyState === 1,
  emit: (m) => { toUi(m); if (m.t === "busy") status(); },
  done: async () => {
    if (await changes.close()) toUi({ t: "changes", list: changes.list() });
    if (changes.pending && auto) { const r = await apply(); toUi({ t: "note", text: r.text, bad: !r.ok }); }
    status();
  },
});
const status = () => toUi({ t: "status", app: app?.readyState === 1, neveal: !!neveal, busy: brain.busy, applying, auto, pending: changes.pending, model: brain.model, models: brain.models });

// ---------------------------------------------------------------- server
const server = createServer((q, r) => {
  // a web page of the internet must not reach this program through another name
  if (q.headers.host !== `127.0.0.1:${PORT}`) { r.writeHead(403).end(); return; }
  const path = new URL(q.url, "http://x").pathname, name = path === "/" ? "index.html" : path.slice(1);
  if (path === "/ping") { r.end("neveal-debug"); return; }
  const file = resolve(HERE, "ui", name);
  if (!file.startsWith(join(HERE, "ui")) || !existsSync(file) || !TYPES[extname(file)]) { r.writeHead(404).end(); return; }
  r.writeHead(200, { "content-type": TYPES[extname(file)] + "; charset=utf-8", "cache-control": "no-store" }).end(readFileSync(file));
});
const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 });
server.on("upgrade", (q, sock, head) => {
  if (!ORIGINS[q.url]?.includes(q.headers.origin)) { sock.destroy(); return; }
  wss.handleUpgrade(q, sock, head, (ws) => (q.url === "/app" ? onApp(ws) : onUi(ws)));
});

function onApp(ws) {
  app?.close();
  app = ws;
  status();
  ws.on("message", (d, bin) => {
    if (bin) { for (const u of uis) if (u.readyState === 1 && u.bufferedAmount < 8e6) u.send(d); return; }
    const m = JSON.parse(String(d));
    if (m.t === "state") { live.state = m; live.stateAt = Date.now(); toUi(m); }
    else if (m.t === "lights") { live.lights = m.list; toUi({ t: "lit", at: m.at, on: m.list.filter((l) => l.dim > 0.05).length, all: m.list.length }); }
    else if (m.t === "event") { live.events.push(m); if (live.events.length > 300) live.events.shift(); toUi(m); for (const f of [...listeners]) f(m); }
    else toUi(m);
  });
  ws.on("close", () => { if (app === ws) { app = null; status(); quitIfAlone(); } });
}

function onUi(ws) {
  uis.add(ws);
  ws.send(JSON.stringify({ t: "history", list: brain.history, log, changes: changes.list() }));
  status();
  ws.on("message", async (d) => {
    const m = JSON.parse(String(d));
    try {
      switch (m.t) {
        case "ready": ws.draws = true; break;
        case "captured": asks.get(m.id)?.(m); break;
        case "say": changes.open(m.text); brain.say(m.text, m.moment); break;
        case "stop": await brain.stop(); break;
        case "new": await brain.reset(); toUi({ t: "history", list: [], log, changes: changes.list() }); break;
        case "model": await brain.setModel(m.model); status(); break;
        case "auto": auto = !!m.on; status(); break;
        case "apply": { const r = await apply(); toUi({ t: "note", text: r.text, bad: !r.ok }); break; }
        case "undo": {
          if (brain.busy) { toUi({ t: "note", text: "Espera a que Claude termine para deshacer.", bad: true }); break; }
          toUi({ t: "note", ...changes.undo(m.id) }); toUi({ t: "changes", list: changes.list() });
          if (changes.pending && auto) { const r = await apply(); toUi({ t: "note", text: r.text, bad: !r.ok }); }
          break;
        }
        case "push": { const r = await changes.push(m.text); toUi({ t: "note", ...r }); toUi({ t: "changes", list: changes.list() }); break; }
        case "neveal": if (m.on) startNeveal(); else stopNeveal(); break;
        case "app": toApp(m.order); break;
      }
    } catch (e) { toUi({ t: "note", text: String(e?.message ?? e), bad: true }); }
  });
  ws.on("close", () => { uis.delete(ws); setTimeout(quitIfAlone, 6000); });
}
/** with the window closed it stays only while there is a show or a job that depends on it */
function quitIfAlone() {
  if (process.env.NEVEAL_DEBUG_NO_WINDOW || uis.size || neveal || app || brain.busy) return;
  process.exit(0);
}

server.on("error", async (e) => {
  if (e.code !== "EADDRINUSE") throw e;
  const other = await fetch(`http://127.0.0.1:${PORT}/ping`).then((r) => r.text()).catch(() => "");
  if (other === "neveal-debug") openWindow();
  else console.error(`El puerto ${PORT} lo usa otro programa.`);
  setTimeout(() => process.exit(other === "neveal-debug" ? 0 : 1), 500);
});
server.listen(PORT, "127.0.0.1", () => { console.log(`Neveal Debug: http://127.0.0.1:${PORT}/`); openWindow(); });
writeFileSync(join(DATA, "README.txt"), "Datos de Neveal Debug en este equipo. Se puede borrar.\n");
