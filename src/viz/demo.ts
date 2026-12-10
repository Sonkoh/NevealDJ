/**
 * Visualizer demo / perf harness (viz-demo.html). Builds a synthetic Show + PatchLayout with
 * hand-written minimal FixtureProfiles for every VisualKind and drives a synthetic visual state.
 * URL params: n (moving heads, default 200), quality, mode (build|program|show), haze, cam (preset),
 * t (start time s), freeze=1 (stop the clock -> deterministic screenshots), smoke=0 to disable bursts.
 */
import { V, V_STRIDE } from "../core/attributes.ts";
import { buildLayout } from "../core/layout.ts";
import type { FixtureProfile, VisualKind, MatrixInfo } from "../core/profile/types.ts";
import type { Fixture, Show, StageObject, Vec3 } from "../show/types.ts";
import type { CameraPreset, VizStats } from "./api.ts";
import { createVisualizer } from "./Visualizer.ts";

const qs = new URLSearchParams(location.search);
const N = Math.max(0, parseInt(qs.get("n") ?? "200", 10) || 0);
const quality = (qs.get("quality") ?? "high") as "low" | "medium" | "high" | "ultra";
const mode = (qs.get("mode") ?? "show") as "build" | "program" | "show";
const hazeLevel = parseFloat(qs.get("haze") ?? "0.35");
const freeze = qs.get("freeze") === "1";
const t0 = parseFloat(qs.get("t") ?? "6");
const smokeOn = qs.get("smoke") !== "0";
const full = qs.get("full") === "1";
const only = qs.get("only") ? new Set((qs.get("only") ?? "").split(",")) : null;
const on = (g: string): boolean => !only || only.has(g);

// ------------------------------------------------------------------ profiles

function prof(id: string, kind: VisualKind, dims: [number, number, number], beam: [number, number], output: number, source: FixtureProfile["physical"]["source"], elements = 1, matrix?: MatrixInfo, pan = 0, tilt = 0): FixtureProfile {
  return {
    id, manufacturer: "Demo", name: id, categories: [], kind,
    physical: { dims, beamAngle: beam, panRange: pan, tiltRange: tilt, source, output },
    wheels: {},
    modes: [{ name: "std", channelCount: 16, channels: [], elementCount: elements }],
    matrix, movable: pan > 0,
  };
}
function linearMatrix(nx: number, ny: number): MatrixInfo {
  const pos: [number, number, number][] = [];
  const keys: string[] = [];
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    pos.push([(x + 0.5) / nx - 0.5, 0.5 - (y + 0.5) / ny, 0]);
    keys.push(`${x},${y}`);
  }
  return { pixelCount: [nx, ny, 1], pixelKeys: keys, positions: pos };
}

const P: Record<string, FixtureProfile> = {
  beam: prof("demo:beam", "moving-head", [0.35, 0.54, 0.27], [2, 2], 2.3, "discharge", 1, undefined, 540, 270),
  spot: prof("demo:spot", "moving-head", [0.42, 0.7, 0.3], [10, 40], 4, "led", 1, undefined, 540, 270),
  wash: prof("demo:wash", "moving-head", [0.3, 0.42, 0.22], [7, 50], 3.2, "led", 1, undefined, 540, 270),
  scanner: prof("demo:scanner", "scanner", [0.3, 0.26, 0.72], [14, 14], 3.3, "discharge", 1, undefined, 170, 90),
  par: prof("demo:par", "par", [0.2, 0.25, 0.18], [25, 25], 1.2, "led"),
  washbar: prof("demo:washbar", "wash-bar", [1.0, 0.12, 0.12], [30, 30], 2, "led"),
  pixbar: prof("demo:pixbar", "pixel-bar", [1.0, 0.09, 0.09], [20, 20], 1.25, "led", 13, linearMatrix(12, 1)),
  matrix: prof("demo:matrix", "matrix", [0.5, 0.5, 0.11], [30, 30], 2, "led", 26, linearMatrix(5, 5)),
  strobe: prof("demo:strobe", "strobe", [0.52, 0.23, 0.18], [90, 90], 4, "discharge"),
  blinder: prof("demo:blinder", "blinder", [0.52, 0.26, 0.2], [50, 50], 4, "halogen", 3, linearMatrix(2, 1)),
  flower: prof("demo:flower", "flower", [0.33, 0.26, 0.3], [8, 8], 0.5, "led"),
  laser: prof("demo:laser", "laser", [0.26, 0.12, 0.3], [1, 1], 0.5, "laser"),
  smoke: prof("demo:smoke", "smoke", [0.3, 0.25, 0.62], [0, 0], 4, "none"),
  hazer: prof("demo:hazer", "hazer", [0.4, 0.3, 0.6], [0, 0], 4, "none"),
  fan: prof("demo:fan", "fan", [0.6, 0.6, 0.25], [0, 0], 1, "none"),
  dimmer: prof("demo:dimmer", "dimmer", [0.26, 0.38, 0.28], [24, 24], 4, "halogen"),
  screen: prof("demo:screen", "screen", [1, 1, 0.1], [120, 120], 1, "none"),
  generic: prof("demo:generic", "generic", [0.3, 0.3, 0.3], [30, 30], 1, "led"),
};

