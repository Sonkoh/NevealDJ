import { useMemo, useRef, useState } from "react";
import { useApp } from "../../app/store.ts";
import { editShow } from "../../app/edit.ts";
import { kindIcon, useProfiles } from "../../app/profiles.ts";
import { STAGE_TOOL_ORDER, STAGE_TYPES } from "../../app/stageCatalog.ts";
import { deleteSelection, duplicateSelection } from "../../app/sceneOps.ts";
import { fmtAddr } from "../../app/patchUtils.ts";
import { useT, t as tt } from "../../i18n/index.ts";
import { Icon } from "../common/icons.tsx";
import { SearchInput } from "../common/inputs.tsx";
import { openContextMenu } from "../common/ContextMenu.tsx";

interface Row {
  kind: "fixture" | "stage";
  id: string;
  name: string;
  icon: string;
  extra?: string;
  locked?: boolean;
  hidden?: boolean;
}
interface Group {
  key: string;
  label: string;
  icon: string;
  rows: Row[];
}

export function Outliner() {
  const t = useT();
  const stage = useApp((s) => s.show.stage);
  const fixtures = useApp((s) => s.show.fixtures);
  const sel = useApp((s) => s.selection);
  const profiles = useProfiles();
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState<string | null>(null);
  const anchor = useRef<string | null>(null);

  const groups = useMemo<Group[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (n: string) => !q || n.toLowerCase().includes(q);
    const out: Group[] = [];
    for (const type of STAGE_TOOL_ORDER) {
      const def = STAGE_TYPES[type];
      const rows = stage.filter((o) => o.type === type && match(o.name)).map((o): Row => ({ kind: "stage", id: o.id, name: o.name, icon: def.icon, locked: o.locked, hidden: o.hidden }));
      if (rows.length) out.push({ key: "s:" + type, label: t(def.label), icon: def.icon, rows });
    }
    const byProfile = new Map<string, Row[]>();
    const sorted = fixtures.slice().sort((a, b) => a.fid - b.fid);
    for (const f of sorted) {
      if (!match(f.name) && !match(String(f.fid))) continue;
      const p = profiles.get(f.profileId);
      let l = byProfile.get(f.profileId);
      if (!l) byProfile.set(f.profileId, (l = []));
      l.push({ kind: "fixture", id: f.id, name: f.name, icon: kindIcon(p?.kind), extra: f.fid + " · " + fmtAddr(f.universe, f.address) });
    }
    for (const [pid, rows] of byProfile) {
      const p = profiles.get(pid);
      out.push({ key: "f:" + pid, label: p ? p.name : pid, icon: kindIcon(p?.kind), rows });
    }
    return out;
  }, [stage, fixtures, profiles, query, t]);

  const selF = useMemo(() => new Set(sel.fixtures), [sel.fixtures]);
  const selS = useMemo(() => new Set(sel.stage), [sel.stage]);
  const isSel = (r: Row) => (r.kind === "fixture" ? selF.has(r.id) : selS.has(r.id));
  const isCollapsed = (g: Group) => collapsed[g.key] ?? (g.rows.length > 24 && !query);

  const flat = useMemo(() => groups.flatMap((g) => g.rows), [groups]);

  const click = (r: Row, e: React.MouseEvent) => {
    const st = useApp.getState();
    if (e.shiftKey && anchor.current) {
      const a = flat.findIndex((x) => x.id === anchor.current);
      const b = flat.findIndex((x) => x.id === r.id);
      if (a >= 0 && b >= 0) {
        const range = flat.slice(Math.min(a, b), Math.max(a, b) + 1);
        st.setSelection({ fixtures: range.filter((x) => x.kind === "fixture").map((x) => x.id), stage: range.filter((x) => x.kind === "stage").map((x) => x.id) });
        return;
      }
    }
    anchor.current = r.id;
    if (e.ctrlKey || e.metaKey) {
      if (r.kind === "fixture") st.setSelection({ fixtures: selF.has(r.id) ? sel.fixtures.filter((x) => x !== r.id) : [...sel.fixtures, r.id] });
      else st.setSelection({ stage: selS.has(r.id) ? sel.stage.filter((x) => x !== r.id) : [...sel.stage, r.id] });
    } else {
      st.setSelection(r.kind === "fixture" ? { fixtures: [r.id], stage: [] } : { fixtures: [], stage: [r.id] });
    }
  };

  const selectGroup = (g: Group, add: boolean) => {
    const st = useApp.getState();
    const f = g.rows.filter((r) => r.kind === "fixture").map((r) => r.id);
    const s = g.rows.filter((r) => r.kind === "stage").map((r) => r.id);
    st.setSelection(add ? { fixtures: [...new Set([...sel.fixtures, ...f])], stage: [...new Set([...sel.stage, ...s])] } : { fixtures: f, stage: s });
  };

  const setFlag = (id: string, k: "locked" | "hidden", v: boolean) => editShow((s) => ({ ...s, stage: s.stage.map((o) => (o.id === id ? { ...o, [k]: v } : o)) }), tt("history.edit"));
  const rename = (r: Row, name: string) => {
    setRenaming(null);
    const n = name.trim();
    if (!n || n === r.name) return;
    editShow((s) => (r.kind === "fixture" ? { ...s, fixtures: s.fixtures.map((f) => (f.id === r.id ? { ...f, name: n } : f)) } : { ...s, stage: s.stage.map((o) => (o.id === r.id ? { ...o, name: n } : o)) }), tt("history.rename"));
  };

  const menu = (r: Row, e: React.MouseEvent) => {
    e.preventDefault();
    if (!isSel(r)) click(r, e);
    openContextMenu(e, [
      { label: t("common.rename"), icon: "file", onClick: () => setRenaming(r.id) },
      { label: t("edit.duplicate"), icon: "copy", shortcut: "Ctrl+D", onClick: () => duplicateSelection() },
      ...(r.kind === "stage"
        ? [
            { label: r.locked ? t("insp.unlock") : t("insp.lock"), icon: r.locked ? "unlock" : "lock", onClick: () => setFlag(r.id, "locked", !r.locked) },
            { label: r.hidden ? t("insp.show") : t("insp.hide"), icon: r.hidden ? "eye" : "eyeOff", onClick: () => setFlag(r.id, "hidden", !r.hidden) },
          ]
        : []),
      { sep: true },
      { label: t("edit.delete"), icon: "trash", danger: true, shortcut: "Del", onClick: () => deleteSelection() },
    ]);
  };

  return (
    <div className="nv-outliner">
      <div className="nv-outliner-search">
        <SearchInput value={query} onChange={setQuery} placeholder={t("outliner.search")} />
      </div>
      <div className="nv-outliner-list">
        {groups.length === 0 && <div className="nv-build-more">{query ? t("build.noResults") : t("outliner.empty")}</div>}
        {groups.map((g) => {
          const c = isCollapsed(g);
          const nSel = g.rows.reduce((n, r) => n + (isSel(r) ? 1 : 0), 0);
          return (
            <div key={g.key} className="nv-outliner-group">
              <div className="nv-outliner-ghead" onClick={(e) => (e.detail === 2 ? selectGroup(g, e.ctrlKey) : undefined)}>
                <button type="button" className="nv-outliner-caret" onClick={() => setCollapsed({ ...collapsed, [g.key]: !c })}>
                  <Icon name={c ? "chevronRight" : "chevronDown"} size={12} />
                </button>
                <Icon name={g.icon} size={13} />
                <span className="nv-outliner-glabel" data-tip={t("outliner.groupTip")}>
                  {g.label}
                </span>
                <span className="nv-outliner-gcount">{nSel ? nSel + "/" : ""}{g.rows.length}</span>
                <button type="button" className="nv-outliner-gsel" onClick={(e) => selectGroup(g, e.ctrlKey || e.shiftKey)} data-tip={t("outliner.selectAll")}>
                  <Icon name="cursor" size={11} />
                </button>
              </div>
              {!c &&
                g.rows.map((r) => (
                  <div
                    key={r.id}
                    className={"nv-outliner-row" + (isSel(r) ? " is-selected" : "") + (r.hidden ? " is-hidden" : "")}
                    onClick={(e) => click(r, e)}
                    onDoubleClick={() => setRenaming(r.id)}
                    onContextMenu={(e) => menu(r, e)}
                  >
                    {renaming === r.id ? (
                      <input
                        className="nv-input nv-outliner-rename"
                        autoFocus
                        defaultValue={r.name}
                        onFocus={(e) => e.target.select()}
                        onBlur={(e) => rename(r, e.target.value)}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                          if (e.key === "Escape") setRenaming(null);
                        }}
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : (
                      <span className="nv-outliner-name">{r.name}</span>
                    )}
                    {r.extra && <span className="nv-outliner-extra">{r.extra}</span>}
                    {r.kind === "stage" && (
                      <span className="nv-outliner-flags">
                        <button type="button" className={r.hidden ? "is-on" : ""} onClick={(e) => { e.stopPropagation(); setFlag(r.id, "hidden", !r.hidden); }} data-tip={r.hidden ? t("insp.show") : t("insp.hide")}>
                          <Icon name={r.hidden ? "eyeOff" : "eye"} size={12} />
                        </button>
                        <button type="button" className={r.locked ? "is-on" : ""} onClick={(e) => { e.stopPropagation(); setFlag(r.id, "locked", !r.locked); }} data-tip={r.locked ? t("insp.unlock") : t("insp.lock")}>
                          <Icon name={r.locked ? "lock" : "unlock"} size={12} />
                        </button>
                      </span>
                    )}
                  </div>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
