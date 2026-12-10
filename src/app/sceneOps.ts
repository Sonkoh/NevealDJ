/**
 * Scene editing operations used by the builder UI, the outliner and keyboard shortcuts.
 * All operations are immutable show updates with one undo entry.
 */
import type { Fixture, Show, StageObject, StageObjectType, Transform, Vec3 } from "../show/types.ts";
import { uid } from "../show/defaults.ts";
import { useApp } from "./store.ts";
import { getProfiles, fixtureFootprint } from "./profiles.ts";
import { allocateAddresses, buildOccupancy, nextFreeFid } from "./patchUtils.ts";
import { STAGE_TYPES, hangPositions, round3 } from "./stageCatalog.ts";
import { t } from "../i18n/index.ts";

const r3 = round3;

export function selectionCount(): number {
  const s = useApp.getState().selection;
  return s.fixtures.length + s.stage.length;
}

export function clearSelection(): void {
  useApp.getState().setSelection({ fixtures: [], stage: [] });
}

/** select every fixture (and, in the builder, every unlocked visible stage object) */
export function selectAllScene(includeStage: boolean): void {
  const s = useApp.getState().show;
  useApp.getState().setSelection({
    fixtures: s.fixtures.slice().sort((a, b) => a.fid - b.fid).map((f) => f.id),
    stage: includeStage ? s.stage.filter((o) => !o.locked && !o.hidden).map((o) => o.id) : [],
  });
}

/** remove fixtures by id and every reference to them (groups, pixel maps, cue values) */
export function removeFixtures(s: Show, ids: Set<string>): Show {
  if (!ids.size) return s;
  const stripValues = <T extends Record<string, unknown>>(v: T): T => {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const k in v) {
      if (ids.has(k)) changed = true;
      else out[k] = v[k];
    }
    return (changed ? out : v) as T;
  };
  return {
    ...s,
    fixtures: s.fixtures.filter((f) => !ids.has(f.id)),
    groups: s.groups.map((g) => (g.fixtureIds.some((id) => ids.has(id)) ? { ...g, fixtureIds: g.fixtureIds.filter((id) => !ids.has(id)) } : g)),
    pixelMaps: s.pixelMaps.map((p) => (p.fixtureIds.some((id) => ids.has(id)) ? { ...p, fixtureIds: p.fixtureIds.filter((id) => !ids.has(id)) } : p)),
    cuelists: s.cuelists.map((cl) => ({
      ...cl,
      cues: cl.cues.map((c) => ({ ...c, values: stripValues(c.values), effects: c.effects.map((e) => (e.fixtureIds.some((id) => ids.has(id)) ? { ...e, fixtureIds: e.fixtureIds.filter((id) => !ids.has(id)) } : e)) })),
    })),
    presets: s.presets.map((p) => (p.perFixture ? { ...p, perFixture: stripValues(p.perFixture) } : p)),
  };
}

export function removeStage(s: Show, ids: Set<string>): Show {
  if (!ids.size) return s;
  const screenBanks = { ...s.screenBanks };
  for (const id of ids) delete screenBanks[id];
  return {
    ...s,
    stage: s.stage.filter((o) => !ids.has(o.id)),
    screenBanks,
    outputs: s.outputs.map((o) => (o.screenIds.some((id) => ids.has(id)) ? { ...o, screenIds: o.screenIds.filter((id) => !ids.has(id)) } : o)),
    fixtures: s.fixtures.map((f) => (f.parentId && ids.has(f.parentId) ? { ...f, parentId: undefined } : f)),
  };
}

export function deleteSelection(): number {
  const st = useApp.getState();
  const fx = new Set(st.selection.fixtures);
  const locked = new Set(st.show.stage.filter((o) => o.locked).map((o) => o.id));
  const sg = new Set(st.selection.stage.filter((id) => !locked.has(id)));
  const n = fx.size + sg.size;
  if (!n) return 0;
  st.updateShow((s) => removeStage(removeFixtures(s, fx), sg), t("history.delete"));
  st.setSelection({ fixtures: [], stage: st.selection.stage.filter((id) => locked.has(id)) });
  return n;
}

function renamed(name: string, fid: number): string {
  if (/\s\d+$/.test(name)) return name.replace(/\s\d+$/, " " + fid);
  return name + " " + fid;
}

/**
 * Clone the selection once per transform mapper. mapper(transform, copyIndex) -> new transform.
 * Fixtures get new FIDs and free DMX addresses. Returns the new selection.
 */
