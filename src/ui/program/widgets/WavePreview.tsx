import { useEffect, useRef } from "react";
import type { EffectInstance, EffectLayer, Waveform } from "../../../show/types.ts";

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** waveform 0..1 at phase p (cycles), UI approximation of the engine waveforms */
export function waveAt(w: Waveform, p: number, duty = 0.5): number {
  const c = Math.floor(p);
  const f = p - c;
  switch (w) {
    case "sine": return 0.5 + 0.5 * Math.sin(f * Math.PI * 2);
    case "cosine": return 0.5 + 0.5 * Math.cos(f * Math.PI * 2);
    case "triangle": return 1 - Math.abs(1 - 2 * f);
    case "saw": return f;
    case "ramp": return 1 - f;
    case "square": return f < duty ? 1 : 0;
    case "pulse": return f < duty ? Math.sin((f / Math.max(0.01, duty)) * Math.PI) : 0;
    case "random": return hash1(c);
    case "step": return Math.floor(f * 4) / 3;
    case "smooth-random": {
      const a = hash1(c), b = hash1(c + 1);
      const s = f * f * (3 - 2 * f);
      return a + (b - a) * s;
    }
    case "bounce": return Math.abs(Math.sin(f * Math.PI));
  }
}

/** phase offsets (0..1 cycles) per target index, following spread settings */
export function spreadPhases(e: EffectInstance, n: number): number[] {
  const sp = e.spread;
  const b = Math.max(1, Math.round(sp.blocks || 1));
  const out: number[] = [];
  let m = Math.ceil(n / b);
  if (sp.groups > 0) m = Math.min(m, Math.round(sp.groups));
  const wings = Math.max(1, Math.round(sp.wings || 1));
  const ws = wings >= 2 ? Math.max(1, Math.ceil(m / wings)) : m;
  for (let i = 0; i < n; i++) {
    let j = Math.floor(i / b);
    if (sp.groups > 0) j = j % Math.round(sp.groups);
    let k = j, mm = m;
    if (wings >= 2) {
      const wi = Math.floor(j / ws);
      k = j % ws;
      if (wi % 2 === 1) k = ws - 1 - k;
      mm = ws;
    }
    const frac = mm > 1 ? k / mm : 0;
    let ph = sp.phaseStart + (sp.phaseEnd - sp.phaseStart) * frac;
    if (sp.mode === "random") ph = hash1(i * 13.7) * 360;
    out.push(ph / 360);
  }
  return out;
}

/** animated mini preview of one layer; dots = targets at their phase */
export function WavePreview(p: { effect: EffectInstance; layer: EffectLayer; targets: number; color?: string; width?: number; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const data = useRef(p);
  data.current = p;
  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const cv = ref.current;
      if (!cv || !cv.isConnected) return;
      const { effect, layer, targets, color } = data.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
      if (!w || !h) return;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const ctx = cv.getContext("2d")!;
      ctx.clearRect(0, 0, w, h);
      const pad = 3 * dpr;
      const yOf = (v: number) => h - pad - v * (h - 2 * pad);
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.beginPath(); ctx.moveTo(0, yOf(0.5)); ctx.lineTo(w, yOf(0.5)); ctx.stroke();
      ctx.strokeStyle = color ?? "#b38cff";
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      const lph = layer.phase / 360;
      for (let x = 0; x <= w; x += 2) {
        const v = waveAt(layer.wave, x / w + lph, layer.duty);
        if (x === 0) ctx.moveTo(x, yOf(v)); else ctx.lineTo(x, yOf(v));
      }
      ctx.stroke();
      const hz = effect.rate.mode === "hz" ? effect.rate.hz : 128 / 60 / Math.max(0.0625, effect.rate.beats);
      const time = ((performance.now() - t0) / 1000) * Math.min(hz, 4);
      const phases = spreadPhases(effect, Math.max(1, Math.min(targets, 48)));
      for (let i = 0; i < phases.length; i++) {
        const ph = (((time + phases[i]) % 1) + 1) % 1;
        const v = waveAt(layer.wave, ph + lph, layer.duty);
        ctx.beginPath();
        ctx.arc(ph * w, yOf(v), 2.2 * dpr, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? "#fff" : "rgba(255,255,255,0.55)";
        ctx.fill();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="nv-prog-wave" style={{ width: p.width ?? "100%", height: p.height ?? 40 }} />;
}

/** static thumbnail of a waveform (template gallery) */
export function WaveThumb(p: { wave: Waveform; color: string; duty?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = 36 * dpr, h = 16 * dpr;
    cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d")!;
    // canvas does not resolve CSS variables
    const v = /^var\((--[\w-]+)\)$/.exec(p.color);
    ctx.strokeStyle = v ? getComputedStyle(ctx.canvas).getPropertyValue(v[1]).trim() : p.color;
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 1) {
      const v = waveAt(p.wave, (x / w) * 2, p.duty ?? 0.5);
      const y = h - 2 * dpr - v * (h - 4 * dpr);
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }, [p.wave, p.color, p.duty]);
  return <canvas ref={ref} style={{ width: 36, height: 16, flexShrink: 0 }} />;
}
