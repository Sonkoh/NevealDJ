import { useCallback, useEffect, useRef } from "react";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { Group, Panel, Separator, type Layout, useGroupRef } from "react-resizable-panels";
import { ChannelsPanel } from "./panels/Channels";
import { WorkspacePanel } from "./panels/workspace/panel";
import { InspectorPanel } from "./panels/Inspector";
import { DevicesPanel } from "./panels/devices/panel";
import { CuesLauncher } from "./panels/CuesLauncher";
import { TimelinePanel } from "./panels/timeline/Panel";

type LayoutKey = "columns" | "leftColumn" | "rightColumn" | "rightTopRow" | "rightBottomRow";
type LayoutState = Partial<Record<LayoutKey, Layout>>;

const EPS = 0.05;

function LightingPanels() {
  const columnsGroupRef = useGroupRef();
  const leftColumnGroupRef = useGroupRef();
  const rightColumnGroupRef = useGroupRef();
  const rightTopGroupRef = useGroupRef();
  const rightBottomGroupRef = useGroupRef();

  // --- persistence ---
  const layoutsRef = useRef<LayoutState>({});
  const saveTimeoutRef = useRef<number | null>(null);
  const panelsPathPromiseRef = useRef<Promise<string> | null>(null);

  const getPanelsPath = useCallback(async () => {
    if (!panelsPathPromiseRef.current) {
      panelsPathPromiseRef.current = (async () => {
        const dir = await appConfigDir();
        return join(dir, "panels.json");
      })();
    }
    return panelsPathPromiseRef.current;
  }, []);

  const writePanelsFile = useCallback(
    async (layouts: LayoutState) => {
      try {
        const path = await getPanelsPath();
        await writeTextFile(path, JSON.stringify(layouts, null, 2));
      } catch (err) {
        console.warn("panels.json write failed", err);
      }
    },
    [getPanelsPath],
  );

  const readPanelsFile = useCallback(async () => {
    try {
      const path = await getPanelsPath();
      const text = await readTextFile(path);
      const parsed = JSON.parse(text);
      return (parsed && typeof parsed === "object") ? (parsed as LayoutState) : null;
    } catch {
      return null;
    }
  }, [getPanelsPath]);

  const scheduleSave = useCallback(() => {
    if (saveTimeoutRef.current != null) window.clearTimeout(saveTimeoutRef.current);

    saveTimeoutRef.current = window.setTimeout(() => {
      (window as any).nevealdj
        ?.setConfig?.({ lighting: { panelLayouts: layoutsRef.current } })
        .catch?.((err: any) => console.warn("lighting layout config update failed", err));
      void writePanelsFile(layoutsRef.current);
    }, 200);
  }, [writePanelsFile]);

  const saveLayout = useCallback(
    (key: LayoutKey, layout: Layout) => {
      layoutsRef.current = { ...layoutsRef.current, [key]: layout };
      scheduleSave();
    },
    [scheduleSave],
  );

  // --- row split sync (direct: keep left/right in lockstep) ---
  const syncingRef = useRef(false);

  const applyLeftSplit = useCallback((topPercent: number) => {
    if (!Number.isFinite(topPercent)) return;
    const bottom = Math.max(0, 100 - topPercent);
    return leftColumnGroupRef.current?.setLayout?.({
      "lighting-panel-left-top": topPercent,
      "lighting-panel-left-bottom": bottom,
    });
  }, []);

  const applyRightSplit = useCallback((topPercent: number) => {
    if (!Number.isFinite(topPercent)) return;
    const bottom = Math.max(0, 100 - topPercent);
    return rightColumnGroupRef.current?.setLayout?.({
      "lighting-panel-right-top": topPercent,
      "lighting-panel-right-bottom": bottom,
    });
  }, []);

  const handleLeftColumnLayoutChange = useCallback(
    (layout: Layout) => {
      saveLayout("leftColumn", layout);

      const top = layout["lighting-panel-left-top"];
      if (!Number.isFinite(top)) return;

      if (syncingRef.current) return;

      syncingRef.current = true;
      const appliedRight = applyRightSplit(top as number);
      const appliedTop = appliedRight?.["lighting-panel-right-top"];
      if (Number.isFinite(appliedTop) && Math.abs((appliedTop as number) - (top as number)) >= EPS) {
        applyLeftSplit(appliedTop as number);
      }
      requestAnimationFrame(() => {
        syncingRef.current = false;
      });
    },
    [saveLayout, applyRightSplit, applyLeftSplit],
  );

  const handleRightColumnLayoutChange = useCallback(
    (layout: Layout) => {
      saveLayout("rightColumn", layout);

      const top = layout["lighting-panel-right-top"];
      if (!Number.isFinite(top)) return;

      if (syncingRef.current) return;

      syncingRef.current = true;
      const appliedLeft = applyLeftSplit(top as number);
      const appliedTop = appliedLeft?.["lighting-panel-left-top"];
      if (Number.isFinite(appliedTop) && Math.abs((appliedTop as number) - (top as number)) >= EPS) {
        applyRightSplit(appliedTop as number);
      }
      requestAnimationFrame(() => {
        syncingRef.current = false;
      });
    },
    [saveLayout, applyLeftSplit],
  );

  // Initialize sync once refs are ready
  useEffect(() => {
    let active = true;

    void readPanelsFile().then((saved) => {
      if (!active || !saved) return;
      layoutsRef.current = saved;

      if (saved.columns) columnsGroupRef.current?.setLayout?.(saved.columns);
      if (saved.leftColumn) leftColumnGroupRef.current?.setLayout?.(saved.leftColumn);
      if (saved.rightColumn) rightColumnGroupRef.current?.setLayout?.(saved.rightColumn);
      if (saved.rightTopRow) rightTopGroupRef.current?.setLayout?.(saved.rightTopRow);
      if (saved.rightBottomRow) rightBottomGroupRef.current?.setLayout?.(saved.rightBottomRow);

      // Ensure both columns share the same top/bottom split after applying saved layouts.
      const leftTop = saved.leftColumn?.["lighting-panel-left-top"];
      const rightTop = saved.rightColumn?.["lighting-panel-right-top"];
      const top = Number.isFinite(leftTop) ? (leftTop as number) : Number.isFinite(rightTop) ? (rightTop as number) : null;
      if (top != null) {
        syncingRef.current = true;
        const appliedLeft = applyLeftSplit(top);
        const appliedTop = appliedLeft?.["lighting-panel-left-top"];
        const finalTop = Number.isFinite(appliedTop) ? (appliedTop as number) : top;
        applyRightSplit(finalTop);
        requestAnimationFrame(() => {
          syncingRef.current = false;
        });
      }
    });

    return () => {
      active = false;
      if (saveTimeoutRef.current != null) window.clearTimeout(saveTimeoutRef.current);
    };
  }, [readPanelsFile, applyLeftSplit, applyRightSplit]);

  return (
    <Group
      orientation="horizontal"
      className="h-full"
      groupRef={columnsGroupRef}
      onLayoutChange={(layout) => saveLayout("columns", layout)}
    >
      <Panel id="lighting-column-left" defaultSize={250} minSize={250} maxSize={300} className="min-w-0">
        <Group
          orientation="vertical"
          className="h-full"
          groupRef={leftColumnGroupRef}
          onLayoutChange={handleLeftColumnLayoutChange}
        >
          <Panel id="lighting-panel-left-top" defaultSize={210} minSize={210} className="min-h-0 module-1">
            <DevicesPanel />
          </Panel>

          <Separator className="panel-resize-handle" />

          <Panel id="lighting-panel-left-bottom" defaultSize={30} minSize={200} className="min-h-0 module-1">
            <CuesLauncher />
          </Panel>
        </Group>
      </Panel>

      <Separator className="panel-resize-handle" />

      <Panel id="lighting-column-right" minSize={25} className="min-w-0">
        <Group
          orientation="vertical"
          className="h-full"
          groupRef={rightColumnGroupRef}
          onLayoutChange={handleRightColumnLayoutChange}
        >
          <Panel id="lighting-panel-right-top" defaultSize={70} minSize={30} className="min-h-0">
            <Group
              orientation="horizontal"
              className="h-full"
              groupRef={rightTopGroupRef}
              onLayoutChange={(layout) => saveLayout("rightTopRow", layout)}
            >
              <Panel id="lighting-panel-center" defaultSize={60} minSize={25} className="min-w-0 module-1">
                <WorkspacePanel />
              </Panel>

              <Separator className="panel-resize-handle" />

              <Panel
                id="lighting-panel-right"
                defaultSize={250}
                minSize={230}
                maxSize={300}
                className="min-w-0 module-1"
              >
                <InspectorPanel />
              </Panel>
            </Group>
          </Panel>

          <Separator className="panel-resize-handle" />

          <Panel id="lighting-panel-right-bottom" defaultSize={30} minSize={200} className="min-h-0">
            <Group
              orientation="horizontal"
              className="h-full"
              groupRef={rightBottomGroupRef}
              onLayoutChange={(layout) => saveLayout("rightBottomRow", layout)}
            >
              <Panel id="lighting-panel-c-1" defaultSize="50%" minSize={300} className="min-w-0 module-1">
                <ChannelsPanel />
              </Panel>

              <Separator className="panel-resize-handle" />

              <Panel id="lighting-panel-c-2" defaultSize="50%" minSize={10} className="min-w-0 module-1">
                <TimelinePanel />
              </Panel>
            </Group>
          </Panel>
        </Group>
      </Panel>
    </Group>
  );
}

export default LightingPanels;
