import assert from "node:assert/strict";
import { test } from "node:test";
import { BOOK, light, LOOKS, makeTeams, move, storyOf, type LookId } from "../../src/auto/cues.ts";
import "../../src/i18n/autoshow.ts";
import { getLang, setLang, t as text } from "../../src/i18n/index.ts";
import { makeTrack, play, start } from "./sim.ts";

test("book: every look is used and named, and its teams never do all the same", () => {
  const used = new Set(Object.values(BOOK).flat(2)), lang = getLang();
  for (const id of Object.keys(LOOKS) as LookId[]) {
    assert.ok(used.has(id), id + " is in no sequence");
    for (const l of ["es", "en"] as const) { setLang(l); assert.notEqual(text("auto.k." + id), "auto.k." + id, id + " has no name in " + l); }
    const jobs = LOOKS[id].jobs, speak = jobs.filter((j) => j[0] !== "none");
    assert.ok(speak.length >= 2, id);
    assert.ok(new Set(jobs.map((j) => j.join())).size >= 3, id);
    // only an impact or the top of a build-up uses everybody
    if (speak.length === 4) assert.ok(["bang", "nova", "quake", "apex", "forge", "boil", "siren"].includes(id), id + " uses everybody");
  }
  setLang(lang);
});

test("book: levels and places stay in their range, and a build-up speeds up", () => {
  const out = [0, 0];
  for (const l of Object.values(LOOKS)) for (const [kind, way] of l.jobs) for (let b = -8; b < 40; b += 0.13) for (const g of [0, 0.5, 1]) {
    const v = light(kind, b, 0.3, 2, 8, g, 77);
    assert.ok(v >= 0 && v <= 1, `${kind} ${b} ${v}`);
    move(way, b / 8, 0.4, 1, g, out);
    assert.ok(Math.abs(out[0]) < 2 && out[1] >= -0.01 && out[1] <= 1.01, `${way} ${out}`);
  }
  const travel = (g: number): number => { let d = 0, was = NaN; for (let p = 0; p < 1; p += 0.01) { move("rise", p, 0.5, 1, g, out); if (!Number.isNaN(was)) d += Math.abs(out[1] - was); was = out[1]; } return d; };
  assert.ok(travel(1) > travel(0) * 2);
});

test("show: teams are split, a drop has chapters, the next drop is another one, and build-ups only go forward", () => {
  const tr = makeTrack(207, { genre: "festival" }), sim = start({ type: "festival", few: 0, riff: 0 }, 5, tr), d = sim.auto.director;
  const inDrop: string[] = [], build: string[] = [];
  play(sim, Math.min(74, tr.drops[0] + 27), () => {
    const l = sim.auto.renderer!.look;
    if (!l) return;
    if (d.play === "drop" && inDrop.at(-1) !== l) inDrop.push(l);
    if (d.play === "build" && build.at(-1) !== l) build.push(l);
  });
  const teams = makeTeams(sim.auto.renderer!.rig);
  assert.ok(new Set(teams.of).size >= 4, [...teams.of].join());
  assert.ok(new Set(inDrop).size >= 4, inDrop.join());
  assert.ok(["bang", "nova", "quake"].includes(inDrop[0]), inDrop.join());
  assert.equal(new Set(build).size, build.length, build.join());
  // drops asked by hand: four in a row, four stories
  const told: number[] = [];
  for (let k = 0; k < 4; k++) { d.change(1000 + k * 64); told.push(storyOf(d.scene!)); }
  assert.equal(new Set(told).size, 4, d.play + " " + told.join());
  assert.ok(sim.auto.renderer!.flashes <= 4);
});
