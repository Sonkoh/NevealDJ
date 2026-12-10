/**
 * Placement: turns viewport clicks / drops into new stage objects or fixtures.
 */
import type { Fixture, StageObject, Vec3 } from "../../show/types.ts";
import type { PickHit } from "../../viz/api.ts";
import { uid } from "../../show/defaults.ts";
import { useApp } from "../../app/store.ts";
import { getViz, onVizEvent } from "../../app/vizBridge.ts";
import { getProfiles } from "../../app/profiles.ts";
import { allocateAddresses, buildOccupancy, nextFreeFid } from "../../app/patchUtils.ts";
import { addStageObjects, makeStageObject } from "../../app/sceneOps.ts";
import { STAGE_TYPES, round3, snapToTruss, trussAxis, trussSectionSize } from "../../app/stageCatalog.ts";
import { parseOfl } from "../../core/profile/ofl.ts";
import { t } from "../../i18n/index.ts";
import { toast } from "../common/Toasts.tsx";
import { setViewportDropHandler } from "../shell/Viewport.tsx";
import { useBuild, type FixturePlan, type Placing } from "./buildStore.ts";
import { onEscape } from "../../app/shortcuts.ts";
import { cancelPlacing } from "./buildStore.ts";

const r3 = round3;

function snapV(v: number): number {
  const s = useBuild.getState().snap;
  return s.enabled && s.grid > 0 ? Math.round(v / s.grid) * s.grid : v;
}

/** offsets (x, z) of `count` items arranged as a line along X or a grid, centred on 0 */
export function arrangementOffsets(count: number, arrangement: "line" | "grid", spacing: number, cols: number): [number, number][] {
  const out: [number, number][] = [];
  const c = arrangement === "grid" ? Math.max(1, cols) : Math.max(1, count);
  const rows = Math.ceil(count / c);
  for (let i = 0; i < count; i++) {
    const cx = i % c;
    const rz = Math.floor(i / c);
    out.push([(cx - (c - 1) / 2) * spacing, (rz - (rows - 1) / 2) * spacing]);
  }
  return out;
}

/** create fixtures from a plan at explicit positions; returns new fixture ids */
export function createFixtures(plan: FixturePlan, positions: Vec3[], rotation: Vec3 | Vec3[], parentId?: string): string[] {
  const st = useApp.getState();
  const show = st.show;
  const profiles = { ...show.profiles };
  if (!(plan.profileId in profiles)) profiles[plan.profileId] = plan.raw;
  const parsed = parseOfl(plan.profileId, profiles[plan.profileId]);
  const mode = parsed.modes.find((m) => m.name === plan.mode) ?? parsed.modes[0];
  const count = positions.length;
  const addrs = plan.patch ? allocateAddresses(buildOccupancy(show.fixtures, getProfiles(show.profiles)), mode.channelCount, count, plan.universe, plan.address) : positions.map(() => ({ universe: 0, address: 1 }));
  const fid0 = nextFreeFid(show.fixtures, count, plan.startFid);
  const used = new Set(show.fixtures.map((f) => f.fid));
  const fixtures: Fixture[] = [];
  let fid = fid0;
  for (let i = 0; i < count; i++) {
    while (used.has(fid)) fid++;
    used.add(fid);
    fixtures.push({
      id: uid(),
      fid,
      name: count > 1 ? `${plan.name} ${i + 1}` : plan.name,
      profileId: plan.profileId,
      mode: mode.name,
      universe: addrs[i]?.universe ?? 0,
      address: addrs[i]?.address ?? 1,
      transform: { position: positions[i], rotation: Array.isArray(rotation[0]) ? (rotation as Vec3[])[i] : (rotation as Vec3) },
      ...(parentId ? { parentId } : {}),
    });
    fid++;
  }
  st.updateShow((s) => ({ ...s, profiles: s.profiles === show.profiles ? profiles : { ...s.profiles, [plan.profileId]: profiles[plan.profileId] }, fixtures: s.fixtures.concat(fixtures) }), t("history.addFixtures", { n: count }));
  st.setSelection({ fixtures: fixtures.map((f) => f.id), stage: [] });
  return fixtures.map((f) => f.id);
}

/** fixtures spread evenly under a truss */
export function placeOnTruss(plan: FixturePlan, truss: StageObject): void {
  const { a, dir, length } = trussAxis(truss);
  const half = (truss.params.section === "box40" ? 0.39 : 0.29) / 2;
  const n = plan.count;
  const margin = Math.min(0.4, length / (n * 2));
  const usable = length - margin * 2;
  const pos: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const s = margin + (n === 1 ? usable / 2 : (usable * i) / (n - 1));
    pos.push([r3(a[0] + dir[0] * s), r3(a[1] + dir[1] * s - half), r3(a[2] + dir[2] * s)]);
  }
  createFixtures(plan, pos, [180, truss.transform.rotation[1], 0], truss.id);
}

