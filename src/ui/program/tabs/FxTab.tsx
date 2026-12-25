import { useMemo, useState } from "react";
import { A, ATTRS } from "../../../core/attributes.ts";
import type { AttrFamily } from "../../../core/attributes.ts";
import { useProgrammer } from "../../../app/programmer.ts";
import { useApp } from "../../../app/store.ts";
import { uid } from "../../../show/defaults.ts";
import type { EffectInstance, EffectLayer, SpreadMode, Waveform } from "../../../show/types.ts";
import { useT } from "../../../i18n/index.ts";
import type { SelInfo } from "../hooks.ts";
import { getTemplates, templateName } from "../model/templates.ts";
import { META, fromDisplay, toDisplay } from "../model/format.ts";
import { linearToCss, hexToRgb, srgbToLinearRgb, linearToSrgbRgb, rgbToHex } from "../model/color.ts";
import { useProgUi } from "../uiState.ts";
import { NumField, TextField } from "../widgets/NumField.tsx";
import { Fader } from "../widgets/Fader.tsx";
import { WavePreview, WaveThumb } from "../widgets/WavePreview.tsx";

const WAVES: Waveform[] = ["sine", "cosine", "triangle", "saw", "ramp", "square", "pulse", "random", "step", "smooth-random", "bounce"];
const SPREADS: SpreadMode[] = ["order", "x", "y", "z", "radial", "random"];
const FAM_ORDER: AttrFamily[] = ["intensity", "color", "position", "beam", "gobo", "fx", "control", "media"];

