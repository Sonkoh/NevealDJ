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
import { Loop } from "./loop.mjs";
import { sections } from "./bench.mjs";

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
let auto = true, applying = false, stageNo = Math.floor(Math.random() * 5000);
/** orders that Neveal answers */
let orderId = 0;
const orders = new Map();
function ask(m, seconds = 60) {
  return new Promise((ok, no) => {
    const id = ++orderId, t = setTimeout(() => { orders.delete(id); no(new Error("Neveal no respondió.")); }, seconds * 1000);
    orders.set(id, (r) => { clearTimeout(t); orders.delete(id); if (r.error) no(new Error(r.error)); else ok(r.value); });
    if (!toApp({ ...m, id })) { clearTimeout(t); orders.delete(id); no(new Error("Neveal no está conectado.")); }
  });
}
/** what the engine uses and the window does not: it can change while the show goes on */
const ENGINE = /^src\/(auto\/(?!types\.ts)|engine\/(worker|Engine|playback|songStore)\.ts)/;
const OUTSIDE = /^(tests|scripts)\/|\.md$|^src\/auto\/synth\.ts$/;
async function apply() {
  if (applying) return { ok: false, text: "Ya se está aplicando." };
  applying = true; status();
  try {
    const r = await check(ROOT, []);
    if (!r.ok) return { ok: false, text: "No se aplica: el código tiene errores.\n" + r.text };
    const files = changes.waiting.filter((f) => !OUTSIDE.test(f)), rust = files.some((f) => f.startsWith("src-tauri/"));
    if (files.length && files.every((f) => ENGINE.test(f)) && app?.readyState === 1) {
      const how = await ask({ t: "swap" }, 90).catch((e) => e);
      if (how instanceof Error) return { ok: false, text: `No se aplica, el show sigue con el código anterior: ${how.message}` };
      changes.applied();
      return { ok: true, text: `Aplicado. ${how}` };
    }
    changes.applied();
    if (!files.length || (rust && files.length === 1)) return { ok: true, text: rust ? "La parte de escritorio (src-tauri) la vuelve a compilar Neveal por su cuenta." : "El código está bien; no hay nada nuevo que poner en marcha." };
    return toApp({ t: "reload" }) ? { ok: true, text: "Aplicado: Neveal se recarga con el código nuevo y sigue con el mismo show." } : { ok: true, text: "El código está bien, pero Neveal no está conectado. Se usará al abrirlo." };
  } finally { applying = false; status(); }
}

const loop = new Loop({
  root: ROOT, connected: () => app?.readyState === 1, busy: () => brain.busy, check: (t) => check(ROOT, t),
  emit: () => { toUi({ t: "loop", ...loop.view() }); status(); }, note: (text, bad) => toUi({ t: "note", text, bad }),
  files: () => (changes.current ? [...changes.current.files.keys()] : []).concat(loopTurns().flatMap((c) => [...c.files.keys()])),
  async prepare() { changes.loop = true; loopFrom = changes.turns.length; if (!live.state?.audio?.source) toApp({ t: "test" }); toApp({ t: "run" }); await new Promise((r) => setTimeout(r, 6000)); toApp({ t: "pin", number: 1 }); },
  stage: (size, seed) => testStage(size, seed), empty: () => !live.lights.length,
  say(text, shown) { if (shown) brain.fresh(); changes.open(shown ?? "Bucle"); brain.say(text, null, shown); },
  async undo() { await closeTurn(); for (const c of loopTurns().reverse()) { const r = changes.undo(c.id); if (r.bad) throw new Error(r.text); } toUi({ t: "changes", list: changes.list() }); if (changes.pending) { const r = await apply(); if (!r.ok) toUi({ t: "note", text: r.text, bad: true }); } },
  async keep(name) { for (const c of loopTurns()) c.text = name.slice(0, 200); loopFrom = changes.turns.length; toUi({ t: "changes", list: changes.list() }); if (changes.pending) { const r = await apply(); if (!r.ok) toUi({ t: "note", text: r.text, bad: true }); } },
  async restore() { changes.loop = false; toApp({ t: "pin", number: null }); await ask({ t: "mine" }).catch(() => {}); },
});
/** the changes of the round that is going on */
let loopFrom = 0;
const loopTurns = () => changes.turns.slice(loopFrom);
const closeTurn = async () => { if (await changes.close()) toUi({ t: "changes", list: changes.list() }); };
const testStage = (size, seed = ++stageNo) => ask({ t: "stage", size, seed });
/** goes to a second of the built-in music (or of the user's file) */
async function music(second, number) {
  const a = live.state?.audio;
  if (a?.source === "system" || a?.source === "input") return "Suena la música del usuario (equipo o entrada): no se puede elegir el momento. Usa «esperar».";
  if (second === undefined && number === undefined && a?.source !== "test") return a?.source === "file" ? `Suena un archivo del usuario: «${a.name}», segundo ${a.position} de ${a.length}. Puedes ir a un segundo.` : "No suena nada.";
  const n = number ?? (a?.source === "test" ? Number(a.name.split("#")[1]) || 1 : 1);
  if (second !== undefined || number !== undefined) await ask({ t: "seek", second: second ?? 0, number: a?.source === "file" && number === undefined ? null : n });
  if (a?.source === "file" && number === undefined) return `El archivo está en el segundo ${second}.`;
  return `Pista integrada ${n}${second !== undefined ? `, en el segundo ${second} ahora mismo` : ""}: ${JSON.stringify(await sections(n))}\nDespués de un salto, Autoshow necesita unos 8 s para volver a coger el compás: salta antes del momento que quieres ver.`;
}

