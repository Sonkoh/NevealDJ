import { A } from "../../../core/attributes.ts";
import { useProgrammer } from "../../../app/programmer.ts";
import { useT } from "../../../i18n/index.ts";
import { useAttrDisplay } from "../hooks.ts";
import { Fader } from "../widgets/Fader.tsx";
import { AttrRow } from "../widgets/AttrRow.tsx";

export function IntensityTab() {
  const t = useT();
  const d = useAttrDisplay(A.Dimmer);
  const fan = useProgrammer((s) => s.fan);
  const prog = useProgrammer.getState();
  const v = d.value ?? 0;
  const set = (x: number) => prog.setAttr(A.Dimmer, x);
  const full = () => prog.setAttrs([[A.Dimmer, 1], [A.Shutter, 1], [A.Strobe, 0]]);
  const ramp = (fn: (t: number) => number) => prog.setAttr(A.Dimmer, (c) => fn(c.count > 1 ? c.t : 1));

  return (
    <div className="nv-prog-int">
      <div className="nv-prog-int-fader">
        <div className={"nv-prog-int-value" + (d.active ? " active" : "") + (d.mixed ? " mixed" : "")}>{Math.round(v * 100)}<small>%</small></div>
        <Fader
          vertical
          value={v}
          color="var(--fam-intensity)"
          onChange={(nv, delta) => (fan ? prog.nudge(A.Dimmer, delta) : set(nv))}
          className="big"
          title={t("prog.int.faderHint")}
        />
        <button className="nv-prog-btn sm" disabled={!d.active} onClick={() => prog.releaseAttrs([A.Dimmer])}>{t("prog.attr.release")}</button>
      </div>
      <div className="nv-prog-int-side">
        <div className="nv-prog-section-title">{t("prog.int.quick")}</div>
        <div className="nv-prog-btngrid c3">
          {[0, 0.25, 0.5, 0.75, 1].map((x) => (
            <button key={x} className={"nv-prog-btn" + (Math.abs(v - x) < 0.005 && d.active ? " on" : "")} onClick={() => set(x)}>
              {Math.round(x * 100)}%
            </button>
          ))}
          <button className="nv-prog-btn accent" onClick={full} title={t("prog.int.fullHint")}>{t("prog.int.full")}</button>
        </div>
        <div className="nv-prog-btngrid c2">
          <button className="nv-prog-btn" onClick={() => prog.nudge(A.Dimmer, -0.1)}>−10%</button>
          <button className="nv-prog-btn" onClick={() => prog.nudge(A.Dimmer, 0.1)}>+10%</button>
        </div>
        <div className="nv-prog-section-title">{t("prog.int.fan")}</div>
        <div className="nv-prog-btngrid c2">
          <button className="nv-prog-btn" onClick={() => ramp((x) => x)} title={t("prog.int.fanUpHint")}>0 → 100</button>
          <button className="nv-prog-btn" onClick={() => ramp((x) => 1 - x)}>100 → 0</button>
          <button className="nv-prog-btn" onClick={() => ramp((x) => Math.abs(2 * x - 1))}>V</button>
          <button className="nv-prog-btn" onClick={() => ramp((x) => 1 - Math.abs(2 * x - 1))}>Λ</button>
          <button className="nv-prog-btn" onClick={() => prog.setAttr(A.Dimmer, (c) => (c.index % 2 === 0 ? 1 : 0))}>{t("prog.int.alternate")}</button>
          <button className="nv-prog-btn" onClick={() => prog.setAttr(A.Dimmer, () => Math.round(Math.random() * 100) / 100)}>{t("prog.int.random")}</button>
        </div>
        <div className="nv-prog-hint">{fan ? t("prog.int.fanOnHint") : t("prog.int.fanOffHint")}</div>
        <AttrRow attr={A.Dimmer} />
      </div>
    </div>
  );
}
