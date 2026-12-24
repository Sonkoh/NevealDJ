import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Loop } from "../loop.mjs";

const base = { size: "mini", genre: "house", luces: 9, sincronia: 1.4, energia: 0.3, contraste: 3, variedad: 100, repeticion: 0.5, a_la_vez: 0.2, a_oscuras: 0, uso: 0.8, destellos: 2 };
const all = (v) => ({ sincronia: v, energia: v, contraste: v, variedad: v, claridad: v, escala: v });
const result = (o) => ({ antes: all(1), despues: all(1), evidencia: "10 s", teoria: "t", archivo: "a", cambio: "c", decision: "mantener", pruebas: ["drops"], siguiente: "", ...o });

/** plays a list of rounds: what Claude reports, the measures afterwards and if the tests pass */
async function run(rounds, set = {}) {
  const root = mkdtempSync(join(tmpdir(), "neveal-loop-")), did = [];
  let dirty = false, i = -1, asked = 0;
  const loop = new Loop({
    root, connected: () => true, busy: () => false, emit() {}, note: (t) => did.push("fin: " + t), files: () => (dirty ? ["src/auto/a.ts"] : []), empty: () => false,
    async prepare() {}, async stage(size) { did.push("escenario " + size); return { show: size, lights: 9, template: "u", room: { w: 1, d: 1, h: 1 } }; },
    async check(t) { did.push("pruebas " + t.join()); return { ok: rounds[i].tests !== false, text: "✖ small.test.ts" }; },
    async undo() { did.push("deshacer"); dirty = false; }, async keep() { did.push("dejar"); dirty = false; }, async restore() { did.push("volver"); },
    async measure() { return [{ ...base, ...(dirty ? rounds[i].now : {}) }]; },
    say(text, shown) { did.push(shown ? "vuelta" : "recordar"); if (shown) { i++; asked = 0; } else asked++; },
  });
  try {
    await loop.start({ focus: "drops", every: 0, max: 9, ...set });
    for (let n = 0; loop.on && n < 40; n++) {
      const r = rounds[i];
      if (r.silent && asked < r.silent) { await loop.ended(false); continue; }
      dirty = r.dirty !== false; loop.now.report = r.report; loop.now.tests = r.report?.pruebas ?? [];
      await loop.ended(!!r.failed);
    }
    return { did, loop, md: readFileSync(join(root, "LOOP.md"), "utf8") };
  } finally { rmSync(root, { recursive: true, force: true }); }
}
const count = (r, w) => r.did.filter((x) => x === w).length;

test("a round that helps stays; two in a row that do not help end the loop and are undone", async () => {
  const r = await run([{ report: result({ despues: { ...all(1), contraste: 2 } }) }, { report: result({ decision: "descartar" }) }, { report: result({ decision: "descartar" }) }]);
  assert.equal(count(r, "dejar"), 1); assert.equal(count(r, "deshacer"), 2);
  assert.match(r.did.at(-1), /dos vueltas seguidas/); assert.equal(r.did.at(-2), "volver");
  assert.match(r.did.find((x) => x.startsWith("pruebas")), /small,autoshow,drops/);
  assert.match(r.md, /Vuelta 1 · se queda/); assert.match(r.md, /Vuelta 3 · deshecha/);
});
test("Claude cannot keep what breaks the tests or makes the measures worse", async () => {
  const better = { despues: { ...all(1), energia: 2 } };
  const r = await run([{ report: result(better), tests: false }, { report: result(better), now: { sincronia: 1, energia: 0, uso: 0.5 } }]);
  assert.equal(count(r, "dejar"), 0); assert.equal(count(r, "deshacer"), 2);
  assert.match(r.md, /fallan las pruebas/); assert.match(r.md, /empeoran más medidas/);
});
test("ends when everything is 2, at the last round, and when Claude fails or never gives the result", async () => {
  const r = await run([{ report: result({ despues: all(2) }) }]);
  assert.match(r.did.at(-1), /todos los puntos/);
  // "I don't know" is not a 2
  assert.match((await run([{ report: result({ despues: { ...all(2), claridad: null } }) }], { max: 1 })).did.at(-1), /1 vuelta/);
  assert.match((await run([{ failed: true, report: null }])).did.join(), /deshacer.*no pudo terminar/);
  const s = await run([{ silent: 3, report: null }]);
  assert.equal(count(s, "recordar"), 1); assert.match(s.did.at(-1), /dos veces/);
});
test("another stage every so many rounds, of different sizes", async () => {
  const up = [1, 2, 3, 4, 5].map((n) => ({ report: result({ antes: { ...all(1), claridad: 0 }, despues: all(1), cambio: "c" + n }) }));
  const r = await run(up, { every: 2, max: 5 });
  assert.deepEqual(r.did.filter((x) => x.startsWith("escenario")), ["escenario pequeño", "escenario grande"]);
});
