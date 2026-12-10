import { useEffect, useRef } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import { hsvToRgb } from "../model/color.ts";

/** HSV colour wheel (hue = angle, saturation = radius) drawn on a canvas. Shows extra dots for other fixtures. */
export function ColorWheel(p: {
  h: number;
  s: number;
  v: number;
  onChange: (h: number, s: number, phase: "start" | "move" | "end") => void;
  dots?: { h: number; s: number }[];
  size?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const dragging = useRef(false);
  const size = p.size ?? 200;

  // pre-render the wheel at V=1 once per size
  useEffect(() => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    const c = document.createElement("canvas");
    c.width = c.height = px;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(px, px);
    const r0 = px / 2;
    for (let y = 0; y < px; y++) {
      for (let x = 0; x < px; x++) {
        const dx = x + 0.5 - r0, dy = y + 0.5 - r0;
        const d = Math.sqrt(dx * dx + dy * dy) / r0;
        const i = (y * px + x) * 4;
        if (d > 1) { img.data[i + 3] = 0; continue; }
        const h = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
        const [r, g, b] = hsvToRgb(h, Math.min(1, d), 1);
        img.data[i] = r * 255;
        img.data[i + 1] = g * 255;
        img.data[i + 2] = b * 255;
        img.data[i + 3] = d > 0.985 ? Math.max(0, (1 - d) / 0.015) * 255 : 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    baseRef.current = c;
  }, [size]);

  useEffect(() => {
    const cv = canvasRef.current;
    const base = baseRef.current;
    if (!cv || !base) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    if (cv.width !== px) { cv.width = px; cv.height = px; }
    const ctx = cv.getContext("2d")!;
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(base, 0, 0);
    if (p.v < 1) {
      ctx.globalCompositeOperation = "source-atop";
      ctx.fillStyle = `rgba(0,0,0,${(1 - p.v) * 0.85})`;
      ctx.fillRect(0, 0, px, px);
      ctx.globalCompositeOperation = "source-over";
    }
    const r0 = px / 2;
    const at = (h: number, s: number) => {
      const a = ((h - 90) * Math.PI) / 180;
      return [r0 + Math.cos(a) * s * r0, r0 + Math.sin(a) * s * r0];
    };
    if (p.dots) for (const d of p.dots) {
      const [x, y] = at(d.h, d.s);
      ctx.beginPath();
      ctx.arc(x, y, 3 * dpr, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(0,0,0,0.7)";
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      ctx.fill();
    }
    const [x, y] = at(p.h, p.s);
    ctx.beginPath();
    ctx.arc(x, y, 7 * dpr, 0, Math.PI * 2);
    ctx.lineWidth = 3 * dpr;
    ctx.strokeStyle = "#000";
    ctx.stroke();
    ctx.lineWidth = 2 * dpr;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
  });

  const pick = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    let h = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (h < 0) h += 360;
    const s = Math.min(1, Math.sqrt(dx * dx + dy * dy) / (r.width / 2));
    return [h % 360, s] as const;
  };
  const down = (e: RPointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging.current = true;
    const [h, s] = pick(e);
    p.onChange(h, s, "start");
  };
  const move = (e: RPointerEvent) => {
    if (!dragging.current) return;
    const [h, s] = pick(e);
    p.onChange(h, s, "move");
  };
  const up = (e: RPointerEvent) => {
    if (!dragging.current) return;
    dragging.current = false;
    const [h, s] = pick(e);
    p.onChange(h, s, "end");
  };
  return <canvas ref={canvasRef} className="nv-prog-colorwheel" style={{ width: size, height: size }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />;
}
