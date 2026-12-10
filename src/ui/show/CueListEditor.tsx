import { useEffect, useState } from "react";
import { useApp } from "../../app/store.ts";
import {
  createCueList, deleteCue, deleteCueList, duplicateCueList, insertNumberAfter, loadCueIntoProgrammer, moveCue, programmerIsEmpty,
  recordCue, renumberCues, selectCueList, setCueListProps, setCueNumber, setCueProps, assignExecutorAuto, updateCue, useCueUi,
} from "../../app/cues.ts";
import { useProgrammer } from "../../app/programmer.ts";
import type { Cue, CueList } from "../../show/types.ts";
import { useT } from "../../i18n/index.ts";
import { NumField, TextField } from "../program/widgets/NumField.tsx";
import { Menu, TextPrompt, anchorOf } from "../program/widgets/Popover.tsx";
import type { Anchor } from "../program/widgets/Popover.tsx";
import { TAG_COLORS } from "../program/GroupsPool.tsx";
import { fmtCueNum } from "../program/model/format.ts";
import { pb, usePlayback } from "./showUi.ts";

function cueSummary(q: Cue): { fixtures: number; effects: number } {
  return { fixtures: Object.keys(q.values).length, effects: q.effects.length };
}

export function CueListEditor() {
  const t = useT();
  const cuelists = useApp((s) => s.show.cuelists);
  const selId = useCueUi((s) => s.cuelistId);
  const cl = cuelists.find((c) => c.id === selId) ?? cuelists[0];
  useEffect(() => {
    if (cl && cl.id !== selId) selectCueList(cl.id);
  }, [cl, selId]);
  const [menu, setMenu] = useState<Anchor | null>(null);
  const [rename, setRename] = useState<Anchor | null>(null);

  return (
    <div className="nv-show-cl">
      <div className="nv-prog-panel-head">
        <span className="nv-prog-panel-title">{t("show.cl.title")}</span>
        <span className="grow" />
        <button className="nv-prog-btn sm" onClick={() => selectCueList(createCueList())}>+ {t("show.cl.new")}</button>
      </div>
      <div className="nv-show-cl-lists">
        {cuelists.map((c) => (
          <button
            key={c.id}
            className={"nv-show-cl-chip" + (c.id === cl?.id ? " on" : "")}
            style={{ ["--ex-color" as string]: c.color ?? "var(--accent)" }}
            onClick={() => selectCueList(c.id)}
            draggable
            onDragStart={(e) => e.dataTransfer.setData("application/x-neveal", JSON.stringify({ kind: "cuelist", id: c.id }))}
            title={t("show.cl.dragHint")}
          >
            <ActiveDot id={c.id} />
            {c.name}
          </button>
        ))}
        {!cuelists.length && <div className="nv-prog-hint">{t("show.cl.empty")}</div>}
      </div>
      {cl && (
        <>
          <div className="nv-show-cl-bar">
            <button className="nv-prog-btn sm" onClick={(e) => setRename(anchorOf(e.currentTarget))} title={t("prog.common.rename")}>✎ {cl.name}</button>
            <span className="grow" />
            <button className="nv-show-btn go sm" onClick={() => pb.go(cl.id)}>GO</button>
            <button className="nv-show-btn sm" onClick={() => pb.back(cl.id)}>{t("show.btn.back")}</button>
            <button className="nv-show-btn off sm" onClick={() => pb.off(cl.id)}>{t("show.btn.off")}</button>
            <button className="nv-prog-btn sm" onClick={(e) => setMenu(anchorOf(e.currentTarget))}>⋯</button>
          </div>
          <ListSettings cl={cl} />
          <CueTable cl={cl} />
        </>
      )}
      {menu && cl && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: t("prog.common.rename"), onClick: () => setRename(menu) },
            { label: t("show.cl.renumber"), onClick: () => renumberCues(cl.id) },
            { label: t("prog.common.duplicate"), onClick: () => { const id = duplicateCueList(cl.id); if (id) selectCueList(id); } },
            { label: t("show.cl.toExecutor"), onClick: () => assignExecutorAuto(cl.id) },
            "-",
            ...TAG_COLORS.map((c, i) => ({ label: t("prog.color.tag" + i), swatch: c, checked: cl.color === c, onClick: () => setCueListProps(cl.id, { color: c }) })),
            "-",
            { label: t("show.cl.delete"), danger: true, onClick: () => deleteCueList(cl.id) },
          ]}
        />
      )}
      {rename && cl && (
        <TextPrompt anchor={rename} title={t("show.cl.name")} value={cl.name} okLabel={t("prog.common.ok")} onSubmit={(v) => v && setCueListProps(cl.id, { name: v })} onClose={() => setRename(null)} />
      )}
    </div>
  );
}

