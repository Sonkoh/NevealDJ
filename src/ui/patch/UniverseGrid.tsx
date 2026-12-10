import { useEffect, useMemo, useRef, useState } from "react";
import type { Fixture } from "../../show/types.ts";
import { useApp } from "../../app/store.ts";
import { useLive } from "../../app/engineBridge.ts";
import { fixtureMode, useProfiles } from "../../app/profiles.ts";
import { hueColor } from "../../app/patchUtils.ts";
import { useT } from "../../i18n/index.ts";
import { Segmented } from "../common/Button.tsx";
import { NumberField } from "../common/NumberField.tsx";

interface Owner {
  fixture: Fixture;
  index: number;
  offset: number; // 0-based offset in the fixture footprint
  channelName: string;
  conflict: boolean;
}

/** universes currently in use (sorted) */
export function useUniverses(): number[] {
  const fixtures = useApp((s) => s.show.fixtures);
  return useMemo(() => [...new Set(fixtures.filter((f) => f.universe > 0).map((f) => f.universe))].sort((a, b) => a - b), [fixtures]);
}

function useOwners(universe: number): (Owner | null)[] {
  const fixtures = useApp((s) => s.show.fixtures);
  const profiles = useProfiles();
  return useMemo(() => {
    const out: (Owner | null)[] = new Array(513).fill(null);
    fixtures.forEach((f, index) => {
      if (f.universe !== universe) return;
      const m = fixtureMode(f, profiles);
      const fp = m?.channelCount ?? 1;
      const names: string[] = new Array(fp).fill("");
      if (m) for (const ch of m.channels) {
        names[ch.offset] = ch.name;
        ch.fine.forEach((o, k) => (names[o] = ch.name + " fine" + (k ? " " + (k + 1) : "")));
      }
      for (let o = 0; o < fp; o++) {
        const c = f.address + o;
        if (c < 1 || c > 512) continue;
        const prev = out[c];
        out[c] = { fixture: f, index, offset: o, channelName: names[o] ?? "", conflict: !!prev };
        if (prev) prev.conflict = true;
      }
    });
    return out;
  }, [fixtures, profiles, universe]);
}

/**
 * 512-channel grid of a universe. variant "map": cells coloured per fixture with a live level bar;
 * "monitor": live DMX values as numbers. Live values are written straight to the DOM (~10 Hz).
 */
export function UniverseGrid({ variant }: { variant: "map" | "monitor" }) {
  const t = useT();
  const universes = useUniverses();
  const [universe, setUniverse] = useState(1);
  const [fmt, setFmt] = useState<"dec" | "pct" | "hex">("dec");
  const owners = useOwners(universe);
  const cells = useRef<(HTMLDivElement | null)[]>([]);
  const sel = useApp((s) => s.selection.fixtures);
  const selSet = useMemo(() => new Set(sel), [sel]);
  const [hover, setHover] = useState<number | null>(null);
  const valuesRef = useRef<Uint8Array>(new Uint8Array(513));
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;

  useEffect(() => {
    if (universes.length && !universes.includes(universe) && universe === 1) setUniverse(universes[0]);
  }, [universes, universe]);

  // live values -> DOM
  useEffect(() => {
    const apply = () => {
      const d = useLive.getState().dmx;
      const idx = d ? d.universes.indexOf(universe) : -1;
      const vals = valuesRef.current;
      for (let c = 1; c <= 512; c++) {
        const v = idx >= 0 ? d!.data[idx * 512 + c - 1] : 0;
        if (v === vals[c] && cells.current[c]?.dataset.init) continue;
        vals[c] = v;
        const el = cells.current[c];
        if (!el) continue;
        el.dataset.init = "1";
        if (variant === "map") {
          (el.firstChild as HTMLElement).style.height = (v / 2.55).toFixed(1) + "%";
        } else {
          const f = fmtRef.current;
          (el.lastChild as HTMLElement).textContent = f === "dec" ? String(v) : f === "hex" ? v.toString(16).toUpperCase().padStart(2, "0") : Math.round(v / 2.55) + "";
          (el.firstChild as HTMLElement).style.height = (v / 2.55).toFixed(1) + "%";
          el.classList.toggle("is-zero", v === 0);
        }
      }
    };
    cells.current.forEach((el) => el && delete el.dataset.init);
    apply();
    return useLive.subscribe((s, p) => {
      if (s.dmx !== p.dmx) apply();
    });
  }, [universe, variant, fmt]);

  const h = hover != null ? owners[hover] : null;
  const allUnis = [...new Set([...universes, universe])].sort((a, b) => a - b);
  return (
    <div className={"nv-ugrid nv-ugrid-" + variant}>
      <div className="nv-ugrid-bar">
        <div className="nv-ugrid-unis">
          {allUnis.map((u) => (
            <button key={u} type="button" className={"nv-chip" + (u === universe ? " is-active" : "")} onClick={() => setUniverse(u)}>
              U{u}
            </button>
          ))}
          <NumberField value={universe} int step={1} min={1} max={32768} width={70} label="U" onChange={(v) => setUniverse(Math.max(1, v))} tip={t("patch.goUniverse")} />
        </div>
        {variant === "monitor" && <Segmented value={fmt} onChange={setFmt} options={[{ value: "dec", label: "0-255" }, { value: "pct", label: "%" }, { value: "hex", label: "HEX" }]} />}
        <div className="nv-ugrid-info">
          {hover != null ? (
            <>
              <strong>
                {universe}.{String(hover).padStart(3, "0")}
              </strong>
              {h ? (
                <span>
                  {h.fixture.fid} {h.fixture.name} · {h.channelName || t("patch.channel") + " " + (h.offset + 1)}
                  {h.conflict && <em className="nv-warn-text"> · {t("patch.conflict")}</em>}
                </span>
              ) : (
                <span className="nv-dim">{t("patch.free")}</span>
              )}
              <span className="nv-mono">= {valuesRef.current[hover]}</span>
            </>
          ) : (
            <span className="nv-dim">{t("patch.used", { n: owners.filter(Boolean).length })}</span>
          )}
        </div>
      </div>
      <div className="nv-ugrid-cells" onMouseLeave={() => setHover(null)}>
        {Array.from({ length: 512 }, (_, i) => {
          const c = i + 1;
          const o = owners[c];
          const first = o && o.offset === 0;
          const style = variant === "map" && o ? { background: hueColor(o.index, 55, o.conflict ? 30 : 30), borderColor: hueColor(o.index, 60, 48) } : undefined;
          return (
            <div
              key={c}
              ref={(el) => {
                cells.current[c] = el;
              }}
              className={"nv-ucell" + (o ? " is-used" : "") + (o?.conflict ? " is-conflict" : "") + (first ? " is-first" : "") + (o && selSet.has(o.fixture.id) ? " is-sel" : "")}
              style={style}
              onMouseEnter={() => setHover(c)}
              onClick={(e) => {
                if (!o) return;
                const st = useApp.getState();
                if (e.ctrlKey || e.metaKey) st.setSelection({ fixtures: selSet.has(o.fixture.id) ? sel.filter((x) => x !== o.fixture.id) : [...sel, o.fixture.id] });
                else st.setSelection({ fixtures: [o.fixture.id], stage: [] });
              }}
            >
              <div className="nv-ucell-level" />
              {variant === "map" ? <span className="nv-ucell-label">{first ? o!.fixture.fid : c % 8 === 1 && !o ? c : ""}</span> : <span className="nv-ucell-val">0</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function UniverseMap() {
  return <UniverseGrid variant="map" />;
}

export function DmxMonitor() {
  return <UniverseGrid variant="monitor" />;
}
