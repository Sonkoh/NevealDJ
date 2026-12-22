import { useEffect, useMemo, useState } from "react";
import type { FixtureProfile, LibraryEntry } from "../../core/profile/types.ts";
import { loadLibraryIndex, loadRawProfile } from "../../core/profile/library.ts";
import { BUILTIN_PROFILES } from "../../core/profile/builtin.ts";
import { parseOfl } from "../../core/profile/ofl.ts";
import { t, useT } from "../../i18n/index.ts";
import { kindIcon } from "../../app/profiles.ts";
import { Icon } from "../common/icons.tsx";
import { Button } from "../common/Button.tsx";
import { SearchInput, Badge } from "../common/inputs.tsx";
import { useBuild } from "./buildStore.ts";
import { AddFixturesDialog } from "./AddFixturesDialog.tsx";

export const NEVEAL_MAN = "Neveal";

let builtinCache: LibraryEntry[] | null = null;
const builtinParsed = new Map<string, FixtureProfile>();

/** builtin Neveal generics as library entries (on top of the OFL library) */
export function builtinEntries(): LibraryEntry[] {
  if (builtinCache) return builtinCache;
  const out: LibraryEntry[] = [];
  for (const [id, raw] of Object.entries(BUILTIN_PROFILES)) {
    try {
      const p = parseOfl(id, raw);
      builtinParsed.set(id, p);
      out.push({ id, manufacturer: NEVEAL_MAN, manKey: "neveal", key: id.slice(7), name: p.name, categories: p.categories, modes: p.modes.map((m) => ({ name: m.name, channels: m.channelCount })), path: "" });
    } catch (e) {
      console.warn("[build] builtin profile failed to parse", id, e);
    }
  }
  builtinCache = out;
  return out;
}

let indexPromise: Promise<LibraryEntry[]> | null = null;
export function libraryIndex(): Promise<LibraryEntry[]> {
  indexPromise ??= loadLibraryIndex().catch((e: unknown) => {
    indexPromise = null;
    throw e;
  });
  return indexPromise;
}

const parsedCache = new Map<string, Promise<{ raw: unknown; profile: FixtureProfile }>>();
export function loadParsed(id: string): Promise<{ raw: unknown; profile: FixtureProfile }> {
  let p = parsedCache.get(id);
  if (!p) {
    p = loadRawProfile(id).then((raw) => ({ raw, profile: builtinParsed.get(id) ?? parseOfl(id, raw) }));
    p.catch(() => parsedCache.delete(id));
    parsedCache.set(id, p);
  }
  return p;
}

/** translated OFL category name (falls back to the English OFL name) */
export function catLabel(c: string): string {
  const k = "cat." + c;
  const v = t(k);
  return v === k ? c : v;
}

function catIcon(cats: string[]): string {
  const c = cats.join(" ").toLowerCase();
  if (c.includes("moving head")) return "movinghead";
  if (c.includes("scanner")) return "movinghead";
  if (c.includes("laser")) return "laser";
  if (c.includes("strobe")) return "strobe";
  if (c.includes("smoke") || c.includes("hazer")) return "fog";
  if (c.includes("pixel bar")) return "pixelbar";
  if (c.includes("matrix") || c.includes("blinder")) return "blinder";
  if (c.includes("flower")) return "sun";
  if (c.includes("dimmer")) return "par";
  if (c.includes("color changer")) return "wash";
  return "fixture";
}

