import assert from "node:assert/strict";
import { test } from "node:test";
import { pictures } from "../../src/auto/ensemble.ts";
import { A, L_STRIDE } from "../../src/core/attributes.ts";
import { BUILTIN_PROFILES } from "../../src/core/profile/builtin.ts";
import { parseOfl } from "../../src/core/profile/ofl.ts";
import { makeTrack, play, start } from "./sim.ts";

/** `n` lights of one kind hanging in a row, and what they do in a song */
function rig(id: string, n: number, genre: "festival" | "techno", seed: number) {
  const p = parseOfl(id, BUILTIN_PROFILES[id]), m = p.modes.reduce((a, b) => (b.elementCount > a.elementCount ? b : a));
  const fixtures = Array.from({ length: n }, (_, i) => ({
    id: "s" + i, fid: i + 1, name: id, profileId: id, mode: m.name, universe: 1, address: 1 + i * m.channelCount,
    transform: { position: [n > 1 ? -4 + (8 * i) / (n - 1) : 0, 4, -3], rotation: [180, 0, 0] },
  }));
  const sim = start({ type: genre, ambient: 0 }, 5, makeTrack(seed, { genre }));
  sim.engine.handle({ t: "patch", fixtures, profiles: { [id]: BUILTIN_PROFILES[id] } } as unknown as Parameters<typeof sim.engine.handle>[0]);
  const sets = new Set<string>(), places = new Set<string>();
  let dark = 0, all = 0, t = 0;
  play(sim, 70, (time) => {
    if (time < 5) return;
    const r = sim.auto.renderer!, v = Array.from(r.shown).slice(0, r.rig.count), top = Math.max(...v);
    t++;
    if (top < 0.12) { dark++; return; }
    const set = v.map((x) => (x > top * 0.5 ? 1 : 0)).join("");
    sets.add(set);
    if (!set.includes("0")) all++;
    if (top > 0.3) places.add(r.rig.fixtures.map((f) => [A.Pan, A.Tilt].map((a) => Math.round(sim.out[f.base * L_STRIDE + a] / 15)).join()).join("|"));
  });
  return { dark: dark / t, all: all / Math.max(1, t - dark), sets: sets.size, places: places.size };
}

test("small rigs: pictures of a sentence are different and come back", () => {
  for (let s = 0; s < 50; s++) { assert.equal(new Set(pictures(s)).size, 4); assert.deepEqual(pictures(s), pictures(s)); }
});

test("small rigs: two or four lights take turns, change place and do not leave the room dark", () => {
  for (const [n, genre, seed] of [[2, "festival", 207], [2, "techno", 210], [4, "festival", 207], [4, "techno", 210]] as const) {
    const m = rig("neveal:beam-7r", n, genre, seed), msg = `${n} ${genre} ${JSON.stringify(m)}`;
    assert.ok(m.dark < 0.35, msg);
    assert.ok(m.all < 0.65, msg);
    assert.ok(m.sets >= (n > 2 ? 9 : 3), msg);
    assert.ok(m.places > 12, msg);
  }
});

test("small rigs: two LED bars play with pieces of each bar", () => {
  const m = rig("neveal:pixel-bar-12", 2, "techno", 210), msg = JSON.stringify(m);
  assert.ok(m.sets > 15 && m.dark < 0.4, msg);
});
