import assert from "node:assert/strict";
import { test } from "node:test";
import { choosePlay, playLevel, PLAYS } from "../../src/auto/support.ts";

test("PARs: every way of playing uses all of them, has silence for each one, and is not the previous one again", () => {
  for (const n of [2, 4, 6, 8]) for (const w of PLAYS) {
    if (w === "rest") continue;
    for (let i = 0; i < n; i++) {
      let top = 0, dark = 0, k = 0;
      for (let b = 0; b < 32; b += 0.02, k++) { const v = playLevel(w, i, n, b, 7); assert.ok(v >= 0 && v <= 1, `${w} ${v}`); top = Math.max(top, v); if (v < 0.1) dark++; }
      assert.ok(top > 0.7, `${w} ${i}/${n} ${top}`);
      assert.ok(dark / k > 0.2, `${w} ${i}/${n} always on ${dark / k}`);
    }
  }
  for (const m of ["soft", "groove", "build"]) for (let s = 0; s < 20; s++) for (let p = 0; p < 12; p++) {
    assert.notEqual(choosePlay(s, p, m, true), "rest");
    if (m === "groove") assert.notEqual(choosePlay(s, p, m, false), choosePlay(s, p + 1, m, false));
  }
});