function placeFixturesAt(plan: FixturePlan, hit: PickHit): void {
  const show = useApp.getState().show;
  const obj = hit.kind === "stage" && hit.id ? show.stage.find((o) => o.id === hit.id) : undefined;
  if (obj?.type === "truss") {
    // hang along the truss axis, centred on the clicked point
    const { dir } = trussAxis(obj);
    const c = snapToTruss(obj, hit.point);
    const offs = arrangementOffsets(plan.count, "line", plan.spacing, plan.count);
    const pos = offs.map(([ox]): Vec3 => [r3(c[0] + dir[0] * ox), r3(c[1] + dir[1] * ox), r3(c[2] + dir[2] * ox)]);
    createFixtures(plan, pos, [180, obj.transform.rotation[1], 0], obj.id);
    return;
  }
  const hangUnder = hit.normal[1] < -0.5; // clicked the underside of something: hang
  const offs = arrangementOffsets(plan.count, plan.arrangement, plan.spacing, plan.cols);
  const cx = snapV(hit.point[0]);
  const cz = snapV(hit.point[2]);
  const y = r3(hit.point[1]);
  const pos = offs.map(([ox, oz]): Vec3 => [r3(cx + ox), y, r3(cz + oz)]);
  createFixtures(plan, pos, hangUnder ? [180, 0, 0] : [0, 0, 0], obj?.id);
}

function placeStageAt(p: Extract<Placing, { kind: "stage" }>, hit: PickHit): void {
  const def = STAGE_TYPES[p.type];
  const hitObj = hit.kind === "stage" && hit.id ? useApp.getState().show.stage.find((o) => o.id === hit.id) : undefined;
  // crowd / people / floor count as ground
  const onGround = hit.kind === "ground" || !hitObj || hitObj.type === "floor" || hitObj.type === "crowd" || hitObj.type === "person";
  let y = onGround ? 0 : hit.point[1];
  let rotY = 0;
  if (p.type === "truss") {
    const half = trussSectionSize(p.params.section ?? def.defaults.section) / 2;
    if (hitObj?.type === "truss-tower") y = hitObj.transform.position[1] + Number(hitObj.params.height ?? 6) - half; // sits on the tower top
    else if (hitObj?.type === "truss") {
      y = hitObj.transform.position[1]; // same level as the clicked truss, perpendicular to it
      rotY = hitObj.transform.rotation[1] + 90;
    } else y = useBuild.getState().trussElevation;
  } else if (p.type === "screen" && onGround) y = def.elevation ?? 0;
  const pos: Vec3 = [snapV(hit.point[0]), r3(y), snapV(hit.point[2])];
  const o = makeStageObject(p.type, pos, p.params, [0, r3(rotY % 360), 0]);
  addStageObjects([o]);
}

function handlePlace(hit: PickHit): void {
  const st = useBuild.getState();
  const p = st.placing;
  if (!p || useApp.getState().workspace !== "build") return;
  try {
    if (p.kind === "stage") placeStageAt(p, hit);
    else placeFixturesAt(p.plan, hit);
  } catch (e) {
    console.error(e);
    toast(t("build.placeFailed"), "error", { detail: String(e) });
  }
  if (st.sticky && p.kind === "stage") {
    // re-arm the viz place mode for the next click (new object => beginPlace again)
    useBuild.setState({ placing: { ...p } });
  } else useBuild.setState({ placing: null });
}

let started = false;
export function startPlacement(): void {
  if (started) return;
  started = true;
  onVizEvent("onPlace", handlePlace);
  onEscape(() => cancelPlacing());
  setViewportDropHandler((payload, x, y) => {
    if (useApp.getState().workspace !== "build") return;
    let p: Placing;
    try {
      p = JSON.parse(payload) as Placing;
    } catch {
      return;
    }
    const viz = getViz();
    const hit = viz?.pick(x, y) ?? null;
    if (!hit) {
      toast(t("build.dropMiss"), "warn");
      return;
    }
    const prev = useBuild.getState().placing;
    useBuild.setState({ placing: p });
    handlePlace(hit);
    useBuild.setState({ placing: prev && prev !== p ? prev : null });
  });
}

/** fixture plan helpers */
export function planDims(raw: unknown, id: string): Vec3 {
  try {
    const p = parseOfl(id, raw);
    return p.physical.dims;
  } catch {
    return [0.4, 0.5, 0.4];
  }
}
