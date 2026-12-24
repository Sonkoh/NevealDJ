/**
 * The loop: Claude improves Autoshow round after round by itself. The program (not Claude) picks the stages, measures
 * before and after, runs the tests, takes back what does not help, writes LOOP.md and decides when to stop.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { measure, table } from "./bench.mjs";

export const POINTS = { sincronia: "Sincronía", energia: "Energía", contraste: "Contraste", variedad: "Variedad", claridad: "Claridad", escala: "Escala" };
const SIZES = ["pequeño", "grande", "mini", "festival", "mediano"];
/** always, besides the ones that Claude chooses */
const TESTS = ["small", "autoshow"];
const total = (n) => Object.keys(POINTS).reduce((s, k) => s + (n?.[k] ?? 0), 0);
const full = (n) => Object.keys(POINTS).every((k) => n?.[k] === 2);
const marks = (n) => Object.entries(POINTS).map(([k, v]) => `${v} ${n?.[k] ?? "no sé"}`).join(", ");

export class Loop {
  on = false; focus = ""; every = 2; max = 8; round = 0; flat = 0; phase = ""; rounds = []; stage = null; notes = [];
  /** the round that Claude is doing, and what it said at the end */
  now = null;
  constructor(o) { this.o = o; this.measure = o.measure ?? measure; this.file = join(o.root, "LOOP.md"); }
  view() { return { on: this.on, focus: this.focus, every: this.every, max: this.max, round: this.round, phase: this.phase, stage: this.stage, rounds: this.rounds }; }
  set(phase) { this.phase = phase; this.o.emit(); }

  async start({ focus, every, max }) {
    if (this.on) return;
    if (!this.o.connected()) throw new Error("Abre Neveal antes de empezar el bucle.");
    if (this.o.busy()) throw new Error("Espera a que Claude termine.");
    this.focus = String(focus ?? "").trim() || "lo que peor se vea";
    this.every = Math.max(0, Math.min(20, Number(every) || 0)); this.max = Math.max(1, Math.min(50, Number(max) || 8));
    Object.assign(this, { on: true, round: 0, flat: 0, rounds: [], stage: null, notes: [], now: null, halt: false });
    if (!existsSync(this.file)) writeFileSync(this.file, "# Bucle de mejora de Autoshow\n\nLo escribe Neveal Debug: qué se probó en cada vuelta, con qué pruebas y qué se decidió.\n");
    appendFileSync(this.file, `\n## ${new Date().toLocaleString("es")} · ${this.focus}\n`);
    await this.o.prepare();
    await this.next();
  }
  /** what the user says while it runs is for the round that is going on and for the ones after it */
  heard(text) { if (this.on) this.notes.push(text); }

  async next() {
    if (!this.on) return;
    const my = (this.now = { report: null, seed: 1 + Math.floor(Math.random() * 9000), before: null, tests: [] });
    this.round++;
    try {
      // now and then another stage: other sizes, other drawings
      const turn = this.every ? (this.round - 1) / this.every - 1 : -1;
      if ((turn >= 0 && Number.isInteger(turn)) || (this.round === 1 && this.o.empty())) {
        this.set("Montando otro escenario");
        this.stage = await this.o.stage(SIZES[Math.max(0, turn) % SIZES.length]);
        if (this.now !== my || !this.on) return;
      }
      this.set("Midiendo cómo está ahora");
      my.before = await this.measure(my.seed);
      if (this.now !== my || !this.on) return;
      if (my.before.some((r) => r.error)) throw new Error(table(my.before));
      this.set("Claude observa y prueba");
      this.o.say(this.prompt(my), `Vuelta ${this.round} de ${this.max} · ${this.focus}`);
    } catch (e) { await this.finish(`El bucle se ha parado: ${e.message}`, true); }
  }
  /** for the tool "medir" */
  async compare() {
    if (!this.now?.before) return table(await this.measure(1));
    this.now.after = await this.measure(this.now.seed);
    return table(this.now.after, this.now.before);
  }