export function FixtureBrowser() {
  const t = useT();
  const [lib, setLib] = useState<LibraryEntry[] | null>(null);
  const [libError, setLibError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(() => new Set([NEVEAL_MAN]));
  const selected = useBuild((s) => s.selectedModel);
  const [dialog, setDialog] = useState<LibraryEntry | null>(null);
  const builtins = useMemo(() => builtinEntries(), []);

  useEffect(() => {
    libraryIndex()
      .then(setLib)
      .catch((e: unknown) => setLibError(e instanceof Error ? e.message : String(e)));
  }, []);

  const all = useMemo(() => builtins.concat(lib ?? []), [builtins, lib]);
  const byId = useMemo(() => new Map(all.map((e) => [e.id, e])), [all]);

  const categories = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of all) for (const c of e.categories) m.set(c, (m.get(c) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  }, [all]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q && !cat) return null;
    const words = q.split(/\s+/).filter(Boolean);
    const out: LibraryEntry[] = [];
    for (const e of all) {
      if (cat && !e.categories.includes(cat)) continue;
      if (words.length) {
        const hay = (e.manufacturer + " " + e.name + " " + e.key + " " + e.categories.join(" ")).toLowerCase();
        if (!words.every((w) => hay.includes(w))) continue;
      }
      out.push(e);
    }
    return out;
  }, [all, query, cat]);

  const tree = useMemo(() => {
    const m = new Map<string, LibraryEntry[]>();
    for (const e of all) {
      let l = m.get(e.manufacturer);
      if (!l) m.set(e.manufacturer, (l = []));
      l.push(e);
    }
    return [...m.entries()];
  }, [all]);

  const toggleMan = (man: string) => {
    const n = new Set(open);
    if (n.has(man)) n.delete(man);
    else n.add(man);
    setOpen(n);
  };
  const select = (id: string) => useBuild.setState({ selectedModel: id });

  const row = (e: LibraryEntry, showMan: boolean) => (
    <button
      key={e.id}
      type="button"
      className={"nv-build-fxrow" + (selected === e.id ? " is-active" : "")}
      onClick={() => select(e.id)}
      onDoubleClick={() => setDialog(e)}
    >
      <Icon name={catIcon(e.categories)} size={15} />
      <span className="nv-build-fxrow-name">
        {showMan && <span className="nv-build-fxrow-man">{e.manufacturer} </span>}
        {e.name}
      </span>
      <span className="nv-build-fxrow-ch">{Math.max(...e.modes.map((m) => m.channels), 0)}ch</span>
    </button>
  );

  const sel = selected ? byId.get(selected) : undefined;

  return (
    <div className="nv-build-browser">
      <div className="nv-build-browser-top">
        <SearchInput value={query} onChange={setQuery} placeholder={t("build.searchFixtures", { n: all.length })} />
        <div className="nv-chips">
          <button type="button" className={"nv-chip" + (!cat ? " is-active" : "")} onClick={() => setCat(null)}>
            {t("common.all")}
          </button>
          {categories.slice(0, 14).map((c) => (
            <button key={c} type="button" className={"nv-chip" + (cat === c ? " is-active" : "")} onClick={() => setCat(cat === c ? null : c)}>
              {catLabel(c)}
            </button>
          ))}
        </div>
      </div>
      <div className="nv-build-fxlist">
        {filtered ? (
          filtered.length ? (
            <>
              {filtered.slice(0, 400).map((e) => row(e, true))}
              {filtered.length > 400 && <div className="nv-build-more">{t("build.moreResults", { n: filtered.length - 400 })}</div>}
            </>
          ) : (
            <div className="nv-build-more">{t("build.noResults")}</div>
          )
        ) : (
          tree.map(([man, list]) => (
            <div key={man} className="nv-build-man">
              <button type="button" className={"nv-build-manrow" + (man === NEVEAL_MAN ? " is-neveal" : "")} onClick={() => toggleMan(man)}>
                <Icon name={open.has(man) ? "chevronDown" : "chevronRight"} size={12} />
                <span>{man === NEVEAL_MAN ? t("build.nevealGenerics") : man}</span>
                <span className="nv-build-mancount">{list.length}</span>
              </button>
              {open.has(man) && list.map((e) => row(e, false))}
            </div>
          ))
        )}
        {!lib && !libError && <div className="nv-build-more">{t("build.loadingLibrary")}</div>}
        {libError && <div className="nv-build-more is-error">{t("build.libraryError")}: {libError}</div>}
      </div>
      {sel && <ModelDetails entry={sel} onAdd={() => setDialog(sel)} />}
      {dialog && <AddFixturesDialog entry={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}

function ModelDetails({ entry, onAdd }: { entry: LibraryEntry; onAdd: () => void }) {
  const t = useT();
  const [profile, setProfile] = useState<FixtureProfile | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setProfile(null);
    setErr(null);
    let alive = true;
    loadParsed(entry.id)
      .then((r) => alive && setProfile(r.profile))
      .catch((e: unknown) => alive && setErr(String(e)));
    return () => {
      alive = false;
    };
  }, [entry.id]);
  const dims = profile?.physical.dims;
  return (
    <div className="nv-build-details">
      <div className="nv-build-details-head">
        <Icon name={profile ? kindIcon(profile.kind) : catIcon(entry.categories)} size={26} strokeWidth={1.3} />
        <div>
          <div className="nv-build-details-name">{entry.name}</div>
          <div className="nv-build-details-man">{entry.manufacturer === NEVEAL_MAN ? t("build.nevealGenerics") : entry.manufacturer}</div>
        </div>
      </div>
      <div className="nv-build-details-tags">
        {entry.categories.map((c) => (
          <Badge key={c}>{catLabel(c)}</Badge>
        ))}
        {profile?.movable && <Badge tone="accent">Pan/Tilt</Badge>}
        {profile?.matrix && <Badge tone="accent">{t("build.pixels", { n: profile.matrix.pixelKeys.length })}</Badge>}
      </div>
      <div className="nv-build-details-grid">
        <span>{t("build.dims")}</span>
        <span>{dims ? dims.map((d) => d.toFixed(2)).join(" × ") + " m" : "…"}</span>
        {profile?.physical.power ? (
          <>
            <span>{t("build.power")}</span>
            <span>{profile.physical.power} W</span>
          </>
        ) : null}
        {profile && (
          <>
            <span>{t("build.beam")}</span>
            <span>
              {profile.physical.beamAngle[0] === profile.physical.beamAngle[1] ? profile.physical.beamAngle[0] : profile.physical.beamAngle.join("–")}°
            </span>
          </>
        )}
      </div>
      <div className="nv-build-modes">
        {entry.modes.map((m) => (
          <div key={m.name} className="nv-build-mode">
            <span>{m.name}</span>
            <span className="nv-build-mode-ch">{m.channels} ch</span>
          </div>
        ))}
      </div>
      {err && <div className="nv-build-more is-error">{err}</div>}
      <Button variant="primary" icon="plus" onClick={onAdd} className="nv-build-addbtn">
        {t("build.addToStage")}
      </Button>
    </div>
  );
}