function ActiveDot({ id }: { id: string }) {
  const st = usePlayback(id);
  return <span className={"nv-show-dot" + (st?.active ? " on" : "")} />;
}

function ListSettings({ cl }: { cl: CueList }) {
  const t = useT();
  const set = (p: Partial<CueList>) => setCueListProps(cl.id, p);
  return (
    <div className="nv-show-cl-settings">
      <div className="nv-prog-seg">
        <button className={cl.mode === "sequence" ? "on" : ""} onClick={() => set({ mode: "sequence" })}>{t("show.cl.sequence")}</button>
        <button className={cl.mode === "chase" ? "on" : ""} onClick={() => set({ mode: "chase" })}>{t("show.cl.chase")}</button>
      </div>
      <label className="nv-prog-check"><input type="checkbox" checked={cl.loop} onChange={(e) => set({ loop: e.target.checked })} />{t("show.cl.loop")}</label>
      <label className="nv-prog-mini-label">{t("show.cl.offFade")}
        <NumField value={cl.offFade} min={0} max={60} step={0.02} decimals={1} suffix=" s" width={46} onChange={(v, f) => f && set({ offFade: v })} />
      </label>
      <label className="nv-prog-mini-label">{t("show.cl.priority")}
        <NumField value={cl.priority} min={-10} max={10} step={0.05} decimals={0} width={30} onChange={(v, f) => f && set({ priority: Math.round(v) })} />
      </label>
      {cl.mode === "chase" && (
        <div className="nv-show-chase">
          <label className="nv-prog-check"><input type="checkbox" checked={cl.chase.bpmSync} onChange={(e) => set({ chase: { ...cl.chase, bpmSync: e.target.checked } })} />{t("show.cl.bpmSync")}</label>
          {cl.chase.bpmSync ? (
            <label className="nv-prog-mini-label">{t("show.cl.beats")}
              <NumField value={cl.chase.beats} min={0.125} max={64} step={0.05} decimals={2} width={42} onChange={(v, f) => f && set({ chase: { ...cl.chase, beats: v } })} />
            </label>
          ) : (
            <label className="nv-prog-mini-label">{t("show.cl.rate")}
              <NumField value={cl.chase.rate} min={0.01} max={50} step={0.01} decimals={2} suffix="/s" width={52} onChange={(v, f) => f && set({ chase: { ...cl.chase, rate: v } })} />
            </label>
          )}
          <label className="nv-prog-mini-label">{t("show.cl.stepFade")}
            <NumField value={Math.round(cl.chase.fade * 100)} min={0} max={100} step={0.5} decimals={0} suffix="%" width={42} onChange={(v, f) => f && set({ chase: { ...cl.chase, fade: v / 100 } })} />
          </label>
        </div>
      )}
    </div>
  );
}