export function FxTab({ info }: { info: SelInfo }) {
  const t = useT();
  const effects = useProgrammer((s) => s.effects);
  const expanded = useProgUi((s) => s.expandedEffect);
  const [famFilter, setFamFilter] = useState<AttrFamily | "">("");
  const templates = useMemo(() => getTemplates(), []);
  const fams = FAM_ORDER.filter((f) => templates.some((tp) => tp.family === f));
  const prog = useProgrammer.getState();

  const apply = (tpId: string) => {
    const tp = templates.find((x) => x.id === tpId);
    if (!tp || !info.ids.length) return;
    const e = tp.make(info.ids);
    const inst: EffectInstance = { ...e, id: uid(), name: templateName(tp), templateId: tp.id };
    if (info.maxElements > 1 && inst.perElement === undefined) inst.perElement = info.fixtures.length === 1;
    prog.addEffect(inst);
    useProgUi.setState({ expandedEffect: inst.id });
  };

  return (
    <div className="nv-prog-fx">
      <div className="nv-prog-section-title">
        {t("prog.fx.active", { n: effects.length })}
        <span className="grow" />
        {effects.length > 0 && <button className="nv-prog-btn xs danger" onClick={() => prog.setEffects([])}>{t("prog.fx.stopAll")}</button>}
      </div>
      {!effects.length && <div className="nv-prog-hint">{t("prog.fx.none")}</div>}
      {effects.map((e) => (
        <EffectCard key={e.id} e={e} open={expanded === e.id} sel={info.ids} />
      ))}
      <div className="nv-prog-section-title">
        {t("prog.fx.templates")}
        <span className="grow" />
        <div className="nv-prog-chips inline">
          <button className={"nv-prog-chip" + (famFilter === "" ? " on" : "")} onClick={() => setFamFilter("")}>{t("prog.fx.allFam")}</button>
          {fams.map((f) => (
            <button key={f} className={"nv-prog-chip fam-" + f + (famFilter === f ? " on" : "")} onClick={() => setFamFilter(f)}>{t("prog.fam." + f)}</button>
          ))}
        </div>
      </div>
      {!info.ids.length && <div className="nv-prog-hint">{t("prog.fx.selectFirst")}</div>}
      <div className="nv-prog-tplgrid">
        {templates.filter((tp) => !famFilter || tp.family === famFilter).map((tp) => {
          let wave: Waveform = "sine";
          try { wave = tp.make([]).layers[0]?.wave ?? "sine"; } catch { /* ignore */ }
          return (
            <button key={tp.id} className={"nv-prog-tpl fam-" + tp.family} disabled={!info.ids.length} onClick={() => apply(tp.id)} title={t("prog.fx.applyHint")}
              draggable onDragStart={(e) => e.dataTransfer.setData("application/x-neveal", JSON.stringify({ kind: "template", id: tp.id }))}>
              <WaveThumb wave={wave} color={`var(--fam-${tp.family})`} />
              <span>{templateName(tp)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function EffectCard({ e, open, sel }: { e: EffectInstance; open: boolean; sel: string[] }) {
  const t = useT();
  const prog = useProgrammer.getState();
  const fixtures = useApp((s) => s.show.fixtures);
  const up = (fn: (x: EffectInstance) => EffectInstance) => prog.updateEffect(e.id, fn);
  const upLayer = (i: number, patch: Partial<EffectLayer>) => up((x) => ({ ...x, layers: x.layers.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const fam = META[e.layers[0]?.attr ?? 0]?.family ?? "fx";
  const nFix = e.fixtureIds.filter((id) => fixtures.some((f) => f.id === id)).length;

  return (
    <div className={"nv-prog-fxcard fam-" + fam + (open ? " open" : "")}>
      <div className="nv-prog-fxcard-head">
        <button className="nv-prog-caret" onClick={() => useProgUi.setState({ expandedEffect: open ? null : e.id })}>{open ? "▾" : "▸"}</button>
        <TextField value={t(e.name)} onChange={(v) => up((x) => ({ ...x, name: v }))} className="nv-prog-fxname" />
        <span className="nv-prog-muted">{t("prog.fx.targets", { n: nFix })}</span>
        <span className="grow" />
        <span className="nv-prog-mini-label">{e.rate.mode === "hz" ? "Hz" : t("prog.fx.beats")}</span>
        {e.rate.mode === "hz" ? (
          <NumField value={e.rate.hz} min={0.01} max={30} step={0.01} decimals={2} width={44} onChange={(v) => up((x) => ({ ...x, rate: { ...x.rate, hz: v } }))} />
        ) : (
          <NumField value={e.rate.beats} min={0.125} max={128} step={0.05} decimals={2} width={44} onChange={(v) => up((x) => ({ ...x, rate: { ...x.rate, beats: v } }))} />
        )}
        <button className="nv-prog-btn xs" disabled={!sel.length} title={t("prog.fx.retarget")} onClick={() => up((x) => ({ ...x, fixtureIds: sel.slice() }))}>⟲</button>
        <button className="nv-prog-btn xs" disabled={!sel.some((id) => e.fixtureIds.includes(id))} title={t("prog.rel.fxOne")} aria-label={t("prog.rel.fxOne")} onClick={() => prog.releaseEffects(e.id)}>−</button>
        <button className="nv-prog-btn xs" title={t("prog.common.duplicate")} onClick={() => prog.addEffect({ ...structuredClone(e), id: uid(), name: e.name + " 2" })}>⧉</button>
        <button className="nv-prog-btn xs danger" title={t("prog.common.delete")} onClick={() => prog.removeEffect(e.id)}>×</button>
      </div>
      <div className="nv-prog-fxcard-size">
        <span className="nv-prog-mini-label">{t("prog.fx.size")}</span>
        <Fader value={e.size} onChange={(v) => up((x) => ({ ...x, size: v }))} color={`var(--fam-${fam})`} />
        <span className="nv-prog-mono">{Math.round(e.size * 100)}%</span>
      </div>
      {open && (
        <div className="nv-prog-fxcard-body">
          <div className="nv-prog-form">
            <label>{t("prog.fx.rate")}</label>
            <div className="nv-prog-form-row">
              <div className="nv-prog-seg">
                <button className={e.rate.mode === "hz" ? "on" : ""} onClick={() => up((x) => ({ ...x, rate: { ...x.rate, mode: "hz" } }))}>Hz</button>
                <button className={e.rate.mode === "bpm" ? "on" : ""} onClick={() => up((x) => ({ ...x, rate: { ...x.rate, mode: "bpm" } }))}>BPM</button>
              </div>
              {e.rate.mode === "bpm" && [0.5, 1, 2, 4, 8, 16].map((b) => (
                <button key={b} className={"nv-prog-btn xs" + (e.rate.beats === b ? " on" : "")} onClick={() => up((x) => ({ ...x, rate: { ...x.rate, beats: b } }))}>{b}</button>
              ))}
            </div>
            <label>{t("prog.fx.fade")}</label>
            <NumField value={e.fade} min={0} max={60} step={0.02} suffix=" s" onChange={(v) => up((x) => ({ ...x, fade: v }))} />
            <label>{t("prog.fx.spread")}</label>
            <div className="nv-prog-form-row">
              <select className="nv-prog-select" value={e.spread.mode} onChange={(ev) => up((x) => ({ ...x, spread: { ...x.spread, mode: ev.target.value as SpreadMode } }))}>
                {SPREADS.map((m) => <option key={m} value={m}>{t("prog.fx.spread." + m)}</option>)}
              </select>
              <label className="nv-prog-check">
                <input type="checkbox" checked={!!e.perElement} onChange={(ev) => up((x) => ({ ...x, perElement: ev.target.checked }))} />
                {t("prog.fx.perElement")}
              </label>
            </div>
            <label>{t("prog.fx.phase")}</label>
            <div className="nv-prog-form-row">
              <NumField value={e.spread.phaseStart} step={1} decimals={0} suffix="°" width={52} onChange={(v) => up((x) => ({ ...x, spread: { ...x.spread, phaseStart: v } }))} />
              <span>→</span>
              <NumField value={e.spread.phaseEnd} step={1} decimals={0} suffix="°" width={52} onChange={(v) => up((x) => ({ ...x, spread: { ...x.spread, phaseEnd: v } }))} />
              <button className="nv-prog-btn xs" onClick={() => up((x) => ({ ...x, spread: { ...x.spread, phaseStart: 0, phaseEnd: 0 } }))}>{t("prog.fx.together")}</button>
              <button className="nv-prog-btn xs" onClick={() => up((x) => ({ ...x, spread: { ...x.spread, phaseStart: 0, phaseEnd: 180 } }))}>180°</button>
              <button className="nv-prog-btn xs" onClick={() => up((x) => ({ ...x, spread: { ...x.spread, phaseStart: 0, phaseEnd: 360 } }))}>360°</button>
            </div>
            <label>{t("prog.fx.blocks")}</label>
            <div className="nv-prog-form-row">
              <NumField value={e.spread.blocks} min={1} max={64} step={0.05} decimals={0} width={36} onChange={(v) => up((x) => ({ ...x, spread: { ...x.spread, blocks: Math.round(v) } }))} />
              <span className="nv-prog-mini-label">{t("prog.fx.groups")}</span>
              <NumField value={e.spread.groups} min={0} max={64} step={0.05} decimals={0} width={36} onChange={(v) => up((x) => ({ ...x, spread: { ...x.spread, groups: Math.round(v) } }))} />
              <span className="nv-prog-mini-label">{t("prog.fx.wings")}</span>
              <NumField value={e.spread.wings} min={0} max={16} step={0.05} decimals={0} width={36} onChange={(v) => up((x) => ({ ...x, spread: { ...x.spread, wings: Math.round(v) } }))} />
            </div>
          </div>
          {e.layers.map((l, i) => (
            <LayerEditor key={i} e={e} l={l} onChange={(p) => upLayer(i, p)} onRemove={() => up((x) => ({ ...x, layers: x.layers.filter((_, j) => j !== i) }))} />
          ))}
          <button className="nv-prog-btn sm" onClick={() => up((x) => ({ ...x, layers: x.layers.concat({ attr: A.Dimmer, wave: "sine", mode: "abs", low: 0, high: 1, size: 0, phase: 0, duty: 0.5 }) }))}>
            + {t("prog.fx.addLayer")}
          </button>
        </div>
      )}
    </div>
  );
}

function LayerEditor({ e, l, onChange, onRemove }: { e: EffectInstance; l: EffectLayer; onChange: (p: Partial<EffectLayer>) => void; onRemove: () => void }) {
  const t = useT();
  const m = META[l.attr];
  const isColor = l.attr === A.ColorR && !!l.colors;
  const unit = m?.unit === "#" ? "" : m?.unit ?? "";
  const dd = (v: number) => toDisplay(l.attr, v);
  const fd = (v: number) => fromDisplay(l.attr, v);
  const span = m ? dd(m.max) - dd(m.min) : 1;
  return (
    <div className="nv-prog-layer">
      <div className="nv-prog-form-row">
        <select
          className="nv-prog-select"
          value={isColor ? "color" : String(l.attr)}
          onChange={(ev) => {
            const v = ev.target.value;
            if (v === "color") onChange({ attr: A.ColorR, colors: l.colors ?? [[1, 0, 0], [0, 0, 1]], colorFade: true });
            else {
              const mm = META[Number(v)];
              onChange({ attr: Number(v), colors: undefined, low: mm.min < 0 ? 0 : mm.min, high: mm.max, mode: mm.min < 0 ? "rel" : l.mode, size: mm.min < 0 ? (mm.max - mm.min) / 6 : l.size });
            }
          }}
        >
          <option value="color">{t("prog.fx.colorLayer")}</option>
          {ATTRS.filter((a) => !a.discrete && a.id !== A.ColorR && a.id !== A.ColorG && a.id !== A.ColorB).map((a) => (
            <option key={a.id} value={a.id}>{t(a.label)}</option>
          ))}
        </select>
        <select className="nv-prog-select" value={l.wave} onChange={(ev) => onChange({ wave: ev.target.value as Waveform })}>
          {WAVES.map((w) => <option key={w} value={w}>{t("prog.wave." + w)}</option>)}
        </select>
        {!isColor && (
          <div className="nv-prog-seg">
            <button className={l.mode === "abs" ? "on" : ""} onClick={() => onChange({ mode: "abs" })} title={t("prog.fx.absHint")}>{t("prog.fx.abs")}</button>
            <button className={l.mode === "rel" ? "on" : ""} onClick={() => onChange({ mode: "rel" })} title={t("prog.fx.relHint")}>{t("prog.fx.rel")}</button>
          </div>
        )}
        <span className="grow" />
        <button className="nv-prog-btn xs danger" onClick={onRemove} title={t("prog.common.delete")}>×</button>
      </div>
      <WavePreview effect={e} layer={l} targets={e.fixtureIds.length} color={`var(--fam-${m?.family ?? "fx"})`} />
      <div className="nv-prog-form-row">
        {!isColor && l.mode === "abs" && (
          <>
            <span className="nv-prog-mini-label">{t("prog.fx.low")}</span>
            <NumField value={dd(l.low)} step={span / 300} decimals={1} suffix={unit} width={58} onChange={(v) => onChange({ low: fd(v) })} />
            <span className="nv-prog-mini-label">{t("prog.fx.high")}</span>
            <NumField value={dd(l.high)} step={span / 300} decimals={1} suffix={unit} width={58} onChange={(v) => onChange({ high: fd(v) })} />
          </>
        )}
        {!isColor && l.mode === "rel" && (
          <>
            <span className="nv-prog-mini-label">{t("prog.fx.amount")}</span>
            <NumField value={dd(l.size)} step={span / 300} decimals={1} suffix={unit} width={58} onChange={(v) => onChange({ size: fd(v) })} />
          </>
        )}
        <span className="nv-prog-mini-label">{t("prog.fx.layerPhase")}</span>
        <NumField value={l.phase} step={1} decimals={0} suffix="°" width={46} onChange={(v) => onChange({ phase: v })} />
        {(l.wave === "square" || l.wave === "pulse") && (
          <>
            <span className="nv-prog-mini-label">{t("prog.fx.duty")}</span>
            <NumField value={Math.round(l.duty * 100)} min={1} max={99} step={0.5} decimals={0} suffix="%" width={44} onChange={(v) => onChange({ duty: v / 100 })} />
          </>
        )}
      </div>
      {isColor && (
        <div className="nv-prog-form-row wrap">
          {(l.colors ?? []).map((c, i) => (
            <span key={i} className="nv-prog-fxcolor">
              <input type="color" value={rgbToHex(...linearToSrgbRgb(c))} style={{ background: linearToCss(c[0], c[1], c[2]) }}
                onChange={(ev) => {
                  const rgb = hexToRgb(ev.target.value);
                  if (!rgb) return;
                  const cols = (l.colors ?? []).slice();
                  cols[i] = srgbToLinearRgb(rgb);
                  onChange({ colors: cols });
                }} />
              {(l.colors?.length ?? 0) > 1 && <button className="nv-prog-fxcolor-x" onClick={() => onChange({ colors: (l.colors ?? []).filter((_, j) => j !== i) })}>×</button>}
            </span>
          ))}
          <button className="nv-prog-btn xs" onClick={() => onChange({ colors: (l.colors ?? []).concat([[1, 1, 1]]) })}>+</button>
          <label className="nv-prog-check">
            <input type="checkbox" checked={!!l.colorFade} onChange={(ev) => onChange({ colorFade: ev.target.checked })} />
            {t("prog.fx.colorFade")}
          </label>
        </div>
      )}
    </div>
  );
}
