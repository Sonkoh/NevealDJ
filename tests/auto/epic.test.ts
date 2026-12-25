import assert from "node:assert/strict";
import { test } from "node:test";
import { light } from "../../src/auto/cues.ts";
import { PALETTES } from "../../src/auto/types.ts";
import { makeTrack, play, start } from "./sim.ts";

test("forge: burst, black, one layer after another, embers and black again", () => {
  const at = (k: "lay1" | "lay2" | "lay3", b: number): number => light(k, b, 0.5, 0, 4, 0, 1);
  for (const k of ["lay1", "lay2", "lay3"] as const) { assert.ok(at(k, 0.1) > 0.9); assert.equal(at(k, 1.7), 0); assert.ok(at(k, 6.5) < 0.15); assert.equal(at(k, 7.5), 0); }
  assert.ok(at("lay1", 2.1) > 0.9 && at("lay2", 2.1) === 0 && at("lay3", 3.5) === 0 && at("lay2", 3.1) > 0.9 && at("lay3", 4.1) > 0.9);
});

test("colours: a song has two, its calm parts another one, and the drop brings the first ones back", () => {
  const tr = makeTrack(207, { genre: "festival" }), sim = start({ type: "festival", palette: "blood", colorVar: 0.5 }, 5, tr), d = sim.auto.director;
  const calm = new Set<string>(), loud = new Set<string>();
  let changes = 0, was = "";
  play(sim, Math.min(tr.pcm.length / tr.rate - 2, tr.drops[0] + 50), () => {
    const c = d.colors.join();
    if (c !== was) { was = c; changes++; }
    if (d.play === "drop") loud.add(c);
    if (d.play === "calm" || d.play === "break") calm.add(c);
  });
  assert.deepEqual([...loud], [PALETTES.blood.slice(0, 2).join()]);
  assert.ok([...calm].some((c) => !loud.has(c)), [...calm].join(" | "));
  assert.ok(changes < 9, "changes " + changes);
  // colours chosen one by one are the user's: all of them, always
  const own = start({ type: "festival", palette: "custom", colors: ["#ff0000", "#00ff00", "#0000ff"], colorVar: 0.5 }, 5, tr);
  play(own, 25, () => assert.equal(own.auto.director.colors.length, 3));
});
