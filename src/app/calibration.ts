/**
 * Aim calibration session: moving heads one by one, point by point. The head is lit alone and aimed where the
 * program believes each point is; the operator walks the real beam onto it and saves. From the saved points the
 * fixture's real pose is solved and written into the show, so aiming, cues, Autoshow and the 3D view all use it.
 */
import { create } from "zustand";
import { A } from "../core/attributes.ts";
import type { CalibPoint, Fixture, FixtureValues, Show, Transform, Vec3 } from "../show/types.ts";
import type { EffectInstance } from "../show/types.ts";
import { beam, calibrate } from "../viz/calibrate.ts";
import { solveAim, type AimFixture } from "../viz/kinematics.ts";
import { t } from "../i18n/index.ts";
import { editShow } from "./edit.ts";
import { useLive } from "./engineBridge.ts";
import { currentValue, getTargets, useProgrammer } from "./programmer.ts";
import { useApp } from "./store.ts";
import { onVizEvent } from "./vizBridge.ts";

export interface RoomPoint { id: string; name: string; at: Vec3; custom?: boolean }

interface CalibState {
  /** heads of the session; empty = closed */
  heads: string[];
  head: number;
  point: string | null;
  /** next click in the 3D view adds a point */
  picking: boolean;
}
export const useCalib = create<CalibState>(() => ({ heads: [], head: 0, point: null, picking: false }));

/** what the programmer held before starting */
let saved: { values: FixtureValues; effects: EffectInstance[]; highlight: boolean; selection: string[] } | null = null;

const show = (): Show => useApp.getState().show;
const same = (a: Transform, b: Transform): boolean => [0, 1, 2].every((i) => Math.abs(a.position[i] - b.position[i]) < 1e-4 && Math.abs(a.rotation[i] - b.rotation[i]) < 1e-3);
const near = (a: Vec3, b: Vec3): boolean => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.05;

/** the calibration of a fixture, unless it was moved by hand afterwards */
export function calibOf(f: Fixture | undefined): Fixture["calib"] | null {
  return f?.calib && same(f.calib.pose, f.transform) ? f.calib : null;
}

/** corners of the stage deck (or of the lit area) plus the points the operator added */
export function roomPoints(s: Show): RoomPoint[] {
  const decks = s.stage.filter((o) => o.type === "deck");
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y = 0;
  for (const o of decks) {
    const yaw = (o.transform.rotation[1] * Math.PI) / 180, w = Number(o.params.w ?? 2) / 2, d = Number(o.params.d ?? 1) / 2;
    const ex = Math.abs(Math.cos(yaw)) * w + Math.abs(Math.sin(yaw)) * d, ez = Math.abs(Math.sin(yaw)) * w + Math.abs(Math.cos(yaw)) * d;
    const [x, py, z] = o.transform.position;
    x0 = Math.min(x0, x - ex); x1 = Math.max(x1, x + ex); z0 = Math.min(z0, z - ez); z1 = Math.max(z1, z + ez);
    y = Math.max(y, py + Number(o.params.h ?? 0));
  }
  const out: RoomPoint[] = decks.length ? [
    { id: "fl", name: t("calib.fl"), at: [x0, y, z1] }, { id: "fr", name: t("calib.fr"), at: [x1, y, z1] },
    { id: "br", name: t("calib.br"), at: [x1, y, z0] }, { id: "bl", name: t("calib.bl"), at: [x0, y, z0] },
  ] : [];
  return [...out, ...(s.calibPoints ?? []).map((p) => ({ ...p, custom: true }))];
}

function aimFixture(f: Fixture, at: Transform): AimFixture | null {
  const p = useLive.getState().layout?.byId.get(f.id)?.profile;
  if (!p || (p.kind !== "moving-head" && p.kind !== "scanner")) return null;
  const scanner = p.kind === "scanner";
  return {
    position: at.position, rotation: at.rotation, scanner, pivotY: p.physical.dims[1] * (scanner ? 0.9 : 0.63), // as drawn in viz/fixtures.ts
    panRange: p.physical.panRange || 540, tiltRange: p.physical.tiltRange || 270,
    invertPan: f.invertPan, invertTilt: f.invertTilt, swapPanTilt: f.swapPanTilt,
  };
}

/** the selected fixtures that can be calibrated */
export function calibratable(ids: string[]): string[] {
  const s = show();
  return ids.filter((id) => { const f = s.fixtures.find((x) => x.id === id); return !!f && !!aimFixture(f, f.transform); });
}

export function currentHead(): Fixture | undefined {
  const c = useCalib.getState();
  return show().fixtures.find((f) => f.id === c.heads[c.head]);
}

function angles(id: string): { pan: number; tilt: number } {
  const el = getTargets(A.Pan, { fixtureIds: [id], elements: null })[0]?.element ?? 0;
  return { pan: currentValue(id, el, A.Pan), tilt: currentValue(id, el, A.Tilt) };
}
function setAngles(id: string, a: { pan: number; tilt: number }): void {
  useProgrammer.getState().setAttrs([[A.Pan, a.pan], [A.Tilt, a.tilt]], { fixtureIds: [id], elements: null });
}

