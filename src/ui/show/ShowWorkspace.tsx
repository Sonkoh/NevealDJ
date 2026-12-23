import { useEffect, useRef } from "react";
import type { WorkspaceDef } from "../workspace.ts";
import { useApp } from "../../app/store.ts";
import { onEngineFrame } from "../../app/engineBridge.ts";
import { useCueUi } from "../../app/cues.ts";
import { useUi, toggleBlackout } from "../../app/uiState.ts";
import { tapTempo } from "../../app/engineClient.ts";
import { useT } from "../../i18n/index.ts";
import { Fader } from "../program/widgets/Fader.tsx";
import { fmtCueNum } from "../program/model/format.ts";
import { ExecutorsBar } from "./ExecutorsBar.tsx";
import { CueListEditor } from "./CueListEditor.tsx";
import { LauncherGrid } from "./LauncherGrid.tsx";
import { SceneFader } from "../auto/SceneFader.tsx";
import { useAuto } from "../../app/autoshow.ts";
import { pb, usePlayback } from "./showUi.ts";
import "../program/program.css";
import "./show.css";

function isTyping(el: EventTarget | null): boolean {
  const e = el as HTMLElement | null;
  if (!e || !e.tagName) return false;
  if (e.tagName === "TEXTAREA" || e.tagName === "SELECT") return true;
  if (e.tagName === "INPUT") return !["checkbox", "radio", "range", "button", "color"].includes((e as HTMLInputElement).type);
  return e.isContentEditable;
}

/** Space = GO, Shift+Space = BACK on the selected cue list (not while typing / viewport focused) */
function useShowKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.activeElement?.tagName === "CANVAS") return;
      if (e.key !== " ") return;
      const id = useCueUi.getState().cuelistId;
      if (!id) return;
      e.preventDefault();
      if (e.shiftKey) pb.back(id);
      else pb.go(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function MasterSection() {
  const t = useT();
  const gm = useApp((s) => s.show.settings.grandMaster);
  const bpm = useApp((s) => s.show.settings.bpm);
  const blackout = useUi((s) => s.blackout);
  const clId = useCueUi((s) => s.cuelistId);
  const cl = useApp((s) => s.show.cuelists.find((c) => c.id === clId));
  const st = usePlayback(clId);
  const ledRef = useRef<HTMLSpanElement>(null);

  useEffect(() => onEngineFrame((f) => {
    const el = ledRef.current;
    if (el) el.style.opacity = f.beatPhase < 0.18 ? "1" : "0.15";
  }), []);

  const cur = cl && st && st.cueIndex >= 0 ? cl.cues[st.cueIndex] : undefined;
  const next = cl ? cl.cues[(st?.cueIndex ?? -1) + 1] : undefined;

  return (
    <div className="nv-show-master">
      <div className="nv-show-go-wrap">
        <div className="nv-show-go-info">
          <div className="nv-show-go-list">{cl?.name ?? t("show.master.noList")}</div>
          <div className="nv-show-go-cue">{cur ? `${fmtCueNum(cur.number)} ${cur.name}` : "—"}</div>
          <div className="nv-prog-muted">{next ? t("show.exec.next", { n: fmtCueNum(next.number) }) + " " + next.name : ""}</div>
          <div className="nv-show-progress"><div style={{ width: (st?.active ? st.progress : 0) * 100 + "%" }} /></div>
        </div>
        <button className="nv-show-bigGo" disabled={!cl} onClick={() => cl && pb.go(cl.id)} title={t("show.master.goHint")}>GO</button>
        <div className="nv-show-go-side">
          <button className="nv-show-btn" disabled={!cl} onClick={() => cl && pb.back(cl.id)}>{t("show.btn.back")}</button>
          <button className="nv-show-btn" disabled={!cl} onClick={() => cl && pb.pause(cl.id)}>{t("show.btn.pause")}</button>
          <button className="nv-show-btn off" onClick={() => pb.offAll()} title={t("show.master.offAllHint")}>{t("show.master.offAll")}</button>
        </div>
      </div>
      <div className="nv-show-master-row">
        <button className="nv-show-tap" onClick={() => tapTempo()} title={t("show.master.tapHint")}>
          <span ref={ledRef} className="nv-show-led" />
          TAP
          <b>{bpm.toFixed(1)}</b>
          <small>BPM</small>
        </button>
        <div className="nv-show-gm">
          <span className="nv-prog-mini-label">{t("show.master.gm")}</span>
          <Fader value={gm} color="var(--fam-intensity)"
            onChange={(v) => useApp.getState().updateShow((s) => ({ ...s, settings: { ...s.settings, grandMaster: v } }), "gm", { history: false })} />
          <span className="nv-prog-mono">{Math.round(gm * 100)}%</span>
        </div>
        <button className={"nv-show-btn bo" + (blackout ? " on" : "")} onClick={toggleBlackout}>{t("show.master.blackout")}</button>
      </div>
    </div>
  );
}

function ShowBottom() {
  useShowKeys();
  const auto = useAuto((s) => s.running);
  return (
    <div className="nv-show-bottom">
      {auto && <SceneFader pause />}
      <ExecutorsBar />
      <MasterSection />
    </div>
  );
}

export const ShowWorkspace: WorkspaceDef = {
  left: LauncherGrid,
  right: CueListEditor,
  bottom: ShowBottom,
  leftWidth: 430,
  rightWidth: 460,
  bottomHeight: 270,
};
