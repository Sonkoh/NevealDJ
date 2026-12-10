/**
 * Media dev harness: runs the media engine standalone with a fake host (stub visualizer that shows the
 * screen canvases, fake engine feeding screen fixture values, pixel-map messages drawn as swatches),
 * plus the media workspace panels (?ui=1). Open /src/media/dev/index.html through vite.
 */
import { createRoot } from "react-dom/client";
import "../../styles/tokens.css";
import { A, L_STRIDE, V_STRIDE } from "../../core/attributes.ts";
import { buildLayout, type PatchLayout } from "../../core/layout.ts";
import { BUILTIN_PROFILES } from "../../core/profile/builtin.ts";
import { parseOfl } from "../../core/profile/ofl.ts";
import type { FixtureProfile } from "../../core/profile/types.ts";
import type { Fixture, MediaItem, PixelMap, Show, StageObject } from "../../show/types.ts";
import type { ToEngine } from "../../engine/protocol.ts";
import type { Visualizer } from "../../viz/api.ts";
import { createEmptyShow } from "../../show/defaults.ts";
import { useApp } from "../../app/store.ts";
import { useLive } from "../../app/engineBridge.ts";
import { createMediaEngine } from "../MediaEngine.ts";
import { defaultParams, GENERATOR_BY_ID } from "../generators.ts";
import type { MediaBankEx, ScreenOutputEx } from "../model.ts";
import { getMediaControl } from "../registry.ts";

// whatever shell styles exist (app.css may not exist yet while modules are developed in parallel)
import.meta.glob("../../styles/*.css", { eager: true });

const params = new URLSearchParams(location.search);
const id = (s: string) => s;

function gen(idn: string, g: string, name: string, p: Record<string, number | string> = {}): MediaItem {
  return { id: idn, name, kind: "generator", generator: g, params: { ...defaultParams(GENERATOR_BY_ID.get(g)!), ...p } };
}

function testImage(): string {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 360;
  const x = c.getContext("2d")!;
  const cols = ["#fff", "#ff0", "#0ff", "#0f0", "#f0f", "#f00", "#00f", "#000"];
  cols.forEach((col, i) => {
    x.fillStyle = col;
    x.fillRect((i * 640) / 8, 0, 80, 260);
  });
  x.fillStyle = "#222";
  x.fillRect(0, 260, 640, 100);
  x.fillStyle = "#fff";
  x.font = "bold 48px sans-serif";
  x.fillText("TEST IMG", 200, 330);
  return c.toDataURL("image/png");
}

const scr = (sid: string, name: string, pos: [number, number, number], w: number, h: number, pitch = 3.9): StageObject => ({
  id: sid,
  type: "screen",
  name,
  transform: { position: pos, rotation: [0, 0, 0] },
  params: { w, h, pixelPitch: pitch, curvature: 0 },
});

