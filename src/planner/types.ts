/**
 * Room planner contracts: a room + an unpositioned inventory + a goal -> scored layout proposals.
 * Pure data (no React, no store). Room coordinates: centre of the floor at the world origin,
 * back wall at -Z, audience side at +Z, metres, Y up.
 */
import type { StageObjectType, Vec3 } from "../show/types.ts";
import type { VisualKind } from "../core/profile/types.ts";

export type WallSide = "back" | "front" | "left" | "right";
export const WALL_SIDES: WallSide[] = ["back", "left", "right", "front"];

export type RoomFeature =
  | { id: string; kind: "door"; wall: WallSide; /** centre along the wall (x for back/front, z for left/right) */ pos: number; w: number }
  | { id: string; kind: "column"; x: number; z: number; size: number };

export interface Room {
  w: number;
  d: number;
  h: number;
  /** walls drawn in the 3D scene */
  walls: Record<WallSide, boolean>;
  features: RoomFeature[];
  /** lights / truss can be hung from the ceiling */
  canHang: boolean;
}

export type PlanGoal = "party" | "concert" | "elegant" | "speech" | "stream";
export const PLAN_GOALS: PlanGoal[] = ["party", "concert", "elegant", "speech", "stream"];
export type PlanPriority = "balanced" | "impact" | "space" | "ease";
export const PLAN_PRIORITIES: PlanPriority[] = ["balanced", "impact", "space", "ease"];

export type FloorLights = "no" | "auto" | "yes";
export const FLOOR_LIGHTS: FloorLights[] = ["no", "auto", "yes"];

export interface FixtureItem {
  id: string;
  kind: "fixture";
  profileId: string;
  name: string;
  qty: number;
}
export interface StageItem {
  id: string;
  kind: "stage";
  type: StageObjectType;
  params: Record<string, number | string | boolean>;
  qty: number;
}
export type PlanItem = FixtureItem | StageItem;

/** what the last applied proposal created (so switching proposals moves things instead of duplicating them) */
export interface PlanApplied {
  template: TemplateId;
  stage: string[];
  /** inventory item id -> fixture ids, in order */
  fixtures: Record<string, string[]>;
  /** inventory item id -> fixture group id */
  groups: Record<string, string>;
}

export interface PlannerDoc {
  room: Room;
  items: PlanItem[];
  goal: PlanGoal;
  priority: PlanPriority;
  /** proposals may add truss / towers that are not in the inventory */
  suggestRig: boolean;
  /** proposals may make the stage bigger with platforms that are not in the inventory; missing = yes */
  suggestStage?: boolean;
  showCrowd: boolean;
  /** lights standing on the floor off the stage (around the audience, along the walls); missing = "auto" */
  floorLights?: FloorLights;
  /** every light on a single truss, none on the floor nor on other structures */
  oneTruss?: boolean;
  applied?: PlanApplied;
}

/** physical facts of a fixture model needed to place it */
export interface FixtureSpec {
  kind: VisualKind;
  dims: Vec3;
  /** widest beam angle, degrees */
  beam: number;
  weight: number;
  movable: boolean;
}

export type TemplateId =
  | "frontal" | "u" | "perimeter" | "central" | "corner" | "towers" | "side"
  | "layers" | "fingers" | "vee" | "pods" | "wall" | "portal" | "ladders" | "delay" | "runway" | "square"
  | "oneBack" | "oneMid" | "oneFront";
export type MetricId = "coverage" | "impact" | "space" | "ease" | "visibility" | "ambience";

export interface PlacedStage {
  type: StageObjectType;
  params: Record<string, number | string | boolean>;
  position: Vec3;
  rotation: Vec3;
  /** undefined = added by the proposal (suggested rig, crowd) */
  itemId?: string;
  suggested?: boolean;
}

export interface PlacedFixture {
  itemId: string;
  position: Vec3;
  rotation: Vec3;
  /** beam home direction, world */
  dir: Vec3;
  zone: string;
  /** index into Proposal.stage of the truss it hangs on */
  parent?: number;
}

export interface PlanWarning {
  key: "unplaced" | "lowRig" | "obstacle" | "tooTall" | "laser" | "noFrontLight" | "unusedRig" | "noFloor" | "lowRoom";
  vars?: Record<string, number | string>;
}

export interface Proposal {
  template: TemplateId;
  /** 0..1 */
  score: number;
  metrics: Record<MetricId, number>;
  /** the metrics that matter most for the goal, best first */
  keyMetrics: MetricId[];
  stage: PlacedStage[];
  fixtures: PlacedFixture[];
  /** inventory item id -> units that did not fit */
  unplaced: Record<string, number>;
  /** rig added on top of the inventory */
  extras: { type: "truss" | "truss-tower" | "deck"; size: number; count: number }[];
  warnings: PlanWarning[];
  /** free floor in front of the stage area, m² */
  freeArea: number;
  /** weight hanging from truss / ceiling, kg */
  hungWeight: number;
}
