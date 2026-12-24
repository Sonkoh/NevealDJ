import { Ear, spectrogram } from "./sound.js";
import { brightness, compose, sectionName } from "./moment.js";

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const KEEP = 92000;
const data = { frames: [], ear: new Ear(), states: [], events: [], last: null };
let st = {}, ws, lit = null, moment = null, live = null, liveText = "", viewUrl = "", frameAt = 0;
const send = (m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));

// ---------------------------------------------------------------- server
function connect() {
  ws = new WebSocket(`ws://${location.host}/ui`);
  ws.binaryType = "arraybuffer";
  ws.onopen = () => send({ t: "ready" });
  ws.onmessage = (e) => (typeof e.data === "string" ? message(JSON.parse(e.data)) : bytes(e.data));
  ws.onclose = () => { st = {}; status(); setTimeout(connect, 1500); };
}
function bytes(b) {
  const v = new DataView(b), kind = v.getUint8(0), t = v.getFloat64(1, true);
  if (kind === 2) { data.ear.push(new Int16Array(b.slice(9)), t); return; }
  const blob = new Blob([new Uint8Array(b, 9)], { type: "image/jpeg" });
  void createImageBitmap(blob).then((m) => {
    data.frames.push({ t, blob, light: brightness(m) }); m.close();
    while (data.frames.length && data.frames[0].t < t - KEEP) data.frames.shift();
  });
  const old = viewUrl;
  $("view").src = viewUrl = URL.createObjectURL(blob); $("noview").hidden = true; frameAt = Date.now();
  if (old) setTimeout(() => URL.revokeObjectURL(old), 500);
}
function message(m) {
  switch (m.t) {
    case "status": st = m; status(); break;
    case "state": {
      data.last = m;
      const s = m.auto?.section, p = data.states.at(-1);
      if (s && p?.section !== s) data.states.push({ at: m.at, section: s });
      while (data.states.length > 1 && data.states[1].at < m.at - KEEP) data.states.shift();
      facts(); break;
    }
    case "lit": lit = m; break;
    case "event": data.events.push(m); if (data.events.length > 300) data.events.shift(); if (m.kind === "error") logLine("ERROR " + m.text); break;
    case "history": $("msgs").replaceChildren(); m.list.forEach(show); $("log").textContent = m.log.join("\n"); changes(m.changes); live = null; break;
    case "msg": if (m.who === "claude") { live?.remove(); live = null; liveText = ""; } show(m); break;
    case "delta": if (!live) { live = el("div", "msg claude"); $("msgs").append(live); liveText = ""; } liveText += m.text; markdown(live, liveText); bottom(); break;
    case "busy": if (!m.on) { live?.remove(); live = null; } break;
    case "note": show({ who: "note", text: m.text, bad: m.bad }); break;
    case "changes": changes(m.list); setTimeout(() => {}, 0); break;
    case "loop": loop(m); break;
    case "log": logLine(m.line); break;
    case "capture": void compose(data, Date.now(), m.seconds, m.photos).then((r) => send({ t: "captured", id: m.id, text: r.text, sheet: r.sheet, sound: r.sound }), (e) => send({ t: "captured", id: m.id, error: String(e) })); break;
  }
}
const logLine = (l) => { const p = $("log"), end = p.scrollTop + p.clientHeight > p.scrollHeight - 20; p.textContent = (p.textContent + "\n" + l).slice(-30000); if (end) p.scrollTop = p.scrollHeight; };

