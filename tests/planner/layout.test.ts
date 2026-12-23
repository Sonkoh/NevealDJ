import { test } from "node:test";
import assert from "node:assert/strict";
import { propose, roleOf } from "../../src/planner/layout.ts";
import { aimEuler, insideRoom, obstacleRects, overlaps, type Rect } from "../../src/planner/geom.ts";
import { PLAN_GOALS, type FixtureSpec, type PlanItem, type PlannerDoc, type Proposal, type Room } from "../../src/planner/types.ts";
import { stageObjectSize } from "../../src/app/stageCatalog.ts";
import { BUILTIN_PROFILES } from "../../src/core/profile/builtin.ts";
import { parseOfl } from "../../src/core/profile/ofl.ts";
import { m34Compose } from "../../src/viz/math.ts";
import type { Vec3 } from "../../src/show/types.ts";

const room = (w: number, d: number, h: number, extra: Partial<Room> = {}): Room => ({ w, d, h, walls: { back: true, left: true, right: true, front: false }, features: [], canHang: false, ...extra });
const fx = (profileId: string, qty: number): PlanItem => ({ id: profileId, kind: "fixture", profileId, name: profileId, qty });
const st = (type: "deck" | "dj-booth" | "speaker" | "screen" | "truss" | "truss-tower" | "box" | "person", qty: number, params: Record<string, number | string>): PlanItem => ({ id: type, kind: "stage", type, params, qty });

function specs(items: PlanItem[]): Map<string, FixtureSpec> {
  const m = new Map<string, FixtureSpec>();
  for (const i of items) {
    if (i.kind !== "fixture") continue;
    const p = parseOfl(i.profileId, BUILTIN_PROFILES[i.profileId]);
    m.set(i.id, { kind: p.kind, dims: p.physical.dims, beam: p.physical.beamAngle[1], weight: p.physical.weight ?? 0, movable: p.movable });
  }
  return m;
}
const doc = (r: Room, items: PlanItem[], extra: Partial<PlannerDoc> = {}): PlannerDoc => ({ room: r, items, goal: "party", priority: "balanced", suggestRig: true, showCrowd: false, ...extra });

const BAR = [fx("neveal:par-rgbw", 4), fx("neveal:beam-7r", 2), st("dj-booth", 1, { w: 1.8, d: 0.7, h: 1 }), st("speaker", 2, { w: 0.5, d: 0.5, h: 1.6 })];
const CLUB = [
  fx("neveal:beam-7r", 8), fx("neveal:wash-zoom", 6), fx("neveal:par-rgbw", 9), fx("neveal:pixel-bar-12", 4), fx("neveal:strobe", 2), fx("neveal:laser-rgb", 1), fx("neveal:flower", 1), fx("neveal:smoke", 2), fx("neveal:hazer", 1),
  st("deck", 4, { w: 2, d: 1, h: 0.6 }), st("dj-booth", 1, { w: 2, d: 0.8, h: 1.05 }), st("speaker", 4, { w: 0.7, d: 0.7, h: 2 }), st("screen", 1, { w: 3, h: 1.7 }), st("truss", 4, { length: 3, section: "box30" }), st("person", 1, { h: 1.75 }), st("box", 6, { w: 0.8, d: 0.8, h: 0.75 }),
];
const ROOMS: Room[] = [
  room(4, 3.5, 2.4),
  room(8, 6, 3, { features: [{ id: "a", kind: "door", wall: "back", pos: -2.5, w: 1 }] }),
  room(6, 14, 3.5, { canHang: true, features: [{ id: "c", kind: "column", x: 0.4, z: -4, size: 0.4 }] }),
  room(15, 12, 4.5, { features: [{ id: "a", kind: "door", wall: "left", pos: 0, w: 2 }, { id: "b", kind: "column", x: 3, z: 1, size: 0.5 }] }),
  room(24, 16, 7, { canHang: true }),
];

const footprint = (s: Proposal["stage"][number]): Rect => {
  const [w, , d] = stageObjectSize(s.type, s.params);
  return { x: s.position[0], z: s.position[2], w, d, yaw: s.rotation[1] };
};

test("aimEuler points local +Y along the requested direction", () => {
  const m = new Float32Array(12);
  for (const d of [[0, -1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0], [0.3, -0.8, 0.5], [-0.7, 0.2, -0.4]] as Vec3[]) {
    for (const t of [[1, 0, 0], [0, 0, 1], [0, 1, 0], [0.7, 0, -0.7]] as Vec3[]) {
      const e = aimEuler(d, t);
      m34Compose(m, 0, 0, 0, 0, e[0], e[1], e[2], 1, 1, 1);
      const l = Math.hypot(...d);
      for (const [k, v] of [[1, d[0]], [5, d[1]], [9, d[2]]]) assert.ok(Math.abs(m[k] - v / l) < 1e-3, `${d} ${t} -> ${e}`);
    }
  }
  assert.deepEqual(aimEuler([0, -1, 0], [1, 0, 0]).map(Math.abs), [180, 0, 0]);
});