// ------------------------------------------------------------------ show

let uidN = 0;
const uid = (p: string): string => `${p}-${++uidN}`;
const stage: StageObject[] = [];
const S = (type: StageObject["type"], pos: Vec3, params: StageObject["params"], rot: Vec3 = [0, 0, 0], color?: string, extra?: Partial<StageObject>): StageObject => {
  const o: StageObject = { id: uid(type), type, name: type, transform: { position: pos, rotation: rot }, params, color, ...extra };
  stage.push(o);
  return o;
};
const fixtures: Fixture[] = [];
let fid = 1;
const F = (p: FixtureProfile, pos: Vec3, rot: Vec3, parentId?: string): Fixture => {
  const f: Fixture = { id: uid("fx"), fid: fid++, name: p.name, profileId: p.id, mode: "std", universe: 1, address: 1, transform: { position: pos, rotation: rot }, ...(parentId ? { parentId } : {}) };
  fixtures.push(f);
  return f;
};

const DECK = 1.2;
S("floor", [0, 0, 0], { w: 80, d: 80 }, [0, 0, 0], "#15171c", { locked: true });
S("deck", [0, 0, -6], { w: 24, d: 12, h: DECK }, [0, 0, 0], "#202329");
S("stairs", [-9, 0, 0.8], { w: 1.4, d: 1.6, h: DECK, steps: 6 }, [0, 180, 0]);
S("dj-booth", [0, DECK, -4], { w: 2.6, d: 0.9, h: 1.05 });
S("person", [0, DECK, -4.9], { h: 1.78 });
S("crowd", [0, 0, 13], { w: 30, d: 16, density: 1.3 });
S("box", [0, 0, 4], { w: 22, h: 1.1, d: 0.3 }, [0, 0, 0], "#30343d");
S("speaker", [-13.5, 0, 0], { h: 3.6, w: 1.1, d: 0.9 }, [0, 10, 0]);
S("speaker", [13.5, 0, 0], { h: 3.6, w: 1.1, d: 0.9 }, [0, -10, 0]);
S("wall", [0, 0, -13], { w: 30, h: 12, d: 0.3 }, [0, 0, 0], "#111216");
const screenC = S("screen", [0, DECK + 0.6, -11.8], { w: 12, h: 6.75, pixelPitch: 3.9 });
const screenL = S("screen", [-15.5, 2, -4], { w: 4, h: 6, pixelPitch: 3.9 }, [0, 25, 0]);
const screenR = S("screen", [15.5, 2, -4], { w: 4, h: 6, pixelPitch: 3.9 }, [0, -25, 0]);

