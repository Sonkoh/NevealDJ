import { useMemo, useState } from "react";
import type { Fixture, Show, StageObject, Vec3 } from "../../show/types.ts";
import { useApp } from "../../app/store.ts";
import { editShow } from "../../app/edit.ts";
import { fixtureFootprint, profileLabel, useProfiles } from "../../app/profiles.ts";
import { allocateAddresses, buildOccupancy, conflictsFor, fmtAddr } from "../../app/patchUtils.ts";
import { STAGE_TYPES, type ParamDef } from "../../app/stageCatalog.ts";
import { alignSelection, deleteSelection, distributeSelection, duplicateSelection, hangSelectedOnTruss, mirrorCopyX } from "../../app/sceneOps.ts";
import { useT, t as tt } from "../../i18n/index.ts";
import { Field, Empty } from "../common/Panel.tsx";
import { NumberField, Vec3Field, type EditPhase } from "../common/NumberField.tsx";
import { Select, Toggle, ColorSwatch, TextField, SWATCHES, Badge } from "../common/inputs.tsx";
import { Button, IconButton } from "../common/Button.tsx";
import { Icon } from "../common/icons.tsx";
import { toast } from "../common/Toasts.tsx";
import { promptDialog } from "../common/Modal.tsx";
import { ArrayDialog } from "./ArrayDialog.tsx";

function common<T>(vals: T[]): T | null {
  if (!vals.length) return null;
  const v = vals[0];
  for (let i = 1; i < vals.length; i++) if (vals[i] !== v) return null;
  return v;
}

function mapSel(s: Show, fx: Set<string>, sg: Set<string>, fnF: ((f: Fixture) => Fixture) | null, fnS: ((o: StageObject) => StageObject) | null): Show {
  return {
    ...s,
    fixtures: fnF && fx.size ? s.fixtures.map((f) => (fx.has(f.id) ? fnF(f) : f)) : s.fixtures,
    stage: fnS && sg.size ? s.stage.map((o) => (sg.has(o.id) && !o.locked ? fnS(o) : o)) : s.stage,
  };
}

function withAxis(v: Vec3, axis: 0 | 1 | 2, n: number): Vec3 {
  const o = [...v] as Vec3;
  o[axis] = Math.round(n * 10000) / 10000;
  return o;
}

