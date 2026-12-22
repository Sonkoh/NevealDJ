import { useEffect, useRef } from "react";
import { useApp, type Workspace } from "../../app/store.ts";
import { useUi, toggleBlackout } from "../../app/uiState.ts";
import { onEngineFrame } from "../../app/engineBridge.ts";
import { tapTempo } from "../../app/engineClient.ts";
import { setSettings } from "../../app/edit.ts";
import { loadDemoShow, newShow, openShow, restoreAutosave, saveShow } from "../../app/fileOps.ts";
import { ShowName, useWindowActive, WindowButtons } from "./TitleBar.tsx";
import { WORKSPACE_ORDER } from "../../app/shortcuts.ts";
import { useWorkspaces, WS_META } from "./workspaces.ts";
import { getLang, setLang, useT } from "../../i18n/index.ts";
import { Icon } from "../common/icons.tsx";
import { IconButton } from "../common/Button.tsx";
import { Fader } from "../common/Fader.tsx";
import { openContextMenu } from "../common/ContextMenu.tsx";
import { getPanels, useFloating } from "../common/floating.ts";
import { NumberField } from "../common/NumberField.tsx";

function FileMenu() {
  const t = useT();
  return (
    <button
      type="button"
      className="nv-topbtn"
      onClick={(e) =>
        openContextMenu(
          (e.currentTarget as HTMLElement).getBoundingClientRect(),
          [
            { label: t("file.new"), icon: "file", shortcut: "Ctrl+N", onClick: () => void newShow() },
            { label: t("file.open"), icon: "folder", shortcut: "Ctrl+O", onClick: () => void openShow() },
            { sep: true },
            { label: t("file.save"), icon: "save", shortcut: "Ctrl+S", onClick: () => void saveShow(false) },
            { label: t("file.saveAs"), icon: "save", shortcut: "Ctrl+Shift+S", onClick: () => void saveShow(true) },
            { sep: true },
            { label: t("file.loadDemo"), icon: "star", onClick: () => void loadDemoShow() },
            { label: t("file.restoreAutosave"), icon: "refresh", onClick: () => void restoreAutosave() },
            // what the bar has no room for in a small window
            ...(window.innerWidth <= 1200
              ? [
                  { sep: true as const },
                  { label: t("edit.undo"), icon: "undo", shortcut: "Ctrl+Z", disabled: !useApp.getState().past.length, onClick: () => useApp.getState().undo() },
                  { label: t("edit.redo"), icon: "redo", shortcut: "Ctrl+Y", disabled: !useApp.getState().future.length, onClick: () => useApp.getState().redo() },
                  { label: t("top.language") + ": " + (getLang() === "es" ? "English" : "Español"), icon: "globe", onClick: () => setLang(getLang() === "es" ? "en" : "es") },
                ]
              : []),
          ],
          230,
        )
      }
    >
      <Icon name="menu" size={15} />
      <span>{t("file.menu")}</span>
    </button>
  );
}

function UndoRedo() {
  const t = useT();
  const canUndo = useApp((s) => s.past.length > 0);
  const canRedo = useApp((s) => s.future.length > 0);
  const undoLabel = useApp((s) => s.past[s.past.length - 1]?.label);
  return (
    <div className="nv-topgroup">
      <IconButton icon="undo" tip={t("edit.undo") + (undoLabel ? ": " + undoLabel : "") + " (Ctrl+Z)"} disabled={!canUndo} onClick={() => useApp.getState().undo()} />
      <IconButton icon="redo" tip={t("edit.redo") + " (Ctrl+Y)"} disabled={!canRedo} onClick={() => useApp.getState().redo()} />
    </div>
  );
}

function WorkspaceTabs() {
  const t = useT();
  const ws = useApp((s) => s.workspace);
  const entries = useWorkspaces();
  return (
    <nav className="nv-wstabs" role="tablist">
      {WORKSPACE_ORDER.map((w: Workspace, i) => (
        <button
          key={w}
          type="button"
          role="tab"
          aria-selected={w === ws}
          className={"nv-wstab" + (w === ws ? " is-active" : "") + (entries[w].status === "missing" ? " is-missing" : "")}
          onClick={() => useApp.getState().setWorkspace(w)}
          data-tip={t(WS_META[w].label) + " (F" + (i + 1) + ")"}
        >
          <Icon name={WS_META[w].icon} size={15} />
          <span>{t(WS_META[w].label)}</span>
        </button>
      ))}
    </nav>
  );
}

/** BPM + TAP + beat indicator (the dot is driven by engine frames through a ref, no re-render) */
function Tempo() {
  const t = useT();
  const bpm = useApp((s) => s.show.settings.bpm);
  const dot = useRef<HTMLSpanElement>(null);
  useEffect(
    () =>
      onEngineFrame((f) => {
        const el = dot.current;
        if (el) el.style.opacity = String(Math.max(0.12, 1 - f.beatPhase * 2.2));
      }),
    [],
  );
  return (
    <div className="nv-tempo">
      <span className="nv-beatdot" ref={dot} />
      <NumberField value={bpm} step={0.5} min={20} max={300} precision={1} width={62} tip={t("top.bpm")} onChange={(v) => setSettings({ bpm: Math.round(v * 10) / 10 })} />
      <span className="nv-tempo-unit">BPM</span>
      <button type="button" className="nv-tap" onClick={() => tapTempo()} data-tip={t("top.tap")}>
        TAP
      </button>
    </div>
  );
}

