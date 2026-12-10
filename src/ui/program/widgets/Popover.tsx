import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import "../program.css";

export interface Anchor {
  x: number;
  y: number;
  /** optional anchor box height to flip above */
  h?: number;
}

export function anchorOf(el: Element | null | undefined, below = true): Anchor {
  if (!el) return { x: 100, y: 100 };
  const r = el.getBoundingClientRect();
  return below ? { x: r.left, y: r.bottom + 4, h: r.height + 8 } : { x: r.left, y: r.top };
}

/** floating panel rendered in a portal, closes on outside click / Escape */
export function Popover(props: { anchor: Anchor; onClose: () => void; children: ReactNode; className?: string; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: props.anchor.x, top: props.anchor.y });
  const { onClose } = props;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let left = props.anchor.x, top = props.anchor.y;
    if (left + r.width > window.innerWidth - 6) left = Math.max(6, window.innerWidth - r.width - 6);
    if (top + r.height > window.innerHeight - 6) top = Math.max(6, props.anchor.y - (props.anchor.h ?? 0) - r.height);
    setPos({ left, top });
  }, [props.anchor.x, props.anchor.y, props.anchor.h]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
    };
    const id = setTimeout(() => window.addEventListener("pointerdown", down, true), 0);
    window.addEventListener("keydown", key, true);
    return () => {
      clearTimeout(id);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [onClose]);

  return createPortal(
    <div ref={ref} className={"nv-prog-pop " + (props.className ?? "")} style={{ left: pos.left, top: pos.top, width: props.width }} onContextMenu={(e) => e.preventDefault()}>
      {props.children}
    </div>,
    document.body,
  );
}

export type MenuItem = { label: string; onClick: () => void; danger?: boolean; disabled?: boolean; checked?: boolean; swatch?: string } | "-";

export function Menu(props: { anchor: Anchor; items: MenuItem[]; onClose: () => void }) {
  return (
    <Popover anchor={props.anchor} onClose={props.onClose} className="nv-prog-menu">
      {props.items.map((it, i) =>
        it === "-" ? (
          <div key={i} className="nv-prog-menu-sep" />
        ) : (
          <button
            key={i}
            className={"nv-prog-menu-item" + (it.danger ? " danger" : "")}
            disabled={it.disabled}
            onClick={() => {
              props.onClose();
              it.onClick();
            }}
          >
            <span className="nv-prog-menu-check">{it.checked ? "✓" : ""}</span>
            {it.swatch && <span className="nv-prog-menu-swatch" style={{ background: it.swatch }} />}
            {it.label}
          </button>
        ),
      )}
    </Popover>
  );
}

/** small text prompt popover (rename etc.) */
export function TextPrompt(props: { anchor: Anchor; title: string; value: string; onSubmit: (v: string) => void; onClose: () => void; okLabel: string }) {
  const [v, setV] = useState(props.value);
  return (
    <Popover anchor={props.anchor} onClose={props.onClose} className="nv-prog-prompt">
      <div className="nv-prog-prompt-title">{props.title}</div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          props.onSubmit(v.trim());
          props.onClose();
        }}
      >
        <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} />
        <button type="submit" className="nv-prog-btn accent">{props.okLabel}</button>
      </form>
    </Popover>
  );
}

/** hook managing one open popover/menu at a time */
export function usePop<T>(): [T | null, (v: T | null) => void] {
  const [s, set] = useState<T | null>(null);
  return [s, set];
}
