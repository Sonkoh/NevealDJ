import { useEffect, useMemo, useRef, useState } from "react";
import type { Fixture } from "../../show/types.ts";
import type { FixtureProfile } from "../../core/profile/types.ts";
import { useApp } from "../../app/store.ts";
import { editShow } from "../../app/edit.ts";
import { fixtureMode, kindIcon, useProfiles } from "../../app/profiles.ts";
import { findPatchIssues, fmtAddr } from "../../app/patchUtils.ts";
import { useT, t as tt } from "../../i18n/index.ts";
import { Icon } from "../common/icons.tsx";
import { openContextMenu } from "../common/ContextMenu.tsx";
import { toast } from "../common/Toasts.tsx";
import { autoAddress, deleteSelection, duplicateSelection, unpatch } from "../../app/sceneOps.ts";

type ColKey = "fid" | "name" | "model" | "mode" | "universe" | "address" | "footprint" | "elements" | "position" | "status";
const ROW_H = 28;

interface RowData {
  f: Fixture;
  p: FixtureProfile | undefined;
  mode: string;
  footprint: number;
  elements: number;
  issue: "overlap" | "overflow" | null;
}

const COLS: { key: ColKey; label: string; w: string; num?: boolean }[] = [
  { key: "status", label: "", w: "28px" },
  { key: "fid", label: "FID", w: "64px", num: true },
  { key: "name", label: "patch.col.name", w: "minmax(140px,1.4fr)" },
  { key: "model", label: "patch.col.model", w: "minmax(160px,1.6fr)" },
  { key: "mode", label: "patch.col.mode", w: "minmax(110px,1fr)" },
  { key: "universe", label: "patch.universe", w: "70px", num: true },
  { key: "address", label: "patch.address", w: "76px", num: true },
  { key: "footprint", label: "patch.col.footprint", w: "64px", num: true },
  { key: "elements", label: "patch.col.elements", w: "64px", num: true },
  { key: "position", label: "patch.col.position", w: "150px" },
];
const GRID = COLS.map((c) => c.w).join(" ");

function sortVal(r: RowData, k: ColKey): number | string {
  switch (k) {
    case "fid":
      return r.f.fid;
    case "name":
      return r.f.name.toLowerCase();
    case "model":
      return ((r.p?.manufacturer ?? "") + " " + (r.p?.name ?? r.f.profileId)).toLowerCase();
    case "mode":
      return r.mode.toLowerCase();
    case "universe":
    case "address":
      return (r.f.universe || 1e6) * 1000 + r.f.address;
    case "footprint":
      return r.footprint;
    case "elements":
      return r.elements;
    case "position":
      return r.f.transform.position[0];
    case "status":
      return r.issue ? 0 : 1;
  }
}

