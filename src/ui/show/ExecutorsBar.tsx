import { useState } from "react";
import { useApp } from "../../app/store.ts";
import { useLive } from "../../app/engineBridge.ts";
import { assignExecutor, createCueList, removeExecutor, selectCueList, useCueUi } from "../../app/cues.ts";
import type { CueList, Executor } from "../../show/types.ts";
import type { PlaybackStatus } from "../../engine/protocol.ts";
import { useT } from "../../i18n/index.ts";
import { Fader } from "../program/widgets/Fader.tsx";
import { Menu, Popover, anchorOf } from "../program/widgets/Popover.tsx";
import type { Anchor } from "../program/widgets/Popover.tsx";
import { fmtCueNum } from "../program/model/format.ts";
import { faderLevel, pb, useShowUi } from "./showUi.ts";

export function ExecutorsBar() {
  const t = useT();
  const executors = useApp((s) => s.show.executors);
  const cuelists = useApp((s) => s.show.cuelists);
  const playbacks = useLive((s) => s.playbacks);
  const page = useShowUi((s) => s.page);
  const slots = useShowUi((s) => s.slots);
  const maxPage = Math.max(1, page, ...executors.map((e) => e.page));

  return (
    <div className="nv-show-exec">
      <div className="nv-show-exec-head">
        <span className="nv-prog-panel-title">{t("show.exec.title")}</span>
        <div className="nv-show-pages">
          <button className="nv-prog-btn xs" disabled={page <= 1} onClick={() => useShowUi.setState({ page: page - 1 })}>◀</button>
          {Array.from({ length: maxPage + 1 }, (_, i) => i + 1).map((p) => (
            <button key={p} className={"nv-prog-chip" + (p === page ? " on" : "") + (executors.some((e) => e.page === p) ? " used" : "")} onClick={() => useShowUi.setState({ page: p })}>
              {p}
            </button>
          ))}
          <button className="nv-prog-btn xs" onClick={() => useShowUi.setState({ page: page + 1 })}>▶</button>
        </div>
        <span className="grow" />
        <label className="nv-prog-mini-label">
          {t("show.exec.slots")}
          <select className="nv-prog-select" value={slots} onChange={(e) => useShowUi.setState({ slots: Number(e.target.value) })}>
            {[6, 8, 10, 12, 15, 20].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <div className="nv-show-exec-row">
        {Array.from({ length: slots }, (_, i) => i + 1).map((slot) => {
          const ex = executors.find((e) => e.page === page && e.slot === slot);
          const cl = ex ? cuelists.find((c) => c.id === ex.cuelistId) : undefined;
          return ex && cl ? (
            <ExecutorCard key={slot} ex={ex} cl={cl} status={playbacks.find((p) => p.cuelistId === cl.id)} />
          ) : (
            <EmptySlot key={slot} page={page} slot={slot} />
          );
        })}
      </div>
    </div>
  );
}

function ExecutorCard({ ex, cl, status }: { ex: Executor; cl: CueList; status: PlaybackStatus | undefined }) {
  const t = useT();
  const levels = useShowUi((s) => s.levels);
  const selected = useCueUi((s) => s.cuelistId === cl.id);
  const [menu, setMenu] = useState<Anchor | null>(null);
  const level = faderLevel(cl.id, status, levels);
  const cue = status && status.cueIndex >= 0 ? cl.cues[status.cueIndex] : undefined;
  const next = cl.cues[(status?.cueIndex ?? -1) + 1] ?? (cl.loop || cl.mode === "chase" ? cl.cues[0] : undefined);
  const active = !!status?.active;
  return (
    <div
      className={"nv-show-excard" + (active ? " active" : "") + (selected ? " selected" : "")}
      style={{ ["--ex-color" as string]: cl.color ?? "var(--accent)" }}
      onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}
    >
      <button className="nv-show-excard-name" onClick={() => selectCueList(cl.id)} title={t("show.exec.selectHint")}>
        <span className="nv-show-exnum">{ex.slot}</span> {cl.name}
      </button>
      <div className="nv-show-excard-cue" title={cue ? cue.name : ""}>
        {cue ? <><b>{fmtCueNum(cue.number)}</b> {cue.name}</> : <span className="nv-prog-muted">{t("show.exec.idle")}</span>}
      </div>
      <div className="nv-show-excard-next">{next ? t("show.exec.next", { n: fmtCueNum(next.number) }) : " "}</div>
      <div className="nv-show-progress"><div style={{ width: (active ? (status?.progress ?? 0) : 0) * 100 + "%" }} /></div>
      <div className="nv-show-excard-mid">
        <Fader vertical value={level} onChange={(v) => pb.fader(cl.id, v)} color={cl.color ?? "var(--accent)"} className="exec" />
        <div className="nv-show-excard-btns">
          <button className="nv-show-btn go" onClick={() => pb.go(cl.id)}>GO</button>
          <button className="nv-show-btn" onClick={() => pb.back(cl.id)}>{t("show.btn.back")}</button>
          <button
            className={"nv-show-btn flash" + (status?.flash ? " on" : "")}
            onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); pb.flash(cl.id, true); }}
            onPointerUp={() => pb.flash(cl.id, false)}
            onPointerCancel={() => pb.flash(cl.id, false)}
          >
            {t("show.btn.flash")}
          </button>
          <button className="nv-show-btn off" disabled={!active} onClick={() => pb.off(cl.id)}>{t("show.btn.off")}</button>
        </div>
      </div>
      <div className="nv-show-excard-level">{Math.round(level * 100)}%{status?.paused ? " ⏸" : ""}</div>
      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: t("show.exec.edit"), onClick: () => selectCueList(cl.id) },
            { label: t("show.btn.pause"), onClick: () => pb.pause(cl.id) },
            "-",
            { label: t("show.exec.unassign"), danger: true, onClick: () => removeExecutor(ex.id) },
          ]}
        />
      )}
    </div>
  );
}

