import assert from "node:assert/strict";
import { test } from "node:test";
import { laserRoom } from "../../src/auto/rig.ts";
import { parseOfl } from "../../src/core/profile/ofl.ts";
import { BUILTIN_PROFILES } from "../../src/core/profile/builtin.ts";
import { propose } from "../../src/planner/layout.ts";
import type { FixtureSpec, PlanItem, PlannerDoc } from "../../src/planner/types.ts";
import { stageObjectSize } from "../../src/app/stageCatalog.ts";

const fx = (profileId: string, qty: number): PlanItem => ({ id: profileId, kind: "fixture", profileId, name: profileId, qty }) as PlanItem;
const st = (type: string, qty: number, params: Record<string, unknown>): PlanItem => ({ id: type, kind: "stage", type, name: type, qty, params }) as PlanItem;

test("lasers hang high, with a free view and room to open over the audience", () => {
  const bad: string[] = [];
  let all = 0, low = 0;
  for (const [w, d, h, canHang] of [[10, 9, 3.6, false], [15, 12, 4.5, false], [18, 20, 6, false], [24, 16, 7, true], [34, 40, 10, true]] as const) for (const goal of ["party", "concert", "stream"] as const) for (const n of [1, 2, 4]) {
    const items = [fx("neveal:beam-7r", 10), fx("neveal:wash-zoom", 8), fx("neveal:pixel-bar-12", 6), fx("neveal:laser-rgb", n), st("dj-booth", 1, { w: 2, d: 0.8, h: 1.05 }), st("speaker", 4, { w: 0.9, d: 0.8, h: 2.4 })];
    const specs = new Map<string, FixtureSpec>();
    for (const i of items) if (i.kind === "fixture") { const p = parseOfl(i.profileId, BUILTIN_PROFILES[i.profileId]); specs.set(i.id, { kind: p.kind, dims: p.physical.dims, beam: p.physical.beamAngle[1], weight: p.physical.weight ?? 0, movable: p.movable } as FixtureSpec); }
    const doc: PlannerDoc = { room: { w, d, h, canHang, features: [] } as unknown as PlannerDoc["room"], items, goal, priority: "balanced", suggestRig: true, showCrowd: true };
    for (const p of propose(doc, specs)) for (const f of p.fixtures) if (f.itemId === "neveal:laser-rgb") {
      all++;
      const tag = `${w}x${d}x${h} ${goal} n${n} ${p.template} ${f.zone} y${f.position[1]}`;
      if (f.position[1] < 1.9) { if (goal === "party") low++; else bad.push("low " + tag); }
      const l = Math.hypot(f.dir[0], f.dir[2]) || 1, dx = f.dir[0] / l, dz = f.dir[2] / l;
      for (const s of p.stage) if (s.type === "speaker") {
        const [sw, sh] = stageObjectSize(s.type, s.params), rx = s.position[0] - f.position[0], rz = s.position[2] - f.position[2], along = rx * dx + rz * dz;
        if (along > 0 && Math.abs(rx * dz - rz * dx) < sw / 2 && f.position[1] + (f.dir[1] / l) * along < s.position[1] + sh) bad.push("behind a speaker " + tag);
      }
      if (h >= 4 && f.position[1] > 1.9 && laserRoom(f.position[0], f.position[1], f.position[2], ...f.dir, { crowd: [0, 0, d * 0.15] }) < 5) bad.push("cannot open " + tag);
    }
  }
  assert.ok(all > 100, String(all));
  // some layouts for a small party have nothing in the air
  assert.ok(low < all * 0.06, `${low} of ${all}`);
  assert.equal(bad.length, 0, `${bad.length} of ${all}\n${bad.slice(0, 25).join("\n")}`);
});

test("one truss: every light on it, whatever the room, and what does not fit is told", () => {
  const seen = new Set<string>();
  for (const [w, d, h, canHang] of [[8, 7, 3, false], [15, 12, 4.5, false], [24, 16, 7, true]] as const) for (const goal of ["party", "concert", "elegant", "speech", "stream"] as const) for (const own of [0, 2]) for (const suggestRig of [true, false]) for (const n of [4, 14]) {
    const items = [fx("neveal:beam-7r", n), fx("neveal:wash-zoom", n), fx("neveal:pixel-bar-12", 4), fx("neveal:strobe", 2), fx("neveal:laser-rgb", 2), fx("neveal:hazer", 1), st("dj-booth", 1, { w: 2, d: 0.8, h: 1.05 }), st("speaker", 2, { w: 0.8, d: 0.8, h: 2 }), ...(own ? [st("truss", own, { length: 3, section: "box30" }), st("truss-tower", 2, { height: 3, section: "box30" })] : [])];
    const specs = new Map<string, FixtureSpec>();
    for (const i of items) if (i.kind === "fixture") { const p = parseOfl(i.profileId, BUILTIN_PROFILES[i.profileId]); specs.set(i.id, { kind: p.kind, dims: p.physical.dims, beam: p.physical.beamAngle[1], weight: p.physical.weight ?? 0, movable: p.movable } as FixtureSpec); }
    const ps = propose({ room: { w, d, h, canHang, features: [] } as unknown as PlannerDoc["room"], items, goal, priority: "balanced", suggestRig, showCrowd: true, oneTruss: true }, specs), at = `${w}x${d}x${h} ${goal} own${own} rig${suggestRig} n${n}`;
    assert.ok(ps.length >= 1, at);
    for (const p of ps) {
      seen.add(p.template);
      const truss = p.stage.filter((s) => s.type === "truss"), lights = p.fixtures.filter((f) => f.itemId !== "neveal:hazer"), tag = `${at} ${p.template}`;
      assert.ok(truss.length >= 1 && new Set(truss.map((s) => `${s.position[1]} ${s.position[2]}`)).size === 1, tag + " one line of truss");
      assert.ok(lights.length > 0 && lights.every((f) => f.parent != null && Math.abs(f.position[1] - truss[0].position[1]) < 0.25 && Math.abs(f.position[2] - truss[0].position[2]) < 0.02), tag + " on the truss");
      for (const i of items) if (i.kind === "fixture") assert.equal(p.fixtures.filter((f) => f.itemId === i.id).length + (p.unplaced[i.id] ?? 0), i.qty, `${tag} ${i.id}`);
      if (w === 24 && !own) assert.equal(lights.length, 2 * n + 8, tag + " everything fits");
      for (let i = 0; i < p.fixtures.length; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(...p.fixtures[i].position.map((v, k) => v - p.fixtures[j].position[k])) > 0.15, tag + " stacked");
    }
  }
  assert.equal(seen.size, 3, [...seen].join());
});