  /** Claude has ended a turn */
  async ended(failed) {
    const my = this.now;
    if (!this.on || this.halt || !my || !my.before || my.closing) return;
    if (failed) { await this.finish("El bucle se ha parado: Claude no pudo terminar la vuelta. Lo que estaba a medias se ha deshecho.", true, true); return; }
    // the user asked something in the middle: the answer to that is not the end of the round
    if (!my.report) {
      if (my.asked) { await this.finish("El bucle se ha parado: Claude terminó dos veces sin dar el resultado. Lo que estaba a medias se ha deshecho.", true, true); return; }
      my.asked = true;
      this.o.say("La vuelta sigue abierta. Termina lo que falte y ciérrala con «fin_vuelta».", null);
      return;
    }
    my.closing = true;
    const r = my.report, files = this.o.files();
    let kept = r.decision === "mantener" && files.length > 0, why = r.decision === "mantener" && !files.length ? "no hay ningún cambio en el código" : "";
    if (kept) {
      this.set("Comprobando la vuelta");
      const c = await this.o.check([...new Set([...TESTS, ...my.tests])]);
      if (!c.ok) { kept = false; why = "fallan las pruebas: " + c.text.split("\n").filter((l) => l.startsWith("✖")).join(", "); }
      else {
        const after = await this.measure(my.seed), t = table(after, my.before), worse = t.split("\n").filter((l) => l.includes("| PEOR |")), better = t.split("\n").filter((l) => l.includes("| MEJOR |"));
        my.table = t;
        if (after.some((k) => k.error)) { kept = false; why = t; }
        else if (worse.length > better.length + 1) { kept = false; why = "empeoran más medidas de las que mejoran: " + worse.map((l) => l.split(" (")[0].split(" |")[0]).join(", "); }
      }
      if (this.now !== my || !this.on) return;
    }
    if (!kept && files.length) { this.set("Deshaciendo"); await this.o.undo(); }
    else if (kept) await this.o.keep(`Bucle ${this.round}: ${r.cambio}`);
    const gain = kept && total(r.despues) > total(r.antes);
    this.flat = gain ? 0 : this.flat + 1;
    this.rounds.push({ n: this.round, theory: r.teoria, change: r.cambio, before: total(r.antes), after: total(r.despues), kept, why, stage: this.stage?.show ?? "tu escenario", marks: r.despues ?? r.antes });
    this.write(r, kept, why, my);
    const last = kept ? r.despues : r.antes;
    if (full(last)) await this.finish("El bucle ha terminado: todos los puntos están en 2.");
    else if (this.flat >= 2) await this.finish("El bucle ha terminado: dos vueltas seguidas sin mejora.");
    else if (this.round >= this.max) await this.finish(`El bucle ha terminado: ${this.max} ${this.max === 1 ? "vuelta" : "vueltas"}.`);
    else await this.next();
  }
  write(r, kept, why, my) {
    const s = (x) => String(x ?? "").replace(/\s+/g, " ").trim();
    appendFileSync(this.file, [
      `\n### Vuelta ${this.round} · ${kept ? "se queda" : "deshecha"}`, `- Escenario: ${this.stage ? `${this.stage.show} (${this.stage.lights} luces, ${this.stage.template})` : "el del usuario"}`,
      `- Teoría: ${s(r.teoria)} (${s(r.archivo)})`, `- Cambio: ${s(r.cambio)}`, `- Evidencia: ${s(r.evidencia)}`, `- Antes: ${marks(r.antes)}`, `- Después: ${marks(r.despues)}`,
      ...(my.table ? ["- Medidas: " + (my.table.split("\n").slice(1).map((l) => l.split(" | ")).filter((c) => c[3] !== "igual").map((c) => `${c[0].split(" (")[0]} ${c[1]}→${c[2]}`).join(", ") || "iguales")] : []),
      `- Decisión: ${kept ? "mantener" : "deshacer"}${why ? ` (${s(why)})` : ""}`, ...(r.siguiente ? [`- Para la próxima: ${s(r.siguiente)}`] : []), "",
    ].join("\n"));
  }
  /** `loose` = what the round had changed was not checked: it is taken back */
  async finish(text, bad = false, loose = false) {
    if (!this.on) return;
    this.on = false; this.now = null;
    if (loose && this.o.files().length) await this.o.undo();
    appendFileSync(this.file, `\n**${text}**\n`);
    this.stage = null;
    await this.o.restore();
    this.set("");
    this.o.note(text, bad);
  }

