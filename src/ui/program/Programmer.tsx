import { useEffect, useMemo } from "react";
import { A, FAMILY_ATTRS } from "../../core/attributes.ts";
import { useProgrammer, countValues } from "../../app/programmer.ts";
import { stepSubElement, toggleSubElement, setSubElements, useSubSel } from "../../app/selection.ts";
import { useT } from "../../i18n/index.ts";
import { useSelInfo } from "./hooks.ts";
import type { SelInfo } from "./hooks.ts";
import { maskOf } from "./model/caps.ts";
import { useCalib } from "../../app/calibration.ts";
import { ReleaseBar } from "./widgets/Release.tsx";
import { useProgUi } from "./uiState.ts";
import type { ProgTab } from "./uiState.ts";
import { IntensityTab } from "./tabs/IntensityTab.tsx";
import { ColorTab } from "./tabs/ColorTab.tsx";
import { PositionTab } from "./tabs/PositionTab.tsx";
import { BeamTab } from "./tabs/BeamTab.tsx";
import { GoboTab } from "./tabs/GoboTab.tsx";
import { FxTab } from "./tabs/FxTab.tsx";
import { ControlTab } from "./tabs/ControlTab.tsx";
import { MediaTab } from "./tabs/MediaTab.tsx";

const TAB_ATTRS: Record<ProgTab, number> = {
  intensity: maskOf([A.Dimmer]),
  color: maskOf([A.ColorR, A.ColorWheel, A.CTC, A.UV, A.ColorSpin]),
  position: maskOf([A.Pan, A.Tilt]),
  beam: maskOf([A.Strobe, A.Shutter, A.Zoom, A.Focus, A.Iris, A.Frost, A.Prism, A.PrismRot]),
  gobo: maskOf([A.Gobo, A.Gobo2, A.GoboRot, A.GoboShake]),
  fx: 0,
  control: maskOf([A.Macro, A.MacroSpeed, A.Fog, A.Fan, A.FxSize, A.FxRot]),
  media: maskOf([A.MediaClip, A.MediaSpeed, A.MediaFx]),
};
/** what "release" lets go in each tab: everything it shows (smoke and fans live in Control) */
const TAB_RELEASE: Record<ProgTab, number[]> = {
  intensity: FAMILY_ATTRS.intensity, color: FAMILY_ATTRS.color, position: FAMILY_ATTRS.position, beam: FAMILY_ATTRS.beam, gobo: FAMILY_ATTRS.gobo,
  fx: [], control: [...FAMILY_ATTRS.control, ...FAMILY_ATTRS.fx], media: FAMILY_ATTRS.media,
};
const TAB_ORDER: ProgTab[] = ["intensity", "color", "position", "beam", "gobo", "fx", "control", "media"];
const TAB_FAM: Record<ProgTab, string> = { intensity: "intensity", color: "color", position: "position", beam: "beam", gobo: "gobo", fx: "fx", control: "control", media: "media" };

export function availableTabs(info: SelInfo): ProgTab[] {
  return TAB_ORDER.filter((tab) => {
    if (tab === "fx") return true;
    if (tab === "control" && info.models.some((m) => m.caps.maintenance.length)) return true;
    return (info.mask & TAB_ATTRS[tab]) !== 0;
  });
}

/** families with programmer values among the selection */
function activeMask(values: Record<string, Record<number, Record<number, number>>>, ids: string[]): number {
  let m = 0;
  for (const id of ids) {
    const fx = values[id];
    if (!fx) continue;
    for (const e in fx) for (const a in fx[Number(e)]) m = (m | (1 << Number(a))) >>> 0;
  }
  return m;
}

