/**
 * The referee of the loop: plays the same music through Autoshow, without a screen, on several stages made by the
 * assistant, and measures the light. Everything has a fixed seed, so before and after are the same moments.
 *   node debug/bench.mjs medir <number>   |   node debug/bench.mjs pista <seed>
 */
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";

const JOBS = [["mini", "house"], ["pequeño", "techno"], ["mediano", "festival"], ["grande", "dnb"], ["festival", "festival"], ["pequeño", "urban"]];
export const METRICS = {
  sincronia: { name: "Sincronía (cambios que caen en el golpe, 1 = al azar)", up: true, noise: 0.05 },
  energia: { name: "Energía (parecido entre luz y música, -1..1)", up: true, noise: 0.04 },
  contraste: { name: "Contraste (luz del drop entre la de los 6 s de antes)", up: true, noise: 0.1 },
  variedad: { name: "Variedad (dibujos distintos por minuto)", up: true, noise: 3 },
  repeticion: { name: "Repetición (parte de los dibujos que vuelven)", up: true, noise: 0.03 },
  a_la_vez: { name: "Luces a la vez (parte de las que hay)", up: null, noise: 0.03 },
  a_oscuras: { name: "Tiempo a oscuras con música", up: false, noise: 0.02 },
  uso: { name: "Luces usadas en cada tramo de 15 s", up: true, noise: 0.03 },
  destellos: { name: "Destellos de toda la sala por segundo (máximo)", up: false, noise: 0.5 },
};

async function one(i, seed) {
  const { makeTrack, start, play } = await import("../tests/auto/sim.ts");
  const { makeStage } = await import("../src/debug/stages.ts");
  const { findVenue } = await import("../src/app/autoshow.ts");
  const { A, L_STRIDE } = await import("../src/core/attributes.ts");
  const [size, genre] = JOBS[i], st = makeStage(seed + i * 31, size), tr = makeTrack(seed * 13 + i, { genre });
  const type = genre, sim = start({ type }, seed + i, tr);
  sim.engine.handle({ t: "patch", fixtures: st.show.fixtures, profiles: st.show.profiles });
  sim.auto.handle({ t: "auto.venue", venue: findVenue(st.show.stage, st.show.fixtures) });
  const secs = Math.min(100, Math.floor(tr.pcm.length / tr.rate)), rig = sim.auto.renderer.rig, n = rig.count, now = new Float32Array(n), was = new Float32Array(n);
  const flux = [], light = [], energy = [], near = [], sets = new Map(), used = new Set(), uses = [];
  let dark = 0, heard = 0, lit = 0, litN = 0, whole = false, flash = [], worst = 0, last = "", lastUse = 0;
  play(sim, secs, (t) => {
    const lab = Math.min(tr.steps - 1, Math.floor(t / 0.2)) * 9, sec = tr.labels[lab], e = tr.labels[lab + 3];
    let f = 0, s = 0, top = 0;
    for (let k = 0; k < n; k++) {
      const o = rig.elem[k] * L_STRIDE; now[k] = sim.out[o + A.Dimmer];
      if (rig.elem[k] !== rig.fixtures[rig.owner[k]].base) now[k] *= sim.out[rig.fixtures[rig.owner[k]].base * L_STRIDE + A.Dimmer];
      f += Math.max(0, now[k] - was[k]); s += now[k]; top = Math.max(top, now[k]); was[k] = now[k];
    }
    s /= n;
    const b = ((t - tr.firstBeat) * tr.bpm) / 30, off = (b - Math.round(b)) * (30 / tr.bpm);
    if (t > 8 && sec > 1) { flux.push(f / n); near.push(off > -0.02 && off < 0.09); }
    light.push(s); energy.push(sec === 0 ? 0 : e);
    if (t < 6) return;
    if (sec > 0) { heard++; if (top < 0.08) dark++; }
    if (top > 0.1) {
      let c = 0, key = "";
      for (let k = 0; k < n; k++) { const on = now[k] > Math.max(0.08, top * 0.45); if (on) { c++; used.add(k); } if (n <= 60 || k % Math.ceil(n / 60) === 0) key += on ? 1 : 0; }
      lit += c / n; litN++;
      if (key !== last) { sets.set(key, (sets.get(key) ?? 0) + 1); last = key; }
      const all = c > n * 0.8 && s > 0.45;
      if (all && !whole) flash.push(t);
      whole = all;
    } else whole = false;
    flash = flash.filter((x) => x > t - 1); worst = Math.max(worst, flash.length);
    if (t - lastUse >= 15) { uses.push(used.size / n); used.clear(); lastUse = t; }
  });
  const mean = (a) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : NaN), sm = (a) => { const o = []; for (let k = 0; k + 60 <= a.length; k += 30) o.push(mean(a.slice(k, k + 60))); return o; };
  const x = sm(light), y = sm(energy), mx = mean(x), my = mean(y);
  let xy = 0, xx = 0, yy = 0; for (let k = 0; k < x.length; k++) { xy += (x[k] - mx) * (y[k] - my); xx += (x[k] - mx) ** 2; yy += (y[k] - my) ** 2; }
  const cut = (a, b) => mean(light.slice(Math.max(0, Math.round(a * 60)), Math.round(b * 60))), dr = tr.drops.filter((d) => d > 8 && d + 5 < secs).map((d) => Math.min(6, cut(d + 0.1, d + 5) / Math.max(0.02, cut(d - 6, d - 0.1))));
  const total = [...sets.values()].reduce((p, q) => p + q, 0);
  return { size, genre, luces: st.lights, plantilla: st.template, sincronia: mean(flux.filter((_, k) => near[k])) / Math.max(1e-6, mean(flux)), energia: xx && yy ? xy / Math.sqrt(xx * yy) : NaN, contraste: mean(dr), variedad: sets.size / ((secs - 6) / 60), repeticion: total ? 1 - sets.size / total : NaN, a_la_vez: lit / Math.max(1, litN), a_oscuras: dark / Math.max(1, heard), uso: mean(uses), destellos: worst };
}

