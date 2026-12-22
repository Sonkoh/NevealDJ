import { useEffect, useState } from "react";
import { calibOf, endCalibration, goHead, goTo, pickPoint, removePoint, resetHead, roomPoints, savePoint, useCalib, walk } from "../../../app/calibration.ts";
import { useApp } from "../../../app/store.ts";
import { useT } from "../../../i18n/index.ts";
import "../../../i18n/calibration.ts";
import { Button, IconButton } from "../../common/Button.tsx";

const length = (m: number): string => (m < 1 ? Math.round(m * 100) + " cm" : m.toFixed(1) + " m");

/** guided calibration, shown in place of the position controls while a session is open */
export function CalibPanel() {
  const t = useT();
  const { heads, head, point, picking } = useCalib();
  const show = useApp((s) => s.show);
  const [fine, setFine] = useState(false);
  const f = show.fixtures.find((x) => x.id === heads[head]);
  const points = roomPoints(show);
  const calib = calibOf(f);
  const step = fine ? 0.03 : 0.25;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d || (e.target as HTMLElement).closest?.("input, textarea, select")) return;
      e.preventDefault();
      e.stopPropagation();
      const k = e.shiftKey ? 0.03 : step;
      walk(d[0] * k, d[1] * k);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [step]);
  // leaving the tab or the workspace gives the lights back
  useEffect(() => () => endCalibration(), []);

  if (!f) return null;
  const done = (at: number[]) => !!calib?.points.some((p) => Math.hypot(p.at[0] - at[0], p.at[1] - at[1], p.at[2] - at[2]) < 0.05);
  return (
    <div className="nv-calib">
      <div className="nv-calib-head">
        <div>
          <strong>{f.fid} · {f.name}</strong>
          <span>{t("calib.head", { i: head + 1, n: heads.length })}</span>
        </div>
        <Button size="sm" disabled={head === 0} onClick={() => goHead(head - 1)} tip={t("calib.prev")}>‹</Button>
        <Button size="sm" disabled={head === heads.length - 1} onClick={() => goHead(head + 1)}>{t("calib.next")}</Button>
      </div>
      <p>{t("calib.how")}</p>
      {!points.some((p) => !p.custom) && <p>{t("calib.none")}</p>}
      <div className="nv-calib-points">
        {points.map((p) => (
          <div key={p.id} className={"nv-calib-point" + (p.id === point ? " on" : "")}>
            <button onClick={() => goTo(p.id)}><i>{done(p.at) ? "✓" : ""}</i>{p.name}</button>
            {p.custom && <IconButton icon="x" size={12} tip={t("calib.remove")} onClick={() => removePoint(p.id)} />}
          </div>
        ))}
        <Button size="sm" icon="plus" active={picking} onClick={() => pickPoint(!picking)}>{t(picking ? "calib.adding" : "calib.add")}</Button>
      </div>
      <div className="nv-calib-pad">
        <Button aria-label={t("calib.back")} tip={t("calib.back")} onClick={() => walk(0, -step)}>↑</Button>
        <Button aria-label={t("calib.left")} tip={t("calib.left")} onClick={() => walk(-step, 0)}>←</Button>
        <Button size="sm" active={fine} onClick={() => setFine(!fine)}>{t("calib.fine")}</Button>
        <Button aria-label={t("calib.right")} tip={t("calib.right")} onClick={() => walk(step, 0)}>→</Button>
        <Button aria-label={t("calib.front")} tip={t("calib.front")} onClick={() => walk(0, step)}>↓</Button>
      </div>
      <p>{t("calib.sides")}</p>
      {calib && <p className="nv-calib-result">{t("calib.result", { a: length(calib.before), b: length(calib.after) })}</p>}
      {calib && calib.after > 0.25 && <p className="nv-calib-bad">{t("calib.bad")}</p>}
      <div className="nv-calib-actions">
        <Button variant="primary" disabled={!point} onClick={savePoint}>{t("calib.save")}</Button>
        <Button disabled={!calib} onClick={resetHead}>{t("calib.reset")}</Button>
        <Button onClick={endCalibration}>{t("calib.done")}</Button>
      </div>
    </div>
  );
}
