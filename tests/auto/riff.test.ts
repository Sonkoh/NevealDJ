import assert from "node:assert/strict";
import { test } from "node:test";
import { mulberry } from "../../src/auto/nets.ts";
import { compose, play as playRiff, RIFF } from "../../src/auto/riff.ts";
import { makeTrack, play, start } from "./sim.ts";

test("phrases: hits fall on the accents of the song and silences where it is silent", () => {
  const acc = new Float32Array(32);
  for (const b of [0, 1, 2, 3, 6]) acc[b * 4] = 1;
  let on = 0, off = 0, rest = 0;
  for (let s = 1; s <= 20; s++) {
    const r = compose("groove", acc, 0.5, mulberry(s));
    assert.ok(Math.abs(r.cells.reduce((a, c) => a + c.len, 0) - RIFF) < 1e-6);
    for (const c of r.cells) if (c.kind === "hit") { if (acc[Math.round(c.at * 4)] > 0) on++; else off++; }
    for (let t = 0; t < RIFF; t += 0.05) if (playRiff(r, t, 0, 4) + playRiff(r, t, 1, 4) < 0.05) rest++;
  }
  assert.ok(on > off * 3, `${on} / ${off}`);
  assert.ok(rest / (20 * 160) > 0.08, `${rest}`);
});

test("phrases: they repeat every two bars, move from side to side, and the control turns them off", () => {
  const tr = makeTrack(207, { genre: "festival" });
  const run = (riff: number) => {
    const sim = start({ type: "festival", riff, few: 0, symmetry: 0, ambient: 0 }, 4, tr), hist: number[][] = [], lag = Math.round((480 / tr.bpm) * 60);
    let n = 0, same = 0, cmp = 0, apart = 0;
    play(sim, 60, () => {
      const r = sim.auto.renderer!, d = sim.auto.director, s = [0, 0], c = [0, 0];
      for (const f of r.rig.fixtures) if (f.role === "heads") { const k = f.u < 0.5 ? 0 : 1; s[k] += r.shown[f.e0]; c[k]++; }
      hist.push(d.riff && !d.blackout && d.hit < 0.3 ? [s[0] / c[0], s[1] / c[1]] : []);
      if (!d.riff) return;
      n++;
      const a = hist[hist.length - 1], b = hist[hist.length - 1 - lag];
      if (a?.length && b?.length) { cmp++; if (Math.abs(a[0] - b[0]) < 0.25) same++; }
      if (a?.length && Math.abs(a[0] - a[1]) > 0.3) apart++;
    });
    return { n, same: same / Math.max(1, cmp), cmp, apart };
  };
  const a = run(1), msg = JSON.stringify(a);
  assert.ok(a.n > 900 && a.cmp > 300, msg);
  assert.ok(a.same > 0.75, msg);
  assert.ok(a.apart > 60, msg);
  assert.equal(run(0).n, 0);
});
