import { useState } from "react";
import { useApp } from "../../app/store.ts";
import { useProgrammer, countValues } from "../../app/programmer.ts";
import type { FanShape } from "../../app/programmer.ts";
import { nextCueNumber, recordCue, updateCue, updateTarget, useCueUi, selectCueList, createCueList } from "../../app/cues.ts";
import { useT } from "../../i18n/index.ts";
import { executeCmd } from "./commands.ts";
import { useProgUi } from "./uiState.ts";
import { Popover, anchorOf } from "./widgets/Popover.tsx";
import type { Anchor } from "./widgets/Popover.tsx";
import { NumField } from "./widgets/NumField.tsx";
import { fmtCueNum } from "./model/format.ts";
import { useLive } from "../../app/engineBridge.ts";

export function ActionBar() {
  const t = useT();
  const cmd = useProgUi((s) => s.cmd);
  const cmdError = useProgUi((s) => s.cmdError);
  const fan = useProgrammer((s) => s.fan);
  const fanShape = useProgrammer((s) => s.fanShape);
  const fade = useProgrammer((s) => s.fade);
  const highlight = useProgrammer((s) => s.highlight);
  const values = useProgrammer((s) => s.values);
  const effects = useProgrammer((s) => s.effects);
  const editing = useCueUi((s) => s.editing);
  const cuelists = useApp((s) => s.show.cuelists);
  useLive((s) => s.playbacks);
  const [store, setStore] = useState<Anchor | null>(null);
  const prog = useProgrammer.getState();
  const empty = countValues(values) === 0 && effects.length === 0;
  const target = updateTarget();
  const targetList = target ? cuelists.find((c) => c.id === target.cuelistId) : undefined;
  const targetCue = targetList?.cues.find((q) => q.id === target?.cueId);
  const editingList = editing ? cuelists.find((c) => c.id === editing.cuelistId) : undefined;
  const editingCue = editingList?.cues.find((q) => q.id === editing?.cueId);

  return (
    <div className="nv-prog-actionbar">
      <form
        className={"nv-prog-cmd" + (cmdError ? " error" : "")}
        onSubmit={(e) => { e.preventDefault(); executeCmd(); }}
      >
        <span className="nv-prog-cmd-prompt">›</span>
        <input
          value={cmd}
          placeholder={t("prog.cmd.placeholder")}
          onChange={(e) => useProgUi.setState({ cmd: e.target.value, cmdError: false })}
          onKeyDown={(e) => { if (e.key === "Escape") { useProgUi.setState({ cmd: "" }); (e.target as HTMLInputElement).blur(); } }}
          spellCheck={false}
        />
      </form>
      <button className="nv-prog-btn store" disabled={empty} onClick={(e) => setStore(anchorOf(e.currentTarget))} title={t("prog.act.storeHint")}>
        ● {t("prog.act.store")}
      </button>
      <button
        className="nv-prog-btn"
        disabled={empty || !target}
        onClick={() => target && updateCue(target.cuelistId, target.cueId, "merge")}
        title={target && targetList && targetCue ? t("prog.act.updateHint", { cue: fmtCueNum(targetCue.number), list: targetList.name }) : t("prog.act.updateNone")}
      >
        {t("prog.act.update")}
        {targetCue && <span className="nv-prog-btn-sub"> {fmtCueNum(targetCue.number)}</span>}
      </button>
      <button className="nv-prog-btn danger" disabled={empty} onClick={() => prog.clear()} title={t("prog.act.clearHint")}>{t("prog.act.clear")} <kbd>C</kbd></button>
      <button className={"nv-prog-btn" + (highlight ? " on hl" : "")} onClick={() => prog.setHighlight(!highlight)} title={t("prog.act.highlightHint")}>{t("prog.act.highlight")} <kbd>H</kbd></button>
      <div className="nv-prog-seg fan">
        <button className={fan ? "on" : ""} onClick={() => prog.setFan(!fan)} title={t("prog.act.fanHint")}>{t("prog.act.fan")}</button>
        {(["linear", "center", "v"] as FanShape[]).map((sh) => (
          <button key={sh} className={fan && fanShape === sh ? "on" : ""} onClick={() => prog.setFan(true, sh)} title={t("prog.fan." + sh)}>
            {sh === "linear" ? "⟋" : sh === "center" ? "⟋⟍" : "V"}
          </button>
        ))}
      </div>
      <label className="nv-prog-fade" title={t("prog.act.fadeHint")}>
        {t("prog.act.fade")}
        <NumField value={fade} min={0} max={60} step={0.02} decimals={1} suffix=" s" width={50} onChange={(v, final) => final && prog.setFade(v)} />
      </label>
      {editingCue && editingList && (
        <span className="nv-prog-editing" title={t("prog.act.editingHint")}>
          ✎ {editingList.name} · {fmtCueNum(editingCue.number)}
          <button className="nv-prog-btn xs" onClick={() => useCueUi.setState({ editing: null })}>×</button>
        </span>
      )}
      {store && <StorePopover anchor={store} onClose={() => setStore(null)} />}
    </div>
  );
}

