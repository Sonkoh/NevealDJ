import { useMemo, useState } from "react";
import type { DragEvent as RDragEvent } from "react";
import { useApp } from "../../app/store.ts";
import { useLive } from "../../app/engineBridge.ts";
import { useProgrammer } from "../../app/programmer.ts";
import { moveLauncherCell, setLauncherCell } from "../../app/cues.ts";
import type { LauncherCell } from "../../show/types.ts";
import { uid } from "../../show/defaults.ts";
import { useT } from "../../i18n/index.ts";
import { Popover } from "../program/widgets/Popover.tsx";
import type { Anchor } from "../program/widgets/Popover.tsx";
import { TAG_COLORS } from "../program/GroupsPool.tsx";
import { getTemplates, templateName } from "../program/model/templates.ts";
import { cellKey, fireCell, isCellActive, useShowUi } from "./showUi.ts";

type Drag = { kind: "cuelist" | "preset" | "template" | "group" | "cell"; id: string };

function readDrag(e: RDragEvent): Drag | null {
  try {
    return JSON.parse(e.dataTransfer.getData("application/x-neveal")) as Drag;
  } catch {
    return null;
  }
}

function makeEffectCell(templateId: string, fixtureIds: string[]): LauncherCell["action"] | null {
  const tp = getTemplates().find((x) => x.id === templateId);
  if (!tp) return null;
  const e = tp.make(fixtureIds);
  return { kind: "effect", effect: { ...e, id: uid(), name: templateName(tp), templateId: tp.id } };
}

