import { useEffect, useRef } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import { clamp } from "../model/format.ts";

/**
 * Pan/Tilt pad. x = pan (−panMax..panMax), y = tilt (top = +tilt). Draws a dot per fixture.
 * Emits absolute position and deltas (deltas are scaled by `fine` and shift).
 */
export function XYPad(p: {
  panMax: number;
  tiltMax: number;
  points: [number, number][];
  fine: boolean;
  onDrag: (pan: number, tilt: number, dPan: number, dTilt: number, phase: "start" | "move" | "end", shift: boolean) => void;
  color?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
    if (!w || !h) return;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const ctx = cv.getContext("2d")!;
    ctx.clearRect(0, 0, w, h);
    // grid
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    const stepPan = p.panMax > 200 ? 90 : 45, stepTilt = 45;
    for (let a = -Math.floor(p.panMax / stepPan) * stepPan; a <= p.panMax; a += stepPan) {
      const x = ((a + p.panMax) / (2 * p.panMax)) * w;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let a = -Math.floor(p.tiltMax / stepTilt) * stepTilt; a <= p.tiltMax; a += stepTilt) {
      const y = (1 - (a + p.tiltMax) / (2 * p.tiltMax)) * h;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    const col = p.color ?? "#43b0ff";
    p.points.forEach(([pan, tilt], i) => {
      const x = ((clamp(pan, -p.panMax, p.panMax) + p.panMax) / (2 * p.panMax)) * w;
      const y = (1 - (clamp(tilt, -p.tiltMax, p.tiltMax) + p.tiltMax) / (2 * p.tiltMax)) * h;
      ctx.beginPath();
      ctx.arc(x, y, (i === 0 ? 6 : 3.5) * dpr, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 ? col : "rgba(255,255,255,0.55)";
      ctx.fill();
      if (i === 0) {
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.setLineDash([3 * dpr, 3 * dpr]);
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
        ctx.setLineDash([]);
      }
    });
  });

  const toVal = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    const fx = clamp((e.clientX - r.left) / r.width, 0, 1), fy = clamp((e.clientY - r.top) / r.height, 0, 1);
    return [fx * 2 * p.panMax - p.panMax, (1 - fy) * 2 * p.tiltMax - p.tiltMax] as const;
  };
  const scale = (e: { shiftKey: boolean }) => (p.fine ? 0.1 : 1) * (e.shiftKey ? 0.1 : 1);
  const down = (e: RPointerEvent) => {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
    const [pan, tilt] = toVal(e);
    p.onDrag(pan, tilt, 0, 0, "start", e.shiftKey);
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = ref.current!.getBoundingClientRect();
    const s = scale(e);
    const dPan = ((e.clientX - d.x) / r.width) * 2 * p.panMax * s;
    const dTilt = (-(e.clientY - d.y) / r.height) * 2 * p.tiltMax * s;
    d.x = e.clientX; d.y = e.clientY;
    const [pan, tilt] = toVal(e);
    p.onDrag(pan, tilt, dPan, dTilt, "move", e.shiftKey);
  };
  const up = (e: RPointerEvent) => {
    if (!drag.current) return;
    drag.current = null;
    const [pan, tilt] = toVal(e);
    p.onDrag(pan, tilt, 0, 0, "end", e.shiftKey);
  };
  return <canvas ref={ref} className="nv-prog-xypad" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />;
}