/** three at a time: the show that is on the screen needs the computer too */
export function measure(seed) {
  const queue = JOBS.map((_, i) => i), out = [];
  const work = async () => {
    for (let i = queue.shift(); i !== undefined; i = queue.shift()) out[i] = await new Promise((ok) => {
      const c = fork(fileURLToPath(import.meta.url), ["uno", String(i), String(seed)], { silent: true, windowsHide: true });
      let r = null, err = "";
      const t = setTimeout(() => { err = "tardó demasiado"; c.kill(); }, 120000);
      c.stderr.on("data", (d) => { err += d; }); c.stdout.resume();
      c.on("message", (m) => { r = m; });
      c.on("exit", () => { clearTimeout(t); ok(r ?? { size: JOBS[i][0], genre: JOBS[i][1], error: err.split("\n").filter((l) => /Error|tardó|\.ts:/.test(l)).slice(0, 4).join(" | ") }); });
    });
  };
  return Promise.all([work(), work(), work()]).then(() => out);
}
const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : "–");
/** a table for Claude: the means, what changed and in which stages */
export function table(now, before) {
  const bad = now.filter((r) => r.error);
  if (bad.length) return "El motor falla en el simulador: " + bad.map((r) => `${r.size}/${r.genre}: ${r.error}`).join("; ");
  const mean = (l, k) => { const a = l.map((r) => r[k]).filter(Number.isFinite); return a.reduce((p, q) => p + q, 0) / a.length; };
  const lines = ["medida | " + (before ? "antes | ahora | resultado | " : "media | ") + now.map((r) => `${r.size} ${r.luces} luces ${r.genre}`).join(" | ")];
  for (const [k, m] of Object.entries(METRICS)) {
    const a = mean(now, k), cells = now.map((r, i) => (before && Number.isFinite(before[i]?.[k]) ? `${f2(before[i][k])}→${f2(r[k])}` : f2(r[k])));
    if (!before) { lines.push(`${m.name} | ${f2(a)} | ${cells.join(" | ")}`); continue; }
    const b = mean(before, k), d = a - b, what = Math.abs(d) <= m.noise ? "igual" : m.up === null ? "cambia" : d > 0 === m.up ? "MEJOR" : "PEOR";
    lines.push(`${m.name} | ${f2(b)} | ${f2(a)} | ${what} | ${cells.join(" | ")}`);
  }
  return lines.join("\n");
}
/** sections of the built-in music, to go to an exact moment */
export async function sections(seed) {
  const { makeTrack } = await import("../src/auto/synth.ts"), tr = makeTrack(seed, { genre: "festival" }), N = ["silencio", "calma", "ritmo", "subida", "drop", "break"], out = [];
  for (let i = 0; i < tr.steps; i++) { const s = N[tr.labels[i * 9]]; if (out.at(-1)?.que !== s) out.push({ que: s, desde: Math.round(i * 0.2 * 10) / 10 }); }
  return { bpm: Math.round(tr.bpm * 10) / 10, dura: Math.round(tr.pcm.length / tr.rate), partes: out };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , what, a, b] = process.argv;
  if (what === "uno") { process.send(await one(Number(a), Number(b))); process.exit(0); }
  else if (what === "pista") console.log(JSON.stringify(await sections(Number(a))));
  else if (what === "medir") console.log(table(await measure(Number(a) || 1)));
}