export function LauncherGrid() {
  const t = useT();
  const cells = useApp((s) => s.show.launcher);
  const cuelists = useApp((s) => s.show.cuelists);
  const presets = useApp((s) => s.show.presets);
  const groups = useApp((s) => s.show.groups);
  const playbacks = useLive((s) => s.playbacks);
  const effects = useProgrammer((s) => s.effects);
  const rows = useShowUi((s) => s.rows);
  const cols = useShowUi((s) => s.cols);
  const edit = useShowUi((s) => s.launcherEdit);
  const activePresets = useShowUi((s) => s.activePresets);
  const [editor, setEditor] = useState<{ row: number; col: number; anchor: Anchor } | null>(null);
  const effectIds = useMemo(() => new Set(effects.map((e) => e.id)), [effects]);
  const byKey = useMemo(() => new Map(cells.map((c) => [cellKey(c), c])), [cells]);

  const label = (c: LauncherCell): string => {
    if (c.label) return c.label;
    const a = c.action;
    if (a.kind === "cuelist") return cuelists.find((x) => x.id === a.cuelistId)?.name ?? "?";
    if (a.kind === "preset") {
      const p = presets.find((x) => x.id === a.presetId)?.name ?? "?";
      const g = a.groupId ? groups.find((x) => x.id === a.groupId)?.name : null;
      return g ? `${p} › ${g}` : p;
    }
    return t(a.effect.name);
  };
  const color = (c: LauncherCell): string => {
    if (c.color) return c.color;
    const a = c.action;
    if (a.kind === "cuelist") return cuelists.find((x) => x.id === a.cuelistId)?.color ?? "#7c5cff";
    if (a.kind === "preset") return presets.find((x) => x.id === a.presetId)?.swatch ?? "#43b0ff";
    return "#b38cff";
  };

  const onDrop = (e: RDragEvent, row: number, col: number) => {
    e.preventDefault();
    const d = readDrag(e);
    if (!d) return;
    const existing = byKey.get(row + "," + col);
    if (d.kind === "cell") {
      const [r, c] = d.id.split(",").map(Number);
      if (r !== row || c !== col) moveLauncherCell({ row: r, col: c }, { row, col }, e.altKey || e.ctrlKey);
    } else if (d.kind === "cuelist") setLauncherCell(row, col, { action: { kind: "cuelist", cuelistId: d.id, mode: "toggle" } });
    else if (d.kind === "preset") {
      const groupId = existing?.action.kind === "preset" ? existing.action.groupId : undefined;
      setLauncherCell(row, col, { action: { kind: "preset", presetId: d.id, groupId }, color: existing?.color });
    } else if (d.kind === "template") {
      const a = makeEffectCell(d.id, useApp.getState().selection.fixtures);
      if (a) setLauncherCell(row, col, { action: a });
    } else if (d.kind === "group" && existing) {
      const g = groups.find((x) => x.id === d.id);
      if (!g) return;
      const a = existing.action;
      if (a.kind === "preset") setLauncherCell(row, col, { ...existing, action: { ...a, groupId: g.id } });
      else if (a.kind === "effect") {
        const re = a.effect.templateId ? makeEffectCell(a.effect.templateId, g.fixtureIds) : null;
        setLauncherCell(row, col, { ...existing, action: re ?? { kind: "effect", effect: { ...a.effect, fixtureIds: g.fixtureIds.slice() } } });
      }
    }
  };

  return (
    <div className="nv-show-launcher">
      <div className="nv-prog-panel-head">
        <span className="nv-prog-panel-title">{t("show.launch.title")}</span>
        <span className="grow" />
        {edit && (
          <>
            <label className="nv-prog-mini-label">{t("show.launch.rows")}
              <select className="nv-prog-select xs" value={rows} onChange={(e) => useShowUi.setState({ rows: Number(e.target.value) })}>
                {[2, 3, 4, 5, 6, 8, 10, 12, 16].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="nv-prog-mini-label">{t("show.launch.cols")}
              <select className="nv-prog-select xs" value={cols} onChange={(e) => useShowUi.setState({ cols: Number(e.target.value) })}>
                {[2, 3, 4, 5, 6, 8, 10, 12, 16].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </>
        )}
        <button className={"nv-prog-btn sm" + (edit ? " on" : "")} onClick={() => useShowUi.setState({ launcherEdit: !edit })} title={t("show.launch.editHint")}>
          {edit ? t("show.launch.done") : t("show.launch.edit")}
        </button>
      </div>
      <div className={"nv-show-grid" + (edit ? " edit" : "")} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {Array.from({ length: rows * cols }, (_, i) => {
          const row = Math.floor(i / cols), col = i % cols;
          const c = byKey.get(row + "," + col);
          const active = c ? isCellActive(c, playbacks, effectIds, activePresets) : false;
          const flashMode = c?.action.kind === "cuelist" && c.action.mode === "flash";
          return (
            <div
              key={i}
              className={"nv-show-cell" + (c ? " filled kind-" + c.action.kind : "") + (active ? " active" : "")}
              style={c ? { ["--cell-color" as string]: color(c) } : undefined}
              draggable={edit && !!c}
              onDragStart={(e) => e.dataTransfer.setData("application/x-neveal", JSON.stringify({ kind: "cell", id: row + "," + col }))}
              onDragOver={(e) => { if (edit || !c) e.preventDefault(); }}
              onDrop={(e) => onDrop(e, row, col)}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                if (edit) { setEditor({ row, col, anchor: { x: e.clientX, y: e.clientY } }); return; }
                if (!c) return;
                if (flashMode) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                fireCell(c, true);
              }}
              onPointerUp={() => { if (!edit && c && flashMode) fireCell(c, false); }}
              onPointerCancel={() => { if (!edit && c && flashMode) fireCell(c, false); }}
              onContextMenu={(e) => { e.preventDefault(); setEditor({ row, col, anchor: { x: e.clientX, y: e.clientY } }); }}
              title={c ? label(c) : edit ? t("show.launch.emptyHint") : ""}
            >
              {c && (
                <>
                  <span className="nv-show-cell-kind">{c.action.kind === "cuelist" ? (c.action.mode === "flash" ? "⚡" : c.action.mode === "go" ? "▶" : "⏯") : c.action.kind === "preset" ? "◆" : "∿"}</span>
                  <span className="nv-show-cell-label">{label(c)}</span>
                  {c.action.kind === "cuelist" && <CellProgress cuelistId={c.action.cuelistId} />}
                </>
              )}
            </div>
          );
        })}
      </div>
      {edit && <SourceStrip />}
      {!edit && !cells.length && <div className="nv-prog-hint pad">{t("show.launch.emptyGrid")}</div>}
      {editor && <CellEditor row={editor.row} col={editor.col} anchor={editor.anchor} onClose={() => setEditor(null)} />}
    </div>
  );
}