export function Inspector() {
  const t = useT();
  const show = useApp((s) => s.show);
  const sel = useApp((s) => s.selection);
  const profiles = useProfiles();
  const [arrayOpen, setArrayOpen] = useState(false);

  const selF = useMemo(() => {
    const s = new Set(sel.fixtures);
    return show.fixtures.filter((f) => s.has(f.id));
  }, [show.fixtures, sel.fixtures]);
  const selS = useMemo(() => {
    const s = new Set(sel.stage);
    return show.stage.filter((o) => s.has(o.id));
  }, [show.stage, sel.stage]);

  const total = selF.length + selS.length;
  if (!total) {
    return (
      <div className="nv-build-inspector">
        <Empty icon="cursor" title={t("insp.nothing")}>
          <p>{t("insp.nothingHint")}</p>
          <div className="nv-insp-stats">
            <span>
              <strong>{show.stage.length}</strong> {t("insp.stageObjects")}
            </span>
            <span>
              <strong>{show.fixtures.length}</strong> {t("insp.fixtures")}
            </span>
          </div>
        </Empty>
      </div>
    );
  }

  const fx = new Set(selF.map((f) => f.id));
  const sg = new Set(selS.map((o) => o.id));
  const all = [...selF.map((f) => f.transform), ...selS.filter((o) => !o.locked).map((o) => o.transform)];
  const allLocked = selF.length === 0 && selS.every((o) => o.locked);
  const pos = [0, 1, 2].map((i) => common(all.map((tr) => tr.position[i])));
  const rot = [0, 1, 2].map((i) => common(all.map((tr) => tr.rotation[i])));

  const setPos = (axis: 0 | 1 | 2, v: number, ph: EditPhase) =>
    editShow((s) => mapSel(s, fx, sg, (f) => ({ ...f, transform: { ...f.transform, position: withAxis(f.transform.position, axis, v) } }), (o) => ({ ...o, transform: { ...o.transform, position: withAxis(o.transform.position, axis, v) } })), tt("history.move"), ph);
  const setRot = (axis: 0 | 1 | 2, v: number, ph: EditPhase) =>
    editShow((s) => mapSel(s, fx, sg, (f) => ({ ...f, transform: { ...f.transform, rotation: withAxis(f.transform.rotation, axis, v) } }), (o) => ({ ...o, transform: { ...o.transform, rotation: withAxis(o.transform.rotation, axis, v) } })), tt("history.rotate"), ph);

  const single = total === 1;
  const one = single ? (selF[0] ?? selS[0]) : null;
  const stageType = common(selS.map((o) => o.type));
  const multiKinds = selF.length > 0 && selS.length > 0;

  return (
    <div className="nv-build-inspector">
      <div className="nv-insp-head">
        <Icon name={selF.length && !selS.length ? "fixture" : selS.length === 1 && !selF.length ? STAGE_TYPES[selS[0].type].icon : "layers"} size={18} />
        <div className="nv-insp-title">
          {one ? (
            <TextField
              value={one.name}
              onCommit={(v) => v.trim() && editShow((s) => mapSel(s, fx, sg, (f) => ({ ...f, name: v.trim() }), (o) => ({ ...o, name: v.trim() })), tt("history.rename"))}
            />
          ) : (
            <span className="nv-insp-count">{t("insp.selected", { s: selS.length, f: selF.length })}</span>
          )}
          <span className="nv-insp-sub">
            {selF.length === 1 && !selS.length ? profileLabel(profiles.get(selF[0].profileId)) : selS.length && stageType && !selF.length ? t(STAGE_TYPES[stageType].label) : multiKinds ? t("insp.mixedKinds") : ""}
          </span>
        </div>
        <IconButton icon="copy" tip={t("edit.duplicate") + " (Ctrl+D)"} onClick={() => duplicateSelection()} />
        <IconButton icon="trash" variant="danger" tip={t("edit.delete") + " (Del)"} onClick={() => deleteSelection()} />
      </div>

      <section className="nv-insp-sec">
        <h4>{t("insp.transform")}</h4>
        <Field label={t("insp.position")} wide>
          <Vec3Field value={pos} unit="m" step={0.05} precision={2} onChange={setPos} disabled={allLocked} />
        </Field>
        <Field label={t("insp.rotation")} wide>
          <Vec3Field value={rot} unit="°" step={1} precision={1} onChange={setRot} disabled={allLocked} />
        </Field>
        <div className="nv-insp-quick">
          <Button size="sm" onClick={() => setRot(0, 0, "commit")} tip={t("insp.standTip")}>
            {t("insp.stand")}
          </Button>
          <Button size="sm" onClick={() => setRot(0, 180, "commit")} tip={t("insp.hangTip")}>
            {t("insp.hang")}
          </Button>
          <Button size="sm" onClick={() => setRot(0, 90, "commit")} tip={t("insp.faceAudienceTip")}>
            {t("insp.faceAudience")}
          </Button>
          <Button size="sm" onClick={() => setPos(1, 0, "commit")}>{t("insp.toGround")}</Button>
        </div>
      </section>

      {selS.length > 0 && stageType && <StageParams objs={selS} type={stageType} />}
      {selS.length > 0 && <StageFlags objs={selS} />}
      {selF.length > 0 && <FixturePatch fixtures={selF} />}

      <section className="nv-insp-sec">
        <h4>{t("insp.tools")}</h4>
        <div className="nv-insp-tools">
          <Button size="sm" icon="array" onClick={() => setArrayOpen(true)}>
            {t("insp.array")}
          </Button>
          <Button size="sm" icon="mirror" onClick={() => mirrorCopyX()} tip={t("insp.mirrorTip")}>
            {t("insp.mirror")}
          </Button>
          <Button
            size="sm"
            icon="hang"
            disabled={!selF.length}
            tip={t("insp.hangOnTrussTip")}
            onClick={() => {
              const r = hangSelectedOnTruss();
              if (r === "noTruss") toast(t("insp.needTruss"), "warn");
              else if (r === "ok") toast(t("insp.hung", { n: selF.length }), "ok");
            }}
          >
            {t("insp.hangOnTruss")}
          </Button>
        </div>
        {total > 1 && (
          <div className="nv-insp-align">
            {(["X", "Y", "Z"] as const).map((ax, i) => (
              <div key={ax} className="nv-insp-alignrow">
                <span className="nv-insp-axis">{ax}</span>
                <IconButton icon="alignLeft" tip={t("insp.alignMin", { a: ax })} onClick={() => alignSelection(i as 0 | 1 | 2, "min")} />
                <IconButton icon="alignCenter" tip={t("insp.alignCenter", { a: ax })} onClick={() => alignSelection(i as 0 | 1 | 2, "center")} />
                <IconButton icon="alignRight" tip={t("insp.alignMax", { a: ax })} onClick={() => alignSelection(i as 0 | 1 | 2, "max")} />
                <IconButton icon="distribute" tip={t("insp.distribute", { a: ax })} disabled={total < 3} onClick={() => distributeSelection(i as 0 | 1 | 2)} />
              </div>
            ))}
          </div>
        )}
      </section>
      {arrayOpen && <ArrayDialog onClose={() => setArrayOpen(false)} />}
    </div>
  );
}

