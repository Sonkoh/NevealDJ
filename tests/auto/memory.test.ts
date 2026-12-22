import assert from "node:assert/strict";
import { test } from "node:test";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { Analyzer } from "../../src/auto/analyzer.ts";
import { SHOW_TYPES, type ShowType } from "../../src/auto/types.ts";
import { makeTrack, play, start, type Sim } from "./sim.ts";
import type { Track } from "../../src/auto/synth.ts";

test("first beat of the bar: right most of the time, also when the music starts mid-bar", () => {
  let ok = 0, n = 0;
  for (const [seed, genre] of [[101, "house"], [103, "dnb"], [105, "techno"], [107, "festival"], [110, "techno"], [117, "festival"]] as [number, ShowType][]) {
    const tr = makeTrack(seed, { genre: genre as "house" }), a = new Analyzer(tr.rate);
    a.tempoPrior = SHOW_TYPES[genre].bpm;
    for (let i = Math.round((((seed % 4) + 0.3) * 60 / tr.bpm) * tr.rate); i < Math.min(tr.pcm.length, 60 * tr.rate); i += 320) {
      a.push(tr.pcm.subarray(i, i + 320));
      const t = (i + 320) / tr.rate;
      if (t < 15) continue;
      const d = a.beatPos - a.barOffset - ((t - tr.firstBeat) * tr.bpm) / 60, e = d - Math.round(d / 4) * 4;
      n++;
      if (Math.abs(e) < 0.25) ok++;
    }
  }
  assert.ok(ok / n > 0.8, `right ${((ok / n) * 100).toFixed(0)} %`);
});

test("the 1 set by hand stays and comes back with the song", () => {
  const tr = makeTrack(105, { genre: "techno" }), sim = start({ type: "techno" }, 1, tr), a = () => sim.auto.analyzer;
  const place = (t: number) => { const d = a().beatPos - a().barOffset - ((t - tr.firstBeat) * tr.bpm) / 60 - 2; return Math.abs(d - Math.round(d / 4) * 4); };
  let done = false, bad = 0;
  // the operator prefers the third beat
  play(sim, 45, (t) => {
    const b = ((t - tr.firstBeat) * tr.bpm) / 60;
    if (!done && t > 30 && Math.abs(b % 4 - 2) < 0.05) { sim.auto.handle({ t: "auto.cmd", cmd: "one" }); done = true; }
    if (done && t > 31 && place(t) > 0.3) bad++;
  });
  assert.ok(done);
  assert.equal(bad, 0);
  sim.auto.handle({ t: "auto.audio", rate: tr.rate });
  let known = 0, good = 0;
  play(sim, 43, (t) => { if (t > 5 && sim.auto.memory.sure && t < 43) { known++; if (place(t) < 0.3) good++; } });
  assert.ok(known > 300, `known ${known}`);
  assert.ok(good / known > 0.9, `kept ${(good / known).toFixed(2)}`);
});

/** plays with a clock that goes on between songs */
let clock = 0;
function hear(sim: Sim, tr: Track, seconds: number, each: (t: number) => void): void {
  sim.tr = tr;
  sim.auto.handle({ t: "auto.audio", rate: tr.rate });
  const n = Math.round(tr.rate / 60);
  for (let i = 0; i < seconds * 60 && (i + 1) * n <= tr.pcm.length; i++) {
    clock += 1 / 60;
    sim.auto.feed(tr.pcm.subarray(i * n, (i + 1) * n), clock);
    sim.out = sim.engine.tick(clock).logical;
    each(i / 60);
  }
}