function CellProgress({ cuelistId }: { cuelistId: string }) {
  const st = useLive((s) => s.playbacks.find((p) => p.cuelistId === cuelistId));
  if (!st?.active) return null;
  return <span className="nv-show-cell-prog" style={{ width: st.progress * 100 + "%" }} />;
}

/** draggable sources shown under the grid in edit mode */
function SourceStrip() {
  const t = useT();
  const cuelists = useApp((s) => s.show.cuelists);
  const presets = useApp((s) => s.show.presets);
  const groups = useApp((s) => s.show.groups);
  const templates = useMemo(() => getTemplates(), []);
  const chip = (kind: Drag["kind"], id: string, text: string, col?: string) => (
    <span key={kind + id} className="nv-show-src" draggable style={col ? { ["--cell-color" as string]: col } : undefined}
      onDragStart={(e) => e.dataTransfer.setData("application/x-neveal", JSON.stringify({ kind, id }))}>
      {text}
    </span>
  );
  return (
    <div className="nv-show-sources">
      <div className="nv-prog-hint">{t("show.launch.dragHint")}</div>
      <div className="nv-show-src-row"><b>{t("show.launch.srcCuelists")}</b>{cuelists.map((c) => chip("cuelist", c.id, c.name, c.color))}</div>
      <div className="nv-show-src-row"><b>{t("show.launch.srcPresets")}</b>{presets.map((p) => chip("preset", p.id, p.name, p.swatch))}</div>
      <div className="nv-show-src-row"><b>{t("show.launch.srcGroups")}</b>{groups.map((g) => chip("group", g.id, g.name, g.color))}</div>
      <div className="nv-show-src-row"><b>{t("show.launch.srcEffects")}</b>{templates.map((tp) => chip("template", tp.id, templateName(tp), `var(--fam-${tp.family})`))}</div>
    </div>
  );
}

