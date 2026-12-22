import assert from "node:assert/strict";
import { test } from "node:test";
import { Analyzer } from "../../src/auto/analyzer.ts";
import { makeTrack, type Track } from "../../src/auto/synth.ts";

/** share of the time out of the grid of half beats, or with another tempo; and the last moment it was */
function follow(A: Analyzer, tr: Track, from: number, seconds: number, skip = 0): { bad: number; last: number } {
  const bl = Math.floor(tr.rate / 50), o = Math.floor(tr.rate * from);
  let bad = 0, n = 0, last = 0;
  for (let i = 0; i * bl < seconds * tr.rate && o + (i + 1) * bl < tr.pcm.length; i++) {
    A.push(tr.pcm.subarray(o + i * bl, o + (i + 1) * bl), () => {});
    const s = (i * bl) / tr.rate, d = (A.beatPos - (from + s - tr.firstBeat) * tr.bpm / 60) * 2;
    if (s < skip) continue;
    n++;
    if (Math.abs(d - Math.round(d)) > 0.24 || Math.abs(A.bpm / tr.bpm - 1) > 0.03) { bad++; last = s; }
  }
  return { bad: bad / n, last };
}

test("the pulse does not follow the melody when the drums leave", () => {
  // these ones used to lose the tempo in the break, and the bar with it
  for (const [seed, genre, prior] of [[9019, "urban", 95], [9029, "urban", 95], [9041, "house", 123]] as const) {
    const tr = makeTrack(seed, { genre }), A = new Analyzer(tr.rate);
    A.tempoPrior = prior;
    const r = follow(A, tr, 0, 100, 20);
    assert.ok(r.bad < 0.15, `${genre} ${seed}: ${JSON.stringify(r)}`);
  }
});

test("another song with another tempo is caught soon", () => {
  const a = makeTrack(709, { genre: "urban" }), b = makeTrack(804, { genre: "house" }), c = makeTrack(705, { genre: "techno" }), d = makeTrack(805, { genre: "house" });
  for (const [x, y] of [[a, b], [c, d]]) {
    const A = new Analyzer(x.rate);
    follow(A, x, 0, 45);
    const r = follow(A, y, 4, 40);
    assert.ok(r.last < 22, `${x.bpm.toFixed(0)} > ${y.bpm.toFixed(0)}: ${r.last}`);
  }
});
