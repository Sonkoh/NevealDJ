import assert from "node:assert/strict";
import { test } from "node:test";
import { makeTrack, play, start } from "./sim.ts";

const tr = makeTrack(207, { genre: "festival" });

test("slow crossfade: some lights go out while others come on, softly, and the total holds", () => {
  let crossed = 0, seen = 0;
  for (const [seed, symmetry] of [[4, 0.75], [7, 0], [11, 1]] as const) {
    const sim = start({ type: "festival", ambient: 0, melt: 1, few: 0, riff: 0, symmetry }, seed, tr);
    let was: Float32Array | null = null, inside = 0, id = 0, lo = 9, hi = 0, jump = 0;
    const lit = new Map<number, Set<number>>();
    play(sim, 60, () => {
      const d = sim.auto.director, r = sim.auto.renderer!;
      const s = r.rig.fixtures.filter((f) => f.role === "heads" || f.role === "wash" || f.role === "pixels").map((f) => r.shown[f.e0]);
      const on = d.melt !== null && !d.blackout && d.hit < 0.1 && d.clap === 0;
      inside = on && d.melt!.seed === id ? inside + 1 : 0;
      id = d.melt?.seed ?? 0;
      if (inside > 180) {
        seen++;
        const sum = s.reduce((a, b) => a + b, 0) / s.length;
        lo = Math.min(lo, sum); hi = Math.max(hi, sum);
        if (was) for (let i = 0; i < s.length; i++) jump = Math.max(jump, Math.abs(s[i] - was[i]));
        s.forEach((v, i) => { const k = v > 0.6 ? 1 : v < 0.1 ? 0 : -1; if (k >= 0) { if (!lit.has(i)) lit.set(i, new Set()); lit.get(i)!.add(k); } });
      }
      was = Float32Array.from(s);
    });
    crossed += [...lit.values()].filter((x) => x.size === 2).length;
    if (hi > 0) {
      assert.ok(jump < 0.03, `no jumps: ${jump}`);
      assert.ok(lo > 0.12, `never dark: ${lo} ${hi}`);
    }
  }
  assert.ok(seen > 600, `it happens: ${seen}`);
  assert.ok(crossed > 25, `lights take turns: ${crossed}`);
});

test("slow crossfade: never with the control at zero", () => {
  const sim = start({ type: "festival", melt: 0 }, 4, tr);
  play(sim, 40, () => assert.equal(sim.auto.director.melt, null));
});