function StorePopover({ anchor, onClose }: { anchor: Anchor; onClose: () => void }) {
  const t = useT();
  const cuelists = useApp((s) => s.show.cuelists);
  const sel = useCueUi((s) => s.cuelistId);
  const [listId, setListId] = useState<string>(sel && cuelists.some((c) => c.id === sel) ? sel : cuelists[0]?.id ?? "__new");
  const cl = cuelists.find((c) => c.id === listId);
  const [num, setNum] = useState<number>(nextCueNumber(cl));
  const [mode, setMode] = useState<"merge" | "overwrite">("merge");
  const [name, setName] = useState("");
  const [fade, setFade] = useState(2);
  const exists = !!cl?.cues.some((q) => Math.abs(q.number - num) < 1e-6);

  const doStore = () => {
    let id = listId;
    if (id === "__new") id = createCueList();
    const r = recordCue({ cuelistId: id, number: num, mode, name: name || undefined, fade: exists ? undefined : fade });
    if (r) selectCueList(r.cuelistId);
    onClose();
  };

  return (
    <Popover anchor={anchor} onClose={onClose} className="nv-prog-store" width={300}>
      <div className="nv-prog-prompt-title">{t("prog.store.title")}</div>
      <div className="nv-prog-form">
        <label>{t("prog.store.list")}</label>
        <select className="nv-prog-select" value={listId} onChange={(e) => { setListId(e.target.value); setNum(nextCueNumber(cuelists.find((c) => c.id === e.target.value))); }}>
          {cuelists.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value="__new">+ {t("prog.store.newList")}</option>
        </select>
        <label>{t("prog.store.number")}</label>
        <div className="nv-prog-form-row">
          <NumField value={num} min={0.001} step={0.01} decimals={3} width={70} onChange={(v) => setNum(v)} />
          {exists && <span className="nv-prog-warn">{t("prog.store.exists")}</span>}
        </div>
        {exists && (
          <>
            <label>{t("prog.store.mode")}</label>
            <div className="nv-prog-seg">
              <button className={mode === "merge" ? "on" : ""} onClick={() => setMode("merge")}>{t("prog.store.merge")}</button>
              <button className={mode === "overwrite" ? "on" : ""} onClick={() => setMode("overwrite")}>{t("prog.store.overwrite")}</button>
            </div>
          </>
        )}
        <label>{t("prog.store.name")}</label>
        <input className="nv-prog-input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") doStore(); }} placeholder={t("prog.store.namePh")} />
        {!exists && (
          <>
            <label>{t("prog.store.fade")}</label>
            <NumField value={fade} min={0} max={600} step={0.02} decimals={1} suffix=" s" width={60} onChange={(v) => setFade(v)} />
          </>
        )}
      </div>
      <div className="nv-prog-pop-actions">
        <button className="nv-prog-btn" onClick={onClose}>{t("prog.common.cancel")}</button>
        <button className="nv-prog-btn store" onClick={doStore} autoFocus>● {t("prog.act.store")}</button>
      </div>
    </Popover>
  );
}
