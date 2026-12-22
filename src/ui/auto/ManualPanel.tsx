import { useMemo } from "react";
import { chooseType, editArea, laserCheck, setKnob, setParams, useAuto, useAutoDoc } from "../../app/autoshow.ts";
import { useApp } from "../../app/store.ts";
import { PALETTES, ROLES, SHOW_TYPES, type AutoParams, type Knob, type Moment, type ShowType } from "../../auto/types.ts";
import { useT } from "../../i18n/index.ts";
import { Button, ColorSwatch, Fader, Field, IconButton, NumberField, Panel, Select, Toggle } from "../common/index.ts";

const ENDS: Knob[] = ["sync", "inhuman", "repeat", "focus", "symmetry", "ambient", "colorVar"];
const HINTS: Knob[] = [...ENDS, "darkness", "few", "melt", "riff"];
const GROUPS: { id: string; color: string; knobs: Knob[] }[] = [
  { id: "energy", color: "var(--fam-gobo)", knobs: ["intensity", "speed"] },
  { id: "light", color: "var(--fam-intensity)", knobs: ["brightness", "darkness", "few", "melt", "ambient", "contrast"] },
  { id: "music", color: "var(--fam-beam)", knobs: ["sync", "riff", "repeat"] },
  { id: "space", color: "var(--fam-position)", knobs: ["focus", "symmetry", "inhuman"] },
  { id: "color", color: "var(--fam-color)", knobs: ["colorVar", "colorRate"] },
  { id: "impact", color: "var(--fam-fx)", knobs: ["strobe", "blinder", "haze"] },
];
const MOMENTS: Moment[] = ["auto", "warmup", "build", "peak", "release", "closing"];

function Row({ k, p, color }: { k: Knob; p: AutoParams; color: string }) {
  const t = useT();
  const ends = ENDS.includes(k) ? t("auto.e." + k).split("|") : null;
  const auto = p.auto && !p.mine.includes(k);
  const live = useAuto((s) => (auto && s.running && s.report?.knobs ? Math.round(s.report.knobs[k] * 100) / 100 : null)), value = live ?? p[k];
  return (
    <div className={"nv-auto-knob" + (p.auto ? " has-auto" : "")} data-tip={HINTS.includes(k) ? t("auto.h." + k) : undefined}>
      <span className="nv-auto-knob-label">{t("auto.k." + k)}</span>
      <Fader value={value} onChange={(v) => setKnob(k, Math.round(v * 100) / 100)} thickness={18} color={color} resetValue={(SHOW_TYPES[p.type][k] as number | undefined) ?? 0.5} />
      <span className="nv-auto-knob-num">{Math.round(value * 100)}%</span>
      {p.auto && <button type="button" className={"nv-auto-a" + (auto ? " is-on" : "")} aria-pressed={auto} aria-label={`AUTO: ${t("auto.k." + k)}`} data-tip={t(auto ? "auto.pilotOne" : "auto.pilotMine")} onClick={() => setParams({ mine: auto ? [...p.mine, k] : p.mine.filter((x) => x !== k), ...(auto ? { [k]: value } : {}) })}>A</button>}
      {ends && <span className="nv-auto-ends"><i>{ends[0]}</i><i>{ends[1]}</i></span>}
    </div>
  );
}

function Palette({ p }: { p: AutoParams }) {
  const t = useT();
  const custom = p.palette === "custom";
  return (
    <>
      <Field label={t("auto.palette")}>
        <Select value={p.palette} options={["auto", ...Object.keys(PALETTES), "custom"].map((v) => ({ value: v, label: t("auto.p." + v) }))} onChange={(palette) => setParams({ palette, ...(palette === "custom" && PALETTES[p.palette] ? { colors: [...PALETTES[p.palette]] } : {}) })} />
      </Field>
      {p.palette !== "auto" && (
        <div className="nv-auto-colors">
          {custom
            ? p.colors.map((c, i) => <ColorSwatch key={i} value={c} size={26} tip={t("auto.color", { n: i + 1 })} onChange={(hex) => setParams({ colors: p.colors.map((x, j) => (j === i ? hex : x)) })} />)
            : (PALETTES[p.palette] ?? []).map((c) => <span key={c} className="nv-auto-chip" style={{ background: c }} />)}
          {custom && p.colors.length < 5 && <IconButton icon="plus" onClick={() => setParams({ colors: [...p.colors, "#ffffff"] })} />}
          {custom && p.colors.length > 1 && <IconButton icon="minus" onClick={() => setParams({ colors: p.colors.slice(0, -1) })} />}
        </div>
      )}
    </>
  );
}

