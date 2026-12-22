import { useCallback, useEffect, useRef, useState, type FC } from "react";
import { useApp, type Workspace } from "../../app/store.ts";
import type { WorkspaceDef } from "../workspace.ts";
import { useWorkspaces, WS_META } from "./workspaces.ts";
import { Viewport } from "./Viewport.tsx";
import { Splitter } from "../common/Splitter.tsx";
import { Icon } from "../common/icons.tsx";
import { Empty } from "../common/Panel.tsx";
import { useWindowSize } from "../common/useWindowSize.ts";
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
const MIN_LEFT = 264, MIN_RIGHT = 240, MIN_CENTER = 300, RAIL = 24;

/**
 * Docks that fit in the window: first they get narrower (never the saved size, only what is shown); when even that
 * is too much, the right one and then the left one become drawers that open over the centre.
 */
function fit(w: number, left: number, right: number): { left: number; right: number; leftDrawer: boolean; rightDrawer: boolean } {
  const room = w - MIN_CENTER;
  let leftDrawer = false, rightDrawer = false;
  if (left && right && MIN_LEFT + MIN_RIGHT > room) rightDrawer = true;
  if (left && MIN_LEFT + (rightDrawer ? RAIL : 0) > room) leftDrawer = true;
  if (!left && right && MIN_RIGHT > room) rightDrawer = true;
  if (leftDrawer || rightDrawer) return { left: leftDrawer ? Math.min(left, w - 2 * RAIL - 40) : Math.min(left, room - RAIL), right: rightDrawer ? Math.min(right, w - 2 * RAIL - 40) : Math.min(right, room), leftDrawer, rightDrawer };
  const over = left + right - room;
  if (over > 0) {
    const a = Math.max(0, left - MIN_LEFT), b = Math.max(0, right - MIN_RIGHT), k = Math.min(1, over / Math.max(1, a + b));
    return { left: left - a * k, right: right - b * k, leftDrawer, rightDrawer };
  }
  return { left, right, leftDrawer, rightDrawer };
}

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
  const win = useWindowSize();
  const [drawer, setDrawer] = useState<"left" | "right" | null>(null);
  const from = useRef<number | null>(null);

  useEffect(() => {
    const s = loadSizes(ws, def);
    setSizes(s);
    base.current = s;
    setDrawer(null);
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

  const f = fit(win.w, def?.left && !sizes.leftCollapsed ? sizes.left : 0, def?.right && !sizes.rightCollapsed ? sizes.right : 0);
  const shown = { left: f.left, right: f.right, bottom: Math.min(sizes.bottom, Math.max(110, (win.h - 46) * 0.46)) };
  const drag = (key: "left" | "right" | "bottom") => (delta: number) => {
    const maxW = Math.max(MIN, window.innerWidth * 0.45);
    const maxH = Math.max(MIN, window.innerHeight * 0.7);
    const v = Math.round(Math.min(key === "bottom" ? maxH : maxW, Math.max(key === "bottom" ? 100 : MIN, (from.current ??= shown[key]) + delta)));
    setSizes((s) => ({ ...s, [key]: v, [key + "Collapsed"]: false }));
  };
  const endDrag = () => {
    from.current = null;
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
          f.leftDrawer ? (
            <>
              {drawer === "left" && (
                <aside key="left" className="nv-dock nv-drawer nv-drawer-left" style={{ width: shown.left }}>
                  <ErrorBoundaryLite name="left" key={ws + "-l"}>
                    <L />
                  </ErrorBoundaryLite>
                </aside>
              )}
              <button type="button" className={"nv-rail nv-rail-drawer" + (drawer === "left" ? " is-open" : "")} aria-expanded={drawer === "left"} aria-label={t("layout.expand")} onClick={() => setDrawer(drawer === "left" ? null : "left")} data-tip={t(drawer === "left" ? "layout.collapse" : "layout.expand")}>
                <Icon name="chevronRight" size={16} style={{ transform: (drawer === "left" ? "rotate(180deg)" : undefined) }} />
              </button>
            </>
          ) : sizes.leftCollapsed ? (
            <button key="lrail" type="button" className="nv-rail" onClick={toggle("leftCollapsed")} data-tip={t("layout.expand")}>
              <Icon name="chevronRight" size={14} />
            </button>
          ) : (
            <aside key="left" className="nv-dock nv-dock-left" style={{ width: shown.left }}>
              <ErrorBoundaryLite name="left" key={ws + "-l"}>
                <L />
              </ErrorBoundaryLite>
            </aside>
          )
        )}
        {L && !sizes.leftCollapsed && !f.leftDrawer && <Splitter key="ls" direction="x" onDrag={drag("left")} onEnd={endDrag} onDoubleClick={toggle("leftCollapsed")} />}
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
        {R && !sizes.rightCollapsed && !f.rightDrawer && <Splitter key="rs" direction="x" invert onDrag={drag("right")} onEnd={endDrag} onDoubleClick={toggle("rightCollapsed")} />}
        {R && (
          f.rightDrawer ? (
            <>
              {drawer === "right" && (
                <aside key="right" className="nv-dock nv-drawer nv-drawer-right" style={{ width: shown.right }}>
                  <ErrorBoundaryLite name="right" key={ws + "-r"}>
                    <R />
                  </ErrorBoundaryLite>
                </aside>
              )}
              <button type="button" className={"nv-rail nv-rail-drawer" + (drawer === "right" ? " is-open" : "")} aria-expanded={drawer === "right"} aria-label={t("layout.expand")} onClick={() => setDrawer(drawer === "right" ? null : "right")} data-tip={t(drawer === "right" ? "layout.collapse" : "layout.expand")}>
                <Icon name="chevronRight" size={16} style={{ transform: (drawer === "right" ? undefined : "rotate(180deg)") }} />
              </button>
            </>
          ) : sizes.rightCollapsed ? (
            <button key="rrail" type="button" className="nv-rail" onClick={toggle("rightCollapsed")} data-tip={t("layout.expand")}>
              <Icon name="chevronRight" size={14} style={{ transform: "rotate(180deg)" }} />
            </button>
          ) : (
            <aside key="right" className="nv-dock nv-dock-right" style={{ width: shown.right }}>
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
          <div key="bottom" className="nv-dock nv-dock-bottom" style={{ height: shown.bottom }}>
            <ErrorBoundaryLite name="bottom" key={ws + "-b"}>
              <B />
            </ErrorBoundaryLite>
          </div>
        )
      )}
    </div>
  );
}

