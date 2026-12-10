import { useEffect, useMemo, useRef, useState } from "react";
import "../../i18n/media.ts";
import "./media.css";
import { useT } from "../../i18n/index.ts";
import { useApp } from "../../app/store.ts";
import { useProgrammer } from "../../app/programmer.ts";
import { A } from "../../core/attributes.ts";
import { BUILTIN_PROFILES } from "../../core/profile/builtin.ts";
import { parseOfl } from "../../core/profile/ofl.ts";
import { nextFreeFid } from "../../app/patchUtils.ts";
import type { Fixture, Show } from "../../show/types.ts";
import { Button, Empty, Fader, Field, IconButton, NumberField, Panel, Select, Toggle, openContextMenu } from "../../ui/common/index.ts";
import { FX } from "../fx.ts";
import {
  bankForScreen,
  bankLayers,
  DEFAULT_XFADE,
  getScreens,
  matchScreenFixtures,
  MAX_LAYERS,
  newId,
  screenInfo,
  SCREEN_PROFILE_ID,
  setBankClip,
  updateBank,
  updateLayer,
  type BlendMode,
  type FitMode,
  type MediaLayerCfg,
} from "../model.ts";
import { getMediaControl, useMediaLive } from "../registry.ts";
import { MEDIA_DND } from "./LibraryPanel.tsx";
import { MediaThumb } from "./Thumb.tsx";
import { editShow, useMediaUi } from "./uiState.ts";

const SLOT_DND = "application/x-neveal-slot";

/** fire clip k: programmer (so it shows in the programmer and can be recorded) when the screen has a control fixture */
function triggerClip(screenId: string, k: number, fixtureId: string | null, dimmer: number): void {
  const ctl = getMediaControl();
  if (fixtureId) {
    const entries: [number, number][] = [[A.MediaClip, k]];
    if (dimmer < 0.01) entries.push([A.Dimmer, 1]);
    useProgrammer.getState().setAttrs(entries, { fixtureIds: [fixtureId], elements: null });
  }
  // the engine also remembers k as the local preview clip (used when there is no control fixture)
  ctl?.triggerClip(screenId, k, false);
}

function createControlFixture(show: Show, screenId: string): Show {
  const scr = show.stage.find((o) => o.id === screenId);
  if (!scr) return show;
  const raw = show.profiles[SCREEN_PROFILE_ID] ?? BUILTIN_PROFILES[SCREEN_PROFILE_ID];
  if (!raw) return show;
  let mode = "7ch";
  try {
    mode = parseOfl(SCREEN_PROFILE_ID, raw).modes[0]?.name ?? mode;
  } catch {
    /* keep default */
  }
  const f: Fixture = {
    id: newId(),
    fid: nextFreeFid(show.fixtures),
    name: scr.name,
    profileId: SCREEN_PROFILE_ID,
    mode,
    universe: 0,
    address: 1,
    transform: { position: [...scr.transform.position], rotation: [...scr.transform.rotation] },
    parentId: scr.id,
  };
  return { ...show, profiles: show.profiles[SCREEN_PROFILE_ID] ? show.profiles : { ...show.profiles, [SCREEN_PROFILE_ID]: raw }, fixtures: [...show.fixtures, f] };
}

function useSelectedScreen(): string | null {
  const stage = useApp((s) => s.show.stage);
  const selStage = useApp((s) => s.selection.stage);
  const screenId = useMediaUi((s) => s.screenId);
  const screens = useMemo(() => stage.filter((o) => o.type === "screen"), [stage]);
  // follow viewport selection when a screen is selected there
  useEffect(() => {
    const hit = selStage.find((id) => screens.some((s) => s.id === id));
    if (hit && hit !== useMediaUi.getState().screenId) useMediaUi.setState({ screenId: hit });
  }, [selStage, screens]);
  useEffect(() => {
    if ((!screenId || !screens.some((s) => s.id === screenId)) && screens.length) useMediaUi.setState({ screenId: screens[0].id });
  }, [screenId, screens]);
  return screenId && screens.some((s) => s.id === screenId) ? screenId : null;
}

