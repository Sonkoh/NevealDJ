import { useEffect, useState } from "react";
import { A } from "../../../core/attributes.ts";
import { currentValue, getTargets, useProgrammer } from "../../../app/programmer.ts";
import { calibratable, startCalibration, useCalib } from "../../../app/calibration.ts";
import { onVizReady } from "../../../app/vizBridge.ts";
import { useT } from "../../../i18n/index.ts";
import { useProgTick } from "../hooks.ts";
import type { SelInfo } from "../hooks.ts";
import { useProgUi } from "../uiState.ts";
import { XYPad } from "../widgets/XYPad.tsx";
import { AttrRow } from "../widgets/AttrRow.tsx";
import { ReleaseX } from "../widgets/Release.tsx";
import { PresetPool } from "../PresetPools.tsx";
import { CalibPanel } from "./CalibPanel.tsx";

export function useVizAvailable(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => onVizReady((v) => setOk(!!v)), []);
  return ok;
}

export function PositionTab({ info }: { info: SelInfo }) {
  return useCalib((s) => s.heads.length > 0) ? <CalibPanel /> : <PositionControls info={info} />;
}

function PositionControls({ info }: { info: SelInfo }) {
  const t = useT();
  const values = useProgTick();
  const aim = useProgrammer((s) => s.aim);
  const fan = useProgrammer((s) => s.fan);
  const xyMode = useProgUi((s) => s.xyMode);
  const xyFine = useProgUi((s) => s.xyFine);
  const vizOk = useVizAvailable();
  const prog = useProgrammer.getState();

  let panMax = 0, tiltMax = 0;
  for (const lf of info.fixtures) {
    if (!lf.profile.movable) continue;
    panMax = Math.max(panMax, (lf.profile.physical.panRange || 540) / 2);
    tiltMax = Math.max(tiltMax, (lf.profile.physical.tiltRange || 270) / 2);
  }
  if (!panMax) panMax = 270;
  if (!tiltMax) tiltMax = 135;

  const tg = getTargets(A.Pan);
  const seen = new Set<string>();
  const points: [number, number][] = [];
  for (const x of tg) {
    if (seen.has(x.fixtureId) || points.length > 96) continue;
    seen.add(x.fixtureId);
    points.push([currentValue(x.fixtureId, x.element, A.Pan, values), currentValue(x.fixtureId, x.element, A.Tilt, values)]);
  }
  const rel = xyMode === "rel" || fan;
  const fanStep = (attr: number, step: number) => prog.setAttr(attr, (c) => c.current + step * (2 * c.t - 1) * (c.count > 1 ? 1 : 0));

  return (
    <div className="nv-prog-pos">
      <div className="nv-prog-pos-tools">
        <button
          className={"nv-prog-btn aim" + (aim ? " on" : "")}
          disabled={!vizOk}
          onClick={() => prog.setAim(!aim)}
          title={vizOk ? t("prog.pos.aimHint") : t("prog.pos.noViz")}
        >
          ◎ {t("prog.pos.aim")}
        </button>
        <div className="nv-prog-seg">
          <button className={xyMode === "abs" && !fan ? "on" : ""} onClick={() => useProgUi.setState({ xyMode: "abs" })} title={t("prog.pos.absHint")}>{t("prog.pos.abs")}</button>
          <button className={rel ? "on" : ""} onClick={() => useProgUi.setState({ xyMode: "rel" })} title={t("prog.pos.relHint")}>{t("prog.pos.rel")}</button>
        </div>
        <button className={"nv-prog-btn sm" + (xyFine ? " on" : "")} onClick={() => useProgUi.setState({ xyFine: !xyFine })} title={t("prog.pos.fineHint")}>{t("prog.pos.fine")}</button>
        <button className="nv-prog-btn sm" onClick={() => prog.home(["position"])} title={t("prog.pos.homeHint")}>{t("prog.pos.home")}</button>
      </div>
      <button className="nv-prog-btn" disabled={!calibratable(info.fixtures.map((l) => l.id)).length} onClick={() => startCalibration(info.fixtures.map((l) => l.id))} title={t("calib.tip")}>{t("calib.title")}</button>
      {aim && <div className="nv-prog-aimhint">{t("prog.pos.aimActive")}</div>}
      <XYPad
        panMax={panMax}
        tiltMax={tiltMax}
        points={points}
        fine={xyFine}
        color="var(--fam-position)"
        onDrag={(pan, tilt, dPan, dTilt, phase, shift) => {
          if (rel || shift || xyFine) {
            if (phase !== "move") return;
            prog.setAttrs([
              [A.Pan, (c) => c.current + dPan * c.fan],
              [A.Tilt, (c) => c.current + dTilt * c.fan],
            ]);
          } else if (phase !== "end") {
            prog.setAttrs([[A.Pan, pan], [A.Tilt, tilt]]);
          }
        }}
      />
      <div className="nv-prog-xy-legend">
        <span>{t("prog.pos.panAxis")}</span>
        <span>{t("prog.pos.tiltAxis")} <ReleaseX attrs={[A.Pan, A.Tilt]} /></span>
      </div>
      <AttrRow attr={A.Pan} min={-panMax} max={panMax} />
      <AttrRow attr={A.Tilt} min={-tiltMax} max={tiltMax} />
      <AttrRow attr={A.PTSpeed} />
      <div className="nv-prog-section-title">{t("prog.pos.fan")}</div>
      <div className="nv-prog-btngrid c4">
        <button className="nv-prog-btn" onClick={() => fanStep(A.Pan, -5)}>{t("prog.pos.fanPan")} −</button>
        <button className="nv-prog-btn" onClick={() => fanStep(A.Pan, 5)}>{t("prog.pos.fanPan")} +</button>
        <button className="nv-prog-btn" onClick={() => fanStep(A.Tilt, -5)}>{t("prog.pos.fanTilt")} −</button>
        <button className="nv-prog-btn" onClick={() => fanStep(A.Tilt, 5)}>{t("prog.pos.fanTilt")} +</button>
      </div>
      <div className="nv-prog-section-title">{t("prog.pool.position")}</div>
      <PresetPool family="position" compact />
    </div>
  );
}