function makeShow(): Show {
  const s = createEmptyShow("media dev");
  const media: MediaItem[] = [
    gen("plasma", "plasma", "Plasma"),
    gen("bars", "bars", "Bars", { speed: 0.6, count: 5 }),
    { id: "img", name: "Test image", kind: "image", src: testImage() },
    gen("tunnel", "tunnel", "Tunnel"),
    gen("marquee", "marquee", "Marquee", { text: "NEVEAL 3 ★ MEDIA", bgAlpha: 0, size: 0.28, posY: 0.18 }),
    gen("spectrum", "spectrum", "Spectrum"),
    gen("stars", "starfield", "Stars"),
    gen("checker", "checker", "Checker", { color2: "#808080" }),
    gen("clock", "clock", "Clock"),
    gen("strobe", "strobe", "BPM strobe"),
    gen("clouds", "clouds", "Clouds"),
    gen("pulse", "pulse", "Pulse"),
    gen("gradient", "gradient", "Gradient", { speed: 0.3 }),
    gen("solid", "solid", "Solid"),
  ];
  const bankA: MediaBankEx = {
    id: "bankA",
    name: "Center",
    clips: ["plasma", "bars", "img", "tunnel", "clouds"],
    layers: [
      { id: "base", source: "clip", blend: "normal", opacity: 1, fx: "none", fxAmount: 0, fit: "cover", enabled: true },
      { id: "ov", source: "marquee", blend: "normal", opacity: 1, fx: "none", fxAmount: 0, fit: "cover", enabled: true },
    ],
    fx: "kaleido",
    fxAmount: 0,
    crossfade: 0.6,
  };
  const bankB: MediaBankEx = { id: "bankB", name: "Left", clips: ["spectrum"], layers: [{ id: "base", source: "clip", blend: "normal", opacity: 1, fx: "rgbsplit", fxAmount: 0.6, fit: "cover", enabled: true }], fx: "mirror", fxAmount: 1 };
  const bankC: MediaBankEx = {
    id: "bankC",
    name: "Right",
    clips: ["stars"],
    layers: [
      { id: "base", source: "clip", blend: "normal", opacity: 1, fx: "none", fxAmount: 0, fit: "cover", enabled: true },
      { id: "m", source: "checker", blend: "multiply", opacity: 0.8, fx: "pixelate", fxAmount: 0.3, fit: "cover", enabled: true },
      { id: "c", source: "clock", blend: "add", opacity: 1, fx: "edge", fxAmount: 0.0, fit: "cover", enabled: true },
    ],
  };
  const fixtures: Fixture[] = [
    { id: "fxA", fid: 901, name: "Center", profileId: "neveal:led-screen", mode: "7ch", universe: 0, address: 1, transform: { position: [0, 3, -5], rotation: [0, 0, 0] }, parentId: "scrA" },
  ];
  // 8 pixel bars in front of screen A (12 px each), plus a 5x5 matrix grid of 4 fixtures
  for (let i = 0; i < 8; i++)
    fixtures.push({ id: "bar" + i, fid: 100 + i, name: "Bar " + (i + 1), profileId: "neveal:pixel-bar-12", mode: "", universe: 1, address: 1 + i * 36, transform: { position: [0, 1 + i * 0.6, -4], rotation: [0, 0, 0] } });
  const many = Number(params.get("many") ?? 0);
  for (let i = 0; i < many; i++)
    fixtures.push({ id: "m" + i, fid: 1000 + i, name: "M " + i, profileId: "neveal:pixel-bar-12", mode: "", universe: 2 + Math.floor(i / 14), address: 1, transform: { position: [((i % 20) - 10) * 0.8, 1 + Math.floor(i / 20) * 0.3, -3], rotation: [0, 0, 0] } });
  const profiles: Record<string, unknown> = {};
  for (const pid of ["neveal:led-screen", "neveal:pixel-bar-12"]) profiles[pid] = BUILTIN_PROFILES[pid];
  const maps: PixelMap[] = [{ id: "pm1", name: "Bars", source: { kind: "screen", screenId: "scrA" }, fixtureIds: fixtures.filter((f) => f.id.startsWith("bar")).map((f) => f.id), projection: "front", rect: [-0.6, 0.9, 0.6, 5.5], intensity: 1, enabled: true }];
  if (many) maps.push({ id: "pm2", name: "Many", source: { kind: "media", mediaId: "spectrum" }, fixtureIds: fixtures.filter((f) => f.id.startsWith("m")).map((f) => f.id), projection: "front", rect: [-9, 0.5, 9, 8], intensity: 1, enabled: true });
  const out: ScreenOutputEx = { id: "out1", name: "LED processor", screenIds: ["scrA", "scrB", "scrC"], width: 1920, height: 1080, enabled: true };
  return {
    ...s,
    profiles,
    fixtures,
    stage: [...s.stage, scr("scrA", "Center", [0, 3, -5], 8, 4.5), scr("scrB", "Left", [-7, 3, -4], 3.2, 4.8), scr("scrC", "Right", [7, 3, -4], 3.2, 4.8)],
    media,
    mediaBanks: [bankA, bankB, bankC],
    screenBanks: { scrA: "bankA", scrB: "bankB", scrC: "bankC" },
    outputs: [out],
    pixelMaps: maps,
  };
}

