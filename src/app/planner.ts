/**
 * Room planner <-> show: the draft lives in `show.planner` (saved with the file, outside undo),
 * applying a proposal is one undo step. Applying another proposal MOVES the fixtures created by the
 * previous one, so their patch, names, groups and cues survive.
 */
import type { Fixture, Group, Show, StageObject, Vec3 } from "../show/types.ts";
import type { FixtureProfile } from "../core/profile/types.ts";
import type { FixtureItem, FixtureSpec, PlanItem, PlannerDoc, Proposal, Room, WallSide } from "../planner/types.ts";
import { wallLength } from "../planner/geom.ts";
import { roleOf } from "../planner/layout.ts";
import { uid } from "../show/defaults.ts";
import { useApp } from "./store.ts";
import { getProfiles, bestMode } from "./profiles.ts";
import { allocateAddresses, buildOccupancy, nextFreeFid } from "./patchUtils.ts";
import { makeStageObject, removeFixtures, removeStage } from "./sceneOps.ts";
import { getViz } from "./vizBridge.ts";
import { getLayout, sendToEngine } from "./engineBridge.ts";
import { t } from "../i18n/index.ts";

export const DEFAULT_ROOM: Room = { w: 8, d: 6, h: 3, walls: { back: true, left: true, right: true, front: false }, features: [], canHang: false };

const DEFAULT_DOC: PlannerDoc = { room: DEFAULT_ROOM, items: [], goal: "party", priority: "balanced", suggestRig: true, showCrowd: true };

export function plannerDoc(s: Show): PlannerDoc {
  return s.planner ?? DEFAULT_DOC;
}

/** edit the draft (no undo entry: undoing scene edits must not lose the equipment list) */
export function updatePlanner(patch: Partial<PlannerDoc> | ((d: PlannerDoc) => Partial<PlannerDoc>)): void {
  useApp.getState().updateShow(
    (s) => {
      const d = plannerDoc(s);
      return { ...s, planner: { ...d, ...(typeof patch === "function" ? patch(d) : patch) } };
    },
    "planner",
    { history: false },
  );
}

export function specFromProfile(p: FixtureProfile): FixtureSpec {
  return { kind: p.kind, dims: p.physical.dims, beam: p.physical.beamAngle[1], weight: p.physical.weight ?? 0, movable: p.movable };
}

/** fixtures already in the show that the planner does not manage yet, grouped by model */
export function importableFixtures(s: Show): Map<string, Fixture[]> {
  const owned = new Set(Object.values(s.planner?.applied?.fixtures ?? {}).flat());
  const profiles = getProfiles(s.profiles);
  const m = new Map<string, Fixture[]>();
  for (const f of s.fixtures) {
    const kind = profiles.get(f.profileId)?.kind;
    if (owned.has(f.id) || !kind || !roleOf(kind)) continue;
    m.set(f.profileId, [...(m.get(f.profileId) ?? []), f]);
  }
  return m;
}

/** adopt the show's fixtures into the list: proposals will reposition them, nothing is duplicated */
export function importShowFixtures(): number {
  const s = useApp.getState().show;
  const groups = importableFixtures(s);
  if (!groups.size) return 0;
  const profiles = getProfiles(s.profiles);
  let n = 0;
  updatePlanner((d) => {
    const items: PlanItem[] = [];
    const fixtures = { ...(d.applied?.fixtures ?? {}) };
    for (const [profileId, list] of groups) {
      const item: FixtureItem = { id: uid(), kind: "fixture", profileId, name: profiles.get(profileId)?.name ?? profileId, qty: list.length };
      items.push(item);
      fixtures[item.id] = list.map((f) => f.id);
      n += list.length;
    }
    return { items: d.items.concat(items), applied: { template: "frontal", stage: [], groups: {}, ...d.applied, fixtures } };
  });
  return n;
}

// ------------------------------------------------------------------ room geometry

const WALL_T = 0.1;
const DOOR_H = 2.1;

