import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import { useApp } from "../../app/store.ts";
import { useLive } from "../../app/engineBridge.ts";
import { useProgrammer } from "../../app/programmer.ts";
import {
  invertSelection, selectAll, selectFixtures, selectNext, selectNone, selectOddEven, selectPrev, useSubSel,
} from "../../app/selection.ts";
import { A, L_STRIDE } from "../../core/attributes.ts";
import type { PatchLayout } from "../../core/layout.ts";
import { useT } from "../../i18n/index.ts";
import { fixtureCaps, hasBit } from "./model/caps.ts";
import { linearToSrgb } from "./model/color.ts";
import { useLayout } from "./hooks.ts";

interface SwatchTarget { el: HTMLDivElement; bar: HTMLDivElement; master: number; colorEl: number }

/** grid of fixture tiles ordered by FID with live colour/intensity swatches */
export function FixtureSheet() {
  const t = useT();
  const fixtures = useApp((s) => s.show.fixtures);
  const groups = useApp((s) => s.show.groups);
  const selection = useApp((s) => s.selection.fixtures);
  const progValues = useProgrammer((s) => s.values);
  const layout = useLayout();
  const [query, setQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const swatches = useRef(new Map<string, SwatchTarget>());
  const painting = useRef(false);

  const types = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of fixtures) {
      const lf = layout?.byId.get(f.id);
      m.set(f.profileId, lf ? lf.profile.shortName || lf.profile.name : f.profileId.replace(/^.*[:/]/, ""));
    }
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [fixtures, layout]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const g = groupFilter ? new Set(groups.find((x) => x.id === groupFilter)?.fixtureIds ?? []) : null;
    return fixtures
      .filter((f) => (!g || g.has(f.id)) && (!typeFilter || f.profileId === typeFilter) && (!q || f.name.toLowerCase().includes(q) || String(f.fid) === q))
      .sort((a, b) => a.fid - b.fid);
  }, [fixtures, groups, query, groupFilter, typeFilter]);

  const selIndex = useMemo(() => {
    const m = new Map<string, number>();
    selection.forEach((id, i) => m.set(id, i + 1));
    return m;
  }, [selection]);

  // live swatches: write styles directly from the 10 Hz logical snapshot (no React renders)
  useEffect(() => {
    const paint = (logical: Float32Array | null, lay: PatchLayout | null) => {
      if (!logical || !lay) return;
      for (const [id, s] of swatches.current) {
        const lf = lay.byId.get(id);
        if (!lf) continue;
        const m = (lf.elementBase + s.master) * L_STRIDE;
        const c = (lf.elementBase + s.colorEl) * L_STRIDE;
        if (c + L_STRIDE > logical.length) continue;
        let dim = logical[m + A.Dimmer];
        if (s.colorEl !== s.master) dim *= logical[c + A.Dimmer];
        const shut = logical[m + A.Shutter];
        if (shut < 0.5) dim = 0;
        const r = logical[c + A.ColorR], g = logical[c + A.ColorG], b = logical[c + A.ColorB];
        const k = Math.max(0.0001, Math.max(r, g, b));
        const cr = Math.round(linearToSrgb(r / k) * 255), cg = Math.round(linearToSrgb(g / k) * 255), cb = Math.round(linearToSrgb(b / k) * 255);
        const a = Math.min(1, dim * 1.1);
        s.el.style.background = `rgba(${cr},${cg},${cb},${a.toFixed(3)})`;
        s.el.style.boxShadow = dim > 0.02 ? `0 0 ${(4 + dim * 10).toFixed(0)}px rgba(${cr},${cg},${cb},${(dim * 0.7).toFixed(2)})` : "none";
        s.bar.style.width = (dim * 100).toFixed(0) + "%";
      }
    };
    const st = useLive.getState();
    paint(st.logical, st.layout);
    return useLive.subscribe((s, p) => {
      if (s.logical !== p.logical) paint(s.logical, s.layout);
    });
  }, []);

  useEffect(() => {
    const up = () => { painting.current = false; };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);

  const onTileDown = (e: RPointerEvent, id: string, idx: number) => {
    if (e.button !== 0) return;
    const anchor = useSubSel.getState().anchor;
    if (e.shiftKey && anchor) {
      const a = list.findIndex((f) => f.id === anchor);
      if (a >= 0) {
        const [lo, hi] = a <= idx ? [a, idx] : [idx, a];
        const ids = list.slice(lo, hi + 1).map((f) => f.id);
        selectFixtures(a <= idx ? ids : ids.reverse(), "add");
        useSubSel.setState({ anchor: id });
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) selectFixtures([id], "toggle");
    else if (selection.length === 1 && selection[0] === id) selectFixtures([], "replace");
    else {
      selectFixtures([id], "replace");
      painting.current = true;
    }
    useSubSel.setState({ anchor: id });
  };

  const regTile = (id: string, master: number, colorEl: number) => (el: HTMLDivElement | null) => {
    if (!el) { swatches.current.delete(id); return; }
    const bar = el.querySelector<HTMLDivElement>(".nv-prog-tile-bar")!;
    const sw = el.querySelector<HTMLDivElement>(".nv-prog-tile-sw")!;
    swatches.current.set(id, { el: sw, bar, master, colorEl });
  };

  return (
    <div className="nv-prog-sheet">
      <div className="nv-prog-panel-head">
        <span className="nv-prog-panel-title">{t("prog.sheet.title")}</span>
        <span className="nv-prog-muted">{t("prog.sheet.count", { n: selection.length, total: fixtures.length })}</span>
      </div>
      <div className="nv-prog-toolbar">
        <input className="nv-prog-input grow" placeholder={t("prog.sheet.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="nv-prog-select" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} title={t("prog.sheet.filterGroup")}>
          <option value="">{t("prog.sheet.allGroups")}</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select className="nv-prog-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} title={t("prog.sheet.filterType")}>
          <option value="">{t("prog.sheet.allTypes")}</option>
          {types.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <div className="nv-prog-toolbar nv-prog-selbar">
        <button className="nv-prog-btn sm" onClick={() => (list.length !== fixtures.length ? selectFixtures(list.map((f) => f.id)) : selectAll())} title={t("prog.sel.all")}>{t("prog.sel.allShort")}</button>
        <button className="nv-prog-btn sm" onClick={selectNone} title={t("prog.sel.none")}>{t("prog.sel.noneShort")}</button>
        <button className="nv-prog-btn sm" onClick={invertSelection} title={t("prog.sel.invert")}>{t("prog.sel.invertShort")}</button>
        <button className="nv-prog-btn sm" onClick={() => selectOddEven("odd")} title={t("prog.sel.odd")}>{t("prog.sel.oddShort")}</button>
        <button className="nv-prog-btn sm" onClick={() => selectOddEven("even")} title={t("prog.sel.even")}>{t("prog.sel.evenShort")}</button>
        <span className="nv-prog-sep" />
        <button className="nv-prog-btn sm" onClick={selectPrev} title={t("prog.sel.prev")}>◀</button>
        <button className="nv-prog-btn sm" onClick={selectNext} title={t("prog.sel.next")}>▶</button>
      </div>
      <div className="nv-prog-sheet-grid">
        {list.map((f, i) => {
          const lf = layout?.byId.get(f.id);
          let colorEl = 0;
          if (lf) {
            const caps = fixtureCaps(lf);
            if (!hasBit(caps.elemMask[0], A.ColorR)) for (let e = 1; e < lf.elementCount; e++) if (hasBit(caps.elemMask[e], A.ColorR)) { colorEl = e; break; }
          }
          const si = selIndex.get(f.id);
          const inProg = !!progValues[f.id];
          return (
            <div
              key={f.id}
              ref={regTile(f.id, 0, colorEl)}
              className={"nv-prog-tile" + (si ? " selected" : "") + (lf ? "" : " unpatched")}
              onPointerDown={(e) => onTileDown(e, f.id, i)}
              onPointerEnter={() => { if (painting.current) selectFixtures([f.id], "add"); }}
              title={`${f.fid} · ${f.name}${lf ? " · " + lf.profile.name + " · " + lf.mode.name : ""}`}
              style={f.tag ? { borderTopColor: f.tag } : undefined}
            >
              <div className="nv-prog-tile-sw" />
              <div className="nv-prog-tile-fid">{f.fid}</div>
              <div className="nv-prog-tile-name">{f.name}</div>
              <div className="nv-prog-tile-barwrap"><div className="nv-prog-tile-bar" /></div>
              {si && <div className="nv-prog-tile-order">{si}</div>}
              {inProg && <div className="nv-prog-tile-prog" title={t("prog.sheet.inProgrammer")} />}
            </div>
          );
        })}
        {!fixtures.length && <div className="nv-prog-empty">{t("prog.sheet.empty")}</div>}
      </div>
    </div>
  );
}