/** ?gallery=1: one small screen per generator and one per FX (on plasma) */
function makeGallery(): Show {
  const s = makeShow();
  const stage: StageObject[] = [s.stage[0]];
  const banks: MediaBankEx[] = [];
  const screenBanks: Record<string, string> = {};
  const add = (sid: string, name: string, clip: string, fx: string, extra?: MediaBankEx["layers"]) => {
    stage.push(scr(sid, name, [0, 0, 0], 3.2, 1.8, 10));
    banks.push({ id: "b" + sid, name, clips: [clip], layers: [{ id: "base", source: "clip", blend: "normal", opacity: 1, fx: "none", fxAmount: 0, fit: "cover", enabled: true }, ...(extra ?? [])], fx, fxAmount: 0.7 });
    screenBanks[sid] = "b" + sid;
  };
  for (const m of s.media) add("g_" + m.id, m.name, m.id, "none");
  for (const f of ["hue", "kaleido", "mirror", "pixelate", "rgbsplit", "strobe", "invert", "blur", "edge"]) add("f_" + f, "fx " + f, "img", f);
  for (const b of ["normal", "add", "multiply", "screen"] as const)
    add("l_" + b, "blend " + b, "img", "none", [{ id: "o", source: "pulse", blend: b, opacity: 0.8, fx: "none", fxAmount: 0, fit: "cover", enabled: true }]);
  return { ...s, stage, mediaBanks: banks, screenBanks, fixtures: s.fixtures.filter((f) => f.id !== "fxA"), pixelMaps: [], outputs: [] };
}

const show = params.get("gallery") === "1" ? makeGallery() : makeShow();
useApp.getState().loadShow(show);
const profMap = new Map<string, FixtureProfile>();
for (const [pid, raw] of Object.entries(show.profiles)) profMap.set(pid, parseOfl(pid, raw));
// fill modes
const fixtures = show.fixtures.map((f) => ({ ...f, mode: f.mode || profMap.get(f.profileId)!.modes[0].name }));
let layout: PatchLayout = buildLayout(fixtures, profMap);
useLive.setState({ layout });

// ---------------------------------------------------------------- stub visualizer
const screensDiv = document.getElementById("screens")!;
const vizSources = new Map<string, HTMLCanvasElement>();
const viz = {
  setScreenSource(sid: string, src: TexImageSource | null) {
    const prev = vizSources.get(sid);
    if (src && src instanceof HTMLCanvasElement) {
      if (prev === src) return;
      vizSources.set(sid, src);
      const box = document.createElement("div");
      box.className = "scr";
      box.id = "scr-" + sid;
      const label = document.createElement("div");
      label.textContent = sid + " (" + src.width + "×" + src.height + ")";
      const hh = params.get("gallery") === "1" ? 120 : 260;
      src.style.width = Math.round((src.width / src.height) * hh) + "px";
      src.style.height = hh + "px";
      box.append(label, src);
      document.getElementById("scr-" + sid)?.remove();
      screensDiv.append(box);
    } else if (!src) {
      vizSources.delete(sid);
      document.getElementById("scr-" + sid)?.remove();
    }
  },
} as unknown as Visualizer;

// ---------------------------------------------------------------- pixel-map display
const pixCanvas = document.createElement("canvas");
pixCanvas.width = 96;
pixCanvas.height = 8;
pixCanvas.style.width = "480px";
pixCanvas.style.height = "200px";
const pixLabel = document.createElement("div");
document.getElementById("pix")!.append(pixLabel, pixCanvas);
const pctx = pixCanvas.getContext("2d")!;
let pmCount = 0;
let pmLast = 0;
let pmRate = 0;
const sent: { t: string; n?: number }[] = [];

function sendToEngine(msg: ToEngine, _transfer?: Transferable[]): void {
  sent.push({ t: msg.t, n: msg.t === "pixelmap" ? msg.elems.length : undefined });
  if (sent.length > 200) sent.shift();
  if (msg.t === "pixelmap") {
    pmCount++;
    // draw bars: element -> (bar index, pixel) via layout
    const img = pctx.createImageData(96, 8);
    for (let i = 0; i < msg.elems.length; i++) {
      const e = msg.elems[i];
      const fx = layout.fixtures[layout.elementFixture[e]];
      if (!fx.id.startsWith("bar")) continue;
      const bar = Number(fx.id.slice(3));
      const px = e - fx.elementBase - 1;
      const toS = (v: number) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
      for (let k = 0; k < 8; k++) {
        const o = ((7 - bar) * 96 + px * 8 + k) * 4;
        img.data[o] = toS(msg.rgb[i * 3]);
        img.data[o + 1] = toS(msg.rgb[i * 3 + 1]);
        img.data[o + 2] = toS(msg.rgb[i * 3 + 2]);
        img.data[o + 3] = 255;
      }
    }
    pctx.putImageData(img, 0, 0);
  } else if (msg.t === "prog.set") {
    // emulate the programmer for the screen fixture
    for (let i = 0; i < msg.elems.length; i++) overrides.set(msg.elems[i] * L_STRIDE + msg.attr, msg.values[i]);
  }
}
const overrides = new Map<number, number>();
let costSum = 0;
let costN = 0;