/** walls (split around the doors) and columns */
export function roomObjects(room: Room): StageObject[] {
  const out: StageObject[] = [];
  const wall = (side: WallSide, from: number, to: number, y: number, h: number) => {
    const len = to - from;
    if (len < 0.02 || h < 0.02) return;
    const m = (from + to) / 2;
    const off = WALL_T / 2;
    const pos: Vec3 = side === "back" ? [m, y, -room.d / 2 - off] : side === "front" ? [m, y, room.d / 2 + off] : side === "left" ? [-room.w / 2 - off, y, m] : [room.w / 2 + off, y, m];
    const alongX = side === "back" || side === "front";
    out.push({ ...makeStageObject("wall", pos, { w: alongX ? len : WALL_T, h, d: alongX ? WALL_T : len }, [0, 0, 0], t("plan.wall." + side)), locked: true });
  };
  for (const side of ["back", "left", "right", "front"] as WallSide[]) {
    if (!room.walls[side]) continue;
    const half = wallLength(room, side) / 2;
    const doors = room.features.filter((f) => f.kind === "door" && f.wall === side).map((f) => (f.kind === "door" ? [Math.max(-half, f.pos - f.w / 2), Math.min(half, f.pos + f.w / 2)] : [0, 0])).sort((a, b) => a[0] - b[0]);
    let at = -half;
    for (const [a, b] of doors) {
      if (b <= at) continue;
      wall(side, at, Math.max(at, a), 0, room.h);
      wall(side, Math.max(at, a), b, DOOR_H, room.h - DOOR_H);
      at = b;
    }
    wall(side, at, half, 0, room.h);
  }
  for (const f of room.features) if (f.kind === "column") out.push({ ...makeStageObject("box", [f.x, 0, f.z], { w: f.size, h: room.h, d: f.size }, [0, 0, 0], t("plan.column")), locked: true });
  return out;
}

// ------------------------------------------------------------------ apply

const GROUP_COLORS = ["#7c5cff", "#43b0ff", "#ff5fa2", "#22d3ee", "#f5d742", "#39d98a", "#ff9f43", "#8892a6"];

