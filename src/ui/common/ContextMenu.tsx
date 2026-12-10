import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { Icon } from "./icons.tsx";

export interface MenuItem {
  label?: string;
  icon?: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  onClick?: () => void;
  /** separator line */
  sep?: boolean;
  /** non clickable section title */
  header?: boolean;
}

const useMenu = create<{ menu: { x: number; y: number; items: MenuItem[]; minWidth?: number } | null }>(() => ({ menu: null }));

/** open a context menu at the mouse position (or at an element when passed a DOMRect) */
export function openContextMenu(at: { clientX: number; clientY: number } | DOMRect, items: MenuItem[], minWidth?: number): void {
  const x = "clientX" in at ? at.clientX : at.left;
  const y = "clientY" in at ? at.clientY : at.bottom + 4;
  useMenu.setState({ menu: { x, y, items, minWidth } });
}
export function closeContextMenu(): void {
  useMenu.setState({ menu: null });
}

export function ContextMenuHost() {
  const menu = useMenu((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    if (!menu || !ref.current) {
      setPos(null);
      return;
    }
    const r = ref.current.getBoundingClientRect();
    let x = menu.x;
    let y = menu.y;
    if (x + r.width > window.innerWidth - 6) x = Math.max(6, window.innerWidth - r.width - 6);
    if (y + r.height > window.innerHeight - 6) y = Math.max(6, menu.y - r.height);
    setPos({ x, y });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "pointerdown" && ref.current?.contains(e.target as Node)) return;
      closeContextMenu();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", close, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", close, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  if (!menu) return null;
  return (
    <div
      ref={ref}
      className="nv-menu"
      style={{ left: (pos ?? menu).x, top: (pos ?? menu).y, minWidth: menu.minWidth, visibility: pos ? "visible" : "hidden" }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.items.map((it, i) =>
        it.sep ? (
          <div key={i} className="nv-menu-sep" />
        ) : it.header ? (
          <div key={i} className="nv-menu-header">
            {it.label}
          </div>
        ) : (
          <button
            key={i}
            type="button"
            className={"nv-menu-item" + (it.danger ? " is-danger" : "")}
            disabled={it.disabled}
            onClick={() => {
              closeContextMenu();
              it.onClick?.();
            }}
          >
            <span className="nv-menu-icon">{it.checked ? <Icon name="check" size={13} /> : it.icon ? <Icon name={it.icon} size={14} /> : null}</span>
            <span className="nv-menu-label">{it.label}</span>
            {it.shortcut && <span className="nv-menu-shortcut">{it.shortcut}</span>}
          </button>
        ),
      )}
    </div>
  );
}
