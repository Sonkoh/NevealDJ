/**
 * Effect templates for the FX gallery. Uses the engine's `EFFECT_TEMPLATES` (src/engine/templates.ts)
 * when present (resolved with an eager glob so this module still builds if it is missing), and
 * falls back to a local set with the same shape.
 */
import { A } from "../../../core/attributes.ts";
import type { AttrFamily } from "../../../core/attributes.ts";
import type { EffectInstance, EffectLayer, Waveform } from "../../../show/types.ts";
import { uid } from "../../../show/defaults.ts";
import { t } from "../../../i18n/index.ts";

export interface EffectTemplate {
  id: string;
  nameKey: string;
  family: AttrFamily;
  make(fixtureIds: string[]): EffectInstance;
}

const mods = import.meta.glob<{ EFFECT_TEMPLATES?: EffectTemplate[] }>("../../../engine/templates.ts", { eager: true });

function layer(attr: number, wave: Waveform, extra: Partial<EffectLayer> = {}): EffectLayer {
  return { attr, wave, mode: "abs", low: 0, high: 1, size: 0, phase: 0, duty: 0.5, ...extra };
}

function fx(id: string, name: string, ids: string[], layers: EffectLayer[], o: Partial<EffectInstance> = {}): EffectInstance {
  return {
    id: uid(),
    name,
    templateId: id,
    fixtureIds: ids.slice(),
    layers,
    rate: { mode: "hz", hz: 0.5, beats: 4 },
    spread: { mode: "order", phaseStart: 0, phaseEnd: 360, blocks: 1, groups: 0, wings: 0 },
    size: 1,
    fade: 0.5,
    ...o,
  };
}

const RAINBOW: [number, number, number][] = [[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1], [1, 0, 1]];

const LOCAL: { id: string; family: AttrFamily; build: (ids: string[], name: string) => EffectInstance }[] = [
  { id: "circle", family: "position", build: (ids, n) => fx("circle", n, ids, [layer(A.Pan, "sine", { mode: "rel", size: 40 }), layer(A.Tilt, "sine", { mode: "rel", size: 40, phase: 90 })], { rate: { mode: "hz", hz: 0.3, beats: 8 } }) },
  { id: "figure8", family: "position", build: (ids, n) => fx("figure8", n, ids, [layer(A.Pan, "sine", { mode: "rel", size: 50 }), layer(A.Tilt, "sine", { mode: "rel", size: 25, phase: 90 })], { rate: { mode: "hz", hz: 0.25, beats: 8 } }) },
  { id: "panSweep", family: "position", build: (ids, n) => fx("panSweep", n, ids, [layer(A.Pan, "sine", { mode: "rel", size: 90 })], { rate: { mode: "hz", hz: 0.2, beats: 8 } }) },
  { id: "tiltWave", family: "position", build: (ids, n) => fx("tiltWave", n, ids, [layer(A.Tilt, "sine", { mode: "rel", size: 50 })], { rate: { mode: "hz", hz: 0.3, beats: 8 } }) },
  { id: "ballyhoo", family: "position", build: (ids, n) => fx("ballyhoo", n, ids, [layer(A.Pan, "smooth-random", { mode: "rel", size: 120 }), layer(A.Tilt, "smooth-random", { mode: "rel", size: 60, phase: 137 })], { rate: { mode: "hz", hz: 0.6, beats: 2 }, spread: { mode: "random", phaseStart: 0, phaseEnd: 360, blocks: 1, groups: 0, wings: 0 } }) },
  { id: "dimmerChase", family: "intensity", build: (ids, n) => fx("dimmerChase", n, ids, [layer(A.Dimmer, "square", { duty: 0.3 })], { rate: { mode: "bpm", hz: 1, beats: 2 } }) },
  { id: "dimmerSine", family: "intensity", build: (ids, n) => fx("dimmerSine", n, ids, [layer(A.Dimmer, "sine")], { rate: { mode: "hz", hz: 0.5, beats: 4 } }) },
  { id: "dimmerRandom", family: "intensity", build: (ids, n) => fx("dimmerRandom", n, ids, [layer(A.Dimmer, "random")], { rate: { mode: "bpm", hz: 2, beats: 1 }, spread: { mode: "random", phaseStart: 0, phaseEnd: 360, blocks: 1, groups: 0, wings: 0 } }) },
  { id: "flyOut", family: "intensity", build: (ids, n) => fx("flyOut", n, ids, [layer(A.Dimmer, "saw")], { rate: { mode: "bpm", hz: 1, beats: 4 }, spread: { mode: "order", phaseStart: 0, phaseEnd: 360, blocks: 1, groups: 0, wings: 2 } }) },
  { id: "rainbow", family: "color", build: (ids, n) => fx("rainbow", n, ids, [layer(A.ColorR, "saw", { colors: RAINBOW, colorFade: true })], { rate: { mode: "hz", hz: 0.1, beats: 16 } }) },
  { id: "colorChase", family: "color", build: (ids, n) => fx("colorChase", n, ids, [layer(A.ColorR, "step", { colors: [[1, 0, 0], [0, 0, 1], [1, 1, 1]], colorFade: false })], { rate: { mode: "bpm", hz: 1, beats: 4 } }) },
  { id: "strobeRandom", family: "beam", build: (ids, n) => fx("strobeRandom", n, ids, [layer(A.Dimmer, "pulse", { duty: 0.1 })], { rate: { mode: "hz", hz: 6, beats: 0.5 }, spread: { mode: "random", phaseStart: 0, phaseEnd: 360, blocks: 1, groups: 0, wings: 0 } }) },
  { id: "zoomPulse", family: "beam", build: (ids, n) => fx("zoomPulse", n, ids, [layer(A.Zoom, "sine", { low: 5, high: 40 })], { rate: { mode: "bpm", hz: 1, beats: 2 } }) },
];

export function templateName(tp: { id: string; nameKey: string }): string {
  const s = t(tp.nameKey);
  if (s !== tp.nameKey) return s;
  const s2 = t("prog.tpl." + tp.id);
  if (s2 !== "prog.tpl." + tp.id) return s2;
  return tp.id.replace(/[-_]/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}

function localTemplates(): EffectTemplate[] {
  return LOCAL.map((l) => {
    const tp: EffectTemplate = { id: l.id, nameKey: "prog.tpl." + l.id, family: l.family, make: (ids) => l.build(ids, templateName(tp)) };
    return tp;
  });
}

export function getTemplates(): EffectTemplate[] {
  for (const k in mods) {
    const list = mods[k].EFFECT_TEMPLATES;
    if (list && list.length) return list;
  }
  return localTemplates();
}
