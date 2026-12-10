import type { CameraPreset, TransformTool } from "../../viz/api.ts";
import { useApp } from "../../app/store.ts";
import { getViz } from "../../app/vizBridge.ts";
import { setSettings } from "../../app/edit.ts";
import { useT } from "../../i18n/index.ts";
import { IconButton } from "../common/Button.tsx";
import { Fader } from "../common/Fader.tsx";
import { Select } from "../common/inputs.tsx";
import { Icon } from "../common/icons.tsx";
import { cancelPlacing, setSnap, setTool, useBuild } from "./buildStore.ts";

const TOOLS: { tool: TransformTool; icon: string; key: string; label: string }[] = [
  { tool: "select", icon: "cursor", key: "V", label: "build.tool.select" },
  { tool: "move", icon: "move", key: "G", label: "build.tool.move" },
  { tool: "rotate", icon: "rotate", key: "R", label: "build.tool.rotate" },
];

const CAMS: { p: CameraPreset; label: string; short: string }[] = [
  { p: "perspective", label: "cam.perspective", short: "3D" },
  { p: "top", label: "cam.top", short: "TOP" },
  { p: "front", label: "cam.front", short: "FRT" },
  { p: "side", label: "cam.side", short: "LAT" },
  { p: "audience", label: "cam.audience", short: "PUB" },
];

export function CameraBar() {
  const t = useT();
  return (
    <div className="nv-ovl-group">
      <Icon name="camera" size={14} className="nv-ovl-icon" />
      {CAMS.map((c) => (
        <button key={c.p} type="button" className="nv-ovl-btn nv-ovl-text" data-tip={t(c.label)} onClick={() => getViz()?.setCameraPreset(c.p)}>
          {c.short}
        </button>
      ))}
    </div>
  );
}

export function ViewSettingsBar() {
  const t = useT();
  const haze = useApp((s) => s.show.settings.haze);
  const quality = useApp((s) => s.show.settings.quality);
  return (
    <div className="nv-ovl-group">
      <Icon name="fog" size={14} className="nv-ovl-icon" />
      <Fader value={haze} onChange={(v) => setSettings({ haze: Math.round(v * 100) / 100 })} length={80} thickness={14} tip={t("view.haze") + " " + Math.round(haze * 100) + "%"} resetValue={0.15} />
      <Select
        value={quality}
        width={92}
        tip={t("view.quality")}
        options={(["low", "medium", "high", "ultra"] as const).map((q) => ({ value: q, label: t("quality." + q) }))}
        onChange={(q) => setSettings({ quality: q })}
      />
    </div>
  );
}

export function BuildOverlay() {
  const t = useT();
  const tool = useBuild((s) => s.tool);
  const snap = useBuild((s) => s.snap);
  const placing = useBuild((s) => s.placing);
  return (
    <>
      <div className="nv-ovl nv-ovl-tl">
        <div className="nv-ovl-group">
          {TOOLS.map((x) => (
            <IconButton key={x.tool} icon={x.icon} active={tool === x.tool} tip={t(x.label) + " (" + x.key + ")"} onClick={() => setTool(x.tool)} />
          ))}
        </div>
        <div className="nv-ovl-group">
          <IconButton icon="magnet" active={snap.enabled} tip={t("build.snap") + " (N)"} onClick={() => setSnap({ enabled: !snap.enabled })} />
          <Select value={snap.grid} width={74} tip={t("build.snapGrid")} options={[0.05, 0.1, 0.25, 0.5, 1].map((g) => ({ value: g, label: g + " m" }))} onChange={(g) => setSnap({ grid: g, enabled: true })} />
          <Select value={snap.angle} width={64} tip={t("build.snapAngle")} options={[5, 15, 45, 90].map((a) => ({ value: a, label: a + "°" }))} onChange={(a) => setSnap({ angle: a })} />
        </div>
      </div>
      <div className="nv-ovl nv-ovl-tr">
        <CameraBar />
        <ViewSettingsBar />
      </div>
      {placing && (
        <div className="nv-ovl nv-ovl-tc">
          <div className="nv-ovl-placing">
            <Icon name="target" size={15} />
            <span>{t("build.placingBanner", { name: placing.label })}</span>
            <button type="button" className="nv-ovl-btn nv-ovl-text" onClick={() => cancelPlacing()}>
              Esc
            </button>
          </div>
        </div>
      )}
      <div className="nv-ovl nv-ovl-bl">
        <div className="nv-ovl-hint">
          <Icon name="keyboard" size={13} />
          {t("build.flyHint")}
        </div>
      </div>
    </>
  );
}
