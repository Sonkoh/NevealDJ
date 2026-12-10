import { useEffect } from "react";
import type { WorkspaceDef } from "../workspace.ts";
import { useProgrammer } from "../../app/programmer.ts";
import { useApp } from "../../app/store.ts";
import { useT } from "../../i18n/index.ts";
import { FixtureSheet } from "./FixtureSheet.tsx";
import { GroupsPool } from "./GroupsPool.tsx";
import { Programmer } from "./Programmer.tsx";
import { PresetPools } from "./PresetPools.tsx";
import { ActionBar } from "./ActionBar.tsx";
import { acquireProgramKeys } from "./commands.ts";
import { useProgUi } from "./uiState.ts";
import "./program.css";

function useKeys() {
  useEffect(() => acquireProgramKeys(), []);
}

function ProgramLeft() {
  useKeys();
  return (
    <div className="nv-prog-left">
      <FixtureSheet />
      <GroupsPool />
    </div>
  );
}

function ProgramRight() {
  useKeys();
  return <Programmer />;
}

function ProgramBottom() {
  useKeys();
  return (
    <div className="nv-prog-bottom">
      <ActionBar />
      <PresetPools />
    </div>
  );
}

/** status chips over the viewport: aim mode, highlight, typed command */
function ProgramOverlay() {
  const t = useT();
  const aim = useProgrammer((s) => s.aim);
  const highlight = useProgrammer((s) => s.highlight);
  const fan = useProgrammer((s) => s.fan);
  const cmd = useProgUi((s) => s.cmd);
  const nsel = useApp((s) => s.selection.fixtures.length);
  return (
    <div className="nv-prog-overlay">
      {aim && (
        <div className="nv-prog-ov-chip aim">
          ◎ {t("prog.ov.aim", { n: nsel })}
          <button onClick={() => useProgrammer.getState().setAim(false)}>{t("prog.ov.done")}</button>
        </div>
      )}
      {highlight && <div className="nv-prog-ov-chip hl">{t("prog.act.highlight")}</div>}
      {fan && <div className="nv-prog-ov-chip fan">{t("prog.act.fan")}</div>}
      {cmd && <div className="nv-prog-ov-chip cmd">› {cmd}</div>}
    </div>
  );
}

export const ProgramWorkspace: WorkspaceDef = {
  left: ProgramLeft,
  right: ProgramRight,
  bottom: ProgramBottom,
  leftWidth: 300,
  rightWidth: 400,
  bottomHeight: 210,
  viewportOverlay: ProgramOverlay,
};