function CueTable({ cl }: { cl: CueList }) {
  const t = useT();
  const status = usePlayback(cl.id);
  const editing = useCueUi((s) => s.editing);
  useProgrammer((s) => s.values);
  const [selCue, setSelCue] = useState<string | null>(null);
  const empty = programmerIsEmpty();
  const curIdx = status?.active ? status.cueIndex : -1;

  const record = () => {
    const num = selCue ? insertNumberAfter(cl, selCue) : undefined;
    const r = recordCue({ cuelistId: cl.id, number: num });
    if (r) setSelCue(r.cueId);
  };

  return (
    <div className="nv-show-cuetable-wrap">
      <div className="nv-show-cl-bar">
        <button className="nv-prog-btn sm store" disabled={empty} onClick={record} title={t("show.cl.recordHint")}>● {selCue ? t("show.cl.insert") : t("show.cl.record")}</button>
        <button className="nv-prog-btn sm" disabled={empty || !selCue} onClick={() => selCue && updateCue(cl.id, selCue, "merge")} title={t("show.cl.updateHint")}>{t("prog.act.update")}</button>
        <span className="grow" />
        <span className="nv-prog-muted">{t("show.cl.count", { n: cl.cues.length })}</span>
      </div>
      <div className="nv-show-cuetable">
        <div className="nv-show-cuerow head">
          <span />
          <span>#</span>
          <span>{t("show.cue.name")}</span>
          <span title={t("show.cue.fade")}>{t("show.cue.fadeShort")}</span>
          <span title={t("show.cue.delay")}>{t("show.cue.delayShort")}</span>
          <span title={t("show.cue.trigger")}>{t("show.cue.triggerShort")}</span>
          <span title={t("show.cue.follow")}>{t("show.cue.followShort")}</span>
          <span />
        </div>
        {cl.cues.map((q, i) => {
          const cur = i === curIdx;
          const sm = cueSummary(q);
          const isEdit = editing?.cuelistId === cl.id && editing.cueId === q.id;
          return (
            <div
              key={q.id}
              className={"nv-show-cuerow" + (cur ? " current" : "") + (selCue === q.id ? " sel" : "") + (isEdit ? " editing" : "")}
              onClick={() => setSelCue(selCue === q.id ? null : q.id)}
              onDoubleClick={() => pb.goto(cl.id, i)}
            >
              {cur && <div className="nv-show-cuerow-progress" style={{ width: (status?.progress ?? 1) * 100 + "%" }} />}
              <span className="nv-show-cue-mark">{cur ? "▶" : ""}</span>
              <span onClick={(e) => e.stopPropagation()}>
                <NumField value={q.number} min={0.001} decimals={3} scrub={false} width={44} onChange={(v) => setCueNumber(cl.id, q.id, v)} />
              </span>
              <span className="nv-show-cue-name" onClick={(e) => e.stopPropagation()}>
                <TextField value={q.name} placeholder={t("show.cue.unnamed")} onChange={(v) => setCueProps(cl.id, q.id, { name: v })} />
                <small className="nv-prog-muted">{t("show.cue.summary", { f: sm.fixtures, e: sm.effects })}</small>
              </span>
              <span onClick={(e) => e.stopPropagation()}><NumField value={q.fade} min={0} max={600} step={0.02} decimals={1} width={36} onChange={(v, f) => f && setCueProps(cl.id, q.id, { fade: v })} /></span>
              <span onClick={(e) => e.stopPropagation()}><NumField value={q.delay} min={0} max={600} step={0.02} decimals={1} width={36} onChange={(v, f) => f && setCueProps(cl.id, q.id, { delay: v })} /></span>
              <span onClick={(e) => e.stopPropagation()}>
                <select className="nv-prog-select xs" value={q.trigger} onChange={(e) => setCueProps(cl.id, q.id, { trigger: e.target.value as Cue["trigger"] })}>
                  <option value="manual">{t("show.trig.manual")}</option>
                  <option value="follow">{t("show.trig.follow")}</option>
                  <option value="wait">{t("show.trig.wait")}</option>
                </select>
              </span>
              <span onClick={(e) => e.stopPropagation()}>
                {q.trigger === "wait" ? <NumField value={q.followTime} min={0} max={600} step={0.02} decimals={1} width={36} onChange={(v, f) => f && setCueProps(cl.id, q.id, { followTime: v })} /> : <span className="nv-prog-muted">—</span>}
              </span>
              <span className="nv-show-cue-actions" onClick={(e) => e.stopPropagation()}>
                <button title={t("show.cue.goHere")} onClick={() => pb.goto(cl.id, i)}>▶</button>
                <button title={t("show.cue.load")} onClick={() => loadCueIntoProgrammer(cl.id, q.id, false)}>✎</button>
                <button title={t("show.cue.loadTracked")} onClick={() => loadCueIntoProgrammer(cl.id, q.id, true)}>✎+</button>
                <button title={t("show.cue.up")} disabled={i === 0} onClick={() => moveCue(cl.id, q.id, -1)}>↑</button>
                <button title={t("show.cue.down")} disabled={i === cl.cues.length - 1} onClick={() => moveCue(cl.id, q.id, 1)}>↓</button>
                <button className="danger" title={t("prog.common.delete")} onClick={() => deleteCue(cl.id, q.id)}>×</button>
              </span>
            </div>
          );
        })}
        {!cl.cues.length && <div className="nv-prog-hint pad">{t("show.cl.noCues")}</div>}
      </div>
    </div>
  );
}