const engine = createMediaEngine({
  viz,
  sendToEngine,
  getShow: () => useApp.getState().show,
  subscribeShow: (cb) => useApp.subscribe((s, p) => s.show !== p.show && cb(s.show)),
  getLayout: () => layout,
});
useApp.subscribe((s, p) => {
  if (s.show.fixtures !== p.show.fixtures) {
    layout = buildLayout(s.show.fixtures.map((f) => ({ ...f, mode: f.mode || profMap.get(f.profileId)!.modes[0].name })), profMap);
    useLive.setState({ layout });
  }
});

// ---------------------------------------------------------------- fake engine: screen fixture values
const auto = params.get("auto") !== "0";
const fxDrive = Number(params.get("fx") ?? 0);
let logical = new Float32Array(layout.elementCount * L_STRIDE);
let visual = new Float32Array(layout.elementCount * V_STRIDE);
const t0 = performance.now();
const elemA = layout.byId.get("fxA")?.elementBase ?? 0;
const harness = { clip: 1, dimmer: 1, r: 1, g: 1, b: 1, speed: 1, fx: fxDrive };
setInterval(() => {
  if (logical.length !== layout.elementCount * L_STRIDE) {
    logical = new Float32Array(layout.elementCount * L_STRIDE);
    visual = new Float32Array(layout.elementCount * V_STRIDE);
  }
  const t = (performance.now() - t0) / 1000;
  const o = elemA * L_STRIDE;
  if (auto) harness.clip = 1 + (Math.floor(t / 3) % 5);
  logical[o + A.Dimmer] = harness.dimmer;
  logical[o + A.ColorR] = harness.r;
  logical[o + A.ColorG] = harness.g;
  logical[o + A.ColorB] = harness.b;
  logical[o + A.MediaClip] = harness.clip;
  logical[o + A.MediaSpeed] = harness.speed;
  logical[o + A.MediaFx] = harness.fx;
  for (const [k, v] of overrides) if (k < logical.length) logical[k] = v;
  const c0 = performance.now();
  engine.onFrame(logical, visual, layout);
  costSum += performance.now() - c0;
  costN++;
  const now = performance.now();
  if (now - pmLast > 1000) {
    pmRate = (pmCount * 1000) / (now - pmLast);
    pmCount = 0;
    pmLast = now;
    const st = getMediaControl()?.stats();
    document.getElementById("bar")!.textContent = `clip ${harness.clip} · pixelmap msgs/s ${pmRate.toFixed(1)} · ${st ? `${st.rendered}/${st.screens} rendered, ${st.pixels} px, ${st.fps.toFixed(0)} fps, tick ${st.ms.toFixed(2)} ms` : ""} · onFrame avg ${(costSum / Math.max(1, costN)).toFixed(2)} ms`;
    costSum = 0;
    costN = 0;
  }
}, 1000 / 60);

pixLabel.textContent = "pixel map: 8 bars × 12 px sampled from screen Center (top row = top bar)";
(window as unknown as Record<string, unknown>).__media = { harness, engine, sent, overrides, useApp, layout: () => layout, control: getMediaControl };

// ---------------------------------------------------------------- workspace panels (optional)
if (params.get("ui") === "1") {
  void (async () => {
    const { MediaWorkspace } = await import("../ui/MediaWorkspace.tsx");
    const uiDiv = document.getElementById("ui")!;
    const L = MediaWorkspace.left!;
    const R = MediaWorkspace.right!;
    const B = MediaWorkspace.bottom!;
    const mk = () => document.createElement("div");
    const l = mk(), c = mk(), r = mk(), b = mk();
    c.style.background = "#08090b";
    r.style.gridRow = "1 / span 2";
    r.style.gridColumn = "3";
    b.style.gridColumn = "1 / span 2";
    uiDiv.append(l, c, r, b);
    createRoot(l).render(<L />);
    createRoot(r).render(<R />);
    createRoot(b).render(<B />);
  })();
} else document.getElementById("ui")!.remove();
void id;
