import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useId } from "react";
import { createPortal } from "react-dom";

export type AutomationPoint = {
  id: string;
  x: number;
  y: number;
};

type AutomationClipsProps = {
  value?: AutomationPoint[];
  onChange?: (points: AutomationPoint[]) => void;
  curve?: boolean;
  minGap?: number;
  snapStep?: number;
  gridDivisions?: number;
  highlight?: boolean;
  onGrabPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
  onBodyPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void;
};

const defaultPoints: AutomationPoint[] = [
  { id: "start", x: 0, y: 1 },
  { id: "end", x: 1, y: 1 },
];

const VIEWBOX_WIDTH = 1000;
const VIEWBOX_HEIGHT = 200;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

const toPath = (points: AutomationPoint[], width: number, height: number, padding: number, curve: boolean) => {
  if (points.length === 0) return "";
  const toX = (x: number) => padding + x * (width - padding * 2);
  const toY = (y: number) => padding + (1 - y) * (height - padding * 2);
  const sorted = [...points].sort((a, b) => a.x - b.x);
  if (!curve || sorted.length < 3) {
    return sorted
      .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${toX(pt.x)} ${toY(pt.y)}`)
      .join(" ");
  }
  const n = sorted.length;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dx = sorted[i + 1].x - sorted[i].x || 1e-6;
    d.push((sorted[i + 1].y - sorted[i].y) / dx);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
    }
  }
  for (let i = 0; i < n - 1; i += 1) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const sum = a * a + b * b;
    if (sum > 9) {
      const t = 3 / Math.sqrt(sum);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  const parts: string[] = [];
  parts.push(`M ${toX(sorted[0].x)} ${toY(sorted[0].y)}`);
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = sorted[i];
    const p1 = sorted[i + 1];
    const dx = p1.x - p0.x || 1e-6;
    const c1x = p0.x + dx / 3;
    const c1y = p0.y + (m[i] * dx) / 3;
    const c2x = p1.x - dx / 3;
    const c2y = p1.y - (m[i + 1] * dx) / 3;
    parts.push(
      `C ${toX(c1x)} ${toY(c1y)} ${toX(c2x)} ${toY(c2y)} ${toX(p1.x)} ${toY(p1.y)}`,
    );
  }
  return parts.join(" ");
};

function AutomatizationClips({
  value,
  onChange,
  curve = true,
  minGap = 0.02,
  snapStep,
  gridDivisions,
  highlight = false,
  onGrabPointerDown,
  onBodyPointerDown,
}: AutomationClipsProps) {
  const [internalPoints, setInternalPoints] = useState<AutomationPoint[]>(defaultPoints);
  const points = value ?? internalPoints;
  const clipId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [viewScale, setViewScale] = useState({ x: 1, y: 1 });
  const [isPresetMenuOpen, setIsPresetMenuOpen] = useState(false);
  const presetMenuRef = useRef<HTMLDivElement | null>(null);
  const presetAnchorRef = useRef<HTMLDivElement | null>(null);
  const [presetMenuPosition, setPresetMenuPosition] = useState<{ top: number; left: number } | null>(null);
  const presetItems = useMemo(
    () => ([
      {
        id: "ease-in-out-in",
        title: "Ease in-out (entrada)",
        points: [
          { x: 0, y: 0 },
          { x: 0.25, y: 0.08 },
          { x: 0.75, y: 0.92 },
          { x: 1, y: 1 },
        ],
      },
      {
        id: "ease-in-out-out",
        title: "Ease in-out (salida)",
        points: [
          { x: 0, y: 1 },
          { x: 0.25, y: 0.92 },
          { x: 0.75, y: 0.08 },
          { x: 1, y: 0 },
        ],
      },
      {
        id: "linear-in",
        title: "Linear (entrada)",
        points: [
          { x: 0, y: 0 },
          { x: 1, y: 1 },
        ],
      },
      {
        id: "linear-out",
        title: "Linear (salida)",
        points: [
          { x: 0, y: 1 },
          { x: 1, y: 0 },
        ],
      },
      {
        id: "peak",
        title: "0-100-0",
        points: [
          { x: 0, y: 0 },
          { x: 0.5, y: 1 },
          { x: 1, y: 0 },
        ],
      },
      {
        id: "valley",
        title: "100-0-100",
        points: [
          { x: 0, y: 1 },
          { x: 0.5, y: 0 },
          { x: 1, y: 1 },
        ],
      },
      {
        id: "peaks-2",
        title: "2 peaks (down)",
        points: [
          { x: 0, y: 1 },
          { x: 0.49, y: 0 },
          { x: 0.5, y: 1 },
          { x: 1, y: 0 },
        ],
      },
      {
        id: "peaks-3",
        title: "3 peaks (down)",
        points: [
          { x: 0, y: 1 },
          { x: 0.32, y: 0 },
          { x: 0.33, y: 1 },
          { x: 0.65, y: 0 },
          { x: 0.66, y: 1 },
          { x: 1, y: 0 },
        ],
      },
      {
        id: "peaks-4",
        title: "4 peaks (down)",
        points: [
          { x: 0, y: 1 },
          { x: 0.24, y: 0 },
          { x: 0.25, y: 1 },
          { x: 0.49, y: 0 },
          { x: 0.5, y: 1 },
          { x: 0.74, y: 0 },
          { x: 0.75, y: 1 },
          { x: 1, y: 0 },
        ],
      },
    ]),
    [],
  );

  const updatePoints = useCallback(
    (next: AutomationPoint[]) => {
      if (!value) {
        setInternalPoints(next);
      }
      onChange?.(next);
    },
    [onChange, value],
  );

  const snapNormalizedX = useCallback(
    (x: number) => {
      if (!snapStep || snapStep <= 0) return x;
      const stepped = Math.round(x / snapStep) * snapStep;
      return clamp(stepped, 0, 1);
    },
    [snapStep],
  );

  const getNormalized = useCallback((event: React.MouseEvent | React.PointerEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp(1 - (event.clientY - rect.top) / rect.height, 0, 1);
    return { x, y };
  }, []);

  const handleDoubleClick = useCallback(
    (event: React.MouseEvent) => {
      const normalized = getNormalized(event);
      if (!normalized) return;
      const sorted = [...points].sort((a, b) => a.x - b.x);
      const idx = sorted.findIndex((pt) => Math.abs(pt.x - normalized.x) < minGap);
      if (idx > 0 && idx < sorted.length - 1) {
      const next = sorted.filter((pt) => pt.id !== sorted[idx].id);
      updatePoints(next);
      return;
    }
    const next = [...points, { id: `pt-${Date.now()}`, x: snapNormalizedX(normalized.x), y: normalized.y }]
      .sort((a, b) => a.x - b.x);
    updatePoints(next);
  },
    [getNormalized, minGap, points, snapNormalizedX, updatePoints],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent, id: string) => {
      event.stopPropagation();
      onBodyPointerDown?.(event);
      setDraggingId(id);
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    },
    [onBodyPointerDown],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent) => {
      if (!draggingId) return;
      const normalized = getNormalized(event);
      if (!normalized) return;
      const sorted = [...points].sort((a, b) => a.x - b.x);
      const index = sorted.findIndex((pt) => pt.id === draggingId);
      if (index < 0) return;
      const prev = sorted[index - 1];
      const next = sorted[index + 1];
      const minX = prev ? prev.x + minGap : 0;
      const maxX = next ? next.x - minGap : 1;
      const clampedX = clamp(normalized.x, minX, maxX);
      const nextPoint = {
        ...sorted[index],
        x: clamp(snapNormalizedX(clampedX), minX, maxX),
        y: clamp(normalized.y, 0, 1),
      };
      const updated = sorted.map((pt) => (pt.id === draggingId ? nextPoint : pt));
      updatePoints(updated);
    },
    [draggingId, getNormalized, minGap, points, snapNormalizedX, updatePoints],
  );

  const handlePointerUp = useCallback(() => {
    setDraggingId(null);
  }, []);

  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect?.width || !rect?.height) return;
      setViewScale((prev) => {
        const nextX = rect.width / VIEWBOX_WIDTH;
        const nextY = rect.height / VIEWBOX_HEIGHT;
        if (Math.abs(prev.x - nextX) < 0.001 && Math.abs(prev.y - nextY) < 0.001) {
          return prev;
        }
        return { x: nextX, y: nextY };
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const handleGrabPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onGrabPointerDown?.(event);
  }, [onGrabPointerDown]);

  const handleBodyPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    onBodyPointerDown?.(event);
  }, [onBodyPointerDown]);

  const updatePresetMenuPosition = useCallback(() => {
    const anchor = containerRef.current;
    if (!anchor) return;
    const anchorRect = anchor.getBoundingClientRect();
    const menu = presetMenuRef.current;
    const columns = 3;
    const rows = Math.ceil(presetItems.length / columns);
    const estimatedWidth = columns * 40 + (columns - 1) * 4 + 8 + 2;
    const estimatedHeight = rows * 40 + (rows - 1) * 4 + 8 + 2;
    const menuRect = menu?.getBoundingClientRect();
    const menuWidth = menuRect?.width ?? estimatedWidth;
    const menuHeight = menuRect?.height ?? estimatedHeight;
    const nextTop = anchorRect.top - menuHeight - 6;
    const nextLeft = anchorRect.right - menuWidth - 2;
    setPresetMenuPosition({
      top: Math.max(4, nextTop),
      left: Math.max(4, nextLeft),
    });
  }, [presetItems.length]);

  useEffect(() => {
    if (!isPresetMenuOpen) return;
    updatePresetMenuPosition();
    const handleScroll = () => updatePresetMenuPosition();
    window.addEventListener("resize", handleScroll);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("resize", handleScroll);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [isPresetMenuOpen, updatePresetMenuPosition]);

  useEffect(() => {
    const handlePresetOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ id: string }>).detail;
      if (!detail || detail.id === clipId) return;
      setIsPresetMenuOpen(false);
    };
    window.addEventListener("autoClipPresetOpen", handlePresetOpen as EventListener);
    return () => window.removeEventListener("autoClipPresetOpen", handlePresetOpen as EventListener);
  }, [clipId]);

  useLayoutEffect(() => {
    if (!isPresetMenuOpen) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      updatePresetMenuPosition();
      raf2 = requestAnimationFrame(updatePresetMenuPosition);
    });
    return () => {
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [isPresetMenuOpen, updatePresetMenuPosition]);

  useEffect(() => {
    if (!isPresetMenuOpen) return;
    const handleOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (presetAnchorRef.current?.contains(target)) return;
      if (presetMenuRef.current?.contains(target)) return;
      setIsPresetMenuOpen(false);
    };
    window.addEventListener("pointerdown", handleOutsideClick);
    return () => window.removeEventListener("pointerdown", handleOutsideClick);
  }, [isPresetMenuOpen]);
  const gridLines = useMemo(() => {
    const divisions = Math.max(1, Math.round(gridDivisions ?? 12));
    return Array.from({ length: divisions + 1 }, (_, idx) => idx / divisions);
  }, [gridDivisions]);
  const path = useMemo(() => toPath(points, VIEWBOX_WIDTH, VIEWBOX_HEIGHT, 12, curve), [curve, points]);
  const scaleX = viewScale.x || 1;
  const scaleY = viewScale.y || 1;
  const hitRadius = 14;
  const pointRadius = 2.52;
  const applyPreset = useCallback(
    (presetId: string) => {
      const preset = presetItems.find((item) => item.id === presetId);
      if (!preset) return;
      const baseId = `${preset.id}-${Date.now()}`;
      const next = preset.points.map((pt, idx) => ({
        id: `${baseId}-${idx}`,
        x: pt.x,
        y: pt.y,
      }));
      updatePoints(next);
    },
    [presetItems, updatePoints],
  );

  return (
    <main
      ref={containerRef}
      className="module-1 w-full rounded border border-[#1d1d1d] resize-comp-auto-clip"
      style={{ height: "100%" }}
      onDoubleClick={handleDoubleClick}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      <div
        className={`module cursor-grab active:cursor-grabbing flex justify-center items-center rounded-t-sm ${highlight ? "bg-white!" : ""}`}
        onPointerDown={handleGrabPointerDown}
      >
        <i className="pi pi-ellipsis-h text-gray-500"></i>
      </div>
      <div
        className="w-full h-full relative"
        onMouseDown={(event) => event.stopPropagation()}
        onPointerDown={handleBodyPointerDown}
      >
        <div
          ref={presetAnchorRef}
          className="absolute top-[2px] right-[2px] z-10"
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setIsPresetMenuOpen((prev) => {
                const next = !prev;
                if (next) {
                  window.dispatchEvent(new CustomEvent("autoClipPresetOpen", { detail: { id: clipId } }));
                }
                return next;
              });
            }}
            className="bg-transparent border-0 rounded px-1 text-gray-500 hover:text-gray-400"
            title="Presets"
          >
            <i className="pi pi-wrench text-[.8em]"></i>
          </button>
        </div>
        {isPresetMenuOpen
          ? createPortal(
            <div
              ref={presetMenuRef}
              className="grid grid-cols-3 gap-1 rounded border border-gray-700 bg-gray-900/95 p-1"
              style={{
                position: "fixed",
                top: presetMenuPosition?.top ?? -9999,
                left: presetMenuPosition?.left ?? -9999,
                zIndex: 9999,
              }}
              onMouseDown={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
            >
              {presetItems.map((item) => {
                const previewPath = toPath(
                  item.points.map((pt, idx) => ({ id: `${item.id}-${idx}`, x: pt.x, y: pt.y })),
                  100,
                  100,
                  8,
                  true,
                );
                const previewFillId = `preset-fill-${item.id}`;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="flex h-10 w-10 items-center justify-center rounded border border-gray-700 bg-gray-800 hover:bg-gray-700"
                    title={item.title}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      applyPreset(item.id);
                    }}
                  >
                    <svg viewBox="0 0 100 100" className="h-8 w-8">
                      <defs>
                        <linearGradient id={previewFillId} x1="0" x2="0" y1="0" y2="1">
                          <stop offset="0%" stopColor="rgba(255,255,255,0.22)" />
                          <stop offset="100%" stopColor="rgba(255,255,255,0.06)" />
                        </linearGradient>
                      </defs>
                      <rect x="0" y="0" width="100" height="100" fill="transparent" />
                      {previewPath ? (
                        <>
                          <path d={`${previewPath} L 92 92 L 8 92 Z`} fill={`url(#${previewFillId})`} stroke="none" />
                          <path d={previewPath} fill="none" stroke="#f4fff7" strokeWidth="2" />
                        </>
                      ) : null}
                    </svg>
                  </button>
                );
              })}
            </div>,
            document.body,
          )
          : null}
        <svg viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`} preserveAspectRatio="none" className="w-full h-full">
          <defs>
            <linearGradient id="automation-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="rgba(255,255,255,0.22)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.06)" />
            </linearGradient>
          </defs>
          {gridLines.map((t) => (
            <line
              key={`v-${t}`}
              x1={12 + t * (1000 - 24)}
              x2={12 + t * (1000 - 24)}
              y1={12}
              y2={188}
              stroke="rgba(255,255,255,0.06)"
              strokeWidth="1"
            />
          ))}
          {gridLines.map((t) => (
            <line
              key={`h-${t}`}
              x1={12}
              x2={988}
              y1={12 + t * (200 - 24)}
              y2={12 + t * (200 - 24)}
              stroke="rgba(255,255,255,0.04)"
              strokeWidth="1"
            />
          ))}
          {path ? (
            <>
              <path
                d={`${path} L 988 188 L 12 188 Z`}
                fill="url(#automation-fill)"
                stroke="none"
              />
              <path d={path} fill="none" stroke="#f4fff7" strokeWidth="2" />
            </>
          ) : null}
          {points.map((pt) => {
            const cx = 12 + pt.x * (VIEWBOX_WIDTH - 24);
            const cy = 12 + (1 - pt.y) * (VIEWBOX_HEIGHT - 24);
            return (
              <g key={pt.id}>
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={hitRadius / scaleX}
                  ry={hitRadius / scaleY}
                  fill="transparent"
                  pointerEvents="all"
                  onPointerDown={(event) => handlePointerDown(event, pt.id)}
                />
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={pointRadius / scaleX}
                  ry={pointRadius / scaleY}
                  fill="#f4fff7"
                  fillOpacity={0.6}
                  stroke="#ffffff"
                  strokeWidth="2"
                  pointerEvents="none"
                />
              </g>
            );
          })}
        </svg>
      </div>
    </main>
  );
}

export default AutomatizationClips;
