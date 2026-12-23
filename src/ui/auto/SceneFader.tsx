import "../../i18n/autoshow.ts";
import "./auto.css";
import { setParams, useAuto, useAutoDoc } from "../../app/autoshow.ts";
import { useT } from "../../i18n/index.ts";
import { Fader } from "../common/index.ts";

/** how lively the scenes are: it moves with the music, and stays where the user puts it until A gives it back */
export function SceneFader() {
  const t = useT();
  const mine = useAutoDoc().params.heat;
  const live = useAuto((s) => (s.running && s.report?.running ? Math.round(s.report.heat * 100) / 100 : 0.4));
  const value = mine ?? live, auto = mine === null;
  return (
    <div className="nv-auto-heat">
      <span>{t("auto.heat")}</span>
      <div data-tip={t("auto.heatTip")}><Fader orientation="vertical" thickness={30} value={value} color="var(--fam-gobo)" onChange={(v) => setParams({ heat: Math.round(v * 100) / 100 })} /></div>
      <b>{Math.round(value * 100)}%</b>
      <button type="button" className={"nv-auto-a" + (auto ? " is-on" : "")} aria-pressed={auto} aria-label={`AUTO: ${t("auto.heat")}`} data-tip={t(auto ? "auto.pilotOne" : "auto.heatBack")} onClick={() => setParams({ heat: auto ? value : null })}>A</button>
    </div>
  );
}