test("every proposal stays in the room, keeps doors / columns clear and accounts for every unit", () => {
  for (const r of ROOMS) for (const items of [BAR, CLUB]) for (const goal of PLAN_GOALS) for (const suggestRig of [true, false]) {
    const ps = propose(doc(r, items, { goal, suggestRig, suggestStage: suggestRig }), specs(items));
    const tag = `${r.w}x${r.d} ${goal} ${suggestRig}`;
    assert.ok(ps.length >= 1, tag);
    for (const p of ps) {
      const at = `${tag} ${p.template}`;
      for (const i of items) {
        const placed = i.kind === "fixture" ? p.fixtures.filter((f) => f.itemId === i.id).length : p.stage.filter((s) => s.itemId === i.id).length;
        // spare rig is reported as a warning, everything else as unplaced
        if (i.kind === "stage" && i.type === "truss") assert.ok(placed <= i.qty, at);
        else assert.equal(placed + (p.unplaced[i.id] ?? 0), i.qty, `${at} ${i.id}`);
      }
      const obst = obstacleRects(r);
      const solid = p.stage.filter((s) => s.type !== "truss" && s.type !== "deck").map((s) => ({ t: s.type, r: footprint(s) }));
      const collided = p.warnings.some((w) => w.key === "obstacle");
      for (const s of solid) {
        assert.ok(insideRoom(r, s.r, 0.12) || collided, `${at} ${s.t} outside`);
        assert.ok(collided || !obst.some((o) => overlaps(o, s.r)), `${at} ${s.t} on obstacle`);
      }
      for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) assert.ok(!overlaps(solid[i].r, solid[j].r), `${at} ${solid[i].t} / ${solid[j].t}`);
      for (const f of p.fixtures) {
        assert.ok(f.position.every(Number.isFinite) && f.rotation.every(Number.isFinite), at);
        assert.ok(Math.abs(f.position[0]) <= r.w / 2 + 0.01 && Math.abs(f.position[2]) <= r.d / 2 + 0.01 && f.position[1] >= 0 && f.position[1] <= r.h + 0.01, `${at} ${f.zone} ${f.position}`);
        const floor = !["back", "front", "sides", "center", "towers", "towerTop", "mid", "fingers", "vee", "pods", "square", "wall", "ladders", "delay", "portal", "portalSide"].includes(f.zone);
        if (floor) assert.ok(!obst.some((o) => overlaps(o, { x: f.position[0], z: f.position[2], w: 0.1, d: 0.1, yaw: 0 })), `${at} light on obstacle`);
        if (f.parent != null) assert.equal(p.stage[f.parent].type, "truss");
      }
      for (let i = 0; i < p.fixtures.length; i++) for (let j = i + 1; j < p.fixtures.length; j++) {
        const a = p.fixtures[i].position, b = p.fixtures[j].position;
        assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.15, `${at} stacked lights ${p.fixtures[i].zone} ${a} ${p.fixtures[j].zone} ${b}`);
      }
      if (!suggestRig) assert.equal(p.extras.length, 0, at);
      assert.ok(p.score >= 0 && p.score <= 1);
    }
  }
});

test("the goal changes what is proposed", () => {
  const r = ROOMS[3];
  const zone = (goal: PlannerDoc["goal"], z: string[]) => propose(doc(r, CLUB, { goal }), specs(CLUB))[0].fixtures.filter((f) => f.itemId === "neveal:par-rgbw" && z.includes(f.zone)).length;
  assert.ok(zone("elegant", ["uplight", "upBack"]) > zone("speech", ["uplight", "upBack"]));
  assert.ok(zone("speech", ["front"]) >= zone("elegant", ["front"]));
});

test("symmetric rooms with even counts give mirrored layouts", () => {
  const items = [fx("neveal:par-rgbw", 4), fx("neveal:beam-7r", 4), st("dj-booth", 1, { w: 2, d: 0.8, h: 1 })];
  for (const p of propose(doc(room(10, 10, 4), items), specs(items))) {
    if (p.template === "corner") continue;
    for (const f of p.fixtures) assert.ok(p.fixtures.some((o) => o.itemId === f.itemId && Math.abs(o.position[0] + f.position[0]) < 0.02 && (p.template === "central" || Math.abs(o.position[2] - f.position[2]) < 0.02)), `${p.template} ${f.zone} ${f.position}`);
  }
});

