import assert from "node:assert/strict";
import { test } from "node:test";
import { DropFinder } from "../../src/auto/drops.ts";

/** times of the drops found in a song at 128 bpm; `at` = level in dB of bass and of everything else, and if there are kicks */
function find(seconds: number, at: (t: number) => { bass: number; rest: number; kick: boolean }): number[] {
  const f = new DropFinder(), raw = new Float32Array(5), out: number[] = [], beat = 60 / 128;
  for (let i = 0; i < seconds * 100; i++) {
    const t = i / 100, m = at(t), pos = t / beat, hit = m.kick && Math.floor(pos) !== Math.floor((t - 0.01) / beat);
    raw.fill(m.rest); raw[0] = m.bass;
    f.frame(raw, Math.max(m.bass, m.rest), hit, pos % 4, 0);
    if (f.fired) out.push(t - f.age);
  }
  return out;
}
const full = { bass: -12, rest: -18, kick: true }, empty = { bass: -45, rest: -26, kick: false };

test("drop detector: the bass back after a break is one drop, at any volume", () => {
  for (const gain of [0, -18]) {
    const got = find(90, (t) => { const m = t < 30 || t >= 45 ? full : empty; return { ...m, bass: m.bass + gain, rest: m.rest + gain }; });
    assert.equal(got.length, 1, `${gain} dB: ${got}`);
    assert.ok(Math.abs(got[0] - 45) < 0.1, `${got}`);
  }
});

test("drop detector: short fills without bass, steady music and a weak return are not drops", () => {
  assert.deepEqual(find(90, () => full), []);
  assert.deepEqual(find(90, (t) => (t % 15 > 13.1 ? empty : full)), []);
  assert.deepEqual(find(90, (t) => (t < 30 ? full : t < 45 ? empty : { bass: -24, rest: -26, kick: false })), []);
});

test("drop detector: turning the volume down is not a break, and the next drop is still found", () => {
  const got = find(120, (t) => { const m = t < 60 || t >= 90 ? full : empty, g = t > 30 ? -10 : 0; return { ...m, bass: m.bass + g, rest: m.rest + g }; });
  assert.equal(got.length, 1, `${got}`);
  assert.ok(Math.abs(got[0] - 90) < 0.1, `${got}`);
});
