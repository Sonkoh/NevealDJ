/** a moment of the show as two pictures and a table: what Claude receives when it looks and listens */
import { spectrogram } from "./sound.js";

const COLOR = { silence: "#555558", calm: "#3f7fb5", groove: "#2f9e58", build: "#d08a1c", drop: "#e0403a", break: "#8b5cc7" };
const NAME = { silence: "silencio", calm: "calma", groove: "ritmo", build: "subida", drop: "DROP", break: "break" };
export const sectionName = (s) => NAME[s] ?? s ?? "—";
const base64 = async (c) => { const b = new Uint8Array(await (await c.convertToBlob({ type: "image/jpeg", quality: 0.8 })).arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };

/** mean light of a frame, 0..1 */
const tiny = new OffscreenCanvas(16, 9), tg = tiny.getContext("2d", { willReadFrequently: true });
export function brightness(bitmap) {
  tg.drawImage(bitmap, 0, 0, 16, 9);
  const d = tg.getImageData(0, 0, 16, 9).data;
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  return s / (255 * 144);
}

/** `d` = { frames: [{t, blob, light}], ear, states: [{at, section, ...}], events } */
export async function compose(d, t1, seconds, photos) {
  const t0 = t1 - seconds * 1000, near = d.frames.filter((f) => f.t >= t0 - 150 && f.t <= t1 + 150), sec = (t) => ((t - t1) / 1000).toFixed(1) + " s";
  const sectionAt = (t) => { let s; for (const k of d.states) { if (k.at > t) break; s = k.section; } return s; };
  const out = { text: "", sheet: null, sound: null, thumb: null };
  // ---- frames at regular times
  const pick = [];
  for (let i = 0; i < photos && near.length; i++) {
    const t = photos === 1 ? t1 : t0 + ((t1 - t0) * i) / (photos - 1), f = near.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
    if (!pick.includes(f)) pick.push(f);
  }
  if (pick.length) {
    const maps = await Promise.all(pick.map((f) => createImageBitmap(f.blob))), n = Math.min(pick.length === 4 ? 2 : 3, pick.length), w = pick.length === 1 ? 640 : 480, h = Math.round((w * maps[0].height) / maps[0].width);
    const c = new OffscreenCanvas(n * w, Math.ceil(pick.length / n) * (h + 20)), g = c.getContext("2d");
    g.fillStyle = "#111"; g.fillRect(0, 0, c.width, c.height); g.font = "13px Segoe UI, sans-serif";
    maps.forEach((m, i) => {
      const x = (i % n) * w, y = Math.floor(i / n) * (h + 20), s = sectionAt(pick[i].t);
      g.fillStyle = COLOR[s] ?? "#333"; g.fillRect(x, y, w, 20);
      g.fillStyle = "#fff"; g.fillText(`${i + 1}   ${sec(pick[i].t)}   ${s ? sectionName(s) : ""}`, x + 6, y + 14.5);
      g.drawImage(m, x + 1, y + 20, w - 2, h); m.close();
    });
    out.sheet = await base64(c); out.thumb = URL.createObjectURL(pick[pick.length - 1].blob);
  }
  // ---- sound and light over the same time
  const cols = d.ear.between(t0, t1), W = 1400, L = 64, R = W - 12, X = (t) => L + ((t - t0) / (t1 - t0)) * (R - L);
  if (cols.length > 10) {
    const c = new OffscreenCanvas(W, 560), g = c.getContext("2d");
    g.fillStyle = "#111"; g.fillRect(0, 0, W, 560); g.font = "13px Segoe UI, sans-serif";
    spectrogram(g, cols, t0, t1, L, 26, R - L, 250);
    g.fillStyle = "#aaa"; g.textAlign = "right";
    for (const f of [60, 150, 500, 2000, 8000]) { const y = 26 + 250 * (1 - Math.log(f / 35) / Math.log(300)); g.fillText(f < 1000 ? `${f} Hz` : `${f / 1000} kHz`, L - 5, y + 4); }
    // section of the program
    g.textAlign = "left";
    const marks = d.states.filter((s) => s.at <= t1);
    marks.forEach((s, i) => { const a = Math.max(t0, s.at), b = Math.min(t1, marks[i + 1]?.at ?? t1); if (b <= a) return; g.fillStyle = COLOR[s.section] ?? "#333"; g.fillRect(X(a), 4, X(b) - X(a) + 1, 20); if (s.section !== marks[i - 1]?.section || a === t0) { g.fillStyle = "#fff"; g.fillText(sectionName(s.section), X(a) + 5, 19); } });
    // curves
    const y0 = 300, H = 210, dB = (v) => y0 + H * (1 - Math.max(0, Math.min(1, (v + 60) / 55)));
    g.strokeStyle = "#333"; for (const v of [-10, -30, -50]) { g.beginPath(); g.moveTo(L, dB(v)); g.lineTo(R, dB(v)); g.stroke(); g.fillStyle = "#888"; g.textAlign = "right"; g.fillText(`${v} dB`, L - 5, dB(v) + 4); }
    const line = (color, pts, wide = 1.5) => { g.strokeStyle = color; g.lineWidth = wide; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.lineWidth = 1; };
    for (const [k, color] of [["low", "#ff5c5c"], ["mid", "#4fd06a"], ["high", "#5aa9ff"]]) line(color, cols.map((q) => [X(q.t), dB(q[k])]));
    const top = Math.max(0.05, ...near.map((f) => f.light));
    line("#ffe066", near.map((f) => [X(f.t), y0 + H * (1 - f.light / top)]), 3);
    g.textAlign = "left"; let lx = L + 8;
    for (const [n, color] of [["graves", "#ff5c5c"], ["medios", "#4fd06a"], ["agudos", "#5aa9ff"], [`brillo de la imagen (máx. ${(top * 100).toFixed(0)} %)`, "#ffe066"]]) { g.fillStyle = color; g.fillText(n, lx, y0 - 8); lx += g.measureText(n).width + 18; }
    for (const e of d.events.filter((v) => v.at >= t0 && v.at <= t1 && v.kind === "scene")) { g.strokeStyle = "#ffffff99"; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(X(e.at), 26); g.lineTo(X(e.at), y0 + H); g.stroke(); g.setLineDash([]); g.fillStyle = "#fff"; g.fillText("escena", X(e.at) + 3, 40); }
    g.fillStyle = "#ccc"; g.textAlign = "center";
    const step = seconds > 30 ? 5 : seconds > 12 ? 2 : 1;
    for (let s = -Math.floor(seconds / step) * step; s <= 0; s += step) { const x = X(t1 + s * 1000); g.fillText(`${s} s`, Math.min(R - 12, x), y0 + H + 18); g.fillRect(x, y0 + H, 1, 5); }
    pick.forEach((f, i) => { g.fillStyle = "#ffe066"; g.fillText(`▲${i + 1}`, Math.max(L, Math.min(R - 10, X(f.t))), y0 + H + 38); });
    out.sound = await base64(c);
  }
  // ---- the same in numbers
  const rows = [], step = Math.max(0.5, seconds / 24) * 1000, mean = (a, f) => (a.length ? a.reduce((s, v) => s + f(v), 0) / a.length : NaN), n1 = (v) => (Number.isFinite(v) ? v.toFixed(0) : "–");
  for (let t = t0; t < t1 - 1; t += step) {
    const q = cols.filter((c) => c.t >= t && c.t < t + step), f = near.filter((v) => v.t >= t && v.t < t + step);
    rows.push(`${sec(t)} | ${n1(mean(q, (v) => v.low))} | ${n1(mean(q, (v) => v.mid))} | ${n1(mean(q, (v) => v.high))} | ${f.length ? (mean(f, (v) => v.light) * 100).toFixed(1) : "–"} | ${sectionName(sectionAt(t))}`);
  }
  const s = d.states.findLast((k) => k.at <= t1), a = d.last;
  out.text = [
    `Últimos ${seconds} s hasta ${new Date(t1).toLocaleTimeString("es")} (hace ${((Date.now() - t1) / 1000).toFixed(0)} s). El segundo 0 es ese momento.`,
    !near.length ? "No hay imagen: el visor 3D no está a la vista en Neveal." : `Imagen: ${pick.length} fotogramas.`,
    cols.length <= 10 ? "No hay sonido: no hay música conectada o está en pausa." : "",
    a ? `Show «${a.show}», ${a.running ? "autoshow en marcha" : "autoshow parado"}, música: ${a.audio.name || a.audio.source || "ninguna"}${a.auto ? `, ${a.auto.bpm.toFixed(1)} BPM, escena ${a.auto.scene ? `${a.auto.scene.dim}/${a.auto.scene.form}` : "ninguna"}, pausa ${a.auto.paused ? "sí" : "no"}, blackout ${a.auto.blackout ? "sí" : "no"}` : ""}. Sección que dice Neveal: ${sectionName(s?.section)}.` : "Neveal no está conectado.",
    "segundo | graves dB | medios dB | agudos dB | brillo % | sección", ...rows,
  ].filter(Boolean).join("\n");
  return out;
}
