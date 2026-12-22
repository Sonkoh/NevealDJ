import { memo } from "react";
import type { FixtureSpec, Proposal, Room } from "../../../planner/types.ts";
import { roleOf } from "../../../planner/layout.ts";
import { stageObjectSize } from "../../../app/stageCatalog.ts";

const ROLE_COLOR: Record<string, string> = { head: "var(--fam-fx)", wash: "var(--fam-color)", bar: "var(--fam-media)", blinder: "var(--fam-intensity)", laser: "var(--ok)", effect: "var(--fam-gobo)", fog: "var(--fam-control)" };

/** top view thumbnail of a proposal */
export const ProposalPlan = memo(function ProposalPlan({ p, room, specs }: { p: Proposal; room: Room; specs: Map<string, FixtureSpec> }) {
  const pad = Math.max(room.w, room.d) * 0.04;
  const W = room.w + pad * 2, D = room.d + pad * 2;
  const u = Math.max(W / 270, D / 190);
  return (
    <svg className="nv-plan-thumb" viewBox={`${-W / 2} ${-D / 2} ${W} ${D}`} aria-hidden="true">
      <rect x={-room.w / 2} y={-room.d / 2} width={room.w} height={room.d} className="nv-plan-floor" stroke="var(--line-2)" strokeWidth={u * 2} />
      {room.features.map((f) =>
        f.kind === "column" ? (
          <rect key={f.id} x={f.x - f.size / 2} y={f.z - f.size / 2} width={f.size} height={f.size} fill="var(--text-2)" />
        ) : f.wall === "back" || f.wall === "front" ? (
          <line key={f.id} x1={f.pos - f.w / 2} x2={f.pos + f.w / 2} y1={(f.wall === "back" ? -room.d : room.d) / 2} y2={(f.wall === "back" ? -room.d : room.d) / 2} stroke="var(--warn)" strokeWidth={u * 3} />
        ) : (
          <line key={f.id} y1={f.pos - f.w / 2} y2={f.pos + f.w / 2} x1={(f.wall === "left" ? -room.w : room.w) / 2} x2={(f.wall === "left" ? -room.w : room.w) / 2} stroke="var(--warn)" strokeWidth={u * 3} />
        ),
      )}
      {p.stage.map((s, i) => {
        const [w, , d] = stageObjectSize(s.type, s.params);
        const dd = Math.max(d, u * 2.5);
        return (
          <g key={i} transform={`translate(${s.position[0]} ${s.position[2]}) rotate(${-s.rotation[1]})`}>
            <rect x={-w / 2} y={-dd / 2} width={w} height={dd} className={"nv-plan-obj is-" + s.type + (s.suggested ? " is-suggested" : "")} strokeWidth={u} />
          </g>
        );
      })}
      {p.fixtures.map((f, i) => {
        const role = roleOf(specs.get(f.itemId)?.kind ?? "par") ?? "wash";
        const [x, , z] = f.position;
        const flat = Math.hypot(f.dir[0], f.dir[2]);
        const len = 13 * u * Math.min(1, flat * 1.6);
        return (
          <g key={i} stroke={ROLE_COLOR[role]} fill={ROLE_COLOR[role]}>
            {flat > 0.1 && <line x1={x} y1={z} x2={x + (f.dir[0] / flat) * len} y2={z + (f.dir[2] / flat) * len} strokeWidth={u * 1.2} opacity={0.6} />}
            <circle cx={x} cy={z} r={u * 3.4} stroke="var(--bg-0)" strokeWidth={u * 0.8} />
          </g>
        );
      })}
    </svg>
  );
});
