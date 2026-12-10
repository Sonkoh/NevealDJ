import { useEffect, useMemo, useRef, useState } from "react";
import "../../i18n/media.ts";
import "./media.css";
import { useT } from "../../i18n/index.ts";
import { useApp } from "../../app/store.ts";
import { getLayout, useLive } from "../../app/engineBridge.ts";
import { platform, type MonitorInfo } from "../../platform/index.ts";
import type { PixelMap, Show } from "../../show/types.ts";
import { Button, Checkbox, Empty, Fader, Field, IconButton, NumberField, Segmented, Select, Tabs, TextField, Toggle, toast } from "../../ui/common/index.ts";
import { defaultRects, getScreens, isScreenFixture, newId, outputLabel, outputRect, updateOutput, type OutRect, type ScreenOutputEx } from "../model.ts";
import { fitRect, forEachPixel } from "../pixelmap.ts";
import { useMediaLive } from "../registry.ts";
import { MEDIA_CHANNEL, type ChannelMsg } from "../runtime.ts";
import { editShow, useMediaUi } from "./uiState.ts";

export function BottomPanel() {
  const t = useT();
  const tab = useMediaUi((s) => s.bottomTab);
  const nOut = useApp((s) => s.show.outputs.length);
  const nMap = useApp((s) => s.show.pixelMaps.length);
  return (
    <div className="nv-media-bottom">
      <Tabs
        value={tab}
        onChange={(v) => useMediaUi.setState({ bottomTab: v })}
        tabs={[
          { id: "outputs", label: t("media.outputs"), icon: "monitor", badge: nOut || undefined },
          { id: "maps", label: t("media.pixelMaps"), icon: "pixelbar", badge: nMap || undefined },
        ]}
      />
      <div className="nv-media-bottom-body">{tab === "outputs" ? <OutputsTab /> : <MapsTab />}</div>
    </div>
  );
}

// ------------------------------------------------------------------ outputs

function useMonitors(): [MonitorInfo[], () => void] {
  const [list, setList] = useState<MonitorInfo[]>([]);
  const load = () => {
    platform
      .listMonitors()
      .then(setList)
      .catch(() => setList([]));
  };
  useEffect(load, []);
  return [list, load];
}

function OutputsTab() {
  const t = useT();
  const outputs = useApp((s) => s.show.outputs) as ScreenOutputEx[];
  const [monitors, reload] = useMonitors();
  const add = () => {
    const show = useApp.getState().show;
    const mon = monitors.find((m) => !m.primary) ?? monitors[0];
    const screens = getScreens(show);
    const o: ScreenOutputEx = {
      id: newId(),
      name: t("media.output", { n: show.outputs.length + 1 }),
      screenIds: screens.length ? [screens[0].id] : [],
      monitor: mon?.name,
      width: mon?.width ?? 1920,
      height: mon?.height ?? 1080,
      enabled: true,
    };
    useApp.getState().updateShow((s) => ({ ...s, outputs: [...s.outputs, o] }), "media.addOutput");
  };
  return (
    <div className="nv-media-cards">
      {outputs.map((o) => (
        <OutputCard key={o.id} out={o} monitors={monitors} onReloadMonitors={reload} />
      ))}
      {outputs.length === 0 && <Empty icon="monitor" title={t("media.noOutputs")} />}
      <button type="button" className="nv-media-addcard" onClick={add}>
        <span>+ {t("media.addOutput")}</span>
      </button>
    </div>
  );
}

