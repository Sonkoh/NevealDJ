import { useEffect, useRef } from "react";

/**
 * Procedural gobo image (15 patterns by hash, 0 = open). Drawn as white light on black disc,
 * same family of shapes the visualizer uses for its gobo texture array.
 */
export function drawGobo(ctx: CanvasRenderingContext2D, size: number, hash: number, name = ""): void {
  const r = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(r, r, r - 1, 0, Math.PI * 2);
  ctx.fillStyle = "#050608";
  ctx.fill();
  ctx.clip();
  ctx.translate(r, r);
  ctx.fillStyle = "#f4f2e8";
  ctx.strokeStyle = "#f4f2e8";
  const R = r * 0.86;
  const lower = name.toLowerCase();
  const h = hash <= 0 ? 0 : ((hash - 1) % 15) + 1;
  const poly = (n: number, rad: number, rot = 0) => {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      ctx[i ? "lineTo" : "moveTo"](Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
  };
  if (h === 0 || lower.includes("open")) {
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  } else switch (h) {
    case 1: // dots ring
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * R * 0.62, Math.sin(a) * R * 0.62, R * 0.17, 0, Math.PI * 2); ctx.fill(); }
      break;
    case 2: // star
      ctx.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2; const rr = i % 2 ? R * 0.4 : R; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      ctx.closePath(); ctx.fill();
      break;
    case 3: // radial spokes
      for (let i = 0; i < 12; i++) { ctx.save(); ctx.rotate((i / 12) * Math.PI * 2); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R, -R * 0.12); ctx.lineTo(R, R * 0.12); ctx.closePath(); ctx.fill(); ctx.restore(); }
      break;
    case 4: // concentric rings
      ctx.lineWidth = R * 0.12;
      for (const k of [0.3, 0.6, 0.9]) { ctx.beginPath(); ctx.arc(0, 0, R * k, 0, Math.PI * 2); ctx.stroke(); }
      break;
    case 5: // triangle
      poly(3, R, -Math.PI / 2); ctx.fill();
      break;
    case 6: // bars
      for (let i = -2; i <= 2; i++) ctx.fillRect(i * R * 0.36 - R * 0.1, -R, R * 0.2, R * 2);
      break;
    case 7: // flower petals
      for (let i = 0; i < 6; i++) { ctx.save(); ctx.rotate((i / 6) * Math.PI * 2); ctx.beginPath(); ctx.ellipse(R * 0.5, 0, R * 0.42, R * 0.18, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); }
      break;
    case 8: // breakup (pseudo-random blobs)
      for (let i = 0; i < 22; i++) { const a = i * 2.39996, d = Math.sqrt(i / 22) * R * 0.9; ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, R * (0.08 + ((i * 37) % 7) / 70), 0, Math.PI * 2); ctx.fill(); }
      break;
    case 9: // spiral
      ctx.lineWidth = R * 0.12; ctx.beginPath();
      for (let i = 0; i <= 80; i++) { const a = (i / 80) * Math.PI * 5, d = (i / 80) * R; ctx.lineTo(Math.cos(a) * d, Math.sin(a) * d); }
      ctx.stroke();
      break;
    case 10: // square grid
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) ctx.fillRect(x * R * 0.38 - R * 0.13, y * R * 0.38 - R * 0.13, R * 0.26, R * 0.26);
      break;
    case 11: // hexagon outline
      ctx.lineWidth = R * 0.16; poly(6, R * 0.75); ctx.stroke();
      break;
    case 12: // cross
      ctx.fillRect(-R, -R * 0.14, R * 2, R * 0.28); ctx.fillRect(-R * 0.14, -R, R * 0.28, R * 2);
      break;
    case 13: // half moon / wedge
      ctx.beginPath(); ctx.arc(0, 0, R, Math.PI * 0.15, Math.PI * 1.15); ctx.fill();
      break;
    case 14: // dot cluster center + ring
      ctx.beginPath(); ctx.arc(0, 0, R * 0.3, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = R * 0.1; ctx.beginPath(); ctx.arc(0, 0, R * 0.75, 0, Math.PI * 2); ctx.stroke();
      break;
    default: // 15: waves
      ctx.lineWidth = R * 0.1;
      for (let k = -2; k <= 2; k++) { ctx.beginPath(); for (let x = -R; x <= R; x += R / 20) ctx.lineTo(x, k * R * 0.38 + Math.sin(x / R * 6) * R * 0.1); ctx.stroke(); }
      break;
  }
  ctx.restore();
}

export function GoboIcon(p: { hash: number; name?: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = p.size ?? 36;
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    cv.width = cv.height = px;
    drawGobo(cv.getContext("2d")!, px, p.hash, p.name);
  }, [p.hash, p.name, size]);
  return <canvas ref={ref} className="nv-prog-gobo" style={{ width: size, height: size }} />;
}