// truss grid for N moving heads
const rows = Math.max(2, Math.ceil(Math.sqrt(N / 5)));
const perRow = Math.max(1, Math.ceil(N / rows));
const spacing = 0.55;
const trussLen = Math.max(12, perRow * spacing + 1);
const zFront = 0, zBack = -10.5;
const sec = 0.39;
const heads: Fixture[] = [];
const headKind: number[] = [];
const rowZ: number[] = [];
for (let r = 0; r < rows; r++) {
  const z = rows === 1 ? zFront : zFront + ((zBack - zFront) * r) / (rows - 1);
  const y = 8 + (r % 2) * 0.6;
  rowZ.push(z);
  const tr = S("truss", [0, y, z], { length: trussLen, section: "box40" }, [0, 0, 0]);
  for (let i = 0; i < perRow && heads.length < N; i++) {
    const x = -((perRow - 1) * spacing) / 2 + i * spacing;
    const kind = r % 3;
    const p = kind === 0 ? P.beam : kind === 1 ? P.spot : P.wash;
    heads.push(F(p, [x, y - sec / 2, z], [180, 0, 0], tr.id));
    headKind.push(kind);
  }
}
for (const [x, z] of [[-trussLen / 2, zFront], [trussLen / 2, zFront], [-trussLen / 2, zBack], [trussLen / 2, zBack]]) S("truss-tower", [x, 0, z], { height: 8.8, section: "box40" });
S("truss", [-trussLen / 2, 8.6, (zFront + zBack) / 2], { length: zFront - zBack, section: "box30" }, [0, 90, 0]);
S("truss", [trussLen / 2, 8.6, (zFront + zBack) / 2], { length: zFront - zBack, section: "box30" }, [0, 90, 0]);

// other fixture kinds
const pars: Fixture[] = [];
for (let i = 0; i < 12; i++) pars.push(F(P.par, [-11 + i * 2, DECK, -11.3], [-12, 0, 0]));
const pix: Fixture[] = [];
for (let i = 0; i < 10; i++) pix.push(F(P.pixbar, [-7.2 + i * 1.6, DECK, -0.6], [-15, 0, 0]));
const wbars: Fixture[] = [];
for (let i = 0; i < 6; i++) wbars.push(F(P.washbar, [-11 + i * 4.4, 0, 3.6], [-30, 0, 0]));
const mats: Fixture[] = [];
for (let i = 0; i < 6; i++) mats.push(F(P.matrix, [-10 + i * 4, DECK + 0.4, -10.5], [90, 0, 0]));
const strobes: Fixture[] = [];
for (let i = 0; i < 6; i++) strobes.push(F(P.strobe, [-10 + i * 4, 7.6, zFront - 0.5], [100, 0, 0]));
const blinders: Fixture[] = [];
for (const [x, y] of [[-trussLen / 2 + 0.6, 3], [-trussLen / 2 + 0.6, 5], [trussLen / 2 - 0.6, 3], [trussLen / 2 - 0.6, 5]]) blinders.push(F(P.blinder, [x, y, zFront + 0.4], [90, 0, 0]));
const flowers: Fixture[] = [];
for (let i = 0; i < 4; i++) flowers.push(F(P.flower, [-9 + i * 6, DECK, -8], [0, 0, 0]));
const lasers: Fixture[] = [];
for (const x of [-6, -2, 2, 6]) lasers.push(F(P.laser, [x, DECK, -9.5], [80, 0, 0]));
const smokes = [F(P.smoke, [-6, DECK, -2], [0, 20, 0]), F(P.smoke, [6, DECK, -2], [0, -20, 0])];
const hazer = F(P.hazer, [10, 0, -12], [0, -30, 0]);
F(P.fan, [-10.5, DECK, -2.5], [0, 30, 0]);
const dimmers: Fixture[] = [];
for (let i = 0; i < 8; i++) dimmers.push(F(P.dimmer, [-7 + i * 2, 0.0, 5], [45, 0, 0]));
const scanners: Fixture[] = [];
for (let i = 0; i < 6; i++) scanners.push(F(P.scanner, [-12 + i * 4.8, DECK, -7], [-10, 0, 0]));
const generic = [F(P.generic, [12, DECK, -10], [-20, -30, 0])];
const screenFx = [screenC, screenL, screenR].map((s) => F(P.screen, s.transform.position, s.transform.rotation, s.id));

