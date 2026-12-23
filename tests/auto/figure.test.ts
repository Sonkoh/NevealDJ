import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseFigure, FIGURES, lit } from "../../src/auto/figure.ts";
import { makeTrack, play, start } from "./sim.ts";

test("figures: each one lights some and leaves out others, uses every light and is different from the rest", () => {
  for (const n of [4, 6, 8, 12]) {
    const seen = new Set<string>();
    for (const f of FIGURES) {
      const used = new Set<number>();
      let text = "", partial = 0;
      for (let s = 0; s < 24; s++) {
        let on = 0;
        for (let i = 0; i < n; i++) if (lit(f, i, n, s, 3)) { on++; used.add(i); text += i + ","; }
        assert.ok(on > 0, `${f} ${n} step ${s} is empty`);
        if (on < n) partial++;
        text += "|";
      }
      assert.equal(used.size, n, `${f} ${n}`);
      assert.ok(partial >= 12, `${f} ${n} is always full`);
      seen.add(text);
    }
    assert.ok(seen.size >= FIGURES.length - 2, `${n}: ${seen.size}`);
  }
  assert.ok(new Set(Array.from({ length: 200 }, (_, i) => chooseFigure(i, 8, 0.4))).size >= 12);
});

test("the same lights take part in many different ways along a song", () => {
  for (const symmetry of [0, 1]) {
    const sim = start({ type: "festival", few: 0, melt: 0, ambient: 0, symmetry }, 4, makeTrack(207, { genre: "festival" })), groups = new Set<string>();
    let was = "", held = 0;
    play(sim, 74, (t) => {
      const r = sim.auto.renderer!, d = sim.auto.director;
      if (t < 5 || d.blackout || d.clapping || d.hit > 0.3) return;
      const v = r.rig.fixtures.filter((f) => f.role === "heads").map((f) => r.shown[f.e0]), top = Math.max(...v), set = v.map((x) => (x > top * 0.5 ? 1 : 0)).join("");
      held = top > 0.25 && set === was ? held + 1 : 0;
      was = set;
      // only the ones that last, not the tails of the hits
      if (held > 4 && set.includes("0")) groups.add(set);
    });
    assert.ok(groups.size >= (symmetry ? 8 : 12), `symmetry ${symmetry}: ${groups.size}`);
  }
});
