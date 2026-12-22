/**
 * Builder UI state: transform tool, snapping, pending placement (stage object or fixtures) and
 * palette options. Synced to the visualizer while the Build workspace is active.
 */
import { create } from "zustand";
import type { StageObjectType, Vec3 } from "../../show/types.ts";
import type { TransformTool } from "../../viz/api.ts";
import { useApp } from "../../app/store.ts";
import { getViz, onVizReady } from "../../app/vizBridge.ts";
import { STAGE_TYPES, stageObjectSize } from "../../app/stageCatalog.ts";

export interface FixturePlan {
  profileId: string;
  raw: unknown;
  mode: string;
  count: number;
  startFid: number;
  name: string;
  universe: number;
  address: number;
  /** 0 = virtual (no DMX) */
  patch: boolean;
  arrangement: "line" | "grid";
  spacing: number;
  cols: number;
  /** footprint of one fixture (m) for the ghost */
  dims: Vec3;
}

export type Placing =
  | { kind: "stage"; type: StageObjectType; params: Record<string, number | string | boolean>; label: string }
  | { kind: "fixtures"; plan: FixturePlan; label: string };

export interface SnapState {
  enabled: boolean;
  grid: number;
  angle: number;
}

interface BuildState {
  tool: TransformTool;
  snap: SnapState;
  placing: Placing | null;
  /** keep the placement tool active after each click */
  sticky: boolean;
  paletteTab: "stage" | "fixtures" | "planner";
  trussSection: string;
  trussElevation: number;
  selectedModel: string | null;
}

function loadSnap(): SnapState {
  try {
    const raw = localStorage.getItem("neveal.build.snap");
    if (raw) return { enabled: true, grid: 0.25, angle: 15, ...(JSON.parse(raw) as Partial<SnapState>) };
  } catch {
    /* ignore */
  }
  return { enabled: true, grid: 0.25, angle: 15 };
}

export const useBuild = create<BuildState>(() => ({
  tool: "select",
  snap: loadSnap(),
  placing: null,
  sticky: true,
  paletteTab: "stage",
  trussSection: "box30",
  trussElevation: 6,
  selectedModel: null,
}));

export function setTool(tool: TransformTool): void {
  useBuild.setState({ tool });
}
export function setSnap(p: Partial<SnapState>): void {
  const snap = { ...useBuild.getState().snap, ...p };
  useBuild.setState({ snap });
  try {
    localStorage.setItem("neveal.build.snap", JSON.stringify(snap));
  } catch {
    /* ignore */
  }
}
export function startPlacing(p: Placing | null): void {
  useBuild.setState({ placing: p });
}
export function cancelPlacing(): boolean {
  if (!useBuild.getState().placing) return false;
  useBuild.setState({ placing: null });
  return true;
}

// ------------------------------------------------------------------ viz sync

export function ghostFor(p: Placing): { size: Vec3; kind: "fixture" | "stage"; hang: boolean } {
  if (p.kind === "stage") {
    return { size: stageObjectSize(p.type, { ...STAGE_TYPES[p.type].defaults, ...p.params }), kind: "stage", hang: false };
  }
  const pl = p.plan;
  const n = Math.max(1, pl.count);
  const cols = pl.arrangement === "grid" ? Math.max(1, pl.cols) : n;
  const rows = Math.ceil(n / cols);
  const w = (cols - 1) * pl.spacing + pl.dims[0];
  const d = (rows - 1) * pl.spacing + pl.dims[2];
  return { size: [w, pl.dims[1], d], kind: "fixture", hang: false };
}

let synced = false;
/** push builder state to the viz whenever it (or the workspace) changes */
export function startBuildVizSync(): void {
  if (synced) return;
  synced = true;
  const apply = () => {
    const viz = getViz();
    if (!viz) return;
    const st = useBuild.getState();
    const inBuild = useApp.getState().workspace === "build";
    try {
      viz.setSnap(st.snap);
      viz.setTool(inBuild ? st.tool : "select");
      viz.beginPlace(inBuild && st.placing ? ghostFor(st.placing) : null);
    } catch (e) {
      console.error("[build] viz sync failed", e);
    }
  };
  useBuild.subscribe((s, p) => {
    if (s.tool !== p.tool || s.snap !== p.snap || s.placing !== p.placing) apply();
  });
  useApp.subscribe((s, p) => {
    if (s.workspace !== p.workspace) {
      if (s.workspace !== "build") useBuild.setState({ placing: null });
      apply();
    }
  });
  onVizReady((v) => v && apply());
}
