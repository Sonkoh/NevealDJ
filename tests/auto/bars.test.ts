import assert from "node:assert/strict";
import { test } from "node:test";
import { makeTrack, play, start } from "./sim.ts";

/** picture of a bar: level of every light in 16 moments, and its colour */
function bars(genre: "festival" | "techno" | "house", seed: number, lock = false) {
  const tr = makeTrack(seed, { genre }), sim = start({ type: genre, auto: true, few: 0 }, 5, tr), d = sim.auto.director;
  const diff: number[] = [];
  let bar = -1, now: Float32Array | null = null, was: Float32Array | null = null, cnt: Float32Array | null = null, clean = true, flashes = 0;
  const close = (): void => {
    if (now && cnt) for (let i = 0; i < now.length; i++) now[i] = cnt[i] ? now[i] / cnt[i] : -1;
    if (now && was && clean) { let s = 0, m = 0; for (let i = 0; i < now.length; i++) { if (now[i] < 0 || was[i] < 0) continue; s += Math.abs(now[i] - was[i]); m += Math.max(now[i], was[i]); } if (m > 1) diff.push(s / m); }
    was = clean ? now : null;
  };
  play(sim, tr.drops[0] + 24, (t) => {
    const r = sim.auto.renderer!, n = r.rig.fixtures.length, b = (t * tr.bpm) / 60, no = Math.floor(b / 4);
    if (lock && t > 20 && !d.view) sim.auto.handle({ t: "auto.cmd", cmd: "lock" });
    if (no !== bar) { close(); bar = no; now = new Float32Array(n * 16 * 3); cnt = new Float32Array(n * 16 * 3); clean = true; }
    flashes = Math.max(flashes, r.flashes);
    if ((lock ? t < 24 : t < 6) || (!lock && d.play !== "groove" && d.play !== "drop") ) clean = false;
    // the cuts to black do not count: what is compared is the picture around them
    if (d.blackout) return;
    const q = Math.min(15, Math.floor((b / 4 - no) * 16));
    r.rig.fixtures.forEach((f, k) => { for (let c = 0; c < 3; c++) { const o = (k * 16 + q) * 3 + c; now![o] += r.level[f.e0] * r.rgb[f.e0 * 3 + c]; cnt![o]++; } });
  });
  return { diff, flashes };
}

test("by rule something of the scene is different in every bar, and a locked scene changes less", () => {
  for (const [genre, seed] of [["festival", 207], ["techno", 11], ["house", 21]] as const) {
    const a = bars(genre, seed), msg = `${genre} ${a.diff.map((x) => x.toFixed(2)).join(" ")}`;
    assert.ok(a.diff.length >= 5, msg);
    assert.ok(Math.min(...a.diff) > 0.2, msg);
    assert.ok(a.flashes <= 4, msg);
    const l = bars(genre, seed, true), mean = (v: number[]): number => v.reduce((x, y) => x + y, 0) / v.length;
    assert.ok(l.diff.length >= 5 && mean(l.diff) < mean(a.diff) * 0.9, `${genre} locked ${mean(l.diff)} free ${mean(a.diff)}`);
  }
});