export function startCalibration(ids: string[]): void {
  const heads = calibratable(ids);
  if (!heads.length) return;
  const p = useProgrammer.getState();
  saved = { values: p.values, effects: p.effects, highlight: p.highlight, selection: useApp.getState().selection.fixtures };
  p.setAim(false);
  p.setFan(false);
  p.loadValues({}, [], "replace");
  // only the head being calibrated may be lit: with others on you cannot tell which spot is which
  p.setAttr(A.Dimmer, 0, { fixtureIds: show().fixtures.map((f) => f.id), elements: null });
  useCalib.setState({ heads, head: 0, point: roomPoints(show())[0]?.id ?? null, picking: false });
  light();
}

export function endCalibration(): void {
  if (!useCalib.getState().heads.length) return;
  useCalib.setState({ heads: [], head: 0, point: null, picking: false });
  const p = useProgrammer.getState();
  p.setAim(false);
  if (!saved) return;
  p.loadValues(saved.values, saved.effects, "replace");
  p.setHighlight(saved.highlight);
  useApp.getState().setSelection({ fixtures: saved.selection, stage: [] });
  saved = null;
}

/** light the current head alone and send it to where the current point should be */
function light(): void {
  const f = currentHead();
  if (!f) return;
  const p = useProgrammer.getState(), st = useCalib.getState();
  const others = st.heads.filter((id) => id !== f.id);
  if (others.length) p.setAttr(A.Dimmer, 0, { fixtureIds: others, elements: null });
  p.setAttrs([[A.Dimmer, 1], [A.Zoom, 0], [A.PTSpeed, 1]], { fixtureIds: [f.id], elements: null });
  useApp.getState().setSelection({ fixtures: [f.id], stage: [] });
  p.setHighlight(true);
  goTo(st.point);
}

export function goTo(id: string | null): void {
  useCalib.setState({ point: id });
  const f = currentHead(), pt = roomPoints(show()).find((p) => p.id === id);
  if (!f || !pt) return;
  // a point already measured: exactly where it was left
  const m = calibOf(f)?.points.find((p) => near(p.at, pt.at));
  if (m) { setAngles(f.id, m); return; }
  const fx = aimFixture(f, f.transform), c = angles(f.id);
  const a = fx && solveAim(fx, pt.at, c.pan, c.tilt);
  if (a) setAngles(f.id, a);
}

export function goHead(i: number): void {
  const { heads } = useCalib.getState();
  if (i < 0 || i >= heads.length) return;
  useCalib.setState({ head: i, point: roomPoints(show())[0]?.id ?? null });
  light();
}

/** walk the spot over the surface of the point: metres to the right / towards the audience */
export function walk(dx: number, dz: number): void {
  const f = currentHead(), pt = roomPoints(show()).find((p) => p.id === useCalib.getState().point);
  const fx = f && aimFixture(f, f.transform);
  if (!f || !fx || !pt) return;
  const c = angles(f.id), b = beam(fx, fx, c.pan, c.tilt);
  const k = (pt.at[1] - b.o[1]) / b.d[1];
  // where the spot is now; if the beam does not reach that height, start again from the point
  const hit: Vec3 = k > 0 && k < 200 ? [b.o[0] + b.d[0] * k, pt.at[1], b.o[2] + b.d[2] * k] : pt.at;
  const a = solveAim(fx, [hit[0] + dx, hit[1], hit[2] + dz], c.pan, c.tilt);
  if (a) setAngles(f.id, a);
}

/** the real beam is on the point: store it, correct the pose and go on with the next missing one */
export function savePoint(): void {
  const f = currentHead(), st = useCalib.getState(), pts = roomPoints(show()), pt = pts.find((p) => p.id === st.point);
  if (!f || !pt) return;
  const old = calibOf(f), drawn = old?.drawn ?? f.transform, fx = aimFixture(f, drawn);
  if (!fx) return;
  const points: CalibPoint[] = [...(old?.points ?? []).filter((p) => !near(p.at, pt.at)), { at: pt.at, ...angles(f.id) }];
  const r = calibrate(fx, points);
  const pose: Transform = { ...f.transform, position: r.pose.position, rotation: r.pose.rotation };
  setTransform(f.id, pose, { drawn, pose, points, before: r.before, after: r.after });
  const next = pts.find((p) => !points.some((m) => near(m.at, p.at)));
  if (next) goTo(next.id);
}

/** back to the pose as it was drawn (a new venue, or a point saved by mistake) */
export function resetHead(): void {
  const f = currentHead(), c = calibOf(f);
  if (!f || !c) return;
  setTransform(f.id, c.drawn, undefined);
  goTo(roomPoints(show())[0]?.id ?? null);
}

function setTransform(id: string, transform: Transform, calib: Fixture["calib"]): void {
  editShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (f.id === id ? { ...f, transform, calib } : f)) }), t("calib.title"));
}

export function pickPoint(on: boolean): void {
  useCalib.setState({ picking: on });
  useProgrammer.getState().setAim(on);
}
export function removePoint(id: string): void {
  editShow((s) => ({ ...s, calibPoints: (s.calibPoints ?? []).filter((p) => p.id !== id) }), t("calib.title"));
  if (useCalib.getState().point === id) goTo(roomPoints(show())[0]?.id ?? null);
}

onVizEvent("onAim", (at, phase) => {
  if (!useCalib.getState().picking || phase !== "end") return;
  pickPoint(false);
  const id = crypto.randomUUID();
  editShow((s) => ({ ...s, calibPoints: [...(s.calibPoints ?? []), { id, name: t("calib.point", { n: (s.calibPoints?.length ?? 0) + 1 }), at }] }), t("calib.title"));
  goTo(id);
});
