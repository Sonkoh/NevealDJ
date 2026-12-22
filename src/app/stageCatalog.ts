/**
 * Stage object catalog for the builder: defaults, editable parameters and footprint sizes.
 * Param names follow src/show/types.ts StageObjectType comments (shared with the visualizer).
 */
import type { StageObject, StageObjectType, Vec3 } from "../show/types.ts";

export interface ParamDef {
  key: string;
  /** i18n key */
  label: string;
  kind: "num" | "int" | "select" | "bool";
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  options?: { value: string; label: string }[];
}

export interface StageTypeDef {
  type: StageObjectType;
  icon: string;
  /** i18n key of the type name */
  label: string;
  defaults: Record<string, number | string | boolean>;
  color: string;
  params: ParamDef[];
  /** default elevation (y) when placed on the ground (e.g. truss) */
  elevation?: number;
}

const M = "m";
export const TRUSS_SECTIONS = [
  { value: "box30", label: "Box 30" },
  { value: "box40", label: "Box 40" },
  { value: "tri30", label: "Tri 30" },
];

export function trussSectionSize(section: unknown): number {
  return section === "box40" ? 0.39 : 0.29;
}

export const STAGE_TYPES: Record<StageObjectType, StageTypeDef> = {
  floor: {
    type: "floor", icon: "floor", label: "stage.floor", color: "#1b1d22",
    defaults: { w: 20, d: 20 },
    params: [num("w", "param.width", 0.5, 0.5, 500), num("d", "param.depth", 0.5, 0.5, 500)],
  },
  deck: {
    type: "deck", icon: "deck", label: "stage.deck", color: "#2a2d35",
    defaults: { w: 2, d: 1, h: 1 },
    params: [num("w", "param.width", 0.1, 0.1, 100), num("d", "param.depth", 0.1, 0.1, 100), num("h", "param.height", 0.05, 0.05, 10)],
  },
  truss: {
    type: "truss", icon: "truss", label: "stage.truss", color: "#c9ccd2", elevation: 6,
    defaults: { length: 3, section: "box30" },
    params: [num("length", "param.length", 0.5, 0.25, 100), { key: "section", label: "param.section", kind: "select", options: TRUSS_SECTIONS }],
  },
  "truss-tower": {
    type: "truss-tower", icon: "tower", label: "stage.trussTower", color: "#c9ccd2",
    defaults: { height: 6, section: "box30" },
    params: [num("height", "param.height", 0.25, 0.5, 40), { key: "section", label: "param.section", kind: "select", options: TRUSS_SECTIONS }],
  },
  screen: {
    type: "screen", icon: "screen", label: "stage.screen", color: "#0d0f14", elevation: 1,
    defaults: { w: 4, h: 2.25, pixelPitch: 3.9, curvature: 0 },
    params: [num("w", "param.width", 0.25, 0.25, 100), num("h", "param.height", 0.25, 0.25, 50), num("pixelPitch", "param.pixelPitch", 0.1, 0.9, 40, "mm"), num("curvature", "param.curvature", 1, -180, 180, "°")],
  },
  wall: {
    type: "wall", icon: "wall", label: "stage.wall", color: "#23262e",
    defaults: { w: 6, h: 4, d: 0.2 },
    params: [num("w", "param.width", 0.1, 0.1, 200), num("h", "param.height", 0.1, 0.1, 50), num("d", "param.depth", 0.05, 0.02, 20)],
  },
  box: {
    type: "box", icon: "box", label: "stage.box", color: "#3a3f4a",
    defaults: { w: 1, h: 1, d: 1 },
    params: [num("w", "param.width", 0.05, 0.05, 100), num("h", "param.height", 0.05, 0.05, 100), num("d", "param.depth", 0.05, 0.05, 100)],
  },
  cylinder: {
    type: "cylinder", icon: "cylinder", label: "stage.cylinder", color: "#3a3f4a",
    defaults: { r: 0.5, h: 1 },
    params: [num("r", "param.radius", 0.05, 0.02, 50), num("h", "param.height", 0.05, 0.02, 100)],
  },
  stairs: {
    type: "stairs", icon: "stairs", label: "stage.stairs", color: "#2a2d35",
    defaults: { w: 1.2, d: 1.6, h: 1, steps: 5 },
    params: [num("w", "param.width", 0.1, 0.3, 20), num("d", "param.depth", 0.1, 0.3, 20), num("h", "param.height", 0.05, 0.1, 10), { key: "steps", label: "param.steps", kind: "int", step: 1, min: 1, max: 60 }],
  },
  person: {
    type: "person", icon: "person", label: "stage.person", color: "#59606e",
    defaults: { h: 1.75 },
    params: [num("h", "param.height", 0.05, 0.5, 2.5)],
  },
  crowd: {
    type: "crowd", icon: "crowd", label: "stage.crowd", color: "#3b404b",
    defaults: { w: 12, d: 8, density: 1.5 },
    params: [num("w", "param.width", 0.5, 1, 300), num("d", "param.depth", 0.5, 1, 300), num("density", "param.density", 0.1, 0.1, 5, "p/m²")],
  },
  "dj-booth": {
    type: "dj-booth", icon: "dj", label: "stage.djBooth", color: "#16181d",
    defaults: { w: 2.4, d: 0.9, h: 1.05 },
    params: [num("w", "param.width", 0.1, 0.5, 10), num("d", "param.depth", 0.05, 0.3, 5), num("h", "param.height", 0.05, 0.5, 2)],
  },
  speaker: {
    type: "speaker", icon: "speaker", label: "stage.speaker", color: "#121317",
    defaults: { h: 4, w: 0.8, d: 0.7 },
    params: [num("h", "param.height", 0.1, 0.3, 20), num("w", "param.width", 0.05, 0.2, 5), num("d", "param.depth", 0.05, 0.2, 5)],
  },
  area: {
    type: "area", icon: "target", label: "stage.area", color: "#ff9f0a",
    defaults: { w: 12, d: 12, h: 5 },
    params: [num("w", "param.width", 0.5, 1, 500), num("d", "param.depth", 0.5, 1, 500), num("h", "param.height", 0.25, 1, 100)],
  },
};