test("song memory: a known song is recognised, others are not, and its drop is announced", () => {
  const tr = makeTrack(208, { genre: "dnb" }), other = makeTrack(708, { genre: "dnb" }), sim = start({ type: "dnb" }, 3, tr);
  const { memory: m, director: d } = sim.auto, saved = new Map<string, number>();
  m.onSave = (t) => void saved.set(t.id, t.bits.length);
  let wrong = 0;
  hear(sim, tr, 90, () => { if (m.sure && !m.own) wrong++; });
  hear(sim, other, 60, () => { if (m.sure && !m.own) wrong++; });
  assert.equal(wrong, 0, "new music taken for known music");
  const size = m.size;
  let sure = 0, before = 0, dark = 0;
  let at = -1, n0 = d.drops;
  const quiet = { ...tr, pcm: tr.pcm.map((v) => v * 0.4) }, drop = tr.drops[0];
  hear(sim, quiet, drop + 4, (t) => {
    if (m.sure && !m.own) sure++;
    if (d.dropSure && t > drop - 3 && t < drop) before++;
    if (d.blackout && t > drop - 0.3 && t < drop - 0.05) dark++;
    if (d.drops > n0 && at < 0) at = t;
    n0 = d.drops;
  });
  assert.ok(sure > 300, `recognised for ${sure} frames`);
  assert.ok(before > 120, `announced for ${before} frames`);
  assert.ok(dark > 5, "dark just before the drop");
  assert.ok(Math.abs(at - drop) < 0.12, `drop at ${at}, real ${drop}`);
  sim.auto.handle({ t: "auto.noaudio" });
  assert.ok(m.size - size < 130, "the same song is not stored twice");
  assert.equal(saved.size, 2);
  sim.auto.handle({ t: "auto.forget" });
  assert.equal(m.size, 0);
});

test("switched off, it learns nothing", () => {
  const tr = makeTrack(203, { genre: "dnb" }), sim = start({ type: "dnb", learn: false }, 3, tr);
  hear(sim, tr, 40, () => {});
  assert.equal(sim.auto.memory.size, 0);
});

test("calm music gets calm light even with every control at its wildest", () => {
  const rows: string[] = [];
  for (const seed of [202, 207, 210]) {
    const tr = makeTrack(seed, { genre: "festival" });
    const sim = start({ type: "festival", intensity: 1, speed: 1, inhuman: 1, sync: 1, colorVar: 1, colorRate: 1, strobe: 1, contrast: 1, repeat: 0 }, seed, tr);
    const idx: number[] = [], heads: number[] = [];
    let prev: Float32Array | null = null, rest = 0;
    const calm = { jump: 0, move: 0, n: 0 }, live = { jump: 0, move: 0, n: 0 };
    play(sim, 100, () => {
      const r = sim.auto.renderer!, d = sim.auto.director;
      if (!idx.length) for (const f of r.rig.fixtures) if (f.role === "heads" || f.role === "wash") { idx.push(r.rig.elem[f.e0] * L_STRIDE); if (f.movable) heads.push(f.base * L_STRIDE); }
      rest = d.section === "calm" || d.section === "break" ? rest + 1 / 60 : 0;
      const o = rest > 2.5 ? calm : d.section === "drop" ? live : null;
      if (o && prev) {
        let j = 0, m = 0;
        for (const i of idx) j = Math.max(j, Math.abs(sim.out[i + A.Dimmer] - prev[i + A.Dimmer]));
        for (const i of heads) if (sim.out[i + A.Dimmer] > 0.05) m = Math.max(m, Math.abs(sim.out[i + A.Pan] - prev[i + A.Pan]) * 60, Math.abs(sim.out[i + A.Tilt] - prev[i + A.Tilt]) * 60);
        o.jump = Math.max(o.jump, o === calm ? j : 0); o.move = Math.max(o.move, m); o.n++;
        if (o === live) o.jump += j;
      }
      prev = sim.out.slice();
    });
    if (calm.n < 60) continue;
    rows.push(`${seed}: ${JSON.stringify(calm)} live ${JSON.stringify(live)}`);
    assert.ok(calm.jump < 0.06, `no flicker: ${rows.at(-1)}`);
    assert.ok(calm.move < 70, `slow heads: ${rows.at(-1)}`);
  }
  assert.ok(rows.length >= 2, rows.join("\n"));
  console.log(rows.join("\n"));
});
