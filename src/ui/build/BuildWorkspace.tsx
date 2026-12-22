import { useEffect, useRef, useState } from "react";
import type { WorkspaceDef } from "../workspace.ts";
import { useApp } from "../../app/store.ts";
import { isTypingTarget } from "../../app/shortcuts.ts";
import { useT } from "../../i18n/index.ts";
import { Tabs } from "../common/Tabs.tsx";
import { Panel } from "../common/Panel.tsx";
import { Splitter } from "../common/Splitter.tsx";
import { StagePalette } from "./StagePalette.tsx";
import { FixtureBrowser } from "./FixtureBrowser.tsx";
import { PlannerPanel } from "./planner/PlannerPanel.tsx";
import { Inspector } from "./Inspector.tsx";
import { Outliner } from "./Outliner.tsx";
import { BuildOverlay } from "./BuildOverlay.tsx";
import { setSnap, setTool, useBuild } from "./buildStore.ts";
import "./build.css";

/** builder keys: V select, G move, R rotate, N snap (camera owns WASD/QE) */
function useBuildKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      if (useApp.getState().workspace !== "build") return;
      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "g") setTool("move");
      else if (k === "r") setTool("rotate");
      else if (k === "n") setSnap({ enabled: !useBuild.getState().snap.enabled });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function BuildLeft() {
  const t = useT();
  const tab = useBuild((s) => s.paletteTab);
  useBuildKeys();
  return (
    <div className="nv-build-left">
      <Tabs
        className="nv-tabs-fill"
        value={tab}
        onChange={(v) => useBuild.setState({ paletteTab: v })}
        tabs={[
          { id: "stage", label: t("build.tab.stage"), icon: "truss" },
          { id: "fixtures", label: t("build.tab.fixtures"), icon: "movinghead" },
          { id: "planner", label: t("build.tab.planner"), icon: "wand" },
        ]}
      />
      <div className="nv-build-left-body">{tab === "stage" ? <StagePalette /> : tab === "fixtures" ? <FixtureBrowser /> : <PlannerPanel />}</div>
    </div>
  );
}

function BuildRight() {
  const t = useT();
  const [top, setTop] = useState(() => Number(localStorage.getItem("neveal.build.outlinerH")) || 300);
  const base = useRef(top);
  return (
    <div className="nv-build-right">
      <div className="nv-build-right-top" style={{ height: top }}>
        <Panel title={t("outliner.title")} icon="layers" fill flush>
          <Outliner />
        </Panel>
      </div>
      <Splitter
        direction="y"
        onDrag={(d) => setTop(Math.max(120, Math.min(window.innerHeight - 260, base.current + d)))}
        onEnd={() => {
          setTop((v) => {
            base.current = v;
            localStorage.setItem("neveal.build.outlinerH", String(v));
            return v;
          });
        }}
      />
      <div className="nv-build-right-bottom">
        <Panel title={t("insp.title")} icon="sliders" fill flush>
          <Inspector />
        </Panel>
      </div>
    </div>
  );
}

export const BuildWorkspace: WorkspaceDef = {
  left: BuildLeft,
  right: BuildRight,
  viewportOverlay: BuildOverlay,
  leftWidth: 300,
  rightWidth: 330,
};