function Preview({ screenId, aspect }: { screenId: string; aspect: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const running = useMediaLive((s) => s.engineRunning);
  useEffect(() => {
    const c = ref.current;
    const ctl = getMediaControl();
    if (!c || !ctl) return;
    return ctl.addPreview(screenId, c);
  }, [screenId, running]);
  const w = 320;
  const h = Math.max(8, Math.round(w / Math.max(0.1, aspect)));
  return <canvas ref={ref} width={w} height={h} className="nv-media-preview" />;
}

export function ScreenPanel() {
  const t = useT();
  const show = useApp((s) => s.show);
  const screenId = useSelectedScreen();
  const screens = getScreens(show);
  const status = useMediaLive((s) => (screenId ? s.screens[screenId] : undefined));
  const running = useMediaLive((s) => s.engineRunning);
  if (!screens.length || !screenId) {
    return (
      <div className="nv-media-col">
        <Panel title={t("media.screen")} icon="screen" fill>
          <Empty icon="screen" title={t("media.noScreens")} />
        </Panel>
      </div>
    );
  }
  const scr = screens.find((s) => s.id === screenId)!;
  const info = screenInfo(scr);
  const bank = bankForScreen(show, screenId);
  const layers = bankLayers(bank);
  const fixture = matchScreenFixtures(show).get(screenId) ?? null;
  const clipCount = Math.max(16, Math.ceil(((bank?.clips.length ?? 0) + 1) / 4) * 4);
  const mediaOpts = show.media.map((m) => ({ value: m.id, label: m.name }));
  const fxOpts = FX.map((f) => ({ value: f.id, label: t("media.fx." + f.id) }));
  const activeClip = status?.clip ?? 0;

  const dropOnSlot = (e: React.DragEvent, k: number) => {
    e.preventDefault();
    const mid = e.dataTransfer.getData(MEDIA_DND);
    if (mid) {
      useApp.getState().updateShow((s) => setBankClip(s, screenId, k, mid), "media.bank");
      return;
    }
    const from = Number(e.dataTransfer.getData(SLOT_DND));
    if (from && from !== k) {
      useApp.getState().updateShow((s) => {
        const b = bankForScreen(s, screenId);
        const a = b?.clips[from - 1] || null;
        const c = b?.clips[k - 1] || null;
        return setBankClip(setBankClip(s, screenId, k, a), screenId, from, c);
      }, "media.bank");
    }
  };

  const setLayer = (id: string, patch: Partial<MediaLayerCfg>, phase: "live" | "commit" = "commit") => editShow((s) => updateLayer(s, screenId, id, patch), "media.layer", phase);

  return (
    <div className="nv-media-col">
      <Panel
        title={t("media.screen")}
        icon="screen"
        actions={<Select value={screenId} width={150} options={screens.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => useMediaUi.setState({ screenId: v })} />}
      >
        <div className="nv-media-previewbox">
          {running ? <Preview screenId={screenId} aspect={info.resX / info.resY} /> : <div className="nv-media-hint">{t("media.engineOff")}</div>}
          <div className="nv-media-meta">
            <span>{t("media.resolution", { w: info.resX, h: info.resY })}</span>
            <span>
              {info.w} × {info.h} m · {info.pitch} mm
            </span>
          </div>
        </div>
        <div className="nv-media-control">
          {fixture ? (
            <span className="nv-media-ok">{t("media.controlFixture", { name: `${fixture.fid} · ${fixture.name}` })}</span>
          ) : (
            <>
              <span className="nv-media-hint">{t("media.noControl")}</span>
              <Button size="sm" icon="plus" onClick={() => useApp.getState().updateShow((s) => createControlFixture(s, screenId), "media.controlFixture")}>
                {t("media.createControl")}
              </Button>
            </>
          )}
        </div>
      </Panel>
      <Panel title={t("media.bank")} icon="grid" collapsible storageKey="media.bank">
        <div className="nv-media-hint">{t("media.trigger")}</div>
        <div className="nv-media-bank">
          {Array.from({ length: clipCount }, (_, i) => {
            const k = i + 1;
            const mid = bank?.clips[i] || "";
            const item = mid ? show.media.find((m) => m.id === mid) : undefined;
            return (
              <div
                key={k}
                className={"nv-media-slot" + (k === activeClip ? " is-active" : "") + (item ? "" : " is-empty")}
                draggable={!!item}
                onDragStart={(e) => {
                  e.dataTransfer.setData(SLOT_DND, String(k));
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.currentTarget.classList.add("is-over");
                }}
                onDragLeave={(e) => e.currentTarget.classList.remove("is-over")}
                onDrop={(e) => {
                  e.currentTarget.classList.remove("is-over");
                  dropOnSlot(e, k);
                }}
                onClick={() => {
                  if (item) useMediaUi.setState({ mediaId: item.id });
                  triggerClip(screenId, k === activeClip && !item ? 0 : k, fixture?.id ?? null, status?.dimmer ?? 0);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (!item) return;
                  openContextMenu(e, [{ label: t("media.clearSlot"), icon: "trash", danger: true, onClick: () => useApp.getState().updateShow((s) => setBankClip(s, screenId, k, null), "media.bank") }]);
                }}
                title={item?.name}
              >
                {item ? <MediaThumb item={item} w={96} h={54} /> : <div className="nv-media-slot-empty" />}
                <span className="nv-media-slot-num">{k}</span>
                {item && <span className="nv-media-slot-name">{item.name}</span>}
              </div>
            );
          })}
        </div>
        <Field label={t("media.crossfade")}>
          <NumberField
            value={bank?.crossfade ?? DEFAULT_XFADE}
            min={0}
            max={10}
            step={0.1}
            precision={1}
            unit="s"
            onChange={(v, ph) => editShow((s) => updateBank(s, screenId, (b) => ({ ...b, crossfade: v })), "media.crossfade", ph)}
          />
        </Field>
      </Panel>
      <Panel
        title={t("media.layers")}
        icon="layers"
        collapsible
        storageKey="media.layers"
        actions={
          <IconButton
            icon="plus"
            tip={t("media.addLayer")}
            disabled={layers.length >= MAX_LAYERS}
            onClick={() =>
              useApp.getState().updateShow(
                (s) => updateBank(s, screenId, (b) => ({ ...b, layers: [...bankLayers(b), { id: newId(), source: show.media[0]?.id ?? "clip", blend: "add", opacity: 1, fx: "none", fxAmount: 0, fit: "cover", enabled: true }] })),
                "media.addLayer",
              )
            }
          />
        }
      >
        {layers
          .map((l, i) => ({ l, i }))
          .reverse()
          .map(({ l, i }) => (
            <div key={l.id} className={"nv-media-layer" + (l.enabled ? "" : " is-off")}>
              <div className="nv-media-layer-head">
                <Toggle value={l.enabled} onChange={(v) => setLayer(l.id, { enabled: v })} />
                <span className="nv-media-layer-title">{t("media.layer", { n: i + 1 })}</span>
                <IconButton
                  icon="trash"
                  tip={t("media.removeLayer")}
                  disabled={layers.length <= 1}
                  onClick={() => useApp.getState().updateShow((s) => updateBank(s, screenId, (b) => ({ ...b, layers: bankLayers(b).filter((x) => x.id !== l.id) })), "media.removeLayer")}
                />
              </div>
              <Field label={t("media.source")}>
                <Select value={l.source} options={[{ value: "clip", label: t("media.source.clip") }, ...mediaOpts]} onChange={(v) => setLayer(l.id, { source: v })} />
              </Field>
              <Field label={t("media.blend")}>
                <Select<BlendMode> value={l.blend} options={(["normal", "add", "multiply", "screen"] as BlendMode[]).map((b) => ({ value: b, label: t("media.blend." + b) }))} onChange={(v) => setLayer(l.id, { blend: v })} />
              </Field>
              <Field label={t("media.opacity")}>
                <Fader value={l.opacity} onChange={(v, ph) => setLayer(l.id, { opacity: v }, ph)} thickness={16} showValue />
              </Field>
              <Field label={t("media.fit")}>
                <Select<FitMode> value={l.fit} options={(["cover", "contain", "stretch"] as FitMode[]).map((f) => ({ value: f, label: t("media.fit." + f) }))} onChange={(v) => setLayer(l.id, { fit: v })} />
              </Field>
              <Field label={t("media.fx")}>
                <div className="nv-media-row">
                  <Select value={l.fx} options={fxOpts} onChange={(v) => setLayer(l.id, { fx: v })} width={120} />
                  <Fader value={l.fxAmount} onChange={(v, ph) => setLayer(l.id, { fxAmount: v }, ph)} thickness={16} showValue />
                </div>
              </Field>
            </div>
          ))}
      </Panel>
      <Panel title={t("media.screenFx")} icon="zap" collapsible storageKey="media.screenfx">
        <div className="nv-media-row">
          <Select value={bank?.fx ?? "none"} options={fxOpts} width={130} onChange={(v) => useApp.getState().updateShow((s) => updateBank(s, screenId, (b) => ({ ...b, fx: v })), "media.fx")} />
          <Fader value={bank?.fxAmount ?? 0} onChange={(v, ph) => editShow((s) => updateBank(s, screenId, (b) => ({ ...b, fxAmount: v })), "media.fx", ph)} thickness={16} showValue />
        </div>
      </Panel>
      <StatsLine />
    </div>
  );
}

function StatsLine() {
  const t = useT();
  const [s, setS] = useState<{ screens: number; rendered: number; pixels: number; fps: number; ms: number } | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => setS(getMediaControl()?.stats() ?? null), 1000);
    return () => clearInterval(id);
  }, []);
  if (!s) return null;
  return <div className="nv-media-stats">{t("media.stats", { r: s.rendered, s: s.screens, p: s.pixels, fps: Math.round(s.fps) })} · {s.ms.toFixed(2)} ms</div>;
}