function OutputCard({ out, monitors, onReloadMonitors }: { out: ScreenOutputEx; monitors: MonitorInfo[]; onReloadMonitors: () => void }) {
  const t = useT();
  const show = useApp((s) => s.show);
  const alive = useMediaLive((s) => !!s.outputsAlive[out.id]);
  const screens = getScreens(show);
  const upd = (fn: (o: ScreenOutputEx) => ScreenOutputEx, label = "media.output", phase: "live" | "commit" = "commit") => editShow((s) => updateOutput(s, out.id, fn), label, phase);
  const open = async () => {
    try {
      await platform.openOutputWindow({ label: outputLabel(out.id), title: `Neveal · ${out.name}`, url: `#/output/${out.id}`, monitorName: out.monitor, fullscreen: true });
    } catch (e) {
      toast(String(e instanceof Error ? e.message : e), "error");
    }
  };
  const close = () => void platform.closeOutputWindow(outputLabel(out.id)).catch(() => {});
  return (
    <div className={"nv-media-ocard" + (out.enabled ? "" : " is-off")}>
      <div className="nv-media-ocard-head">
        <span className={"nv-media-dot" + (alive ? " is-live" : "")} title={alive ? t("media.live") : t("media.offline")} />
        <TextField value={out.name} onCommit={(v) => v.trim() && upd((o) => ({ ...o, name: v.trim() }))} />
        <IconButton
          icon="trash"
          tip={t("media.delete")}
          onClick={() => {
            close();
            useApp.getState().updateShow((s) => ({ ...s, outputs: s.outputs.filter((x) => x.id !== out.id) }), "media.deleteOutput");
          }}
        />
      </div>
      <div className="nv-media-ocard-body">
        <div className="nv-media-ocard-col">
          <Field label={t("media.monitor")}>
            <div className="nv-media-row">
              <Select
                value={out.monitor ?? ""}
                options={[{ value: "", label: t("media.monitorAuto") }, ...monitors.map((m) => ({ value: m.name, label: `${m.name} (${m.width}×${m.height})${m.primary ? " ★" : ""}` }))]}
                onChange={(v) => {
                  const m = monitors.find((x) => x.name === v);
                  upd((o) => ({ ...o, monitor: v || undefined, ...(m ? { width: m.width, height: m.height } : {}) }));
                }}
              />
              <IconButton icon="refresh" tip={t("media.monitor")} onClick={onReloadMonitors} />
            </div>
          </Field>
          <Field label={t("media.size")}>
            <div className="nv-media-row">
              <NumberField value={out.width} int min={16} max={8192} onChange={(v, ph) => upd((o) => ({ ...o, width: Math.round(v) }), "media.output", ph)} width={74} />
              <span>×</span>
              <NumberField value={out.height} int min={16} max={8192} onChange={(v, ph) => upd((o) => ({ ...o, height: Math.round(v) }), "media.output", ph)} width={74} />
            </div>
          </Field>
          <Field label={t("media.outputScreens")}>
            <div className="nv-media-checks">
              {screens.map((s) => (
                <Checkbox
                  key={s.id}
                  value={out.screenIds.includes(s.id)}
                  label={s.name}
                  onChange={(v) =>
                    upd((o) => {
                      const ids = v ? [...o.screenIds, s.id] : o.screenIds.filter((x) => x !== s.id);
                      const rects = { ...(o.rects ?? {}) };
                      if (!v) delete rects[s.id];
                      return { ...o, screenIds: ids, rects };
                    })
                  }
                />
              ))}
            </div>
          </Field>
          <div className="nv-media-row">
            <Toggle value={out.enabled} onChange={(v) => upd((o) => ({ ...o, enabled: v }))} label={t("media.enabled")} />
            <span className="nv-media-grow" />
            {alive ? (
              <>
                <IconButton
                  icon="eye"
                  tip={t("media.identify")}
                  onClick={() => {
                    const ch = new BroadcastChannel(MEDIA_CHANNEL);
                    ch.postMessage({ t: "identify", outputId: out.id } satisfies ChannelMsg);
                    ch.close();
                  }}
                />
                <Button size="sm" icon="refresh" onClick={() => void open()}>
                  {t("media.reopen")}
                </Button>
                <Button size="sm" icon="x" variant="danger" onClick={close}>
                  {t("media.close")}
                </Button>
              </>
            ) : (
              <Button size="sm" icon="popout" variant="primary" disabled={!out.enabled} onClick={() => void open()}>
                {t("media.open")}
              </Button>
            )}
          </div>
        </div>
        <div className="nv-media-ocard-col">
          <div className="nv-media-row">
            <span className="nv-media-hint">{t("media.mapping")}</span>
            <span className="nv-media-grow" />
            <Button size="sm" onClick={() => upd((o) => ({ ...o, rects: defaultRects(useApp.getState().show, o) }), "media.rects")}>
              {t("media.resetRects")}
            </Button>
          </div>
          <RectEditor out={out} show={show} />
        </div>
      </div>
    </div>
  );
}

const SNAP = 1 / 200;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;