function StageParams({ objs, type }: { objs: StageObject[]; type: StageObject["type"] }) {
  const t = useT();
  const def = STAGE_TYPES[type];
  const ids = new Set(objs.map((o) => o.id));
  const set = (key: string, v: number | string | boolean, ph: EditPhase = "commit") =>
    editShow((s) => ({ ...s, stage: s.stage.map((o) => (ids.has(o.id) && !o.locked ? { ...o, params: { ...o.params, [key]: v } } : o)) }), tt("history.edit"), ph);
  const color = common(objs.map((o) => o.color ?? def.color));
  const value = (p: ParamDef) => common(objs.map((o) => o.params[p.key] ?? def.defaults[p.key]));
  return (
    <section className="nv-insp-sec">
      <h4>{t(def.label)}</h4>
      <div className="nv-insp-params">
        {def.params.map((p) => {
          const v = value(p);
          return (
            <Field key={p.key} label={t(p.label)}>
              {p.kind === "select" ? (
                <Select value={typeof v === "string" ? v : null} options={p.options ?? []} onChange={(nv) => set(p.key, nv)} />
              ) : p.kind === "bool" ? (
                <Toggle value={v === true} onChange={(nv) => set(p.key, nv)} />
              ) : (
                <NumberField value={typeof v === "number" ? v : null} step={p.step} min={p.min} max={p.max} unit={p.unit} int={p.kind === "int"} onChange={(nv, ph) => set(p.key, nv, ph)} />
              )}
            </Field>
          );
        })}
        <Field label={t("param.color")}>
          <ColorSwatch value={color ?? "#888888"} palette={SWATCHES} onChange={(c) => editShow((s) => ({ ...s, stage: s.stage.map((o) => (ids.has(o.id) ? { ...o, color: c } : o)) }), tt("history.edit"))} />
        </Field>
      </div>
    </section>
  );
}

function StageFlags({ objs }: { objs: StageObject[] }) {
  const t = useT();
  const ids = new Set(objs.map((o) => o.id));
  const locked = common(objs.map((o) => !!o.locked));
  const hidden = common(objs.map((o) => !!o.hidden));
  const set = (k: "locked" | "hidden", v: boolean) => editShow((s) => ({ ...s, stage: s.stage.map((o) => (ids.has(o.id) ? { ...o, [k]: v } : o)) }), tt("history.edit"));
  return (
    <section className="nv-insp-sec nv-insp-flags">
      <Toggle value={!!locked} mixed={locked == null} onChange={(v) => set("locked", v)} label={t("insp.locked")} />
      <Toggle value={!!hidden} mixed={hidden == null} onChange={(v) => set("hidden", v)} label={t("insp.hidden")} />
    </section>
  );
}