function CellEditor({ row, col, anchor, onClose }: { row: number; col: number; anchor: Anchor; onClose: () => void }) {
  const t = useT();
  const cells = useApp((s) => s.show.launcher);
  const cuelists = useApp((s) => s.show.cuelists);
  const presets = useApp((s) => s.show.presets);
  const groups = useApp((s) => s.show.groups);
  const templates = useMemo(() => getTemplates(), []);
  const cell = cells.find((c) => c.row === row && c.col === col);
  const [kind, setKind] = useState<LauncherCell["action"]["kind"]>(cell?.action.kind ?? (cuelists.length ? "cuelist" : "preset"));
  const [clId, setClId] = useState(cell?.action.kind === "cuelist" ? cell.action.cuelistId : cuelists[0]?.id ?? "");
  const [mode, setMode] = useState<"toggle" | "flash" | "go">(cell?.action.kind === "cuelist" ? cell.action.mode : "toggle");
  const [presetId, setPresetId] = useState(cell?.action.kind === "preset" ? cell.action.presetId : presets[0]?.id ?? "");
  const [groupId, setGroupId] = useState(cell?.action.kind === "preset" ? cell.action.groupId ?? "" : groups[0]?.id ?? "");
  const [tplId, setTplId] = useState(cell?.action.kind === "effect" ? cell.action.effect.templateId ?? templates[0]?.id : templates[0]?.id ?? "");
  const [labelText, setLabel] = useState(cell?.label ?? "");
  const [color, setColor] = useState(cell?.color ?? "");

  const save = () => {
    let action: LauncherCell["action"] | null = null;
    if (kind === "cuelist" && clId) action = { kind: "cuelist", cuelistId: clId, mode };
    else if (kind === "preset" && presetId) action = { kind: "preset", presetId, groupId: groupId || undefined };
    else if (kind === "effect" && tplId) {
      const ids = groupId ? groups.find((g) => g.id === groupId)?.fixtureIds ?? [] : useApp.getState().selection.fixtures;
      const same = cell?.action.kind === "effect" && cell.action.effect.templateId === tplId && cell.action.effect.fixtureIds.join() === ids.join();
      action = same && cell?.action.kind === "effect" ? cell.action : makeEffectCell(tplId, ids);
    }
    if (action) setLauncherCell(row, col, { action, label: labelText || undefined, color: color || undefined });
    onClose();
  };

  return (
    <Popover anchor={anchor} onClose={onClose} className="nv-prog-store" width={290}>
      <div className="nv-prog-prompt-title">{t("show.launch.cell", { r: row + 1, c: col + 1 })}</div>
      <div className="nv-prog-form">
        <label>{t("show.launch.kind")}</label>
        <div className="nv-prog-seg">
          <button className={kind === "cuelist" ? "on" : ""} onClick={() => setKind("cuelist")}>{t("show.launch.kindCuelist")}</button>
          <button className={kind === "preset" ? "on" : ""} onClick={() => setKind("preset")}>{t("show.launch.kindPreset")}</button>
          <button className={kind === "effect" ? "on" : ""} onClick={() => setKind("effect")}>{t("show.launch.kindEffect")}</button>
        </div>
        {kind === "cuelist" && (
          <>
            <label>{t("show.launch.cuelist")}</label>
            <select className="nv-prog-select" value={clId} onChange={(e) => setClId(e.target.value)}>
              {cuelists.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <label>{t("show.launch.mode")}</label>
            <div className="nv-prog-seg">
              {(["toggle", "go", "flash"] as const).map((m) => (
                <button key={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>{t("show.launch.mode." + m)}</button>
              ))}
            </div>
          </>
        )}
        {kind === "preset" && (
          <>
            <label>{t("show.launch.preset")}</label>
            <select className="nv-prog-select" value={presetId} onChange={(e) => setPresetId(e.target.value)}>
              {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </>
        )}
        {kind === "effect" && (
          <>
            <label>{t("show.launch.effect")}</label>
            <select className="nv-prog-select" value={tplId} onChange={(e) => setTplId(e.target.value)}>
              {templates.map((tp) => <option key={tp.id} value={tp.id}>{templateName(tp)}</option>)}
            </select>
          </>
        )}
        {kind !== "cuelist" && (
          <>
            <label>{t("show.launch.group")}</label>
            <select className="nv-prog-select" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">{t("show.launch.selection")}</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </>
        )}
        <label>{t("show.launch.label")}</label>
        <input className="nv-prog-input" value={labelText} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder={t("show.launch.labelPh")} />
        <label>{t("show.launch.color")}</label>
        <div className="nv-prog-swatches">
          <button className={"nv-prog-swatch auto" + (!color ? " on" : "")} onClick={() => setColor("")}>A</button>
          {TAG_COLORS.map((c) => <button key={c} className={"nv-prog-swatch" + (color === c ? " on" : "")} style={{ background: c }} onClick={() => setColor(c)} />)}
        </div>
      </div>
      <div className="nv-prog-pop-actions">
        {cell && <button className="nv-prog-btn danger" onClick={() => { setLauncherCell(row, col, null); onClose(); }}>{t("show.launch.clear")}</button>}
        <span className="grow" />
        <button className="nv-prog-btn" onClick={onClose}>{t("prog.common.cancel")}</button>
        <button className="nv-prog-btn accent" onClick={save}>{t("prog.common.ok")}</button>
      </div>
    </Popover>
  );
}
