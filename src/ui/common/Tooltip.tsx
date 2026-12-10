import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Global tooltip host: any element with a `data-tip` attribute gets a styled tooltip after a short delay.
 * (one listener for the whole app, no per-element state)
 */
export function TooltipHost() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; below: boolean } | null>(null);
  const timer = useRef<number>(0);
  const current = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const hide = () => {
      window.clearTimeout(timer.current);
      current.current = null;
      setTip(null);
    };
    const over = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.("[data-tip]") as HTMLElement | null;
      if (el === current.current) return;
      hide();
      if (!el) return;
      const text = el.getAttribute("data-tip");
      if (!text) return;
      current.current = el;
      timer.current = window.setTimeout(() => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        const below = r.top < 60;
        setTip({ text, x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, below });
      }, 450);
    };
    window.addEventListener("mouseover", over);
    window.addEventListener("pointerdown", hide, true);
    window.addEventListener("wheel", hide, { passive: true });
    window.addEventListener("blur", hide);
    return () => {
      window.removeEventListener("mouseover", over);
      window.removeEventListener("pointerdown", hide, true);
      window.removeEventListener("wheel", hide);
      window.removeEventListener("blur", hide);
    };
  }, []);

  const ref = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState(0);
  useEffect(() => {
    if (!tip || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    let d = 0;
    if (r.left < 4) d = 4 - r.left;
    else if (r.right > window.innerWidth - 4) d = window.innerWidth - 4 - r.right;
    setDx(d);
  }, [tip]);

  if (!tip) return null;
  return (
    <div
      ref={ref}
      className={"nv-tooltip" + (tip.below ? " is-below" : "")}
      style={{ left: tip.x + dx, top: tip.y }}
    >
      {tip.text}
    </div>
  );
}

/** wrapper for elements that cannot take data-tip themselves */
export function Tooltip({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className="nv-tip-wrap" data-tip={text}>
      {children}
    </span>
  );
}
