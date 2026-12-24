/**
 * Public API of the 3D visualizer (src/viz). The UI only talks to the visualizer through this.
 * Implementation: src/viz/Visualizer.ts (`createVisualizer`).
 */
import type { PatchLayout } from "../core/layout.ts";
import type { Show, Vec3, Transform } from "../show/types.ts";

export type ViewMode = "build" | "program" | "show";
export type TransformTool = "select" | "move" | "rotate" | "scale";
export type CameraPreset = "perspective" | "top" | "front" | "side" | "audience" | "fixture-pov";

export interface PickHit {
  kind: "fixture" | "stage" | "ground";
  id?: string; // fixture id or stage object id
  element?: number; // fixture element (pixel) when hit precisely
  point: Vec3; // world hit point
  normal: Vec3; // world surface normal
}

export interface VizStats {
  fps: number;
  frameMs: number; // CPU ms spent in the viz per frame
  gpuMs?: number; // when EXT_disjoint_timer_query_webgl2 available
  drawCalls: number;
  beams: number; // active beams this frame
  triangles: number;
}

export interface VisualizerEvents {
  /** click selection in the viewport (additive when shift/ctrl held) */
  onSelect?: (ids: { fixtures: string[]; stage: string[] }, mode: "replace" | "add" | "toggle") => void;
  /** gizmo drag finished (commit to store; fires once on mouse up). transforms keyed by object id */
  onTransformCommit?: (changes: { fixtures: Record<string, Transform>; stage: Record<string, Transform> }) => void;
  /** live gizmo drag (do not commit to undo history) */
  onTransformLive?: (changes: { fixtures: Record<string, Transform>; stage: Record<string, Transform> }) => void;
  /** placing tool: user clicked a surface to drop the pending item */
  onPlace?: (hit: PickHit) => void;
  /** aim tool: user clicked/dragged a world point that selected fixtures should aim at */
  onAim?: (point: Vec3, phase: "start" | "move" | "end") => void;
  onStats?: (s: VizStats) => void;
  /** a frame was just drawn: the only moment in which the canvas can be copied */
  onFrame?: (canvas: HTMLCanvasElement) => void;
  onCameraChange?: (cam: { position: Vec3; target: Vec3 }) => void;
}

export interface Visualizer {
  /** rebuild everything that depends on the show structure (patch, stage objects, screens) */
  setShow(show: Show, layout: PatchLayout): void;
  /** latest visual state from the engine (elementCount * V_STRIDE). Called at engine rate; viz interpolates/simulates per frame */
  pushVisual(visual: Float32Array, engineTime: number): void;
  setSelection(fixtureIds: string[], stageIds: string[]): void;
  /** `area`: also show the frame of the light show outside the build mode */
  setMode(mode: ViewMode, area?: boolean): void;
  setTool(tool: TransformTool): void;
  setSnap(snap: { enabled: boolean; grid: number; angle: number }): void;
  /** "place" mode: next click on a surface fires onPlace. ghost = preview footprint in metres (w,h,d) */
  beginPlace(ghost: { size: Vec3; kind: "fixture" | "stage"; hang: boolean } | null): void;
  /** "aim" mode for position programming: clicks on surfaces fire onAim */
  setAimMode(on: boolean): void;
  setCameraPreset(p: CameraPreset, fixtureId?: string): void;
  setCamera(cam: { position: Vec3; target: Vec3 }): void;
  setQuality(q: "low" | "medium" | "high" | "ultra"): void;
  /** ambient haze 0..1 (global) */
  setHaze(level: number): void;
  /** compute pan/tilt (degrees, centred, in fixture logical space incl. invert flags) aiming a fixture at a world point; null if unreachable */
  aimAngles(fixtureId: string, point: Vec3, currentPan: number, currentTilt: number): { pan: number; tilt: number } | null;
  /** screen-space marquee selection helper: ids of fixtures whose positions project inside the rect (client px) */
  pickRect(x0: number, y0: number, x1: number, y1: number): { fixtures: string[]; stage: string[] };
  /** raycast from client coordinates */
  pick(clientX: number, clientY: number): PickHit | null;
  /** media textures for screens: the media engine registers a texture source per screen object */
  setScreenSource(screenId: string, source: TexImageSource | null): void;
  getStats(): VizStats;
  resize(): void;
  dispose(): void;
}

export type CreateVisualizer = (canvas: HTMLCanvasElement, events: VisualizerEvents) => Visualizer;