const show: Show = {
  format: "neveal3", version: 1, name: "viz demo", profiles: {}, fixtures, stage, groups: [], presets: [], cuelists: [], executors: [], launcher: [],
  media: [], mediaBanks: [], screenBanks: {}, outputs: [], pixelMaps: [],
  settings: { dmx: { outputs: [], rate: 40 }, haze: hazeLevel, bpm: 128, grandMaster: 1, quality, language: "en" },
};
const profiles = new Map(Object.values(P).map((p) => [p.id, p] as const));
const layout = buildLayout(fixtures, profiles);

// ------------------------------------------------------------------ viz

const canvas = document.getElementById("viz") as HTMLCanvasElement;
const hud = document.getElementById("hud") as HTMLDivElement;
let lastStats: VizStats | null = null;
const w = window as unknown as { __vizStats: unknown; __viz: unknown; __demo: unknown };
const viz = createVisualizer(canvas, {
  onStats: (s) => {
    lastStats = s;
    w.__vizStats = { ...s, n: N, quality, fixtures: fixtures.length, elements: layout.elementCount };
    hud.textContent = `n=${N} heads  fixtures=${fixtures.length}  quality=${quality}\nfps ${s.fps.toFixed(1)}  cpu ${s.frameMs.toFixed(2)} ms  gpu ${s.gpuMs !== undefined ? s.gpuMs.toFixed(2) + " ms" : "n/a"}\nbeams ${s.beams}  draws ${s.drawCalls}  tris ${(s.triangles / 1000).toFixed(0)}k`;
  },
  onSelect: (ids, m) => {
    if (m === "replace") viz.setSelection(ids.fixtures, ids.stage);
  },
});
w.__viz = viz;
viz.setQuality(quality);
viz.setHaze(hazeLevel);
viz.setMode(mode);
viz.setShow(show, layout);
const cam = qs.get("cam");
if (cam) viz.setCameraPreset(cam as CameraPreset);
else {
  const pv = (k: string, d: Vec3): Vec3 => {
    const v = (qs.get(k) ?? "").split(",").map(Number);
    return v.length === 3 && v.every(Number.isFinite) ? (v as Vec3) : d;
  };
  viz.setCamera({ position: pv("pos", [16, 6.5, 30]), target: pv("tgt", [0, 5, -4]) });
}
if (qs.get("sel") === "1") viz.setSelection(heads.slice(0, 5).map((f) => f.id), [stage[1].id]);

// ------------------------------------------------------------------ synthetic visual state

const vis = new Float32Array(layout.elementCount * V_STRIDE);
const idx = (f: Fixture): number => layout.byId.get(f.id)!.elementBase * V_STRIDE;
const headIdx = Int32Array.from(heads.map(idx));
const hues = new Float32Array(3);

function hue(h: number, out: Float32Array): void {
  h = h - Math.floor(h);
  const r = Math.abs(h * 6 - 3) - 1, g = 2 - Math.abs(h * 6 - 2), b = 2 - Math.abs(h * 6 - 4);
  out[0] = Math.min(1, Math.max(0, r));
  out[1] = Math.min(1, Math.max(0, g));
  out[2] = Math.min(1, Math.max(0, b));
  // saturate towards stage-typical colours
  const m = Math.max(out[0], out[1], out[2]);
  for (let i = 0; i < 3; i++) out[i] = (out[i] / m) ** 1.6;
}

function setBase(o: number, I: number, r: number, g: number, b: number): void {
  vis[o + V.Intensity] = I;
  vis[o + V.R] = r;
  vis[o + V.G] = g;
  vis[o + V.B] = b;
  vis[o + V.PTSpeed] = 1;
  vis[o + V.Iris] = 1;
  vis[o + V.Focus] = 0.5;
}

