import { useEffect, useMemo, useState } from "react";
import type { FixtureProfile, LibraryEntry } from "../../core/profile/types.ts";
import type { Vec3 } from "../../show/types.ts";
import { useApp } from "../../app/store.ts";
import { bestMode, getProfiles } from "../../app/profiles.ts";
import { allocateAddresses, buildOccupancy, fmtAddr, nextFreeFid } from "../../app/patchUtils.ts";
import { useT } from "../../i18n/index.ts";
import { Modal } from "../common/Modal.tsx";
import { Button, Segmented } from "../common/Button.tsx";
import { Field } from "../common/Panel.tsx";
import { NumberField, Vec3Field } from "../common/NumberField.tsx";
import { Select, Toggle } from "../common/inputs.tsx";
import { Icon } from "../common/icons.tsx";
import { toast } from "../common/Toasts.tsx";
import { loadParsed, NEVEAL_MAN } from "./FixtureBrowser.tsx";
import { startPlacing, useBuild, type FixturePlan } from "./buildStore.ts";
import { arrangementOffsets, createFixtures, placeOnTruss } from "./placement.ts";

type Where = "click" | "truss" | "position";

export function AddFixturesDialog({ entry, onClose }: { entry: LibraryEntry; onClose: () => void }) {
  const t = useT();
  const show = useApp((s) => s.show);
  const selStage = useApp((s) => s.selection.stage);
  const [loaded, setLoaded] = useState<{ raw: unknown; profile: FixtureProfile } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const trusses = useMemo(() => show.stage.filter((o) => o.type === "truss"), [show.stage]);
  const selTruss = trusses.find((o) => selStage.includes(o.id));

  const [mode, setMode] = useState<string | null>(null);
  const [count, setCount] = useState(1);
  const [fid, setFid] = useState(() => nextFreeFid(show.fixtures, 1));
  const [fidTouched, setFidTouched] = useState(false);
  const [name, setName] = useState(entry.name);
  const [patch, setPatch] = useState(true);
  const [addr, setAddr] = useState<{ universe: number; address: number } | null>(null);
  const [where, setWhere] = useState<Where>(selTruss ? "truss" : "click");
  const [trussId, setTrussId] = useState<string | null>(selTruss?.id ?? trusses[0]?.id ?? null);
  const [arrangement, setArrangement] = useState<"line" | "grid">("line");
  const [spacing, setSpacing] = useState(0.8);
  const [cols, setCols] = useState(4);
  const [pos, setPos] = useState<Vec3>([0, 0, 0]);
  const [hang, setHang] = useState(false);

  useEffect(() => {
    loadParsed(entry.id)
      .then((r) => {
        setLoaded(r);
        setMode(bestMode(r.profile).name);
        if (r.profile.kind === "screen") setPatch(false);
      })
      .catch((e: unknown) => setErr(String(e)));
  }, [entry.id]);

  const modeObj = loaded?.profile.modes.find((m) => m.name === mode) ?? null;
  const footprint = modeObj?.channelCount ?? entry.modes[0]?.channels ?? 1;

  // auto FID follows the quantity until edited
  useEffect(() => {
    if (!fidTouched) setFid(nextFreeFid(show.fixtures, count));
  }, [count, fidTouched, show.fixtures]);

  // computed patch preview (auto-skips occupied channels from the requested start)
  const preview = useMemo(() => {
    if (!patch) return [];
    const occ = buildOccupancy(show.fixtures, getProfiles(show.profiles));
    return allocateAddresses(occ, footprint, count, addr?.universe ?? 1, addr?.address ?? 1);
  }, [patch, show.fixtures, show.profiles, footprint, count, addr]);
  const shifted = addr && preview[0] && (preview[0].universe !== addr.universe || preview[0].address !== addr.address);

  const plan = (): FixturePlan | null => {
    if (!loaded || !modeObj) return null;
    return {
      profileId: entry.id,
      raw: loaded.raw,
      mode: modeObj.name,
      count,
      startFid: fid,
      name: name.trim() || entry.name,
      universe: preview[0]?.universe ?? 1,
      address: preview[0]?.address ?? 1,
      patch,
      arrangement,
      spacing,
      cols,
      dims: loaded.profile.physical.dims,
    };
  };

  const submit = () => {
    const p = plan();
    if (!p) return;
    if (where === "click") {
      startPlacing({ kind: "fixtures", plan: p, label: p.name });
      useBuild.setState({ tool: "select" });
      toast(t("build.clickToPlace"), "info");
      onClose();
      return;
    }
    if (where === "truss") {
      const truss = trusses.find((o) => o.id === trussId);
      if (!truss) {
        toast(t("build.noTruss"), "warn");
        return;
      }
      placeOnTruss(p, truss);
    } else {
      const offs = arrangementOffsets(count, arrangement, spacing, cols);
      const ps = offs.map(([ox, oz]): Vec3 => [pos[0] + ox, pos[1], pos[2] + oz]);
      createFixtures(p, ps, hang ? [180, 0, 0] : [0, 0, 0]);
    }
    toast(t("build.added", { n: count, name: p.name }), "ok");
    onClose();
  };

  const last = preview[preview.length - 1];
  return (
    <Modal
      open
      title={
        <span className="nv-build-dlg-title">
          <Icon name="plus" size={16} /> {t("build.addFixtures")}
        </span>
      }
      onClose={onClose}
      width={600}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" icon={where === "click" ? "target" : "plus"} disabled={!loaded} onClick={submit}>
            {where === "click" ? t("build.placeInViewport") : t("build.addN", { n: count })}
          </Button>
        </>
      }
    >
      <div className="nv-build-dlg-model">
        <strong>{entry.name}</strong>
        <span>{entry.manufacturer === NEVEAL_MAN ? t("build.nevealGenerics") : entry.manufacturer}</span>
        {err && <span className="is-error">{err}</span>}
      </div>
      <div className="nv-form-grid">
        <Field label={t("build.mode")} wide>
          <Select value={mode} options={(loaded?.profile.modes ?? []).map((m) => ({ value: m.name, label: `${m.name} — ${m.channelCount} ch${m.elementCount > 1 ? " · " + t("build.pixels", { n: m.elementCount - 1 }) : ""}` }))} onChange={setMode} placeholder={t("common.loading")} />
        </Field>
        <Field label={t("build.quantity")}>
          <NumberField value={count} int step={1} min={1} max={512} onChange={(v) => setCount(Math.max(1, Math.round(v)))} />
        </Field>
        <Field label={t("build.startFid")}>
          <NumberField value={fid} int step={1} min={1} max={99999} onChange={(v) => { setFid(Math.round(v)); setFidTouched(true); }} />
        </Field>
        <Field label={t("build.name")} wide>
          <input className="nv-input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        </Field>
      </div>

      <div className="nv-form-section">
        <div className="nv-form-section-head">
          <Toggle value={patch} onChange={setPatch} label={t("build.patchDmx")} />
          <span className="nv-form-hint">{t("build.footprint", { n: footprint })}</span>
        </div>
        {patch && (
          <div className="nv-form-grid">
            <Field label={t("patch.universe")}>
              <NumberField value={addr?.universe ?? preview[0]?.universe ?? 1} int step={1} min={1} max={32768} onChange={(v) => setAddr({ universe: Math.round(v), address: addr?.address ?? 1 })} />
            </Field>
            <Field label={t("patch.address")}>
              <NumberField value={addr?.address ?? preview[0]?.address ?? 1} int step={1} min={1} max={512} onChange={(v) => setAddr({ universe: addr?.universe ?? preview[0]?.universe ?? 1, address: Math.round(v) })} />
            </Field>
            <Field label=" ">
              <Button size="sm" icon="wand" onClick={() => setAddr(null)} tip={t("build.autoAddressTip")}>
                {t("build.autoAddress")}
              </Button>
            </Field>
            <div className="nv-form-note">
              {preview.length > 0 && (
                <>
                  <Icon name="check" size={13} /> {t("build.patchRange", { a: fmtAddr(preview[0].universe, preview[0].address), b: fmtAddr(last.universe, last.address + footprint - 1) })}
                </>
              )}
              {shifted && (
                <span className="nv-warn-text">
                  <Icon name="warning" size={13} /> {t("build.addrShifted")}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="nv-form-section">
        <div className="nv-form-section-head">
          <strong>{t("build.placement")}</strong>
        </div>
        <Segmented<Where>
          size="md"
          value={where}
          onChange={setWhere}
          options={[
            { value: "click", label: t("build.where.click"), icon: "target" },
            { value: "truss", label: t("build.where.truss"), icon: "hang" },
            { value: "position", label: t("build.where.position"), icon: "move" },
          ]}
        />
        <div className="nv-form-grid nv-form-grid-top">
          {where === "truss" ? (
            trusses.length ? (
              <Field label={t("stage.truss")} wide hint={t("build.trussHint")}>
                <Select value={trussId} options={trusses.map((o) => ({ value: o.id, label: `${o.name} (${o.params.length} m)` }))} onChange={setTrussId} />
              </Field>
            ) : (
              <div className="nv-form-note nv-warn-text">
                <Icon name="warning" size={13} /> {t("build.noTrussInScene")}
              </div>
            )
          ) : (
            <>
              <Field label={t("build.arrangement")}>
                <Segmented value={arrangement} onChange={setArrangement} options={[{ value: "line", label: t("build.line") }, { value: "grid", label: t("build.grid") }]} />
              </Field>
              <Field label={t("build.spacing")}>
                <NumberField value={spacing} step={0.05} min={0} max={20} unit="m" precision={2} onChange={(v) => setSpacing(v)} />
              </Field>
              {arrangement === "grid" && (
                <Field label={t("build.columns")}>
                  <NumberField value={cols} int step={1} min={1} max={64} onChange={(v) => setCols(Math.max(1, Math.round(v)))} />
                </Field>
              )}
              {where === "position" && (
                <>
                  <Field label={t("build.position")} wide>
                    <Vec3Field value={pos} unit="m" onChange={(axis, v) => setPos((p) => { const n = [...p] as Vec3; n[axis] = v; return n; })} />
                  </Field>
                  <Field label=" " wide>
                    <Toggle value={hang} onChange={setHang} label={t("build.hangUpsideDown")} />
                  </Field>
                </>
              )}
              {where === "click" && <div className="nv-form-note">{t("build.clickHint")}</div>}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
