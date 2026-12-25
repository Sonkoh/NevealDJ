import { A } from "../../../core/attributes.ts";
import { currentValue, useProgrammer } from "../../../app/programmer.ts";
import { useT } from "../../../i18n/index.ts";
import { useProgTick } from "../hooks.ts";
import type { ModelInfo, SelInfo } from "../hooks.ts";
import type { SlotInfo } from "../model/caps.ts";
import { GoboIcon } from "../widgets/GoboIcon.tsx";
import { AttrRow } from "../widgets/AttrRow.tsx";
import { ReleaseX } from "../widgets/Release.tsx";

export function GoboTab({ info }: { info: SelInfo }) {
  const t = useT();
  const values = useProgTick();
  const prog = useProgrammer.getState();

  const wheel = (m: ModelInfo, attr: number, slots: SlotInfo[], title: string) => {
    if (!slots.length) return null;
    const cur = Math.round(currentValue(m.ids[0], 0, attr, values));
    return (
      <div key={m.name + attr + m.ids[0]}>
        <div className="nv-prog-section-title">{title}<ReleaseX attrs={[attr]} ids={m.ids} /></div>
        <div className="nv-prog-gobos">
          <button className={"nv-prog-gobo-btn" + (cur === 0 ? " on" : "")} onClick={() => prog.setAttr(attr, 0, { fixtureIds: m.ids })} title={t("prog.gobo.open")}>
            <GoboIcon hash={0} />
            <span>{t("prog.gobo.open")}</span>
          </button>
          {slots.map((s) => (
            <button key={s.k} className={"nv-prog-gobo-btn" + (cur === s.k ? " on" : "")} onClick={() => prog.setAttr(attr, s.k, { fixtureIds: m.ids })} title={s.name}>
              <GoboIcon hash={s.hash} name={s.name} />
              <span>{s.k}</span>
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="nv-prog-gobo">
      {info.models.map((m) => wheel(m, A.Gobo, m.caps.gobos, t("prog.gobo.wheel", { model: m.name, n: 1 })))}
      {info.models.map((m) => wheel(m, A.Gobo2, m.caps.gobos2, t("prog.gobo.wheel", { model: m.name, n: 2 })))}
      <AttrRow attr={A.GoboRot}>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.GoboRot, -0.5)}>⟲</button>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.GoboRot, 0)}>{t("prog.common.stop")}</button>
        <button className="nv-prog-btn xs" onClick={() => prog.setAttr(A.GoboRot, 0.5)}>⟳</button>
      </AttrRow>
      <AttrRow attr={A.GoboShake} />
    </div>
  );
}