function EmptySlot({ page, slot }: { page: number; slot: number }) {
  const t = useT();
  const cuelists = useApp((s) => s.show.cuelists);
  const executors = useApp((s) => s.show.executors);
  const [pop, setPop] = useState<Anchor | null>(null);
  const free = cuelists.filter((c) => !executors.some((e) => e.cuelistId === c.id));
  return (
    <div
      className="nv-show-excard empty"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        try {
          const d = JSON.parse(e.dataTransfer.getData("application/x-neveal")) as { kind: string; id: string };
          if (d.kind === "cuelist") assignExecutor(d.id, page, slot);
        } catch { /* ignore */ }
      }}
    >
      <span className="nv-show-exnum">{slot}</span>
      <button className="nv-show-add" onClick={(e) => setPop(anchorOf(e.currentTarget))} title={t("show.exec.assignHint")}>+</button>
      {pop && (
        <Popover anchor={pop} onClose={() => setPop(null)} className="nv-prog-menu">
          <div className="nv-prog-prompt-title">{t("show.exec.assign", { slot })}</div>
          {free.map((c) => (
            <button key={c.id} className="nv-prog-menu-item" onClick={() => { assignExecutor(c.id, page, slot); setPop(null); }}>
              <span className="nv-prog-menu-swatch" style={{ background: c.color ?? "var(--accent)" }} />
              {c.name}
            </button>
          ))}
          {cuelists.filter((c) => !free.includes(c)).length > 0 && <div className="nv-prog-menu-sep" />}
          {cuelists.filter((c) => !free.includes(c)).map((c) => (
            <button key={c.id} className="nv-prog-menu-item" onClick={() => { assignExecutor(c.id, page, slot); setPop(null); }}>
              <span className="nv-prog-menu-swatch" style={{ background: c.color ?? "var(--accent)" }} />
              {c.name} <span className="nv-prog-muted">({t("show.exec.alsoAssigned")})</span>
            </button>
          ))}
          <div className="nv-prog-menu-sep" />
          <button className="nv-prog-menu-item" onClick={() => {
            const id = createCueList(undefined, { assign: false });
            assignExecutor(id, page, slot);
            selectCueList(id);
            setPop(null);
          }}>+ {t("show.cl.new")}</button>
        </Popover>
      )}
    </div>
  );
}