function Masters() {
  const t = useT();
  const gm = useApp((s) => s.show.settings.grandMaster);
  const blackout = useUi((s) => s.blackout);
  return (
    <div className="nv-masters">
      <span className="nv-gm-label" data-tip={t("top.grandMaster")}>
        GM
      </span>
      <Fader value={gm} onChange={(v) => setSettings({ grandMaster: Math.round(v * 1000) / 1000 })} length={90} thickness={16} resetValue={1} color="var(--fam-intensity)" tip={t("top.grandMaster")} />
      <span className="nv-gm-value">{Math.round(gm * 100)}%</span>
      <button type="button" className={"nv-blackout" + (blackout ? " is-on" : "")} onClick={toggleBlackout} data-tip={t("top.blackoutTip")}>
        {t("top.blackout")}
      </button>
    </div>
  );
}

function Status() {
  const t = useT();
  const dmx = useUi((s) => s.dmx);
  const panic = useUi((s) => s.dmxPanic);
  const outputs = useApp((s) => s.show.settings.dmx.outputs);
  const engine = useUi((s) => s.engine);
  const stats = useUi((s) => s.vizStats);
  const enabled = outputs.filter((o) => o.enabled).length;
  let tone = "off";
  let tip = t("top.dmxNone");
  if (panic) {
    tone = "danger";
    tip = t("top.dmxPanic");
  } else if (dmx?.simulated) {
    tone = "off";
    tip = t("top.dmxBrowser");
  } else if (enabled > 0) {
    tone = dmx?.ok ? "ok" : "warn";
    tip = dmx?.ok ? t("top.dmxOk", { n: enabled }) : t("top.dmxError") + (dmx?.outputs.find((o) => !o.ok)?.text ? ": " + dmx.outputs.find((o) => !o.ok)!.text : "");
  }
  return (
    <div className="nv-status">
      <button type="button" className="nv-statusitem" data-tip={tip} onClick={() => useApp.getState().setWorkspace("settings")}>
        <span className={"nv-led nv-led-" + tone} />
        <span>DMX</span>
      </button>
      <span className="nv-statusitem" data-tip={engine === "ok" ? t("top.engineOk") : t("top.engineErr")}>
        <span className={"nv-led nv-led-" + (engine === "ok" ? "ok" : engine === "loading" ? "off" : "danger")} />
        <span>{t("top.engine")}</span>
      </span>
      <span className="nv-statusitem nv-fps" data-tip={stats ? t("top.vizStats", { draw: stats.drawCalls, beams: stats.beams, ms: stats.frameMs.toFixed(1), gpu: stats.gpuMs != null ? stats.gpuMs.toFixed(1) : "—" }) : t("top.vizNoStats")}>
        {stats ? Math.round(stats.fps) : "—"}
        <small>FPS</small>
        {stats?.gpuMs != null && <small className="nv-fps-gpu">GPU {stats.gpuMs.toFixed(1)}ms</small>}
      </span>
    </div>
  );
}

function WindowsMenu() {
  const t = useT();
  useFloating((s) => s.regVersion);
  const wins = useFloating((s) => s.wins);
  return (
    <IconButton
      icon="windows"
      tip={t("top.windows")}
      onClick={(e) => {
        const panels = getPanels().filter((p) => p.listed !== false);
        openContextMenu(
          (e.currentTarget as HTMLElement).getBoundingClientRect(),
          panels.length
            ? [{ header: true, label: t("top.floatingWindows") }, ...panels.map((p) => ({ label: t(p.titleKey), icon: p.icon, checked: !!wins[p.id]?.open, onClick: () => useFloating.getState().toggle(p.id) }))]
            : [{ label: t("top.noWindows"), disabled: true }],
          220,
        );
      }}
    />
  );
}

function LangToggle() {
  const t = useT();
  const lang = getLang();
  return (
    <button type="button" className="nv-lang" onClick={() => setLang(lang === "es" ? "en" : "es")} data-tip={t("top.language")}>
      <span className={lang === "es" ? "is-active" : ""}>ES</span>
      <span className={lang === "en" ? "is-active" : ""}>EN</span>
    </button>
  );
}

export function TopBar() {
  const active = useWindowActive();
  return (
    <header className={"nv-topbar" + (active ? "" : " is-inactive")} data-tauri-drag-region>
      <ShowName />
      <FileMenu />
      <UndoRedo />
      <div className="nv-topbar-flex" data-tauri-drag-region />
      <WorkspaceTabs />
      <div className="nv-topbar-flex" data-tauri-drag-region />
      <Tempo />
      <Masters />
      <Status />
      <WindowsMenu />
      <LangToggle />
      <WindowButtons />
    </header>
  );
}
