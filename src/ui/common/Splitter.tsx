import { useRef } from "react";

/**
 * Drag handle between two areas. `direction="x"` resizes widths (vertical bar), "y" heights.
 * onDrag receives the pixel delta since drag start; `invert` flips the sign (for right/bottom docks).
 */
export function Splitter({ direction, onDrag, onEnd, onDoubleClick, invert, className }: { direction: "x" | "y"; onDrag: (delta: number) => void; onEnd?: () => void; onDoubleClick?: () => void; invert?: boolean; className?: string }) {
  const start = useRef<number | null>(null);
  return (
    <div
      className={"nv-splitter nv-splitter-" + direction + (className ? " " + className : "")}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        start.current = direction === "x" ? e.clientX : e.clientY;
        document.body.classList.add(direction === "x" ? "is-resizing-x" : "is-resizing-y");
      }}
      onPointerMove={(e) => {
        if (start.current == null) return;
        const d = (direction === "x" ? e.clientX : e.clientY) - start.current;
        onDrag(invert ? -d : d);
      }}
      onPointerUp={() => {
        if (start.current == null) return;
        start.current = null;
        document.body.classList.remove("is-resizing-x", "is-resizing-y");
        onEnd?.();
      }}
      onPointerCancel={() => {
        start.current = null;
        document.body.classList.remove("is-resizing-x", "is-resizing-y");
      }}
      onDoubleClick={onDoubleClick}
      role="separator"
      aria-orientation={direction === "x" ? "vertical" : "horizontal"}
    />
  );
}
