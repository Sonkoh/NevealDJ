import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { WorkspaceDef } from "../workspace.ts";
import type { DmxOutput, DmxOutputKind } from "../../show/types.ts";
import { uid } from "../../show/defaults.ts";
import { platform, type SerialPortInfo } from "../../platform/index.ts";
import { useApp } from "../../app/store.ts";
import { editShow, setSettings } from "../../app/edit.ts";
import { useUi } from "../../app/uiState.ts";
import { setDmxPanic } from "../../app/dmxService.ts";
import { restoreAutosave } from "../../app/fileOps.ts";
import { SHORTCUTS } from "../../app/shortcuts.ts";
import { getLang, setLang, useT, t as tt } from "../../i18n/index.ts";
import { Button, IconButton } from "../common/Button.tsx";
import { Field } from "../common/Panel.tsx";
import { NumberField } from "../common/NumberField.tsx";
import { Select, Toggle, Badge, Kbd, TextField } from "../common/inputs.tsx";
import { SliderRow } from "../common/Fader.tsx";
import { Icon } from "../common/icons.tsx";
import { openContextMenu } from "../common/ContextMenu.tsx";
import "./settings.css";

const KINDS: { kind: DmxOutputKind; icon: string; label: string }[] = [
  { kind: "enttec-pro", icon: "usb", label: "Enttec DMX USB Pro" },
  { kind: "open-dmx", icon: "usb", label: "Enttec Open DMX (FTDI)" },
  { kind: "artnet", icon: "network", label: "Art-Net" },
  { kind: "sacn", icon: "network", label: "sACN (E1.31)" },
];

function Card({ icon, title, children, actions, id }: { icon: string; title: string; children: ReactNode; actions?: ReactNode; id: string }) {
  return (
    <section className="nv-set-card" id={"set-" + id}>
      <header className="nv-set-card-head">
        <Icon name={icon} size={17} />
        <h2>{title}</h2>
        <div className="nv-flex" />
        {actions}
      </header>
      <div className="nv-set-card-body">{children}</div>
    </section>
  );
}

function usePorts() {
  const [ports, setPorts] = useState<SerialPortInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => {
    setBusy(true);
    platform
      .listSerialPorts()
      .then(setPorts)
      .catch((e: unknown) => {
        console.warn(e);
        setPorts([]);
      })
      .finally(() => setBusy(false));
  }, []);
  useEffect(refresh, [refresh]);
  return { ports, busy, refresh };
}

function OutputRow({ o, ports, refresh, busy }: { o: DmxOutput; ports: SerialPortInfo[] | null; refresh: () => void; busy: boolean }) {
  const t = useT();
  const status = useUi((s) => s.dmx?.outputs.find((x) => x.id === o.id));
  const upd = (patch: Partial<DmxOutput>) =>
    editShow((s) => ({ ...s, settings: { ...s.settings, dmx: { ...s.settings.dmx, outputs: s.settings.dmx.outputs.map((x) => (x.id === o.id ? { ...x, ...patch } : x)) } } }), tt("history.dmxOutput"));
  const remove = () => editShow((s) => ({ ...s, settings: { ...s.settings, dmx: { ...s.settings.dmx, outputs: s.settings.dmx.outputs.filter((x) => x.id !== o.id) } } }), tt("history.dmxOutput"));
  const serial = o.kind === "enttec-pro" || o.kind === "open-dmx";
  const k = KINDS.find((x) => x.kind === o.kind)!;
  const portOpts = (ports ?? []).map((p) => ({ value: p.name, label: p.name + (p.description ? " — " + p.description : "") + (p.likelyDmx ? "  ★" : "") }));
  if (o.port && !portOpts.some((p) => p.value === o.port)) portOpts.unshift({ value: o.port, label: o.port + " (" + t("set.portMissing") + ")" });
  const portInfo = ports?.find((p) => p.name === o.port);
  const tone = !o.enabled ? "off" : !platform.isDesktop ? "off" : status?.ok ? "ok" : "danger";
  return (
    <div className={"nv-set-output" + (o.enabled ? "" : " is-disabled")}>
      <div className="nv-set-output-head">
        <span className={"nv-led nv-led-" + tone} />
        <Icon name={k.icon} size={15} />
        <Select value={o.kind} options={KINDS.map((x) => ({ value: x.kind, label: x.label }))} onChange={(kind) => upd({ kind })} width={210} />
        <span className="nv-set-status">{!o.enabled ? t("set.disabled") : !platform.isDesktop ? t("set.browserNoOutput") : status ? (status.ok ? t("set.sending", { fps: Math.round(status.fps ?? 0) }) : status.text || t("set.error")) : t("set.waiting")}</span>
        <div className="nv-flex" />
        <Toggle value={o.enabled} onChange={(enabled) => upd({ enabled })} label={t("set.enabled")} />
        <IconButton icon="trash" variant="danger" tip={t("edit.delete")} onClick={remove} />
      </div>
      <div className="nv-set-output-body">
        <Field label={t("set.showUniverse")}>
          <NumberField value={o.universe} int step={1} min={1} max={32768} onChange={(v, ph) => ph === "commit" && upd({ universe: v })} />
        </Field>
        {serial ? (
          <Field label={t("set.port")} wide>
            <div className="nv-set-port">
              <Select value={o.port ?? null} options={portOpts} onChange={(port) => upd({ port })} placeholder={ports && ports.length === 0 ? t("set.noPorts") : t("set.choosePort")} />
              <IconButton icon="refresh" tip={t("set.refreshPorts")} onClick={refresh} className={busy ? "is-spinning" : ""} />
              {portInfo?.likelyDmx && (
                <Badge tone="ok" tip={t("set.likelyDmxTip")}>
                  {t("set.likelyDmx")}
                </Badge>
              )}
            </div>
          </Field>
        ) : (
          <>
            <Field label={t("set.host")} wide hint={o.kind === "artnet" ? t("set.hostArtnetHint") : t("set.hostSacnHint")}>
              <TextField value={o.host ?? ""} placeholder={o.kind === "artnet" ? "2.255.255.255" : t("set.multicast")} onCommit={(host) => upd({ host: host.trim() || undefined })} mono />
            </Field>
            <Field label={o.kind === "artnet" ? t("set.portAddress") : t("set.sacnUniverse")}>
              <NumberField value={o.remoteUniverse ?? (o.kind === "artnet" ? o.universe - 1 : o.universe)} int step={1} min={0} max={o.kind === "artnet" ? 32767 : 63999} onChange={(v, ph) => ph === "commit" && upd({ remoteUniverse: v })} />
            </Field>
          </>
        )}
      </div>
    </div>
  );
}