// ---------------------------------------------------------------- state of things
function status() {
  const off = ws?.readyState !== 1;
  $("link").className = "pill " + (st.app ? "on" : st.neveal ? "wait" : "");
  $("link").lastChild.textContent = off ? "Neveal Debug se ha cerrado" : st.applying ? "Aplicando cambios…" : st.app ? "Neveal conectado" : st.neveal ? "Preparando Neveal…" : "Sin conexión";
  $("open").textContent = st.neveal ? "Cerrar Neveal" : "Abrir Neveal"; $("open").className = st.neveal ? "" : "primary"; $("open").disabled = off || (st.app && !st.neveal);
  for (const b of ["run", "system", "test"]) $(b).disabled = !st.app;
  $("auto").checked = st.auto ?? true; $("apply").disabled = !st.pending || st.busy || st.applying;
  $("loop").disabled = off || (!lp.on && (!st.app || st.busy));
  $("push").disabled = !unsaved || st.busy || lp.on;
  $("stop").hidden = !st.busy; $("send").textContent = st.busy ? "Añadir" : "Enviar"; $("send").disabled = off;
  const s = $("model");
  if (st.models?.length && s.options.length !== st.models.length + 1) s.replaceChildren(new Option("Modelo predeterminado", ""), ...st.models.filter((m) => m.value !== "default").map((m) => new Option(m.name, m.value)));
  s.value = st.model ?? "";
  if (!st.app) { $("view").removeAttribute("src"); $("noview").hidden = false; }
  $("noview").innerHTML = st.app ? "Neveal está conectado, pero el visor 3D no está a la vista." : st.neveal ? "Preparando Neveal…<br><small>El avance está en «Registro».</small>" : "Pulsa «Abrir Neveal» para ver el show aquí.<br><small>La primera vez tarda unos minutos en prepararse.</small>";
}
function facts() {
  const s = data.last, a = s?.auto;
  $("mine").hidden = !s?.test || lp.on;
  $("run").textContent = s?.running ? "Detener show" : "Iniciar show";
  const f = [["Sección", a ? sectionName(a.section) : "—"], ["BPM", a?.bpm ? a.bpm.toFixed(1) : "—"], ["Escena", a?.scene ? `${a.scene.dim}/${a.scene.form}` : "—"], ["Luces encendidas", lit ? `${lit.on} de ${lit.all}` : "—"], ["Música", s?.audio.name || "—"], ["Imagen", s ? `${s.fps} fps` : "—"]];
  const box = $("facts");
  if (box.children.length !== f.length) box.replaceChildren(...f.map(([k]) => { const d = el("div"); d.append(el("small", "", k), el("span")); return d; }));
  f.forEach(([, v], i) => { const e = box.children[i].lastChild; if (e.textContent !== v) { e.textContent = v; e.title = v; } });
}
setInterval(() => { if (st.app && Date.now() - frameAt > 3000) { $("view").removeAttribute("src"); $("noview").hidden = false; } }, 1000);

let drawn = 0;
function draw(now) {
  requestAnimationFrame(draw);
  if (now - drawn < 100) return;
  drawn = now;
  const c = $("sound"), k = devicePixelRatio, w = Math.round(c.clientWidth * k), h = Math.round(c.clientHeight * k);
  if (!w || !h) return;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext("2d"), t1 = Date.now() - 150, t0 = t1 - 10000, cols = data.ear.between(t0, t1);
  if (cols.length) { spectrogram(g, cols, t0, t1, 0, 0, w, h); return; }
  g.fillStyle = "#111"; g.fillRect(0, 0, w, h); g.fillStyle = "#98989d"; g.font = `${13 * k}px Segoe UI, sans-serif`; g.textAlign = "center"; g.fillText("Sin sonido", w / 2, h / 2 + 4 * k);
}
requestAnimationFrame(draw);

