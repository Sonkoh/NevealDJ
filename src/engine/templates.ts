/**
 * Effect templates: ready-made `EffectInstance`s with good defaults. `make(fixtureIds)` returns a
 * fresh instance (new id) targeting the given fixtures in order. Names are i18n keys (`fx.*`),
 * registered for es/en in ./i18n.ts (imported here for its side effect; UI-side module only —
 * the worker never imports templates).
 */
import { A } from "../core/attributes.ts";
import type { AttrFamily } from "../core/attributes.ts";
import type { EffectInstance, EffectLayer, SpreadMode, Waveform } from "../show/types.ts";
import "./i18n.ts";

export interface EffectTemplate {
  id: string;
  nameKey: string;
  family: AttrFamily;
  make(fixtureIds: string[]): EffectInstance;
}

const uid = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : "fx-" + Math.random().toString(36).slice(2) + Date.now().toString(36);

function layer(attr: number, wave: Waveform, mode: "abs" | "rel", opts: Partial<EffectLayer> = {}): EffectLayer {
  return { attr, wave, mode, low: 0, high: 1, size: 0, phase: 0, duty: 0.5, ...opts };
}

interface Opts {
  hz?: number;
  spread?: SpreadMode;
  phaseStart?: number;
  phaseEnd?: number;
  wings?: number;
  perElement?: boolean;
  fade?: number;
}

function tpl(id: string, family: AttrFamily, layers: () => EffectLayer[], o: Opts = {}): EffectTemplate {
  const nameKey = "fx." + id;
  return {
    id,
    nameKey,
    family,
    make(fixtureIds: string[]): EffectInstance {
      return {
        id: uid(),
        name: nameKey,
        templateId: id,
        fixtureIds: fixtureIds.slice(),
        perElement: o.perElement ?? false,
        layers: layers(),
        rate: { mode: "hz", hz: o.hz ?? 0.5, beats: 4 },
        spread: {
          mode: o.spread ?? "order",
          phaseStart: o.phaseStart ?? 0,
          phaseEnd: o.phaseEnd ?? 360,
          blocks: 1,
          groups: 0,
          wings: o.wings ?? 0,
        },
        size: 1,
        fade: o.fade ?? 1,
      };
    },
  };
}

const RAINBOW: [number, number, number][] = [
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 1, 1],
  [0, 0, 1],
  [1, 0, 1],
];

export const EFFECT_TEMPLATES: EffectTemplate[] = [
  // ---- position
  tpl("circle", "position", () => [layer(A.Pan, "sine", "rel", { size: 60 }), layer(A.Tilt, "cosine", "rel", { size: 60 })], { hz: 0.25 }),
  tpl("figure8", "position", () => [layer(A.Pan, "sine", "rel", { size: 90 }), layer(A.Tilt, "sine", "rel", { size: 50, freq: 2 })], { hz: 0.2 }),
  tpl("panSweep", "position", () => [layer(A.Pan, "sine", "rel", { size: 120 })], { hz: 0.2, phaseEnd: 0 }),
  tpl("tiltSweep", "position", () => [layer(A.Tilt, "sine", "rel", { size: 70 })], { hz: 0.25, phaseEnd: 0 }),
  tpl("tiltWave", "position", () => [layer(A.Tilt, "sine", "rel", { size: 60 })], { hz: 0.3 }),
  tpl("ballyhoo", "position", () => [layer(A.Pan, "smooth-random", "rel", { size: 140 }), layer(A.Tilt, "smooth-random", "rel", { size: 80, phase: 90 })], { hz: 0.6, spread: "random" }),
  tpl("flyOut", "position", () => [layer(A.Tilt, "ramp", "rel", { size: 90 }), layer(A.Pan, "triangle", "rel", { size: 60 })], { hz: 0.5, wings: 2, phaseEnd: 180 }),
  // ---- intensity
  tpl("dimmerSine", "intensity", () => [layer(A.Dimmer, "sine", "abs")], { hz: 0.5 }),
  tpl("dimmerChase", "intensity", () => [layer(A.Dimmer, "square", "abs", { duty: 0.25 })], { hz: 1 }),
  tpl("dimmerRandom", "intensity", () => [layer(A.Dimmer, "random", "abs")], { hz: 2, spread: "random" }),
  tpl("dimmerPulse", "intensity", () => [layer(A.Dimmer, "pulse", "abs", { duty: 0.3 })], { hz: 1 }),
  tpl("strobeRandom", "intensity", () => [layer(A.Dimmer, "square", "abs", { duty: 0.08 })], { hz: 3, spread: "random", fade: 0 }),
  tpl("dimmerPerPixel", "intensity", () => [layer(A.Dimmer, "sine", "abs")], { hz: 0.8, perElement: true }),
  // ---- colour
  tpl("rainbow", "color", () => [layer(A.ColorR, "ramp", "abs", { colors: RAINBOW.map((c) => [...c] as [number, number, number]), colorFade: true })], { hz: 0.15 }),
  tpl("twoColorChase", "color", () => [layer(A.ColorR, "ramp", "abs", { colors: [[1, 0, 0], [0, 0, 1]], colorFade: false })], { hz: 0.5 }),
  tpl("colorFade", "color", () => [layer(A.ColorR, "ramp", "abs", { colors: [[1, 0, 0], [1, 0.45, 0], [1, 0, 1]], colorFade: true })], { hz: 0.1, phaseEnd: 0 }),
  tpl("pixelRainbow", "color", () => [layer(A.ColorR, "ramp", "abs", { colors: RAINBOW.map((c) => [...c] as [number, number, number]), colorFade: true })], { hz: 0.3, perElement: true }),
  // ---- beam / gobo
  tpl("zoomPulse", "beam", () => [layer(A.Zoom, "sine", "abs", { low: 8, high: 40 })], { hz: 0.4 }),
  tpl("irisPulse", "beam", () => [layer(A.Iris, "sine", "abs", { low: 0.2, high: 1 })], { hz: 0.5 }),
  tpl("goboRotate", "gobo", () => [layer(A.GoboRot, "sine", "abs", { low: -1, high: 1 })], { hz: 0.05, phaseEnd: 0 }),
  tpl("prismRotate", "beam", () => [layer(A.PrismRot, "sine", "abs", { low: -0.6, high: 0.6 })], { hz: 0.05, phaseEnd: 0 }),
];

export function findTemplate(id: string): EffectTemplate | undefined {
  return EFFECT_TEMPLATES.find((t) => t.id === id);
}