function DmxCard() {
  const t = useT();
  const dmx = useApp((s) => s.show.settings.dmx);
  const panic = useUi((s) => s.dmxPanic);
  const { ports, busy, refresh } = usePorts();
  const add = (kind: DmxOutputKind) => {
    const used = new Set(dmx.outputs.map((o) => o.universe));
    let u = 1;
    while (used.has(u)) u++;
    const likely = ports?.find((p) => p.likelyDmx && !dmx.outputs.some((o) => o.port === p.name));
    const o: DmxOutput = { id: uid(), kind, enabled: true, universe: u, ...(kind === "enttec-pro" || kind === "open-dmx" ? { port: likely?.name } : {}) };
    editShow((s) => ({ ...s, settings: { ...s.settings, dmx: { ...s.settings.dmx, outputs: [...s.settings.dmx.outputs, o] } } }), tt("history.dmxOutput"));
  };
  return (
    <Card
      id="dmx"
      icon="usb"
      title={t("set.dmxOutputs")}
      actions={
        <Button
          variant="primary"
          icon="plus"
          onClick={(e) =>
            openContextMenu(
              (e.currentTarget as HTMLElement).getBoundingClientRect(),
              KINDS.map((k) => ({ label: k.label, icon: k.icon, onClick: () => add(k.kind) })),
              240,
            )
          }
        >
          {t("set.addOutput")}
        </Button>
      }
    >
      {!platform.isDesktop && (
        <div className="nv-set-note">
          <Icon name="info" size={14} /> {t("set.browserNote")}
        </div>
      )}
      {dmx.outputs.length === 0 ? (
        <div className="nv-set-empty">
          <Icon name="usb" size={28} strokeWidth={1.2} />
          <div>{t("set.noOutputs")}</div>
          <div className="nv-set-quick">
            {KINDS.map((k) => (
              <Button key={k.kind} icon={k.icon} onClick={() => add(k.kind)}>
                {k.label}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        dmx.outputs.map((o) => <OutputRow key={o.id} o={o} ports={ports} refresh={refresh} busy={busy} />)
      )}
      <div className="nv-set-row">
        <Field label={t("set.rate")} hint={t("set.rateHint")}>
          <NumberField value={dmx.rate} int step={1} min={1} max={44} unit=" Hz" onChange={(v, ph) => ph === "commit" && editShow((s) => ({ ...s, settings: { ...s.settings, dmx: { ...s.settings.dmx, rate: v } } }), tt("history.dmxOutput"))} />
        </Field>
        <div className="nv-flex" />
        <button type="button" className={"nv-set-panic" + (panic ? " is-on" : "")} onClick={() => setDmxPanic(!panic)}>
          <Icon name="power" size={18} />
          <span>
            <strong>{panic ? t("set.panicOn") : t("set.panic")}</strong>
            <small>{panic ? t("set.panicOnHint") : t("set.panicHint")}</small>
          </span>
        </button>
      </div>
    </Card>
  );
}

function VisualCard() {
  const t = useT();
  const quality = useApp((s) => s.show.settings.quality);
  const haze = useApp((s) => s.show.settings.haze);
  const stats = useUi((s) => s.vizStats);
  return (
    <Card id="visual" icon="sun" title={t("set.visual")}>
      <Field label={t("view.quality")} hint={t("set.qualityHint")}>
        <Select value={quality} options={(["low", "medium", "high", "ultra"] as const).map((q) => ({ value: q, label: t("quality." + q) }))} onChange={(q) => setSettings({ quality: q })} width={180} />
      </Field>
      <SliderRow label={t("view.haze")} value={haze} onChange={(v) => setSettings({ haze: Math.round(v * 100) / 100 })} resetValue={0.15} />
      {stats && (
        <div className="nv-set-stats">
          <span>{Math.round(stats.fps)} FPS</span>
          <span>CPU {stats.frameMs.toFixed(1)} ms</span>
          {stats.gpuMs != null && <span>GPU {stats.gpuMs.toFixed(1)} ms</span>}
          <span>{stats.drawCalls} draw calls</span>
          <span>{stats.beams} beams</span>
          <span>{(stats.triangles / 1000).toFixed(0)}k tris</span>
        </div>
      )}
    </Card>
  );
}

function GeneralCard() {
  const t = useT();
  return (
    <Card id="general" icon="globe" title={t("set.general")}>
      <Field label={t("top.language")}>
        <Select value={getLang()} options={[{ value: "es", label: "Español" }, { value: "en", label: "English" }]} onChange={(l) => setLang(l)} width={180} />
      </Field>
      <Field label={t("set.autosave")} hint={t("set.autosaveHint")}>
        <Button icon="refresh" onClick={() => void restoreAutosave()}>
          {t("file.restoreAutosave")}
        </Button>
      </Field>
    </Card>
  );
}

function ShortcutsCard() {
  const t = useT();
  const groups = ["file", "edit", "view", "build", "camera"] as const;
  return (
    <Card id="keys" icon="keyboard" title={t("set.shortcuts")}>
      <div className="nv-set-keys">
        {groups.map((g) => (
          <div key={g} className="nv-set-keygroup">
            <h3>{t("set.keys." + g)}</h3>
            {SHORTCUTS.filter((s) => s.group === g).map((s) => (
              <div key={s.keys} className="nv-set-key">
                <span>{t(s.label)}</span>
                <span>
                  {s.keys.split(" / ").map((k, i) => (
                    <Kbd key={i}>{k}</Kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Card>
  );
}

function AboutCard() {
  const t = useT();
  const libs = [
    { name: "Open Fixture Library", lic: "MIT", note: t("set.oflNote") },
    { name: "three.js", lic: "MIT" },
    { name: "React", lic: "MIT" },
    { name: "zustand", lic: "MIT" },
    { name: "Tauri", lic: "MIT / Apache-2.0" },
  ];
  return (
    <Card id="about" icon="info" title={t("set.about")}>
      <div className="nv-set-about">
        <div className="nv-set-brand">
          <span className="nv-logo-word">NEVEAL</span> <Badge tone="accent">3.0</Badge>
        </div>
        <p>{t("set.aboutText")}</p>
        <h3>{t("set.licences")}</h3>
        <div className="nv-set-libs">
          {libs.map((l) => (
            <div key={l.name} className="nv-set-lib">
              <strong>{l.name}</strong>
              <Badge>{l.lic}</Badge>
              {l.note && <span className="nv-dim">{l.note}</span>}
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

function SettingsMain() {
  const t = useT();
  const nav = [
    { id: "dmx", icon: "usb", label: t("set.dmxOutputs") },
    { id: "visual", icon: "sun", label: t("set.visual") },
    { id: "general", icon: "globe", label: t("set.general") },
    { id: "keys", icon: "keyboard", label: t("set.shortcuts") },
    { id: "about", icon: "info", label: t("set.about") },
  ];
  return (
    <div className="nv-set">
      <nav className="nv-set-nav">
        <h1>{t("ws.settings")}</h1>
        {nav.map((n) => (
          <button key={n.id} type="button" onClick={() => document.getElementById("set-" + n.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
            <Icon name={n.icon} size={15} />
            {n.label}
          </button>
        ))}
      </nav>
      <div className="nv-set-page">
        <DmxCard />
        <VisualCard />
        <GeneralCard />
        <ShortcutsCard />
        <AboutCard />
      </div>
    </div>
  );
}

export const SettingsWorkspace: WorkspaceDef = {
  main: SettingsMain,
  hideViewport: true,
};