/** pure: the show after applying a proposal. `raws` = raw OFL profile by id for the listed fixtures */
export function applyToShow(show: Show, p: Proposal, raws: Record<string, unknown>): Show {
  const doc = plannerDoc(show);
  const prev = doc.applied;
  let s = show;

  // ---- fixtures: reuse by inventory item, create the missing ones, drop the surplus
  const keep: Record<string, string[]> = {};
  const alive = new Set(s.fixtures.map((f) => f.id));
  const drop = new Set<string>();
  const items = doc.items.filter((i): i is FixtureItem => i.kind === "fixture");
  for (const [id, list] of Object.entries(prev?.fixtures ?? {})) {
    const item = items.find((i) => i.id === id);
    const n = item ? p.fixtures.filter((f) => f.itemId === id).length : 0;
    const live = list.filter((x) => alive.has(x));
    keep[id] = live.slice(0, n);
    live.slice(n).forEach((x) => drop.add(x));
  }
  s = removeFixtures(s, drop);
  if (prev) s = removeStage(s, new Set(prev.stage));

  // ---- stage
  const stage = roomObjects(doc.room);
  const placed = p.stage.map((o) => {
    const base = makeStageObject(o.type, o.position, o.params, o.rotation);
    return { ...base, name: o.suggested && o.type !== "crowd" ? base.name + " (" + t("plan.suggested") + ")" : base.name };
  });
  stage.push(...placed);
  let floorSeen = false;
  const kept = s.stage.map((o) => {
    if (o.type !== "floor" || floorSeen) return o;
    floorSeen = true;
    const w = Number(o.params.w) || 0, d = Number(o.params.d) || 0;
    return w >= doc.room.w && d >= doc.room.d ? o : { ...o, params: { ...o.params, w: Math.max(w, doc.room.w + 2), d: Math.max(d, doc.room.d + 2) } };
  });
  if (!floorSeen) stage.unshift({ ...makeStageObject("floor", [0, 0, 0], { w: doc.room.w + 2, d: doc.room.d + 2 }), locked: true });

  const profiles = { ...s.profiles };
  for (const i of items) if (!(i.profileId in profiles) && raws[i.profileId]) profiles[i.profileId] = raws[i.profileId];
  const parsed = getProfiles(profiles);
  const occ = buildOccupancy(s.fixtures, parsed);
  const moved = new Map<string, Fixture>();
  const byId = new Map(s.fixtures.map((f) => [f.id, f]));
  const created: Fixture[] = [];
  const applied: Record<string, string[]> = {};
  const groups: Record<string, string> = {};
  let groupList = s.groups.slice();
  for (const item of items) {
    const profile = parsed.get(item.profileId);
    const list = p.fixtures.filter((f) => f.itemId === item.id);
    if (!profile || !list.length) continue;
    const mode = bestMode(profile);
    const reuse = keep[item.id] ?? [];
    const fresh = list.length - reuse.length;
    const addrs = fresh > 0 ? allocateAddresses(occ, mode.channelCount, fresh) : [];
    let fid = nextFreeFid(s.fixtures.concat(created), Math.max(1, fresh));
    applied[item.id] = list.map((f, k) => {
      const transform = { position: f.position, rotation: f.rotation };
      const parentId = f.parent != null ? placed[f.parent].id : undefined;
      const old = reuse[k] ? byId.get(reuse[k]) : undefined;
      if (old) {
        moved.set(old.id, { ...old, transform, parentId });
        return old.id;
      }
      const a = addrs[k - reuse.length];
      const nf: Fixture = { id: uid(), fid: fid++, name: `${item.name} ${k + 1}`, profileId: item.profileId, mode: mode.name, universe: a.universe, address: a.address, transform, ...(parentId ? { parentId } : {}) };
      created.push(nf);
      return nf.id;
    });
    // one group per model, kept in sync with the number of units
    const gid = prev?.groups[item.id];
    const old = gid ? groupList.find((g) => g.id === gid) : undefined;
    const g: Group = old ? { ...old, fixtureIds: applied[item.id] } : { id: uid(), name: item.name, fixtureIds: applied[item.id], color: GROUP_COLORS[groupList.length % GROUP_COLORS.length] };
    groups[item.id] = g.id;
    groupList = old ? groupList.map((x) => (x.id === g.id ? g : x)) : groupList.concat(g);
  }
  // groups of models that are no longer placed
  const gone = new Set(Object.entries(prev?.groups ?? {}).filter(([id]) => !groups[id]).map(([, g]) => g));
  groupList = groupList.filter((g) => !gone.has(g.id) || g.fixtureIds.length > 0);

  return {
    ...s,
    profiles,
    stage: kept.concat(stage),
    fixtures: s.fixtures.map((f) => moved.get(f.id) ?? f).concat(created),
    groups: groupList,
    planner: { ...doc, applied: { template: p.template, stage: stage.map((o) => o.id), fixtures: applied, groups } },
  };
}

export function applyProposal(p: Proposal, raws: Record<string, unknown>): void {
  const st = useApp.getState();
  const first = !st.show.planner?.applied?.stage.length;
  st.updateShow((s) => applyToShow(s, p, raws), t("plan.history"));
  st.setSelection({ fixtures: [], stage: [] });
  if (first) frameRoom(plannerDoc(st.show).room);
}

/** look into the room from above the audience side */
export function frameRoom(room: Room): void {
  const r = Math.max(room.w, room.d * 0.9, room.h * 1.5);
  getViz()?.setCamera({ position: [r * 0.4, room.h + r * 0.6, room.d / 2 + r * 1.05], target: [0, room.h * 0.25, -room.d * 0.1] });
}

/** switch the planned lights on (white, open) to judge the layout; fog, lasers and strobes stay off */
export function previewLights(on: boolean): void {
  const s = useApp.getState().show;
  const layout = getLayout();
  const out: number[] = [];
  if (on && layout) {
    for (const id of Object.values(s.planner?.applied?.fixtures ?? {}).flat()) {
      const f = layout.byId.get(id);
      if (!f || ["smoke", "hazer", "fan", "laser", "strobe", "blinder"].includes(f.profile.kind)) continue;
      for (let e = 0; e < f.elementCount; e++) out.push(f.elementBase + e);
    }
  }
  sendToEngine({ t: "highlight", elems: Int32Array.from(out) });
}