const brain = new Brain({
  loop, music, stage: testStage, restore: () => ask({ t: "mine" }),
  root: ROOT, data: DATA, live, changes, capture, waitFor, apply, check: (tests) => check(ROOT, tests),
  connected: () => app?.readyState === 1,
  emit: (m) => { toUi(m); if (m.t === "busy") status(); },
  done: async () => {
    if (await changes.close()) toUi({ t: "changes", list: changes.list() });
    if (loop.on) { status(); if (!brain.busy) void loop.ended(brain.failed).catch((e) => loop.finish(`El bucle se ha parado: ${e.message}`, true)); return; }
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
    else if (m.t === "answer") orders.get(m.id)?.(m);
    else if (m.t === "event") { live.events.push(m); if (live.events.length > 300) live.events.shift(); toUi(m); for (const f of [...listeners]) f(m); }
    else toUi(m);
  });
  ws.on("close", () => { if (app === ws) { app = null; status(); quitIfAlone(); } });
}

function onUi(ws) {
  uis.add(ws);
  ws.send(JSON.stringify({ t: "history", list: brain.history, log, changes: changes.list() }));
  ws.send(JSON.stringify({ t: "loop", ...loop.view() }));
  status();
  ws.on("message", async (d) => {
    const m = JSON.parse(String(d));
    try {
      switch (m.t) {
        case "ready": ws.draws = true; break;
        case "captured": asks.get(m.id)?.(m); break;
        case "say": loop.heard(m.text); changes.open(m.text); brain.say(m.text, m.moment); break;
        case "stop": if (!loop.on) { await brain.stop(); break; } // falls through: in the loop, stop is stop the loop
        case "loop": {
          if (m.on) { void loop.start(m).catch((e) => { toUi({ t: "note", text: String(e.message), bad: true }); }); break; }
          if (!loop.on || loop.halt) break;
          loop.halt = true;
          await brain.stop().catch(() => {});
          for (let i = 0; i < 50 && brain.busy; i++) await new Promise((r) => setTimeout(r, 100));
          await loop.finish("Bucle detenido por ti. Lo que estaba a medias se ha deshecho.", false, true); break;
        }
        case "mine": await ask({ t: "mine" }); break;
        case "new": if (loop.on) break; await brain.reset(); toUi({ t: "history", list: [], log, changes: changes.list() }); break;
        case "model": await brain.setModel(m.model); status(); break;
        case "auto": auto = !!m.on; status(); break;
        case "apply": { const r = await apply(); toUi({ t: "note", text: r.text, bad: !r.ok }); break; }
        case "undo": {
          if (brain.busy || loop.on) { toUi({ t: "note", text: "Espera a que Claude termine para deshacer.", bad: true }); break; }
          toUi({ t: "note", ...changes.undo(m.id) }); toUi({ t: "changes", list: changes.list() });
          if (changes.pending && auto) { const r = await apply(); toUi({ t: "note", text: r.text, bad: !r.ok }); }
          break;
        }
        case "push": { if (brain.busy || loop.on) { toUi({ t: "note", text: "Espera a que Claude termine para subir los cambios.", bad: true }); break; } const r = await changes.push(m.text); toUi({ t: "note", ...r }); toUi({ t: "changes", list: changes.list() }); break; }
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