export function ManualPanel() {
  const t = useT();
  const p = useAutoDoc().params;
  const framed = useApp((s) => s.show.stage.some((o) => o.type === "area"));
  const stage = useApp((s) => s.show.stage), fixtures = useApp((s) => s.show.fixtures), profiles = useApp((s) => s.show.profiles);
  const lasers = useMemo(() => laserCheck({ stage, fixtures, profiles }), [stage, fixtures, profiles]);
  return (
    <Panel title={t("auto.manual")} icon="sliders" fill actions={
      <Button size="sm" className="nv-auto-pilot" active={p.auto} aria-pressed={p.auto} tip={t("auto.pilotTip")} onClick={() => setParams({ auto: !p.auto, mine: [] })}>AUTO</Button>
    }>
      <div className="nv-auto-col">
        <Field label={t("auto.type")}>
          <Select value={p.type} options={(Object.keys(SHOW_TYPES) as ShowType[]).map((v) => ({ value: v, label: t("auto.t." + v) }))} onChange={chooseType} />
        </Field>
        <div className="nv-auto-two">
          <Field label={t("auto.moment")}>
            <Select value={p.moment} options={MOMENTS.map((v) => ({ value: v, label: t("auto.m." + v) }))} onChange={(moment) => setParams({ moment })} />
          </Field>
          <Field label={t("auto.duration")}>
            <NumberField value={p.duration} min={5} max={1440} step={5} precision={0} onChange={(duration) => setParams({ duration })} />
          </Field>
        </div>
        <div className="nv-auto-two">
          <div data-tip={t("auto.placeHint")}><Field label={t("auto.place")}>
            <Select value={p.outdoor ? "out" : "in"} options={[{ value: "in", label: t("auto.indoor") }, { value: "out", label: t("auto.outdoor") }]} onChange={(v) => setParams({ outdoor: v === "out" })} />
          </Field></div>
          <Field label={t("stage.area")}>
            <Button icon="target" tip={t("auto.frameHint")} onClick={editArea}>{t(framed ? "auto.frameEdit" : "auto.frameAdd")}</Button>
          </Field>
        </div>
        {GROUPS.map((g) => (
          <section key={g.id} className="nv-auto-group">
            <h4>{t("auto.g." + g.id)}</h4>
            {g.id === "color" && <Palette p={p} />}
            {g.knobs.map((k) => <Row key={k} k={k} p={p} color={g.color} />)}
          </section>
        ))}
        <section className="nv-auto-group">
          <h4>{t("auto.g.rig")}</h4>
          <div className="nv-auto-roles">
            {ROLES.map((r) => <Toggle key={r} value={p.roles[r]} label={t("auto.r." + r)} onChange={(v) => setParams({ roles: { ...p.roles, [r]: v } })} />)}
          </div>
          <div className="nv-auto-note">{t("auto.laserWarn")}</div>
          {p.roles.lasers && lasers.low > 0 && <div className="nv-auto-note is-warn">{t("auto.laserLow", { n: lasers.low, total: lasers.count })}</div>}
        </section>
        <section className="nv-auto-group">
          <h4>{t("auto.g.safety")}</h4>
          <Field label={t("auto.flash")} hint={t("auto.flashHint")}>
            <NumberField value={p.flashLimit} min={1} max={10} step={1} precision={0} onChange={(flashLimit) => setParams({ flashLimit })} />
          </Field>
          <Field label={t("auto.latency")} hint={t("auto.latencyHint")}>
            <NumberField value={p.latency} min={-200} max={500} step={5} precision={0} onChange={(latency) => setParams({ latency })} />
          </Field>
        </section>
      </div>
    </Panel>
  );
}