export function PatchTable({ query }: { query: string }) {
  const t = useT();
  const fixtures = useApp((s) => s.show.fixtures);
  const selection = useApp((s) => s.selection.fixtures);
  const profiles = useProfiles();
  const [sort, setSort] = useState<{ key: ColKey; dir: 1 | -1 }>({ key: "fid", dir: 1 });
  const [editing, setEditing] = useState<{ id: string; col: ColKey } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState({ top: 0, h: 600 });
  const anchor = useRef<string | null>(null);

  const issues = useMemo(() => findPatchIssues(fixtures, profiles), [fixtures, profiles]);

  const rows = useMemo<RowData[]>(() => {
    const q = query.trim().toLowerCase();
    const out: RowData[] = [];
    for (const f of fixtures) {
      const p = profiles.get(f.profileId);
      const m = fixtureMode(f, profiles);
      if (q) {
        const hay = (f.fid + " " + f.name + " " + (p?.manufacturer ?? "") + " " + (p?.name ?? "") + " " + fmtAddr(f.universe, f.address)).toLowerCase();
        if (!q.split(/\s+/).every((w) => hay.includes(w))) continue;
      }
      out.push({ f, p, mode: m?.name ?? f.mode, footprint: m?.channelCount ?? 0, elements: m?.elementCount ?? 1, issue: issues.overlap.has(f.id) ? "overlap" : issues.overflow.has(f.id) ? "overflow" : null });
    }
    out.sort((a, b) => {
      const va = sortVal(a, sort.key);
      const vb = sortVal(b, sort.key);
      return (va < vb ? -1 : va > vb ? 1 : a.f.fid - b.f.fid) * sort.dir;
    });
    return out;
  }, [fixtures, profiles, query, sort, issues]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScroll({ top: el.scrollTop, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const sel = useMemo(() => new Set(selection), [selection]);
  const first = Math.max(0, Math.floor(scroll.top / ROW_H) - 8);
  const last = Math.min(rows.length, Math.ceil((scroll.top + scroll.h) / ROW_H) + 8);

  const click = (r: RowData, e: React.MouseEvent) => {
    const st = useApp.getState();
    if (e.shiftKey && anchor.current) {
      const a = rows.findIndex((x) => x.f.id === anchor.current);
      const b = rows.findIndex((x) => x.f.id === r.f.id);
      if (a >= 0 && b >= 0) {
        st.setSelection({ fixtures: rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.f.id), stage: [] });
        return;
      }
    }
    anchor.current = r.f.id;
    if (e.ctrlKey || e.metaKey) st.setSelection({ fixtures: sel.has(r.f.id) ? selection.filter((x) => x !== r.f.id) : [...selection, r.f.id] });
    else st.setSelection({ fixtures: [r.f.id], stage: [] });
  };

  const commit = (r: RowData, col: ColKey, raw: string) => {
    setEditing(null);
    const v = raw.trim();
    const upd = (fn: (f: Fixture) => Fixture) => editShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (f.id === r.f.id ? fn(f) : f)) }), tt("history.patch"));
    if (col === "name") {
      if (v && v !== r.f.name) upd((f) => ({ ...f, name: v }));
      return;
    }
    if (col === "universe" || col === "address" || col === "fid") {
      // accept "2.101" in either address column
      const m = /^(\d+)[.:/](\d+)$/.exec(v);
      if (m && col !== "fid") {
        upd((f) => ({ ...f, universe: Number(m[1]), address: Math.min(512, Math.max(1, Number(m[2]))) }));
        return;
      }
      const n = Math.round(Number(v));
      if (!Number.isFinite(n) || v === "") return;
      if (col === "fid") {
        if (fixtures.some((f) => f.fid === n && f.id !== r.f.id)) {
          toast(tt("insp.fidUsed", { n }), "warn");
          return;
        }
        upd((f) => ({ ...f, fid: Math.max(1, n) }));
      } else if (col === "universe") upd((f) => ({ ...f, universe: Math.max(0, n) }));
      else upd((f) => ({ ...f, address: Math.min(512, Math.max(1, n)) }));
    }
  };

  const menu = (r: RowData, e: React.MouseEvent) => {
    e.preventDefault();
    if (!sel.has(r.f.id)) click(r, e);
    const ids = useApp.getState().selection.fixtures;
    openContextMenu(e, [
      { header: true, label: t("patch.nSelected", { n: ids.length }) },
      { label: t("build.autoAddress"), icon: "wand", onClick: () => toast(t("insp.autoAddressed", { n: autoAddress(ids) }), "ok") },
      { label: t("patch.unpatch"), icon: "x", onClick: () => unpatch(ids) },
      { label: t("edit.duplicate"), icon: "copy", onClick: () => duplicateSelection() },
      { sep: true },
      { label: t("edit.delete"), icon: "trash", danger: true, onClick: () => deleteSelection() },
    ]);
  };

  const editable = (col: ColKey) => col === "fid" || col === "name" || col === "universe" || col === "address" || col === "mode";

  const cell = (r: RowData, col: ColKey) => {
    const f = r.f;
    if (editing && editing.id === f.id && editing.col === col) {
      if (col === "mode") {
        return (
          <select
            className="nv-patch-cellinput"
            autoFocus
            defaultValue={f.mode}
            onChange={(e) => {
              const v = e.target.value;
              setEditing(null);
              editShow((s) => ({ ...s, fixtures: s.fixtures.map((x) => (x.id === f.id ? { ...x, mode: v } : x)) }), tt("history.patch"));
            }}
            onBlur={() => setEditing(null)}
          >
            {(r.p?.modes ?? []).map((m) => (
              <option key={m.name} value={m.name}>
                {m.name} ({m.channelCount} ch)
              </option>
            ))}
          </select>
        );
      }
      const init = col === "fid" ? String(f.fid) : col === "name" ? f.name : col === "universe" ? String(f.universe) : String(f.address);
      return (
        <input
          className="nv-patch-cellinput"
          autoFocus
          defaultValue={init}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => commit(r, col, e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setEditing(null);
            if (e.key === "Tab") {
              e.preventDefault();
              const order: ColKey[] = ["fid", "name", "universe", "address"];
              const next = order[(order.indexOf(col) + (e.shiftKey ? order.length - 1 : 1)) % order.length];
              commit(r, col, (e.target as HTMLInputElement).value);
              setEditing({ id: f.id, col: next });
            }
          }}
        />
      );
    }
    switch (col) {
      case "status":
        return r.issue ? <Icon name="warning" size={14} className="nv-patch-warnicon" /> : f.universe > 0 ? <span className="nv-patch-ok" /> : <span className="nv-patch-virtual" />;
      case "fid":
        return <span className="nv-mono">{f.fid}</span>;
      case "name":
        return <span className="nv-patch-name">{f.name}</span>;
      case "model":
        return (
          <span className="nv-patch-model">
            <Icon name={kindIcon(r.p?.kind)} size={13} />
            <span className="nv-patch-man">{r.p?.manufacturer}</span> {r.p?.name ?? f.profileId}
          </span>
        );
      case "mode":
        return <span>{r.mode}</span>;
      case "universe":
        return <span className="nv-mono">{f.universe > 0 ? f.universe : "—"}</span>;
      case "address":
        return <span className="nv-mono">{f.universe > 0 ? f.address + (r.footprint > 1 ? "–" + (f.address + r.footprint - 1) : "") : t("patch.virtual")}</span>;
      case "footprint":
        return <span className="nv-mono">{r.footprint}</span>;
      case "elements":
        return <span className="nv-mono">{r.elements > 1 ? r.elements - 1 + " px" : "1"}</span>;
      case "position":
        return <span className="nv-mono nv-dim">{f.transform.position.map((v) => v.toFixed(1)).join(", ")}</span>;
    }
  };

  return (
    <div className="nv-patch-table">
      <div className="nv-patch-thead" style={{ gridTemplateColumns: GRID }}>
        {COLS.map((c) => (
          <button
            key={c.key}
            type="button"
            className={"nv-patch-th" + (c.num ? " is-num" : "") + (sort.key === c.key ? " is-sorted" : "")}
            onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : 1 }))}
          >
            {c.label && (c.label.includes(".") ? t(c.label) : c.label)}
            {sort.key === c.key && <Icon name={sort.dir === 1 ? "chevronDown" : "chevronUp"} size={11} />}
          </button>
        ))}
      </div>
      <div ref={scrollRef} className="nv-patch-tbody" onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, h: e.currentTarget.clientHeight })}>
        {rows.length === 0 && <div className="nv-patch-empty">{query ? t("build.noResults") : t("patch.empty")}</div>}
        <div style={{ height: rows.length * ROW_H, position: "relative" }}>
          {rows.slice(first, last).map((r, i) => (
            <div
              key={r.f.id}
              className={"nv-patch-tr" + (sel.has(r.f.id) ? " is-selected" : "") + (r.issue ? " is-conflict" : "")}
              style={{ top: (first + i) * ROW_H, height: ROW_H, gridTemplateColumns: GRID }}
              onClick={(e) => click(r, e)}
              onContextMenu={(e) => menu(r, e)}
              data-tip={r.issue === "overlap" ? t("patch.overlapTip") : r.issue === "overflow" ? t("insp.overflow") : undefined}
            >
              {COLS.map((c) => (
                <div
                  key={c.key}
                  className={"nv-patch-td" + (c.num ? " is-num" : "") + (editable(c.key) ? " is-editable" : "")}
                  onDoubleClick={() => editable(c.key) && setEditing({ id: r.f.id, col: c.key })}
                >
                  {cell(r, c.key)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
