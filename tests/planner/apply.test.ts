import { test } from "node:test";
import assert from "node:assert/strict";
import { applyToShow, importShowFixtures, roomObjects, specFromProfile, updatePlanner, DEFAULT_ROOM } from "../../src/app/planner.ts";
import { useApp } from "../../src/app/store.ts";
import { createEmptyShow } from "../../src/show/defaults.ts";
import { propose } from "../../src/planner/layout.ts";
import type { PlanItem } from "../../src/planner/types.ts";
import type { Show } from "../../src/show/types.ts";
import { BUILTIN_PROFILES } from "../../src/core/profile/builtin.ts";
import { parseOfl } from "../../src/core/profile/ofl.ts";
import { findPatchIssues } from "../../src/app/patchUtils.ts";
import { getProfiles } from "../../src/app/profiles.ts";

const PAR = "neveal:par-rgbw", BEAM = "neveal:beam-7r";
const items: PlanItem[] = [
  { id: "p", kind: "fixture", profileId: PAR, name: "PAR", qty: 6 },
  { id: "b", kind: "fixture", profileId: BEAM, name: "Beam", qty: 4 },
  { id: "dj", kind: "stage", type: "dj-booth", params: { w: 1.8, d: 0.8, h: 1.05 }, qty: 1 },
];
const specs = new Map([["p", specFromProfile(parseOfl(PAR, BUILTIN_PROFILES[PAR]))], ["b", specFromProfile(parseOfl(BEAM, BUILTIN_PROFILES[BEAM]))]]);
const raws = { [PAR]: BUILTIN_PROFILES[PAR], [BEAM]: BUILTIN_PROFILES[BEAM] };
const ps = (s: Show) => propose(s.planner!, specs);
const st = () => useApp.getState();
const reset = () => {
  st().loadShow(createEmptyShow());
  updatePlanner({ items, room: { ...DEFAULT_ROOM, w: 10, d: 8, h: 3.5 } });
};

test("switching proposals moves the same fixtures and replaces the generated stage", () => {
  reset();
  const s0 = st().show;
  const [a, b] = ps(s0);
  const s1 = applyToShow(s0, a, raws);
  assert.equal(s1.fixtures.length, 10);
  assert.equal(s1.groups.length, 2);
  const issues = findPatchIssues(s1.fixtures, getProfiles(s1.profiles));
  assert.equal(issues.overlap.size + issues.overflow.size, 0);
  const s2 = applyToShow(s1, b, raws);
  const patch = (s: Show) => s.fixtures.map((f) => [f.id, f.fid, f.universe, f.address].join()).sort();
  assert.deepEqual(patch(s2), patch(s1));
  assert.deepEqual(s2.groups.map((g) => g.id), s1.groups.map((g) => g.id));
  assert.equal(new Set(s2.stage.map((o) => o.id)).size, s2.stage.length);
  assert.equal(s2.stage.filter((o) => o.type === "dj-booth").length, 1);
  assert.equal(s2.stage.filter((o) => o.type === "wall").length, 3);
  assert.equal(s2.stage.filter((o) => o.type === "floor").length, 1);
  for (const f of s2.fixtures) if (f.parentId) assert.ok(s2.stage.some((o) => o.id === f.parentId));
});

test("reducing the quantity removes only the surplus; foreign objects are untouched", () => {
  reset();
  const s1 = applyToShow(st().show, ps(st().show)[0], raws);
  const mine = { ...s1.stage[0], id: "mine", type: "box" as const };
  const s2: Show = { ...s1, stage: s1.stage.concat(mine), planner: { ...s1.planner!, items: items.map((i) => (i.id === "p" ? { ...i, qty: 2 } : i)) } };
  const s3 = applyToShow(s2, propose(s2.planner!, specs)[0], raws);
  assert.equal(s3.fixtures.filter((f) => f.profileId === PAR).length, 2);
  assert.ok(s3.stage.some((o) => o.id === "mine"));
});

test("undo removes the layout but keeps the equipment list; applying again does not duplicate", () => {
  reset();
  st().updateShow((s) => applyToShow(s, ps(s)[0], raws), "plan");
  updatePlanner({ goal: "concert" });
  st().undo();
  assert.equal(st().show.fixtures.length, 0);
  assert.equal(st().show.planner?.items.length, 3);
  assert.equal(st().show.planner?.goal, "concert");
  st().redo();
  assert.equal(st().show.fixtures.length, 10);
  st().undo();
  st().updateShow((s) => applyToShow(s, ps(s)[0], raws), "plan");
  assert.equal(st().show.fixtures.length, 10);
  assert.equal(st().show.stage.filter((o) => o.type === "wall").length, 3);
});

test("importing adopts existing fixtures instead of creating new ones", () => {
  reset();
  const s1 = applyToShow(st().show, ps(st().show)[0], raws);
  st().loadShow({ ...s1, planner: undefined });
  assert.equal(importShowFixtures(), 10);
  assert.equal(importShowFixtures(), 0);
  const d = st().show.planner!;
  const sp = new Map(d.items.map((i) => [i.id, specs.get(i.kind === "fixture" && i.profileId === PAR ? "p" : "b")!]));
  const s2 = applyToShow(st().show, propose(d, sp)[0], {});
  assert.deepEqual(s2.fixtures.map((f) => f.id).sort(), s1.fixtures.map((f) => f.id).sort());
});

test("doors split the wall and leave a lintel", () => {
  const w = roomObjects({ ...DEFAULT_ROOM, w: 8, d: 6, h: 3, walls: { back: true, left: false, right: false, front: false }, features: [{ id: "d", kind: "door", wall: "back", pos: 1, w: 1 }] });
  assert.deepEqual(w.map((o) => [o.transform.position[0], o.params.w]), [[-1.75, 4.5], [1, 1], [2.75, 2.5]]);
  assert.ok(Math.abs(Number(w[1].params.h) - 0.9) < 1e-9 && w[1].transform.position[1] === 2.1);
});