test("no rig allowed: nothing floats", () => {
  for (const p of propose(doc(room(8, 7, 3), BAR, { suggestRig: false, suggestStage: false }), specs(BAR))) {
    assert.ok(p.fixtures.every((f) => f.position[1] === 0), p.template);
    assert.equal(p.hungWeight, 0);
  }
});

test("floor lights off the stage: none when not wanted, always some when wanted", () => {
  const OFF = ["floorFront", "corners", "uplight", "upBack"];
  const deck = st("deck", 4, { w: 2, d: 1, h: 0.4 });
  for (const r of ROOMS) for (const items of [BAR, CLUB, [...BAR, deck]]) for (const goal of PLAN_GOALS) for (const suggestRig of [true, false]) {
    const sp = specs(items), tag = `${r.w}x${r.d} ${goal} ${suggestRig} ${items.length}`;
    const no = propose(doc(r, items, { goal, suggestRig, floorLights: "no" }), sp);
    assert.ok(no.length >= 1, tag);
    for (const p of no) for (const f of p.fixtures) {
      if (roleOf(sp.get(f.itemId)!.kind) === "fog") continue;
      assert.ok(!OFF.includes(f.zone), `${tag} ${p.template} ${f.zone}`);
      if (f.zone === "floorBack" && p.stage.some((s) => s.type === "deck")) assert.ok(f.position[1] > 0, `${tag} ${p.template} beside the deck`);
    }
    for (const p of propose(doc(r, items, { goal, suggestRig, floorLights: "yes" }), sp)) {
      assert.ok(p.fixtures.filter((f) => OFF.includes(f.zone)).length >= 2 || p.warnings.some((w) => w.key === "noFloor"), `${tag} ${p.template}`);
      for (const i of items) if (i.kind === "fixture") assert.equal(p.fixtures.filter((f) => f.itemId === i.id).length + (p.unplaced[i.id] ?? 0), i.qty, tag);
    }
  }
  // with a truss to hang from, a clear floor costs no lights
  const best = propose(doc(ROOMS[3], CLUB, { floorLights: "no" }), specs(CLUB))[0];
  console.log("unplaced", JSON.stringify(best.unplaced), best.template);
});

test("event layouts: several different ones, a stage show never surrounds the room, and light also reaches the people", () => {
  const items = [fx("neveal:beam-7r", 10), fx("neveal:wash-zoom", 20), fx("neveal:pixel-bar-12", 20), fx("neveal:strobe", 10), fx("neveal:laser-rgb", 4), fx("neveal:flower", 50), st("screen", 3, { w: 3, h: 1.7 }), st("deck", 1, { w: 2, d: 1, h: 0.6 }), st("dj-booth", 1, { w: 2, d: 0.8, h: 1.05 })];
  for (const r of [room(13, 20, 6), room(30, 40, 9), room(30, 40, 9, { canHang: true })]) for (const goal of ["concert", "party"] as const) {
    const ps = propose(doc(r, items, { goal }), specs(items)), tag = `${r.w}x${r.d} ${goal}`;
    console.log(tag, ps.map((p) => `${p.template} ${Math.round(p.score * 100)} -${Object.values(p.unplaced).reduce((a, b) => a + b, 0)}`).join(", "));
    assert.ok(ps.length >= 6, `${tag}: ${ps.length}`);
    for (const p of ps) {
      const deck = p.stage.filter((s) => s.type === "deck"), area = deck.reduce((a, s) => a + Number(s.params.w) * Number(s.params.d), 0);
      assert.ok(area >= r.w * r.d * 0.04, `${tag} ${p.template} stage ${area}`);
      if (goal === "concert") assert.ok(!p.fixtures.some((f) => ["corners", "uplight", "upBack", "sides"].includes(f.zone)), `${tag} ${p.template}`);
      const fixed = p.fixtures.filter((f) => f.itemId === "neveal:flower" || f.itemId === "neveal:pixel-bar-12");
      assert.ok(fixed.filter((f) => f.dir[2] > 0.3).length > fixed.length * 0.3 || ["central", "perimeter", "corner", "side", "u", "square"].includes(p.template), `${tag} ${p.template} towards the people`);
    }
  }
  const own = propose(doc(room(13, 20, 6), items, { goal: "concert", suggestStage: false }), specs(items));
  assert.ok(own.every((p) => p.stage.filter((s) => s.type === "deck").length === 1 && !p.extras.some((e) => e.type === "deck")));
});

test("empty inventory, screens role and performance", () => {
  assert.deepEqual(propose(doc(ROOMS[0], []), new Map()), []);
  assert.equal(roleOf("screen"), null);
  const sp = specs(CLUB);
  const t0 = performance.now();
  propose(doc(ROOMS[3], CLUB), sp);
  assert.ok(performance.now() - t0 < 500);
});