export function Programmer() {
  const t = useT();
  const info = useSelInfo();
  const tab = useProgUi((s) => s.tab);
  const values = useProgrammer((s) => s.values);
  const calibrating = useCalib((s) => s.heads.length > 0);
  const effects = useProgrammer((s) => s.effects);
  const tabs = useMemo(() => availableTabs(info), [info]);
  const act = useMemo(() => activeMask(values, info.ids), [values, info.ids]);
  const current: ProgTab = tabs.includes(tab) ? tab : tabs[0] ?? "fx";

  useEffect(() => {
    if (current !== tab && info.ids.length) useProgUi.setState({ tab: current });
  }, [current, tab, info.ids.length]);

  const nTypes = info.models.length;
  const total = countValues(values);

  return (
    <div className="nv-prog-programmer">
      <div className="nv-prog-panel-head">
        <span className="nv-prog-panel-title">{t("prog.programmer.title")}</span>
        <span className="nv-prog-muted">
          {info.ids.length ? t("prog.programmer.selSummary", { n: info.ids.length, types: nTypes }) : t("prog.programmer.noSel")}
        </span>
        <span className="grow" />
        {total > 0 && <span className="nv-prog-badge" title={t("prog.programmer.valuesHint")}>{t("prog.programmer.values", { n: total })}</span>}
        {effects.length > 0 && <span className="nv-prog-badge fx">{t("prog.programmer.effects", { n: effects.length })}</span>}
      </div>
      {info.maxElements > 1 && <ElementStrip count={info.maxElements} />}
      <div className="nv-prog-tabs">
        {tabs.map((tb) => (
          <button
            key={tb}
            className={"nv-prog-tab fam-" + TAB_FAM[tb] + (tb === current ? " on" : "")}
            onClick={() => useProgUi.setState({ tab: tb })}
          >
            {t("prog.tab." + tb)}
            {((act & TAB_ATTRS[tb]) !== 0 || (tb === "fx" && effects.length > 0)) && <span className="nv-prog-tab-dot" />}
          </button>
        ))}
      </div>
      <div className="nv-prog-tabbody">
        {!info.ids.length && current !== "fx" ? (
          <div className="nv-prog-empty big">
            <div>{t("prog.programmer.emptyTitle")}</div>
            <div className="nv-prog-muted">{t("prog.programmer.emptyHint")}</div>
          </div>
        ) : (
          <>
            {info.ids.length > 0 && !(calibrating && current === "position") && <ReleaseBar attrs={TAB_RELEASE[current]} name={t("prog.tab." + current)} fx={current === "fx"} />}
            {current === "intensity" && <IntensityTab />}
            {current === "color" && <ColorTab info={info} />}
            {current === "position" && <PositionTab info={info} />}
            {current === "beam" && <BeamTab info={info} />}
            {current === "gobo" && <GoboTab info={info} />}
            {current === "fx" && <FxTab info={info} />}
            {current === "control" && <ControlTab info={info} />}
            {current === "media" && <MediaTab />}
          </>
        )}
      </div>
    </div>
  );
}

function ElementStrip({ count }: { count: number }) {
  const t = useT();
  const sub = useSubSel((s) => s.elements);
  const subSet = new Set(sub ?? []);
  const n = Math.min(count, 257);
  return (
    <div className="nv-prog-elstrip">
      <span className="nv-prog-muted">{t("prog.elements.title")}</span>
      <button className={"nv-prog-chip" + (!sub ? " on" : "")} onClick={() => setSubElements(null)}>{t("prog.elements.all")}</button>
      <button className={"nv-prog-chip" + (sub && sub.length === count - 1 && !subSet.has(0) ? " on" : "")} onClick={() => setSubElements(Array.from({ length: count - 1 }, (_, i) => i + 1))} title={t("prog.elements.pixelsHint")}>{t("prog.elements.pixels")}</button>
      <button className="nv-prog-chip" onClick={() => stepSubElement(-1, count)} title={t("prog.elements.prev")}>◀</button>
      <button className="nv-prog-chip" onClick={() => stepSubElement(1, count)} title={t("prog.elements.next")}>▶</button>
      <div className="nv-prog-elstrip-list">
        <button className={"nv-prog-chip" + (subSet.has(0) ? " on" : "")} onClick={(e) => toggleSubElement(0, e.shiftKey || e.ctrlKey)} title={t("prog.elements.master")}>M</button>
        {Array.from({ length: n - 1 }, (_, i) => i + 1).map((el) => (
          <button key={el} className={"nv-prog-chip" + (subSet.has(el) ? " on" : "")} onClick={(e) => toggleSubElement(el, e.shiftKey || e.ctrlKey)}>
            {el}
          </button>
        ))}
      </div>
    </div>
  );
}

