import { useCallback, useEffect, useRef, useState, type FC } from "react";
import { useApp, type Workspace } from "../../app/store.ts";
import type { WorkspaceDef } from "../workspace.ts";
import { useWorkspaces, WS_META } from "./workspaces.ts";
import { Viewport } from "./Viewport.tsx";
import { Splitter } from "../common/Splitter.tsx";
import { Icon } from "../common/icons.tsx";
import { Empty } from "../common/Panel.tsx";
import { useT } from "../../i18n/index.ts";
import { ErrorBoundaryLite } from "./ErrorBoundary.tsx";

interface Sizes {
  left: number;
  right: number;
  bottom: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  bottomCollapsed: boolean;
}

function lsKey(ws: Workspace) {
  return "neveal.layout." + ws;
}

function loadSizes(ws: Workspace, def: WorkspaceDef | null): Sizes {
  const d: Sizes = { left: def?.leftWidth ?? 300, right: def?.rightWidth ?? 320, bottom: def?.bottomHeight ?? 240, leftCollapsed: false, rightCollapsed: false, bottomCollapsed: false };
  try {
    const raw = localStorage.getItem(lsKey(ws));
    if (raw) return { ...d, ...(JSON.parse(raw) as Partial<Sizes>) };
  } catch {
    /* ignore */
  }
  return d;
}

const MIN = 160;


/**
 * Main layout: [left] | persistent viewport (or workspace main) | [right], with a full-width bottom
 * dock. Splitter sizes persist per workspace; double-click a splitter to collapse its dock.
 */
export function AppLayout() {
  const t = useT();
  const ws = useApp((s) => s.workspace);
  const entry = useWorkspaces((s) => s[ws]);
  const def = entry.status === "ok" ? entry.def : null;
  const [sizes, setSizes] = useState<Sizes>(() => loadSizes(ws, def));
  const base = useRef<Sizes>(sizes);

  useEffect(() => {
    const s = loadSizes(ws, def);
    setSizes(s);
    base.current = s;
  }, [ws, def]);

  const persist = useCallback(
    (s: Sizes) => {
      try {
        localStorage.setItem(lsKey(ws), JSON.stringify(s));
      } catch {
        /* ignore */
      }
    },
    [ws],
  );

  const drag = (key: "left" | "right" | "bottom") => (delta: number) => {
    const maxW = Math.max(MIN, window.innerWidth * 0.45);
    const maxH = Math.max(MIN, window.innerHeight * 0.7);
    const v = Math.round(Math.min(key === "bottom" ? maxH : maxW, Math.max(key === "bottom" ? 100 : MIN, base.current[key] + delta)));
    setSizes((s) => ({ ...s, [key]: v, [key + "Collapsed"]: false }));
  };
  const endDrag = () => {
    setSizes((s) => {
      base.current = s;
      persist(s);
      return s;
    });
  };
  const toggle = (key: "leftCollapsed" | "rightCollapsed" | "bottomCollapsed") => () => {
    setSizes((s) => {
      const n = { ...s, [key]: !s[key] };
      base.current = n;
      persist(n);
      return n;
    });
  };

  const L: FC | undefined = def?.left;
  const R: FC | undefined = def?.right;
  const B: FC | undefined = def?.bottom;
  const Main: FC | undefined = def?.main;
  const Overlay: FC | undefined = def?.viewportOverlay;
  const hideViewport = !!(def?.hideViewport || def?.main) || entry.status === "missing";

  return (
    <div className="nv-body">
      <div className="nv-body-top">
        {L && (
          sizes.leftCollapsed ? (
            <button key="lrail" type="button" className="nv-rail" onClick={toggle("leftCollapsed")} data-tip={t("layout.expand")}>
              <Icon name="chevronRight" size={14} />
            </button>
          ) : (
            <aside key="left" className="nv-dock nv-dock-left" style={{ width: sizes.left }}>
              <ErrorBoundaryLite name="left" key={ws + "-l"}>
                <L />
              </ErrorBoundaryLite>
            </aside>
          )
        )}
        {L && !sizes.leftCollapsed && <Splitter key="ls" direction="x" onDrag={drag("left")} onEnd={endDrag} onDoubleClick={toggle("leftCollapsed")} />}
        <div key="center" className="nv-center">
          <div className={"nv-viewport-wrap" + (hideViewport ? " is-hidden" : "")}>
            <Viewport />
            {Overlay && !hideViewport && (
              <div className="nv-viewport-overlay">
                <ErrorBoundaryLite name="overlay" key={ws + "-o"}>
                  <Overlay />
                </ErrorBoundaryLite>
              </div>
            )}
          </div>
          {Main && (
            <div className="nv-main">
              <ErrorBoundaryLite name="main" key={ws + "-m"}>
                <Main />
              </ErrorBoundaryLite>
            </div>
          )}
          {entry.status === "missing" && (
            <div className="nv-main">
              <Empty icon="warning" title={t("layout.moduleMissing", { name: t(WS_META[ws].label) })}>
                <code className="nv-code">{entry.error}</code>
              </Empty>
            </div>
          )}
        </div>
        {R && !sizes.rightCollapsed && <Splitter key="rs" direction="x" invert onDrag={drag("right")} onEnd={endDrag} onDoubleClick={toggle("rightCollapsed")} />}
        {R && (
          sizes.rightCollapsed ? (
            <button key="rrail" type="button" className="nv-rail" onClick={toggle("rightCollapsed")} data-tip={t("layout.expand")}>
              <Icon name="chevronRight" size={14} style={{ transform: "rotate(180deg)" }} />
            </button>
          ) : (
            <aside key="right" className="nv-dock nv-dock-right" style={{ width: sizes.right }}>
              <ErrorBoundaryLite name="right" key={ws + "-r"}>
                <R />
              </ErrorBoundaryLite>
            </aside>
          )
        )}
      </div>
      {B && !sizes.bottomCollapsed && <Splitter key="bs" direction="y" invert onDrag={drag("bottom")} onEnd={endDrag} onDoubleClick={toggle("bottomCollapsed")} />}
      {B && (
        sizes.bottomCollapsed ? (
          <button key="brail" type="button" className="nv-rail nv-rail-h" onClick={toggle("bottomCollapsed")} data-tip={t("layout.expand")}>
            <Icon name="chevronUp" size={14} />
          </button>
        ) : (
          <div key="bottom" className="nv-dock nv-dock-bottom" style={{ height: sizes.bottom }}>
            <ErrorBoundaryLite name="bottom" key={ws + "-b"}>
              <B />
            </ErrorBoundaryLite>
          </div>
        )
      )}
    </div>
  );
}

