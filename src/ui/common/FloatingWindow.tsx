import { useRef, type ReactNode } from "react";
import { useFloating, getPanel, type WinState } from "./floating.ts";
import { Icon } from "./icons.tsx";
import { IconButton } from "./Button.tsx";
import { Panel } from "./Panel.tsx";
import { WindowButton } from "./WindowButton.tsx";
import { useT } from "../../i18n/index.ts";

export interface FloatingWindowProps {
  title: ReactNode;
  rect: WinState;
  onRect: (r: Partial<WinState>, final: boolean) => void;
  onClose: () => void;
  onFocus: () => void;
  /** optional extra button: dock back */
  onDock?: () => void;
  children?: ReactNode;
}

const MIN_W = 220;
const MIN_H = 120;
/** floating windows stay below the window toolbar (--topbar-h) */
const TOP = 46;

/** draggable / resizable in-app window (title bar drag, 8 resize handles, close, z-order on click) */
export function FloatingWindow({ title, rect, onRect, onClose, onFocus, onDock, children }: FloatingWindowProps) {
  const t = useT();
  const drag = useRef<{ mode: string; sx: number; sy: number; r: WinState } | null>(null);

  const begin = (mode: string) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (mode === "move" && (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    e.stopPropagation();
    onFocus();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { mode, sx: e.clientX, sy: e.clientY, r: { ...rect } };
    document.body.classList.add("is-dragging-window");
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    onRect(compute(d, e.clientX, e.clientY), false);
  };
  const end = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    document.body.classList.remove("is-dragging-window");
    onRect(compute(d, e.clientX, e.clientY), true);
  };

  const handles = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
  return (
    <div className="nv-float" style={{ left: rect.x, top: Math.max(TOP, rect.y), width: rect.w, height: rect.h, zIndex: 100 + rect.z }} onPointerDownCapture={onFocus}>
      <div className="nv-float-head" onPointerDown={begin("move")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onDoubleClick={onDock}>
        <span className="nv-float-title">{title}</span>
        <div className="nv-float-actions">{onDock && <IconButton icon="dock" tip={t("common.dock")} onClick={onDock} size={13} />}</div>
        <WindowButton kind="close" label={t("common.close")} onClick={onClose} />
      </div>
      <div className="nv-float-body">{children}</div>
      {handles.map((h) => (
        <div key={h} className={"nv-float-rs nv-float-rs-" + h} onPointerDown={begin(h)} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
      ))}
    </div>
  );
}

function compute(d: { mode: string; sx: number; sy: number; r: WinState }, x: number, y: number): Partial<WinState> {
  const dx = x - d.sx;
  const dy = y - d.sy;
  const r = d.r;
  if (d.mode === "move") {
    const W = window.innerWidth;
    const H = window.innerHeight;
    return { x: Math.min(Math.max(-r.w + 80, r.x + dx), W - 80), y: Math.min(Math.max(TOP, r.y + dy), H - 32) };
  }
  let { x: nx, y: ny, w, h } = r;
  if (d.mode.includes("e")) w = Math.max(MIN_W, r.w + dx);
  if (d.mode.includes("s")) h = Math.max(MIN_H, r.h + dy);
  if (d.mode.includes("w")) {
    w = Math.max(MIN_W, r.w - dx);
    nx = r.x + (r.w - w);
  }
  if (d.mode.includes("n")) {
    h = Math.max(MIN_H, r.h - dy);
    ny = Math.max(TOP, r.y + (r.h - h));
  }
  return { x: nx, y: ny, w, h };
}

/** renders every open registered floating panel */
export function FloatingLayer() {
  const t = useT();
  const wins = useFloating((s) => s.wins);
  useFloating((s) => s.regVersion);
  const st = useFloating.getState();
  return (
    <>
      {Object.entries(wins).map(([id, w]) => {
        if (!w.open) return null;
        const def = getPanel(id);
        if (!def) return null;
        const Comp = def.component;
        return (
          <FloatingWindow
            key={id}
            title={t(def.titleKey)}
            rect={w}
            onRect={(r, final) => st.setRect(id, r, final)}
            onClose={() => st.close(id)}
            onFocus={() => st.focus(id)}
            onDock={() => st.close(id)}
          >
            <Comp />
          </FloatingWindow>
        );
      })}
    </>
  );
}

/**
 * Docked slot for a registered panel: shows it inside a Panel with a pop-out button, or a compact
 * placeholder (with "dock back") while it is floating.
 */
export function DockSlot({ panelId, fill = true, actions, collapsible }: { panelId: string; fill?: boolean; actions?: ReactNode; collapsible?: boolean }) {
  const t = useT();
  const open = useFloating((s) => !!s.wins[panelId]?.open);
  useFloating((s) => s.regVersion);
  const def = getPanel(panelId);
  if (!def) return null;
  const Comp = def.component;
  if (open) {
    return (
      <div className="nv-dock-placeholder">
        <Icon name="windows" size={16} />
        <span>{t("common.floatingNow", { name: t(def.titleKey) })}</span>
        <button type="button" className="nv-link" onClick={() => useFloating.getState().close(panelId)}>
          {t("common.dockBack")}
        </button>
      </div>
    );
  }
  return (
    <Panel title={t(def.titleKey)} icon={def.icon} fill={fill} flush collapsible={collapsible} storageKey={collapsible ? panelId : undefined} actions={actions} onPopOut={() => useFloating.getState().open(panelId)}>
      <Comp />
    </Panel>
  );
}
