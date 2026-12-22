/**
 * Keeps the single Visualizer in sync with the app: show structure, selection, view mode, quality,
 * haze, camera, and turns viewport events (select / transform commit / stats) into store updates.
 * Also creates the media engine once the visualizer exists.
 */
import type { Visualizer, VizStats } from "../viz/api.ts";
import type { Show, Transform, Vec3 } from "../show/types.ts";
import { buildLayout } from "../core/layout.ts";
import { useApp, type Workspace } from "./store.ts";
import { onVizEvent } from "./vizBridge.ts";
import { getLayout, sendToEngine, useLive } from "./engineBridge.ts";
import { setMediaEngine, setVizElementCount } from "./engineClient.ts";
import { useUi } from "./uiState.ts";

let lastCamera: { position: Vec3; target: Vec3 } | null = null;
export function getLastCamera(): { position: Vec3; target: Vec3 } | null {
  return lastCamera;
}

function viewMode(w: Workspace): "build" | "program" | "show" {
  return w === "build" ? "build" : w === "show" ? "show" : "program";
}

function xorIds(cur: string[], ids: string[]): string[] {
  const s = new Set(cur);
  const rm = new Set(ids.filter((id) => s.has(id)));
  return cur.filter((id) => !rm.has(id)).concat(ids.filter((id) => !s.has(id)));
}
function unionIds(cur: string[], ids: string[]): string[] {
  const s = new Set(cur);
  return cur.concat(ids.filter((id) => !s.has(id) && (s.add(id), true)));
}

export function attachViz(viz: Visualizer): () => void {
  const unsubs: (() => void)[] = [];
  let pending = false;
  let lastShow: Show | null = null;
  let lastLayout: unknown = undefined;

  const pushShow = () => {
    pending = false;
    const show = useApp.getState().show;
    let layout = getLayout();
    let s = show;
    if (!layout) {
      // missing profile: show the stage without fixtures
      s = { ...show, fixtures: [] };
      layout = buildLayout([], new Map());
    }
    if (s === lastShow && layout === lastLayout) return;
    lastShow = s;
    lastLayout = layout;
    try {
      viz.setShow(s, layout);
      setVizElementCount(layout.elementCount);
    } catch (e) {
      console.error("[vizSync] setShow failed", e);
    }
  };
  const schedule = () => {
    if (pending) return;
    pending = true;
    queueMicrotask(pushShow);
  };

  // initial state
  const st0 = useApp.getState();
  pushShow();
  viz.setSelection(st0.selection.fixtures, st0.selection.stage);
  viz.setMode(viewMode(st0.workspace), st0.workspace === "auto");
  viz.setQuality(st0.show.settings.quality);
  viz.setHaze(st0.show.settings.haze);
  if (st0.show.settings.camera) viz.setCamera(st0.show.settings.camera);

  unsubs.push(
    useApp.subscribe((st, prev) => {
      const s = st.show;
      const p = prev.show;
      if (s !== p) {
        if (s.stage !== p.stage || s.fixtures !== p.fixtures || s.profiles !== p.profiles || s.screenBanks !== p.screenBanks || s.outputs !== p.outputs) schedule();
        if (s.settings.quality !== p.settings.quality) viz.setQuality(s.settings.quality);
        if (s.settings.haze !== p.settings.haze) viz.setHaze(s.settings.haze);
      }
      if (st.selection !== prev.selection) viz.setSelection(st.selection.fixtures, st.selection.stage);
      if (st.workspace !== prev.workspace) {
        viz.setMode(viewMode(st.workspace), st.workspace === "auto");
        if (st.workspace !== "build") {
          viz.beginPlace(null);
          viz.setTool("select");
        }
      }
    }),
  );
  unsubs.push(
    useLive.subscribe((l, pl) => {
      if (l.layout !== pl.layout) schedule();
    }),
  );

  // ---------------------------------------------------------------- viewport events
  unsubs.push(
    onVizEvent("onSelect", (ids, mode) => {
      const st = useApp.getState();
      const show = st.show;
      const locked = new Set(show.stage.filter((o) => o.locked || o.hidden).map((o) => o.id));
      // outside the builder only fixtures are selectable
      const stageIds = st.workspace === "build" ? ids.stage.filter((id) => !locked.has(id)) : [];
      const cur = st.selection;
      if (mode === "replace") st.setSelection({ fixtures: ids.fixtures, stage: stageIds });
      else if (mode === "add") st.setSelection({ fixtures: unionIds(cur.fixtures, ids.fixtures), stage: unionIds(cur.stage, stageIds) });
      else st.setSelection({ fixtures: xorIds(cur.fixtures, ids.fixtures), stage: xorIds(cur.stage, stageIds) });
    }),
  );
  unsubs.push(
    onVizEvent("onTransformCommit", (ch) => {
      const fx = ch.fixtures;
      const sg = ch.stage;
      const hasF = Object.keys(fx).length > 0;
      const hasS = Object.keys(sg).length > 0;
      if (!hasF && !hasS) return;
      useApp.getState().updateShow((s) => {
        const norm = (t: Transform): Transform => ({ ...t, position: t.position.map(r4) as Vec3, rotation: t.rotation.map(r4) as Vec3 });
        return {
          ...s,
          fixtures: hasF ? s.fixtures.map((f) => (fx[f.id] ? { ...f, transform: norm(fx[f.id]) } : f)) : s.fixtures,
          stage: hasS ? s.stage.map((o) => (sg[o.id] && !o.locked ? { ...o, transform: norm(sg[o.id]) } : o)) : s.stage,
        };
      }, "transform");
    }),
  );
  let lastStats = 0;
  unsubs.push(
    onVizEvent("onStats", (s: VizStats) => {
      const now = performance.now();
      if (now - lastStats < 500) return;
      lastStats = now;
      useUi.setState({ vizStats: { ...s } });
    }),
  );
  unsubs.push(
    onVizEvent("onCameraChange", (cam) => {
      lastCamera = { position: [...cam.position] as Vec3, target: [...cam.target] as Vec3 };
    }),
  );

  // ---------------------------------------------------------------- media engine
  let disposed = false;
  import("../media/MediaEngine.ts")
    .then((m) => {
      if (disposed) return;
      const me = m.createMediaEngine({
        viz,
        sendToEngine,
        getShow: () => useApp.getState().show,
        subscribeShow: (cb) => useApp.subscribe((s, p) => {
          if (s.show !== p.show) cb(s.show);
        }),
        getLayout,
      });
      setMediaEngine(me);
      unsubs.push(() => {
        setMediaEngine(null);
        me.dispose();
      });
    })
    .catch((e) => console.warn("[vizSync] media engine unavailable:", e?.message ?? e));

  return () => {
    disposed = true;
    unsubs.forEach((u) => u());
  };
}

function r4(v: number): number {
  return Math.round(v * 10000) / 10000;
}