// ---------------------------------------------------------------- conversation
/** a little Markdown, built as nodes: nothing that arrives is treated as HTML */
function inline(to, s) { for (const p of s.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) to.append(p.startsWith("**") && p.length > 4 ? el("strong", "", p.slice(2, -2)) : p.startsWith("`") && p.length > 2 ? el("code", "", p.slice(1, -1)) : p); }
function markdown(to, s) {
  to.replaceChildren();
  s.split(/```/).forEach((part, i) => {
    if (i % 2) { to.append(el("pre", "", part.replace(/^\w*\n/, ""))); return; }
    let ul = null, p = null;
    for (const l of part.split("\n")) {
      const li = l.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
      if (li) { p = null; if (!ul) to.append((ul = el("ul"))); const e = el("li"); inline(e, li[1]); ul.append(e); continue; }
      ul = null;
      if (!l.trim()) { p = null; continue; }
      const h = l.match(/^#+\s+(.*)/);
      if (h) { const e = el("p"); e.append(el("strong", "", h[1])); to.append(e); p = null; continue; }
      if (!p) to.append((p = el("p"))); else p.append(el("br"));
      inline(p, l);
    }
  });
}
const TOOL = { Read: "Lee", Edit: "Cambia", Write: "Escribe", Grep: "Busca", Glob: "Busca archivos", mirar: "Mira y escucha el show", esperar: "Espera en el show", estado: "Consulta las luces", comprobar: "Comprueba el código", aplicar: "Aplica el código", pista: "Va a un momento de la música", escenario: "Monta un escenario", medir: "Mide en seis escenarios", fin_vuelta: "Cierra la vuelta" };
function bottom(force) { const b = $("msgs"); if (force || b.scrollTop + b.clientHeight > b.scrollHeight - 160) b.scrollTop = b.scrollHeight; }
function show(m) {
  const e = el("div", `msg ${m.who}${m.bad ? " bad" : ""}`);
  if (m.who === "claude") markdown(e, m.text);
  else if (m.who === "tool") e.textContent = `${TOOL[m.name] ?? m.name}${m.text ? ": " + m.text : ""}`;
  else { e.textContent = m.text; if (m.moment) e.append(el("small", "", "Con imagen y sonido del momento")); }
  $("msgs").append(e); bottom(m.who === "user");
}
let lp = { on: false, rounds: [] }, unsaved = false;
const POINTS = { sincronia: "Sincronía", energia: "Energía", contraste: "Contraste", variedad: "Variedad", claridad: "Claridad", escala: "Escala" };
function loop(m) {
  lp = m;
  $("loopWhere").textContent = m.on ? `· vuelta ${m.round} de ${m.max} · ${m.phase}` : "";
  $("loop").textContent = m.on ? "Detener bucle" : "Empezar bucle"; $("loop").className = m.on ? "" : "primary";
  for (const k of ["focus", "max", "every"]) { $(k).disabled = m.on; if (m.on) $(k).value = m[k]; }
  $("rounds").replaceChildren(...[...m.rounds].reverse().map((r) => {
    const d = el("div", "round"), p = el("div"), n = el("div", "marks");
    p.append(el("b", r.kept ? "add" : "", `Vuelta ${r.n}: ${r.kept ? `se queda (${r.before} → ${r.after} de 12)` : "deshecha"}`), el("span", "", ` · ${r.change}`));
    for (const [k, name] of Object.entries(POINTS)) n.append(el("span", "", `${name} ${r.marks?.[k] ?? "?"}`));
    d.append(p, el("small", "", `${r.stage}. ${r.theory}${r.why ? ` (${r.why})` : ""}`), n);
    return d;
  }));
  status();
}
let openDiff = new Set();
function changes(list) {
  $("count").textContent = list.length ? `(${list.length})` : "";
  unsaved = list.some((c) => !c.pushed); $("push").disabled = !unsaved || st.busy || lp.on;
  $("changes").replaceChildren(...[...list].reverse().map((c) => {
    const box = el("div", "change"), row = el("div", "row"), b = el("button", "", "Deshacer");
    row.append(el("span", "", c.text + (c.pushed ? " · subido" : "")), b); b.onclick = () => send({ t: "undo", id: c.id }); box.append(row);
    for (const f of c.files) {
      const d = el("details"), key = c.id + f.name, pre = el("pre");
      for (const l of f.diff.split("\n")) pre.append(el("span", l[0] === "+" ? "add" : l[0] === "-" ? "del" : "", l + "\n"));
      d.append(el("summary", "", f.name), pre); d.open = openDiff.has(key); d.ontoggle = () => (d.open ? openDiff.add(key) : openDiff.delete(key)); box.append(d);
    }
    return box;
  }));
  if (!list.length) $("changes").append(el("p", "note", "Todavía no hay cambios."));
}

/** the moment is the one in which the user began to write: afterwards it would be too late */
async function take() {
  if (!st.app) { moment = null; $("moment").hidden = true; return; }
  const my = (moment = { wait: null });
  my.wait = compose(data, Date.now(), 10, 9).then((r) => { if (moment !== my) return; Object.assign(my, r); $("moment").hidden = false; $("thumb").hidden = !r.thumb; if (r.thumb) $("thumb").src = r.thumb; $("when").textContent = `Claude verá los 10 s hasta las ${new Date().toLocaleTimeString("es")}`; });
  await my.wait;
}
let skip = false;
$("text").oninput = (e) => { const t = e.target; t.style.height = "auto"; t.style.height = t.scrollHeight + 2 + "px"; if (!t.value) { moment = null; skip = false; $("moment").hidden = true; } else if (!moment && !skip) void take(); };
$("refresh").onclick = () => void take();
$("drop").onclick = () => { moment = null; skip = true; $("moment").hidden = true; };
$("form").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("text").value.trim();
  if (!text || ws?.readyState !== 1) return;
  const m = moment; $("text").value = ""; $("text").style.height = "auto"; moment = null; skip = false; $("moment").hidden = true;
  await m?.wait?.catch(() => {});
  send({ t: "say", text, moment: m?.text ? { text: m.text, sheet: m.sheet, sound: m.sound } : null });
};
$("text").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("form").requestSubmit(); } };
$("stop").onclick = () => send({ t: "stop" });
$("new").onclick = () => send({ t: "new" });
$("model").onchange = (e) => send({ t: "model", model: e.target.value });
$("auto").onchange = (e) => send({ t: "auto", on: e.target.checked });
$("loop").onclick = () => send(lp.on ? { t: "loop", on: false } : { t: "loop", on: true, focus: $("focus").value, max: $("max").value, every: $("every").value });
$("mine").onclick = () => send({ t: "mine" });
$("apply").onclick = () => send({ t: "apply" });
$("open").onclick = () => send({ t: "neveal", on: !st.neveal });
$("run").onclick = () => send({ t: "app", order: { t: data.last?.running ? "stop" : "run" } });
$("system").onclick = () => send({ t: "app", order: { t: "system" } });
$("test").onclick = () => send({ t: "app", order: { t: "test" } });
$("push").onclick = () => { const t = prompt("Se guardarán estos cambios en Git y se subirán a GitHub. Descripción:", ""); if (t !== null) send({ t: "push", text: t }); };
facts(); changes([]); status(); connect();