export function cloneSelection(copies: number, mapper: (tr: Transform, copy: number, kind: "fixture" | "stage") => Transform, label: string): { fixtures: string[]; stage: string[] } {
  const st = useApp.getState();
  const show = st.show;
  const selF = show.fixtures.filter((f) => st.selection.fixtures.includes(f.id));
  const selS = show.stage.filter((o) => st.selection.stage.includes(o.id));
  if (!selF.length && !selS.length) return { fixtures: [], stage: [] };
  const profiles = getProfiles(show.profiles);
  const occ = buildOccupancy(show.fixtures, profiles);
  const newF: Fixture[] = [];
  const newS: StageObject[] = [];
  let fid = nextFreeFid(show.fixtures, selF.length * copies);
  for (let c = 0; c < copies; c++) {
    for (const f of selF) {
      const fp = fixtureFootprint(f, profiles);
      const addr = f.universe > 0 ? allocateAddresses(occ, fp, 1, f.universe, 1)[0] : { universe: 0, address: 1 };
      const nf: Fixture = { ...f, id: uid(), fid, name: renamed(f.name, fid), universe: addr.universe, address: addr.address, transform: mapper(f.transform, c, "fixture") };
      fid++;
      newF.push(nf);
    }
    for (const o of selS) newS.push({ ...o, id: uid(), locked: false, transform: mapper(o.transform, c, "stage") });
  }
  st.updateShow((s) => ({ ...s, fixtures: s.fixtures.concat(newF), stage: s.stage.concat(newS) }), label);
  const sel = { fixtures: newF.map((f) => f.id), stage: newS.map((o) => o.id) };
  st.setSelection(sel);
  return sel;
}

export function duplicateSelection(offset: Vec3 = [1, 0, 0]): void {
  cloneSelection(1, (tr) => ({ ...tr, position: add(tr.position, offset) }), t("history.duplicate"));
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return [r3(a[0] + b[0]), r3(a[1] + b[1]), r3(a[2] + b[2])];
}

// ------------------------------------------------------------------ array tools

export function arrayLine(count: number, offset: Vec3): void {
  cloneSelection(count, (tr, c) => ({ ...tr, position: add(tr.position, [offset[0] * (c + 1), offset[1] * (c + 1), offset[2] * (c + 1)]) }), t("history.array"));
}

/** copies around a centre (XZ plane), each rotated to keep facing the centre */
export function arrayArc(count: number, center: Vec3, totalAngle: number): void {
  const step = count > 0 ? totalAngle / count : 0;
  cloneSelection(count, (tr, c) => {
    const a = ((step * (c + 1)) * Math.PI) / 180;
    const dx = tr.position[0] - center[0];
    const dz = tr.position[2] - center[2];
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // rotation about +Y by a (right handed): x' = x cos + z sin, z' = -x sin + z cos
    const nx = dx * ca + dz * sa;
    const nz = -dx * sa + dz * ca;
    return { ...tr, position: [r3(center[0] + nx), tr.position[1], r3(center[2] + nz)], rotation: [tr.rotation[0], r3(tr.rotation[1] + step * (c + 1)), tr.rotation[2]] };
  }, t("history.array"));
}

export function arrayGrid(cols: number, rows: number, spacingX: number, spacingZ: number): void {
  const copies = cols * rows - 1;
  cloneSelection(copies, (tr, c) => {
    const k = c + 1;
    const cx = k % cols;
    const rz = Math.floor(k / cols);
    return { ...tr, position: add(tr.position, [cx * spacingX, 0, rz * spacingZ]) };
  }, t("history.array"));
}

/** mirrored copies across the X = 0 plane (left/right symmetry) */
export function mirrorCopyX(): void {
  cloneSelection(1, (tr) => ({ ...tr, position: [r3(-tr.position[0]), tr.position[1], tr.position[2]], rotation: [tr.rotation[0], r3(-tr.rotation[1]), r3(-tr.rotation[2])] }), t("history.mirror"));
}

// ------------------------------------------------------------------ align / distribute

type Item = { kind: "fixture" | "stage"; id: string; pos: Vec3 };

function selectedItems(s: Show, sel: { fixtures: string[]; stage: string[] }): Item[] {
  const fs = new Set(sel.fixtures);
  const ss = new Set(sel.stage);
  const out: Item[] = [];
  for (const f of s.fixtures) if (fs.has(f.id)) out.push({ kind: "fixture", id: f.id, pos: f.transform.position });
  for (const o of s.stage) if (ss.has(o.id) && !o.locked) out.push({ kind: "stage", id: o.id, pos: o.transform.position });
  return out;
}

function applyPositions(s: Show, pos: Map<string, Vec3>): Show {
  return {
    ...s,
    fixtures: s.fixtures.map((f) => (pos.has(f.id) ? { ...f, transform: { ...f.transform, position: pos.get(f.id)! } } : f)),
    stage: s.stage.map((o) => (pos.has(o.id) ? { ...o, transform: { ...o.transform, position: pos.get(o.id)! } } : o)),
  };
}

export function alignSelection(axis: 0 | 1 | 2, mode: "min" | "center" | "max"): void {
  const st = useApp.getState();
  const items = selectedItems(st.show, st.selection);
  if (items.length < 2) return;
  const vals = items.map((i) => i.pos[axis]);
  const target = mode === "min" ? Math.min(...vals) : mode === "max" ? Math.max(...vals) : (Math.min(...vals) + Math.max(...vals)) / 2;
  const m = new Map<string, Vec3>();
  for (const it of items) {
    const p = [...it.pos] as Vec3;
    p[axis] = r3(target);
    m.set(it.id, p);
  }
  st.updateShow((s) => applyPositions(s, m), t("history.align"));
}