function drive(t: number): void {
  const beat = t * (128 / 60);
  const scene = Math.floor(t / 12) % 4; // looks change every 12 s
  // moving heads
  if (on("heads")) for (let i = 0; i < headIdx.length; i++) {
    const o = headIdx[i];
    const k = headKind[i];
    const ph = i * 0.21;
    hue(scene * 0.25 + (k === 2 ? 0.5 : 0) + Math.sin(t * 0.07 + i * 0.013) * 0.08, hues);
    // chases: a travelling wave over the rig so not everything is at full at once
    const row = Math.floor(i / perRow), col = i % perRow;
    let I = Math.max(0, Math.sin(beat * Math.PI * 0.25 - col * 0.18 + row * 0.9)) ** 2;
    if (k === 0) I = Math.max(I, 0.35);
    if (full) I = 1;
    setBase(o, I, hues[0], hues[1], hues[2]);
    // hung heads: negative tilt = towards the audience (+Z), positive = upstage
    const sweep = scene === 1 ? 45 : 28;
    vis[o + V.Pan] = Math.sin(t * 0.45 + ph) * sweep + (i % 2 ? 12 : -12);
    vis[o + V.Tilt] = (scene === 2 ? -95 : -42) + Math.cos(t * 0.45 + ph) * (scene === 2 ? 30 : 22);
    vis[o + V.BeamAngle] = k === 0 ? 2.2 : k === 1 ? 16 : 26;
    vis[o + V.Frost] = k === 2 ? 0.35 : 0;
    vis[o + V.GoboHash] = k === 1 ? 1 + ((Math.floor(t / 6) + (i % 3)) % 15) : k === 0 && scene === 3 ? 3 : 0;
    vis[o + V.GoboRot] = k === 1 ? 0.25 : 0;
    vis[o + V.PrismFacets] = (k === 0 && (scene === 2 || scene === 3)) || (k === 1 && scene === 1) ? 3 : 0;
    vis[o + V.PrismRot] = 0.3;
    vis[o + V.StrobeHz] = scene === 3 && k === 2 && Math.floor(beat / 8) % 2 === 1 ? 12 : 0;
    vis[o + V.StrobeMode] = 1;
  }
  // pars on the back deck (uplight the wall)
  if (on("pars")) for (let i = 0; i < pars.length; i++) {
    hue(0.6 + i * 0.03 + t * 0.02, hues);
    setBase(idx(pars[i]), 0.9, hues[0], hues[1], hues[2]);
  }
  // pixel bars: chase per pixel
  if (on("pix")) for (let i = 0; i < pix.length; i++) {
    const base = layout.byId.get(pix[i].id)!.elementBase;
    setBase(base * V_STRIDE, 1, 1, 1, 1);
    for (let p = 0; p < 12; p++) {
      const o = (base + 1 + p) * V_STRIDE;
      const x = i * 12 + p;
      const v = Math.max(0, Math.sin(x * 0.25 - t * 6)) ** 3;
      hue(0.0 + x * 0.008 + t * 0.05, hues);
      setBase(o, v, hues[0], hues[1], hues[2]);
    }
  }
  if (on("wbars")) for (let i = 0; i < wbars.length; i++) {
    hue(0.75 + i * 0.05, hues);
    setBase(idx(wbars[i]), 0.6 + 0.4 * Math.sin(t + i), hues[0], hues[1], hues[2]);
  }
  if (on("mats")) for (let i = 0; i < mats.length; i++) {
    const base = layout.byId.get(mats[i].id)!.elementBase;
    setBase(base * V_STRIDE, 1, 1, 1, 1);
    for (let p = 0; p < 25; p++) {
      const x = p % 5, y = Math.floor(p / 5);
      const v = 0.5 + 0.5 * Math.sin(x * 1.1 + y * 0.7 - t * 3 + i);
      setBase((base + 1 + p) * V_STRIDE, v * v, 1, 0.55 + 0.45 * v, 0.2);
    }
  }
  const burst = Math.floor(beat / 16) % 2 === 1;
  if (on("strobes")) for (let i = 0; i < strobes.length; i++) {
    const o = idx(strobes[i]);
    setBase(o, burst ? 1 : 0, 1, 1, 1);
    vis[o + V.StrobeHz] = burst ? 10 : 0;
    vis[o + V.StrobeMode] = 2;
  }
  if (on("blinders")) for (let i = 0; i < blinders.length; i++) {
    const base = layout.byId.get(blinders[i].id)!.elementBase;
    const hit = (beat % 4) < 0.5 ? 1 : 0;
    setBase(base * V_STRIDE, 1, 1, 0.8, 0.5);
    setBase((base + 1) * V_STRIDE, hit, 1, 0.75, 0.45);
    setBase((base + 2) * V_STRIDE, hit, 1, 0.75, 0.45);
  }
  if (on("flowers")) for (let i = 0; i < flowers.length; i++) {
    const o = idx(flowers[i]);
    hue(i * 0.25 + t * 0.03, hues);
    setBase(o, 0.9, hues[0], hues[1], hues[2]);
    vis[o + V.PanCont] = 0.12 * (i % 2 ? 1 : -1);
  }
  if (on("lasers")) for (let i = 0; i < lasers.length; i++) {
    const o = idx(lasers[i]);
    const on = scene !== 0 || i < 2;
    setBase(o, on ? 1 : 0, i % 2 ? 0.1 : 0.0, 1, i % 2 ? 0.2 : 0.1);
    vis[o + V.Macro] = 1 + ((Math.floor(t / 6) + i) % 4);
    vis[o + V.FxSize] = 0.4 + 0.3 * Math.sin(t * 0.3 + i);
    vis[o + V.FxRot] = 0.15 * (i % 2 ? 1 : -1);
    vis[o + V.MacroSpeed] = 0.4;
  }
  if (on("smoke")) for (let i = 0; i < smokes.length; i++) {
    const o = idx(smokes[i]);
    vis[o + V.Fog] = smokeOn && (t % 14) < 3.5 ? 1 : 0;
  }
  vis[idx(hazer) + V.Fog] = 0.5;
  vis[idx(hazer) + V.Fan] = 0.5;
  if (on("dimmers")) for (let i = 0; i < dimmers.length; i++) setBase(idx(dimmers[i]), 0.5 + 0.5 * Math.sin(t * 1.5 + i * 0.8), 1, 0.85, 0.6);
  if (on("scanners")) for (let i = 0; i < scanners.length; i++) {
    const o = idx(scanners[i]);
    hue(0.15 + i * 0.1, hues);
    setBase(o, 1, hues[0], hues[1], hues[2]);
    vis[o + V.Pan] = Math.sin(t * 1.2 + i) * 60;
    vis[o + V.Tilt] = 25 + Math.sin(t * 0.8 + i * 0.5) * 15;
    vis[o + V.BeamAngle] = 12;
    vis[o + V.GoboHash] = 1 + (i % 15);
  }
  if (on("generic")) setBase(idx(generic[0]), 0.8, 0.9, 0.4, 1);
  if (on("screens")) for (const f of screenFx) setBase(idx(f), 1, 1, 1, 1);
}

const start = performance.now();
function tick(): void {
  const t = freeze ? t0 : t0 + (performance.now() - start) / 1000;
  drive(t);
  viz.pushVisual(vis, t);
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// keyboard: presets / modes / quality
const presets: CameraPreset[] = ["perspective", "top", "front", "side", "audience", "fixture-pov"];
const qualities = ["low", "medium", "high", "ultra"] as const;
let qi = qualities.indexOf(quality);
const modes = ["build", "program", "show"] as const;
let mi = modes.indexOf(mode);
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  const d = parseInt(e.key, 10);
  if (d >= 1 && d <= 6) viz.setCameraPreset(presets[d - 1], heads[0]?.id);
  if (e.key === "m") {
    mi = (mi + 1) % modes.length;
    viz.setMode(modes[mi]);
  }
  if (e.key === "g") viz.setTool("move");
  if (e.key === "Escape") viz.setTool("select");
  if (e.key === "q" && e.ctrlKey) {
    qi = (qi + 1) % qualities.length;
    viz.setQuality(qualities[qi]);
  }
});
w.__demo = { show, layout, stats: () => lastStats };
