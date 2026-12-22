import { useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { Room, RoomFeature } from "../../../planner/types.ts";
import { clamp, wallLength } from "../../../planner/geom.ts";
import { useT } from "../../../i18n/index.ts";

type Drag = { kind: "right" | "front" | "both" } | { kind: "feature"; id: string };

const snap = (v: number, s = 0.1) => Math.round(v / s) * s;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** keep doors / columns inside a (possibly resized) room */
export function fitFeatures(room: Room): Room {
  return {
    ...room,
    features: room.features.map((f): RoomFeature => {
      if (f.kind === "column") {
        const mx = Math.max(0, room.w / 2 - f.size / 2), mz = Math.max(0, room.d / 2 - f.size / 2);
        return { ...f, x: r2(clamp(f.x, -mx, mx)), z: r2(clamp(f.z, -mz, mz)) };
      }
      const half = wallLength(room, f.wall) / 2;
      const w = Math.min(f.w, half * 2);
      return { ...f, w, pos: r2(clamp(f.pos, -half + w / 2, half - w / 2)) };
    }),
  };
}

/** draggable top view of the room: edges resize, doors slide along (and across) walls, columns move */
export function RoomPlan({ room, onChange, selected, onSelect }: { room: Room; onChange: (r: Room) => void; selected: string | null; onSelect: (id: string | null) => void }) {
  const t = useT();
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ d: Drag; view: number } | null>(null);
  // the scale is frozen while dragging so the edge follows the pointer
  const view = drag?.view ?? Math.max(room.w, room.d) * 1.22 + 0.6;
  const px = view / 270;

  const at = (e: RPointerEvent): [number, number] => {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x, p.y];
  };
  const start = (d: Drag) => (e: RPointerEvent) => {
    e.stopPropagation();
    svg.current?.setPointerCapture(e.pointerId);
    setDrag({ d, view });
    onSelect(d.kind === "feature" ? d.id : null);
  };
  const move = (e: RPointerEvent) => {
    if (!drag) return;
    const [x, z] = at(e);
    const d = drag.d;
    if (d.kind !== "feature") {
      const n = { ...room };
      if (d.kind !== "front") n.w = r2(clamp(snap(Math.abs(x) * 2), 2, 60));
      if (d.kind !== "right") n.d = r2(clamp(snap(Math.abs(z) * 2), 2, 60));
      onChange(fitFeatures(n));
      return;
    }
    onChange(
      fitFeatures({
        ...room,
        features: room.features.map((f): RoomFeature => {
          if (f.id !== d.id) return f;
          if (f.kind === "column") return { ...f, x: snap(x), z: snap(z) };
          const dist = { back: Math.abs(z + room.d / 2), front: Math.abs(z - room.d / 2), left: Math.abs(x + room.w / 2), right: Math.abs(x - room.w / 2) };
          const wall = (Object.keys(dist) as (keyof typeof dist)[]).reduce((a, b) => (dist[b] < dist[a] ? b : a), f.wall);
          return { ...f, wall, pos: snap(wall === "back" || wall === "front" ? x : z) };
        }),
      }),
    );
  };

  const { w, d } = room;
  const T = 3 * px;
  return (
    <svg ref={svg} className="nv-plan-room" viewBox={`${-view / 2} ${-view / 2} ${view} ${view}`} onPointerMove={move} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)} onPointerDown={() => onSelect(null)}>
      <rect x={-w / 2} y={-d / 2} width={w} height={d} className="nv-plan-floor" />
      <g className="nv-plan-grid" strokeWidth={px * 0.5}>
        {Array.from({ length: Math.max(0, Math.ceil(w) - 1) }, (_, i) => -Math.floor((w - 0.01) / 2) + i).filter((x) => Math.abs(x) < w / 2).map((x) => <line key={"x" + x} x1={x} x2={x} y1={-d / 2} y2={d / 2} />)}
        {Array.from({ length: Math.max(0, Math.ceil(d) - 1) }, (_, i) => -Math.floor((d - 0.01) / 2) + i).filter((z) => Math.abs(z) < d / 2).map((z) => <line key={"z" + z} y1={z} y2={z} x1={-w / 2} x2={w / 2} />)}
      </g>
      {([["back", -w / 2, -d / 2, w / 2, -d / 2], ["front", -w / 2, d / 2, w / 2, d / 2], ["left", -w / 2, -d / 2, -w / 2, d / 2], ["right", w / 2, -d / 2, w / 2, d / 2]] as const).map(([s, x1, y1, x2, y2]) => (
        <line key={s} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={T} className={"nv-plan-wall" + (room.walls[s] ? "" : " is-open")} strokeDasharray={room.walls[s] ? undefined : `${4 * px} ${4 * px}`} />
      ))}
      <text x={0} y={-d / 2 + 15 * px} fontSize={10 * px} className="nv-plan-label">{t("plan.stageSide")}</text>
      <text x={0} y={d / 2 - 8 * px} fontSize={10 * px} className="nv-plan-label">{t("plan.audienceSide")}</text>
      <text x={0} y={-d / 2 - 7 * px} fontSize={11 * px} className="nv-plan-dim">{w.toFixed(1)} m</text>
      <text x={-w / 2 - 7 * px} y={0} fontSize={11 * px} className="nv-plan-dim" transform={`rotate(-90 ${-w / 2 - 7 * px} 0)`}>{d.toFixed(1)} m</text>

      <line x1={w / 2} x2={w / 2} y1={-d / 2} y2={d / 2} strokeWidth={14 * px} className="nv-plan-edge is-x" onPointerDown={start({ kind: "right" })} />
      <line x1={-w / 2} x2={w / 2} y1={d / 2} y2={d / 2} strokeWidth={14 * px} className="nv-plan-edge is-y" onPointerDown={start({ kind: "front" })} />
      <circle cx={w / 2} cy={d / 2} r={6 * px} className="nv-plan-handle" onPointerDown={start({ kind: "both" })} />

      {room.features.map((f) => {
        const cls = "nv-plan-feature" + (selected === f.id ? " is-selected" : "");
        if (f.kind === "column") return <rect key={f.id} x={f.x - f.size / 2} y={f.z - f.size / 2} width={f.size} height={f.size} strokeWidth={px * 1.5} className={cls} onPointerDown={start({ kind: "feature", id: f.id })} />;
        const along = f.wall === "back" || f.wall === "front";
        const cx = along ? f.pos : f.wall === "left" ? -w / 2 : w / 2;
        const cz = along ? (f.wall === "back" ? -d / 2 : d / 2) : f.pos;
        const th = 9 * px;
        return <rect key={f.id} x={cx - (along ? f.w : th) / 2} y={cz - (along ? th : f.w) / 2} width={along ? f.w : th} height={along ? th : f.w} rx={2 * px} strokeWidth={px * 1.5} className={cls + " is-door"} onPointerDown={start({ kind: "feature", id: f.id })} />;
      })}
    </svg>
  );
}