export function distributeSelection(axis: 0 | 1 | 2): void {
  const st = useApp.getState();
  const items = selectedItems(st.show, st.selection);
  if (items.length < 3) return;
  items.sort((a, b) => a.pos[axis] - b.pos[axis]);
  const a = items[0].pos[axis];
  const b = items[items.length - 1].pos[axis];
  const m = new Map<string, Vec3>();
  items.forEach((it, i) => {
    const p = [...it.pos] as Vec3;
    p[axis] = r3(a + ((b - a) * i) / (items.length - 1));
    m.set(it.id, p);
  });
  st.updateShow((s) => applyPositions(s, m), t("history.distribute"));
}

/** hang the selected fixtures evenly under the (first) selected truss; returns false if impossible */
export function hangSelectedOnTruss(): "ok" | "noTruss" | "noFixtures" {
  const st = useApp.getState();
  const truss = st.show.stage.find((o) => st.selection.stage.includes(o.id) && o.type === "truss");
  if (!truss) return "noTruss";
  const ids = st.selection.fixtures;
  if (!ids.length) return "noFixtures";
  const order = st.show.fixtures.filter((f) => ids.includes(f.id)).sort((a, b) => a.fid - b.fid).map((f) => f.id);
  const pos = hangPositions(truss, order.length);
  const yaw = truss.transform.rotation[1];
  const m = new Map(order.map((id, i) => [id, pos[i]]));
  st.updateShow(
    (s) => ({
      ...s,
      fixtures: s.fixtures.map((f) => (m.has(f.id) ? { ...f, parentId: truss.id, transform: { ...f.transform, position: m.get(f.id)!, rotation: [180, yaw, 0] } } : f)),
    }),
    t("history.hang"),
  );
  return "ok";
}

// ------------------------------------------------------------------ creation

export function makeStageObject(type: StageObjectType, position: Vec3, params?: Record<string, number | string | boolean>, rotation: Vec3 = [0, 0, 0], name?: string): StageObject {
  const def = STAGE_TYPES[type];
  const p = { ...def.defaults, ...params };
  return {
    id: uid(),
    type,
    name: name ?? t(def.label),
    transform: { position: [r3(position[0]), r3(position[1]), r3(position[2])], rotation },
    params: p,
    color: def.color,
  };
}

/** unique-ish name: "Truss 3" if "Truss", "Truss 2" exist */
export function uniqueName(base: string, existing: string[]): string {
  const set = new Set(existing);
  if (!set.has(base)) return base;
  for (let i = 2; i < 10000; i++) if (!set.has(base + " " + i)) return base + " " + i;
  return base;
}

export function addStageObjects(objs: StageObject[], select = true): void {
  if (!objs.length) return;
  const st = useApp.getState();
  const names = st.show.stage.map((o) => o.name);
  const named = objs.map((o) => {
    const n = uniqueName(o.name, names);
    names.push(n);
    return n === o.name ? o : { ...o, name: n };
  });
  st.updateShow((s) => ({ ...s, stage: s.stage.concat(named) }), t("history.addStage"));
  if (select) st.setSelection({ stage: named.map((o) => o.id), fixtures: [] });
}

export function updateStageObjects(ids: string[], fn: (o: StageObject) => StageObject, label: string, phase: "live" | "commit" = "commit", edit?: (fn: (s: Show) => Show, label: string, phase: "live" | "commit") => void): void {
  const set = new Set(ids);
  const apply = (s: Show): Show => ({ ...s, stage: s.stage.map((o) => (set.has(o.id) ? fn(o) : o)) });
  if (edit) edit(apply, label, phase);
  else useApp.getState().updateShow(apply, label);
}

/**
 * Re-patch fixtures consecutively (ordered by FID) starting at (universe, address), skipping channels
 * used by other fixtures. Fixtures never straddle universes.
 */
export function autoAddress(ids: string[], universe?: number, address = 1): number {
  const st = useApp.getState();
  const show = st.show;
  const set = new Set(ids);
  const profiles = getProfiles(show.profiles);
  const sel = show.fixtures.filter((f) => set.has(f.id)).sort((a, b) => a.fid - b.fid);
  if (!sel.length) return 0;
  const occ = buildOccupancy(show.fixtures.filter((f) => !set.has(f.id)), profiles);
  const u0 = universe ?? (sel[0].universe > 0 ? sel[0].universe : 1);
  const m = new Map<string, { universe: number; address: number }>();
  let u = u0;
  let a = address;
  for (const f of sel) {
    const fp = fixtureFootprint(f, profiles);
    const r = allocateAddresses(occ, fp, 1, u, a)[0];
    m.set(f.id, r);
    u = r.universe;
    a = r.address + fp;
  }
  st.updateShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (m.has(f.id) ? { ...f, ...m.get(f.id)! } : f)) }), t("history.autoAddress"));
  return sel.length;
}

export function unpatch(ids: string[]): void {
  const set = new Set(ids);
  useApp.getState().updateShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (set.has(f.id) ? { ...f, universe: 0 } : f)) }), t("history.unpatch"));
}