function FixturePatch({ fixtures }: { fixtures: Fixture[] }) {
  const t = useT();
  const show = useApp((s) => s.show);
  const profiles = useProfiles();
  const ids = new Set(fixtures.map((f) => f.id));
  const single = fixtures.length === 1 ? fixtures[0] : null;
  const profileId = common(fixtures.map((f) => f.profileId));
  const profile = profileId ? profiles.get(profileId) : undefined;
  const mode = common(fixtures.map((f) => f.mode));
  const upd = (fn: (f: Fixture) => Fixture, label = tt("history.patch")) => editShow((s) => ({ ...s, fixtures: s.fixtures.map((f) => (ids.has(f.id) ? fn(f) : f)) }), label);

  const conflicts = single && single.universe > 0 ? conflictsFor(show.fixtures, profiles, ids, single.universe, single.address, fixtureFootprint(single, profiles)) : [];
  const overflow = single && single.universe > 0 && single.address + fixtureFootprint(single, profiles) - 1 > 512;
  const invP = common(fixtures.map((f) => !!f.invertPan));
  const invT = common(fixtures.map((f) => !!f.invertTilt));
  const swap = common(fixtures.map((f) => !!f.swapPanTilt));

  const autoAddress = () => {
    const others = show.fixtures.filter((f) => !ids.has(f.id));
    const occ = buildOccupancy(others, profiles);
    const ordered = fixtures.slice().sort((a, b) => a.fid - b.fid);
    const start = ordered[0].universe > 0 ? ordered[0].universe : 1;
    const m = new Map<string, { universe: number; address: number }>();
    for (const f of ordered) m.set(f.id, allocateAddresses(occ, fixtureFootprint(f, profiles), 1, start, 1)[0]);
    upd((f) => ({ ...f, ...m.get(f.id)! }), tt("history.autoAddress"));
    toast(t("insp.autoAddressed", { n: fixtures.length }), "ok");
  };

  return (
    <section className="nv-insp-sec">
      <h4>
        {t("insp.patch")}
        {single && <span className="nv-insp-addr">{fmtAddr(single.universe, single.address)}</span>}
      </h4>
      <div className="nv-insp-params">
        {single && (
          <Field label="FID">
            <NumberField
              value={single.fid}
              int
              step={1}
              min={1}
              max={99999}
              onChange={(v, ph) => {
                if (ph !== "commit") return;
                if (show.fixtures.some((f) => f.fid === v && f.id !== single.id)) {
                  toast(t("insp.fidUsed", { n: v }), "warn");
                  return;
                }
                upd((f) => ({ ...f, fid: v }));
              }}
            />
          </Field>
        )}
        {profile && (
          <Field label={t("build.mode")} wide>
            <Select value={mode} options={profile.modes.map((m) => ({ value: m.name, label: `${m.name} (${m.channelCount} ch)` }))} onChange={(v) => upd((f) => ({ ...f, mode: v }))} />
          </Field>
        )}
        {single ? (
          <>
            <Field label={t("patch.universe")}>
              <NumberField value={single.universe} int step={1} min={0} max={32768} onChange={(v, ph) => ph === "commit" && upd((f) => ({ ...f, universe: v }))} tip={t("insp.universeTip")} />
            </Field>
            <Field label={t("patch.address")}>
              <NumberField value={single.address} int step={1} min={1} max={512} onChange={(v, ph) => ph === "commit" && upd((f) => ({ ...f, address: v }))} />
            </Field>
          </>
        ) : (
          <Field label={t("patch.universe")}>
            <NumberField value={common(fixtures.map((f) => f.universe))} int step={1} min={0} max={32768} onChange={(v, ph) => ph === "commit" && upd((f) => ({ ...f, universe: v }))} />
          </Field>
        )}
      </div>
      {(conflicts.length > 0 || overflow) && (
        <div className="nv-insp-warn">
          <Icon name="warning" size={14} />
          <span>{overflow ? t("insp.overflow") : t("insp.conflict", { names: conflicts.slice(0, 3).map((f) => f.name).join(", ") + (conflicts.length > 3 ? "…" : "") })}</span>
        </div>
      )}
      <div className="nv-insp-quick">
        <Button size="sm" icon="wand" onClick={autoAddress} tip={t("insp.autoAddressTip")}>
          {t("build.autoAddress")}
        </Button>
        {fixtures.length > 1 && (
          <Button
            size="sm"
            icon="file"
            onClick={async () => {
              const base = await promptDialog({ title: t("insp.renameSeries"), defaultValue: fixtures[0].name.replace(/\s\d+$/, "") });
              if (!base) return;
              const order = fixtures.slice().sort((a, b) => a.fid - b.fid).map((f) => f.id);
              upd((f) => ({ ...f, name: `${base} ${order.indexOf(f.id) + 1}` }), tt("history.rename"));
            }}
          >
            {t("insp.renameSeries")}
          </Button>
        )}
      </div>
      {(profile?.movable ?? fixtures.some((f) => profiles.get(f.profileId)?.movable)) && (
        <div className="nv-insp-flags">
          <Toggle value={!!invP} mixed={invP == null} onChange={(v) => upd((f) => ({ ...f, invertPan: v }))} label={t("insp.invertPan")} />
          <Toggle value={!!invT} mixed={invT == null} onChange={(v) => upd((f) => ({ ...f, invertTilt: v }))} label={t("insp.invertTilt")} />
          <Toggle value={!!swap} mixed={swap == null} onChange={(v) => upd((f) => ({ ...f, swapPanTilt: v }))} label={t("insp.swapPanTilt")} />
        </div>
      )}
      {profile && (
        <div className="nv-insp-info">
          <Badge>{profile.kind}</Badge>
          <span>
            {profile.physical.dims.map((d) => d.toFixed(2)).join("×")} m · {profile.physical.beamAngle[0]}–{profile.physical.beamAngle[1]}°
          </span>
        </div>
      )}
    </section>
  );
}