/** drag/resize editor of screen rects inside an output (normalized coords, origin top-left) */
function RectEditor({ out, show }: { out: ScreenOutputEx; show: Show }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; mode: "move" | "size"; x0: number; y0: number; r0: OutRect; w: number; h: number } | null>(null);
  const aspect = out.width / Math.max(1, out.height);
  const W = 300;
  const H = Math.round(W / aspect);
  const names = useMemo(() => new Map(show.stage.map((s) => [s.id, s.name])), [show.stage]);
  const apply = (id: string, r: OutRect, phase: "live" | "commit") =>
    editShow((s) => updateOutput(s, out.id, (o) => ({ ...o, rects: { ...(o.rects ?? defaultRects(s, o)), [id]: r } })), "media.rects", phase);
  const onDown = (e: React.PointerEvent, id: string, mode: "move" | "size") => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const box = ref.current!.getBoundingClientRect();
    drag.current = { id, mode, x0: e.clientX, y0: e.clientY, r0: outputRect(show, out, id), w: box.width, h: box.height };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const compute = (e: React.PointerEvent): OutRect | null => {
    const d = drag.current;
    if (!d) return null;
    const dx = (e.clientX - d.x0) / d.w;
    const dy = (e.clientY - d.y0) / d.h;
    const [x, y, w, h] = d.r0;
    if (d.mode === "move") return [snap(Math.min(1 - w, Math.max(0, x + dx))), snap(Math.min(1 - h, Math.max(0, y + dy))), w, h];
    return [x, y, snap(Math.min(1 - x, Math.max(0.02, w + dx))), snap(Math.min(1 - y, Math.max(0.02, h + dy)))];
  };
  return (
    <div ref={ref} className="nv-media-recteditor" style={{ width: W, height: H }}>
      {out.screenIds.map((id, i) => {
        const [x, y, w, h] = outputRect(show, out, id);
        return (
          <div
            key={id}
            className="nv-media-rect"
            style={{ left: x * 100 + "%", top: y * 100 + "%", width: w * 100 + "%", height: h * 100 + "%", ["--hue" as string]: (i * 67) % 360 }}
            onPointerDown={(e) => onDown(e, id, "move")}
            onPointerMove={(e) => {
              const r = compute(e);
              if (r) apply(drag.current!.id, r, "live");
            }}
            onPointerUp={(e) => {
              const r = compute(e);
              const d = drag.current;
              drag.current = null;
              if (r && d) apply(d.id, r, "commit");
            }}
          >
            <span className="nv-media-rect-label">
              {names.get(id) ?? "?"}
              <br />
              {Math.round(w * out.width)}×{Math.round(h * out.height)}
            </span>
            <span
              className="nv-media-rect-handle"
              onPointerDown={(e) => onDown(e, id, "size")}
              onPointerMove={(e) => {
                const r = compute(e);
                if (r) apply(drag.current!.id, r, "live");
              }}
              onPointerUp={(e) => {
                const r = compute(e);
                const d = drag.current;
                drag.current = null;
                if (r && d) apply(d.id, r, "commit");
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ pixel maps

function MapsTab() {
  const t = useT();
  const maps = useApp((s) => s.show.pixelMaps);
  const add = () => {
    const st = useApp.getState();
    const show = st.show;
    const screens = getScreens(show);
    const fixtureIds = st.selection.fixtures.filter((id) => {
      const f = show.fixtures.find((x) => x.id === id);
      return f && !isScreenFixture(f);
    });
    const layout = getLayout();
    const rect = (layout && fitRect(show, layout, fixtureIds, "front")) ?? [-5, 0, 5, 5];
    const m: PixelMap = {
      id: newId(),
      name: t("media.map", { n: show.pixelMaps.length + 1 }),
      source: screens.length ? { kind: "screen", screenId: screens[0].id } : { kind: "media", mediaId: show.media[0]?.id ?? "" },
      fixtureIds,
      projection: "front",
      rect,
      intensity: 1,
      enabled: true,
    };
    st.updateShow((s) => ({ ...s, pixelMaps: [...s.pixelMaps, m] }), "media.addMap");
  };
  return (
    <div className="nv-media-cards">
      {maps.map((m) => (
        <MapCard key={m.id} map={m} />
      ))}
      {maps.length === 0 && <Empty icon="pixelbar" title={t("media.noMaps")} />}
      <button type="button" className="nv-media-addcard" onClick={add}>
        <span>+ {t("media.addMap")}</span>
      </button>
    </div>
  );
}

function updMap(id: string, fn: (m: PixelMap) => PixelMap, label = "media.map", phase: "live" | "commit" = "commit"): void {
  editShow((s) => ({ ...s, pixelMaps: s.pixelMaps.map((m) => (m.id === id ? fn(m) : m)) }), label, phase);
}

function MapCard({ map }: { map: PixelMap }) {
  const t = useT();
  const show = useApp((s) => s.show);
  const layout = useLive((s) => s.layout);
  const screens = getScreens(show);
  const pixels = useMemo(() => {
    if (!layout || layout.fixtures.length !== show.fixtures.length) return 0;
    let n = 0;
    for (const id of map.fixtureIds) forEachPixel(show, layout, id, () => n++);
    return n;
  }, [show, layout, map.fixtureIds]);
  const srcVal = map.source.kind === "screen" ? "screen:" + map.source.screenId : "media:" + map.source.mediaId;
  const srcOpts = [...screens.map((s) => ({ value: "screen:" + s.id, label: "▣ " + s.name })), ...show.media.map((m) => ({ value: "media:" + m.id, label: "◆ " + m.name }))];
  const fit = (proj = map.projection) => {
    const lay = getLayout();
    const r = lay ? fitRect(useApp.getState().show, lay, map.fixtureIds, proj) : null;
    updMap(map.id, (m) => ({ ...m, projection: proj, ...(r ? { rect: r } : {}) }), "media.mapFit");
  };
  const rectField = (i: number) => (
    <NumberField
      value={map.rect[i]}
      step={0.1}
      precision={2}
      width="100%"
      label={["A0", "B0", "A1", "B1"][i]}
      onChange={(v, ph) =>
        updMap(
          map.id,
          (m) => {
            const r = [...m.rect] as PixelMap["rect"];
            r[i] = v;
            return { ...m, rect: r };
          },
          "media.mapRect",
          ph,
        )
      }
    />
  );
  return (
    <div className={"nv-media-ocard" + (map.enabled ? "" : " is-off")}>
      <div className="nv-media-ocard-head">
        <Toggle value={map.enabled} onChange={(v) => updMap(map.id, (m) => ({ ...m, enabled: v }))} />
        <TextField value={map.name} onCommit={(v) => v.trim() && updMap(map.id, (m) => ({ ...m, name: v.trim() }))} />
        <IconButton icon="trash" tip={t("media.delete")} onClick={() => useApp.getState().updateShow((s) => ({ ...s, pixelMaps: s.pixelMaps.filter((x) => x.id !== map.id) }), "media.deleteMap")} />
      </div>
      <div className="nv-media-ocard-body">
        <div className="nv-media-ocard-col">
          <Field label={t("media.mapSource")}>
            <Select
              value={srcVal}
              options={srcOpts}
              onChange={(v) => {
                const [k, id] = [v.slice(0, v.indexOf(":")), v.slice(v.indexOf(":") + 1)];
                updMap(map.id, (m) => ({ ...m, source: k === "screen" ? { kind: "screen", screenId: id } : { kind: "media", mediaId: id } }));
              }}
            />
          </Field>
          <Field label={t("media.fixtures")}>
            <div className="nv-media-row">
              <span className="nv-media-meta">{t("media.fixturesN", { n: map.fixtureIds.length, p: pixels })}</span>
              <span className="nv-media-grow" />
              <Button
                size="sm"
                icon="cursor"
                tip={t("media.useSelectionTip")}
                onClick={() => {
                  const st = useApp.getState();
                  const ids = st.selection.fixtures.filter((id) => {
                    const f = st.show.fixtures.find((x) => x.id === id);
                    return f && !isScreenFixture(f);
                  });
                  updMap(map.id, (m) => ({ ...m, fixtureIds: ids }), "media.mapFixtures");
                }}
              >
                {t("media.useSelection")}
              </Button>
            </div>
          </Field>
          <Field label={t("media.intensity")}>
            <Fader value={map.intensity} onChange={(v, ph) => updMap(map.id, (m) => ({ ...m, intensity: v }), "media.mapIntensity", ph)} thickness={16} showValue />
          </Field>
        </div>
        <div className="nv-media-ocard-col">
          <Field label={t("media.projection")}>
            <Segmented
              value={map.projection}
              options={[
                { value: "front", label: t("media.proj.front") },
                { value: "top", label: t("media.proj.top") },
              ]}
              onChange={(v) => fit(v)}
            />
          </Field>
          <Field label={t("media.rect")}>
            <div className="nv-media-rectfields">
              {rectField(0)}
              {rectField(1)}
              {rectField(2)}
              {rectField(3)}
            </div>
          </Field>
          <Button size="sm" icon="target" onClick={() => fit()} disabled={!map.fixtureIds.length}>
            {t("media.fitRect")}
          </Button>
        </div>
      </div>
    </div>
  );
}
