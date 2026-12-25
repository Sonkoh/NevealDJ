import { A } from "../../../core/attributes.ts";
import { currentValue, useProgrammer } from "../../../app/programmer.ts";
import { useT } from "../../../i18n/index.ts";
import { useAttrDisplay, useProgTick } from "../hooks.ts";
import type { SelInfo } from "../hooks.ts";
import { hasBit } from "../model/caps.ts";
import { AttrRow } from "../widgets/AttrRow.tsx";
import { ReleaseX } from "../widgets/Release.tsx";

export function BeamTab({ info }: { info: SelInfo }) {
  const t = useT();
  const values = useProgTick();
  const prog = useProgrammer.getState();
  const shutter = useAttrDisplay(A.Shutter);
  const strobe = useAttrDisplay(A.Strobe);
  const strobeMax = Math.max(0, ...info.models.map((m) => m.caps.strobeMax)) || 25;
  let zMin = Infinity, zMax = -Infinity;
  for (const m of info.models) if (m.caps.zoom) { zMin = Math.min(zMin, m.caps.zoom[0]); zMax = Math.max(zMax, m.caps.zoom[1]); }
  const zoomRange = zMin < zMax ? [zMin, zMax] : [2, 60];
  const prismModels = info.models.filter((m) => m.caps.prisms.length > 0 || hasBit(m.caps.mask, A.Prism));

  return (
    <div className="nv-prog-beam">
      {shutter.supported && (
        <div className="nv-prog-row">
          <span className="nv-prog-row-label">{t("attr.shutter")}</span>
          <div className="nv-prog-seg">
            <button className={(shutter.value ?? 1) >= 0.5 && !(strobe.value && strobe.value > 0) ? "on" : ""} onClick={() => prog.setAttrs([[A.Shutter, 1], [A.Strobe, 0]])}>{t("prog.beam.open")}</button>
            <button className={(shutter.value ?? 1) < 0.5 ? "on" : ""} onClick={() => prog.setAttr(A.Shutter, 0)}>{t("prog.beam.closed")}</button>
          </div>
          <ReleaseX attrs={[A.Shutter]} />
        </div>
      )}
      <AttrRow attr={A.Strobe} min={0} max={strobeMax}>
        {[0, 2, 5, 10, 20].filter((x) => x <= strobeMax + 0.01).map((x) => (
          <button key={x} className={"nv-prog-btn xs" + (strobe.value !== null && Math.abs(strobe.value - x) < 0.05 && strobe.active ? " on" : "")}
            onClick={() => prog.setAttrs(x > 0 ? [[A.Strobe, x], [A.Shutter, 1]] : [[A.Strobe, 0]])}>
            {x === 0 ? t("prog.beam.off") : x}
          </button>
        ))}
      </AttrRow>
      <AttrRow attr={A.Zoom} min={zoomRange[0]} max={zoomRange[1]}>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.Zoom, zoomRange[0])} title={t("prog.beam.narrow")}>◂▸</button>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.Zoom, zoomRange[1])} title={t("prog.beam.wide")}>◀▶</button>
      </AttrRow>
      <AttrRow attr={A.Focus} />
      <AttrRow attr={A.Iris} />
      <AttrRow attr={A.Frost} />
      {prismModels.map((m) => {
        const cur = Math.round(currentValue(m.ids[0], 0, A.Prism, values));
        const list = m.caps.prisms.length ? m.caps.prisms : [{ k: 1, name: t("prog.beam.prism"), colors: [], hash: 0 }];
        return (
          <div key={m.name + m.ids[0]}>
            <div className="nv-prog-section-title">{t("prog.beam.prismOf", { model: m.name })}<ReleaseX attrs={[A.Prism]} ids={m.ids} /></div>
            <div className="nv-prog-chips">
              <button className={"nv-prog-chip" + (cur === 0 ? " on" : "")} onClick={() => prog.setAttr(A.Prism, 0, { fixtureIds: m.ids })}>{t("prog.beam.prismOut")}</button>
              {list.map((p) => (
                <button key={p.k} className={"nv-prog-chip" + (cur === p.k ? " on" : "")} title={p.name} onClick={() => prog.setAttr(A.Prism, p.k, { fixtureIds: m.ids })}>
                  {p.facets ? p.facets + "× " : ""}{p.name}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <AttrRow attr={A.PrismRot}>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.PrismRot, 0)}>{t("prog.common.stop")}</button>
      </AttrRow>
    </div>
  );
}