function num(key: string, label: string, step: number, min: number, max: number, unit: string = M): ParamDef {
  return { key, label, kind: "num", step, min, max, unit };
}

/** palette order */
export const STAGE_TOOL_ORDER: StageObjectType[] = ["floor", "deck", "truss", "truss-tower", "screen", "wall", "box", "cylinder", "stairs", "dj-booth", "speaker", "person", "crowd", "area"];

const n = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);

/** approximate bounding size [x, y, z] in metres (for ghosts, alignment and arrays) */
export function stageObjectSize(type: StageObjectType, p: Record<string, number | string | boolean>): Vec3 {
  switch (type) {
    case "floor":
      return [n(p.w, 20), 0.02, n(p.d, 20)];
    case "deck":
    case "dj-booth":
    case "stairs":
      return [n(p.w, 2), n(p.h, 1), n(p.d, 1)];
    case "truss": {
      const s = trussSectionSize(p.section);
      return [n(p.length, 3), s, s];
    }
    case "truss-tower": {
      const s = trussSectionSize(p.section);
      return [s, n(p.height, 6), s];
    }
    case "screen":
      return [n(p.w, 4), n(p.h, 2.25), 0.1];
    case "wall":
    case "box":
    case "area":
      return [n(p.w, 1), n(p.h, 1), n(p.d, 1)];
    case "cylinder":
      return [n(p.r, 0.5) * 2, n(p.h, 1), n(p.r, 0.5) * 2];
    case "person":
      return [0.5, n(p.h, 1.75), 0.3];
    case "crowd":
      return [n(p.w, 12), 1.75, n(p.d, 8)];
    case "speaker":
      return [n(p.w, 0.8), n(p.h, 4), n(p.d, 0.7)];
  }
  return [1, 1, 1];
}

export function objectSize(o: StageObject): Vec3 {
  return stageObjectSize(o.type, o.params);
}

/** truss endpoints in world space (truss origin = centre of its axis, length along local X, yaw = rotation[1]) */
export function trussAxis(o: StageObject): { a: Vec3; b: Vec3; dir: Vec3; length: number } {
  const len = n(o.params.length, 3);
  const yaw = (o.transform.rotation[1] * Math.PI) / 180;
  const roll = (o.transform.rotation[2] * Math.PI) / 180;
  // local X axis rotated by Z (roll) then Y (yaw)
  const dx0 = Math.cos(roll);
  const dy = Math.sin(roll);
  const dir: Vec3 = [dx0 * Math.cos(yaw), dy, -dx0 * Math.sin(yaw)];
  const c = o.transform.position;
  const h = len / 2;
  return {
    a: [c[0] - dir[0] * h, c[1] - dir[1] * h, c[2] - dir[2] * h],
    b: [c[0] + dir[0] * h, c[1] + dir[1] * h, c[2] + dir[2] * h],
    dir,
    length: len,
  };
}

/**
 * positions for `count` fixtures hung evenly under a truss (fixture origin = base centre, hung
 * upside-down so the base touches the bottom chord).
 */
export function hangPositions(truss: StageObject, count: number, margin = 0.25): Vec3[] {
  const { a, dir, length } = trussAxis(truss);
  const half = trussSectionSize(truss.params.section) / 2;
  const usable = Math.max(0, length - margin * 2);
  const out: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const s = margin + (count === 1 ? usable / 2 : (usable * i) / (count - 1));
    out.push([round3(a[0] + dir[0] * s), round3(a[1] + dir[1] * s - half), round3(a[2] + dir[2] * s)]);
  }
  return out;
}

/** project a point on the truss axis; returns hang position under it */
export function snapToTruss(truss: StageObject, p: Vec3): Vec3 {
  const { a, dir, length } = trussAxis(truss);
  const half = trussSectionSize(truss.params.section) / 2;
  let s = (p[0] - a[0]) * dir[0] + (p[1] - a[1]) * dir[1] + (p[2] - a[2]) * dir[2];
  s = Math.min(length, Math.max(0, s));
  return [round3(a[0] + dir[0] * s), round3(a[1] + dir[1] * s - half), round3(a[2] + dir[2] * s)];
}

export function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}