  prompt(my) {
    const past = readFileSync(this.file, "utf8").slice(-9000), was = this.rounds.at(-1);
    return `Bucle de mejora de Autoshow, vuelta ${this.round} de ${this.max}. Foco: ${this.focus}
Haz UNA sola vuelta y ciérrala con «fin_vuelta». El programa se ocupa del resto: abre la siguiente, deshace lo que no sirva y escribe LOOP.md.
Escenario: ${this.stage ? `${this.stage.show}, creado con el asistente de construcción: ${this.stage.lights} luces, distribución «${this.stage.template}», sala de ${this.stage.room.w}×${this.stage.room.d}×${this.stage.room.h} m. Es distinto del anterior: comprueba si lo que funcionaba allí funciona aquí.` : "el del usuario."}
${this.notes.length ? `El usuario ha dicho durante el bucle (tiene prioridad): ${this.notes.map((n) => `«${n}»`).join(" ")}\n` : ""}
1. OBSERVA. Junta al menos 3 momentos: calma, subida y drop. Con la música integrada usa «pista» para ir al segundo exacto y «mirar»; con la música del usuario usa «esperar». «estado» da los datos de cada luz. Apunta los segundos: tienes que volver a los mismos.
2. EVALÚA de 0 a 2, con evidencia (segundo y dato). Sin evidencia, null («no sé»); nunca lo adivines.
   - sincronia: ¿los cambios caen con los golpes?   - energia: ¿la luz sube y baja con la música?   - contraste: ¿el drop se distingue de lo anterior?
   - variedad: ¿cambia sin volverse caos?   - claridad: ¿se entiende una idea a la vez?   - escala: ¿aprovecha las luces que hay, sean 6 o 300?
3. TEORÍA. Toma el peor punto ligado al foco. Una sola causa, en qué archivo está y qué se verá distinto si tienes razón. No repitas una teoría que LOOP.md ya descartó sin un motivo nuevo. Si dos vueltas atacaron el mismo sitio sin éxito, busca otra causa.
4. CAMBIA lo mínimo en src/auto (nada más se puede escribir en el bucle). Nada a medida de esta canción, de este escenario ni de los números de «medir». Evita src/auto/types.ts salvo que haga falta: obliga a recargar la ventana.
5. VERIFICA. «medir» compara antes y ahora en seis escenarios de 9 a 160 luces, con los mismos segundos. «comprobar» con las pruebas de esa parte. «aplicar» cambia el motor sin reiniciar Neveal: vuelve a los mismos momentos y míralos. Autoshow elige al azar, así que un momento suelto no demuestra nada: mira varios.
   «medir», «comprobar» y «aplicar» leen los archivos guardados: espera a que termine el cambio, nunca los lances a la vez que un Edit. Si «medir» sale igual, su música no tiene ese caso: demuéstralo en vivo repitiendo el mismo segundo antes y después.
6. DECIDE con «fin_vuelta». «mantener» solo si mejoró claramente y ningún otro punto empeoró; si dudas, «descartar». Un número mejor que se ve peor es «descartar». No hace falta que deshagas tú el código.

No toques pruebas, ni límites de láser o destellos.
${was ? `Vuelta anterior: ${was.theory} → ${was.kept ? "se quedó" : "se deshizo"}${was.why ? ` (${was.why})` : ""}.\n` : ""}
Medidas antes de tocar nada (música nueva en cada vuelta):
${table(my.before)}

LOOP.md, lo último:
${past}`;
  }
}
