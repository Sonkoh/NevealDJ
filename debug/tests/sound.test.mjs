import test from "node:test";
import assert from "node:assert/strict";
import { Ear, RATE } from "../ui/sound.js";

const tone = (f, level) => Int16Array.from({ length: RATE }, (_, i) => Math.sin((2 * Math.PI * f * i) / RATE) * level * 32767);
const listen = (f, level = 0.5) => { const e = new Ear(), p = tone(f, level); for (let i = 0; i + 2205 <= p.length; i += 2205) e.push(p.slice(i, i + 2205), 1e6 + ((i + 2205) / RATE) * 1000); return e.cols; };

test("each tone lands in its zone, at its level", () => {
  for (const [f, k] of [[60, "low"], [800, "mid"], [6000, "high"]]) {
    const c = listen(f)[30];
    for (const o of ["low", "mid", "high"]) if (o !== k) assert.ok(c[k] > c[o] + 15, `${f} Hz ${k} ${c[k]} ${o} ${c[o]}`);
    const quiet = listen(f, 0.05)[30];
    assert.ok(Math.abs(c[k] - quiet[k] - 20) < 1);
  }
});
test("the times follow the music", () => {
  const c = listen(200);
  assert.ok(Math.abs(c.length - 50) <= 1);
  assert.ok(Math.abs(c[40].t - c[20].t - 400) < 25);
});
