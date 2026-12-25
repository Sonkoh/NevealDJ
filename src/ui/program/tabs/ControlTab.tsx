import { A } from "../../../core/attributes.ts";
import { currentValue, useProgrammer } from "../../../app/programmer.ts";
import { useT } from "../../../i18n/index.ts";
import { useAttrDisplay, useProgTick } from "../hooks.ts";
import type { SelInfo } from "../hooks.ts";
import { AttrRow } from "../widgets/AttrRow.tsx";
import { ReleaseX } from "../widgets/Release.tsx";

export function ControlTab({ info }: { info: SelInfo }) {
  const t = useT();
  const values = useProgTick();
  const prog = useProgrammer.getState();
  const fog = useAttrDisplay(A.Fog);
  const maint = info.models.filter((m) => m.caps.maintenance.length);

  return (
    <div className="nv-prog-control">
      {info.models.filter((m) => m.caps.macros.length).map((m) => {
        const cur = Math.round(currentValue(m.ids[0], 0, A.Macro, values));
        return (
          <div key={m.name + m.ids[0]}>
            <div className="nv-prog-section-title">{t("prog.ctl.macros", { model: m.name })}<ReleaseX attrs={[A.Macro]} ids={m.ids} /></div>
            <div className="nv-prog-chips">
              <button className={"nv-prog-chip" + (cur === 0 ? " on" : "")} onClick={() => prog.setAttr(A.Macro, 0, { fixtureIds: m.ids })}>{t("prog.ctl.macroOff")}</button>
              {m.caps.macros.map((mc) => (
                <button key={mc.k} className={"nv-prog-chip" + (cur === mc.k ? " on" : "")} onClick={() => prog.setAttr(A.Macro, mc.k, { fixtureIds: m.ids })} title={mc.name}>
                  {mc.name}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <AttrRow attr={A.MacroSpeed} />
      {fog.supported && (
        <>
          <div className="nv-prog-section-title">{t("prog.ctl.smoke")}</div>
          <div className="nv-prog-row">
            <button
              className="nv-prog-btn burst"
              onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); prog.setAttr(A.Fog, 1); }}
              onPointerUp={() => prog.setAttr(A.Fog, 0)}
              onPointerCancel={() => prog.setAttr(A.Fog, 0)}
              title={t("prog.ctl.burstHint")}
            >
              {t("prog.ctl.burst")}
            </button>
            {[0.25, 0.5, 1].map((x) => (
              <button key={x} className="nv-prog-btn sm" onClick={() => prog.setAttr(A.Fog, x)}>{Math.round(x * 100)}%</button>
            ))}
            <button className="nv-prog-btn sm" onClick={() => prog.setAttr(A.Fog, 0)}>{t("prog.beam.off")}</button>
          </div>
        </>
      )}
      <AttrRow attr={A.Fog} />
      <AttrRow attr={A.Fan} />
      <AttrRow attr={A.FxSize} />
      <AttrRow attr={A.FxRot}>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.FxRot, 0)}>{t("prog.common.stop")}</button>
      </AttrRow>
      {maint.length > 0 && (
        <>
          <div className="nv-prog-section-title">{t("prog.ctl.maintenance")}</div>
          {maint.map((m) => (
            <div key={m.name} className="nv-prog-maint">
              <span className="nv-prog-muted">{m.name}:</span> {m.caps.maintenance.join(" · ")}
            </div>
          ))}
          <div className="nv-prog-hint">{t("prog.ctl.maintenanceHint")}</div>
        </>
      )}
    </div>
  );
}
