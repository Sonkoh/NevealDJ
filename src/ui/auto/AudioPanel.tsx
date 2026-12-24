import { useRef } from "react";
import { nextTrack, seek, startFiles, startInput, startSystem, startTest, stopAudio, togglePlay, useAudio, type AudioSource } from "../../app/audioInput.ts";
import { setParams, useAuto, useAutoDoc } from "../../app/autoshow.ts";
import { sendToEngine } from "../../app/engineBridge.ts";
import { AUDIO_KEYS, type AudioKey } from "../../auto/types.ts";
import { useT } from "../../i18n/index.ts";
import { Button, confirmDialog, Fader, Field, IconButton, Panel, Select, Toggle } from "../common/index.ts";
import { Meter, useReport } from "./Meter.tsx";

const fmt = (s: number): string => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
const COLORS: Partial<Record<AudioKey, string>> = { tension: "var(--fam-gobo)", drop: "var(--fam-color)", bass: "var(--fam-fx)", brightness: "var(--fam-intensity)" };
const TIPS: AudioKey[] = ["tension", "robotic"];

function Source() {
  const t = useT();
  const a = useAudio();
  const file = useRef<HTMLInputElement>(null);
  const choose = (s: AudioSource | "none") => {
    if (s === "none") stopAudio();
    else if (s === "system") void startSystem();
    else if (s === "input") void startInput();
    else if (s === "test") void startTest();
    else file.current?.click();
  };
  const player = a.source === "file" || a.source === "test";
  const opts: (AudioSource | "none")[] = a.source ? ["none", "system", "input", "file", "test"] : ["system", "input", "file", "test"];
  return (
    <Panel title={t("auto.audio")} icon="music">
      <div className="nv-auto-col">
        <Field label={t("auto.src")}>
          <Select value={a.source} placeholder={t("auto.src.none")} options={opts.map((v) => ({ value: v, label: t(v === "none" ? "auto.src.off" : "auto.src." + v) }))} onChange={choose} />
        </Field>
        <input
          ref={file} type="file" accept="audio/*" multiple hidden
          onChange={(e) => {
            const l = [...(e.target.files ?? [])];
            e.target.value = "";
            if (l.length) void startFiles(l);
          }}
        />
        {a.source === "input" && a.inputs.length > 0 && (
          <Field label={t("auto.device")}>
            <Select value={a.inputId || null} placeholder={t("auto.default")} options={a.inputs.map((d) => ({ value: d.id, label: d.label }))} onChange={(id) => void startInput(id)} />
          </Field>
        )}
        {a.source === "file" && <Button size="sm" icon="folder" onClick={() => file.current?.click()}>{t("auto.pick")}</Button>}
        {a.status === "starting" && <div className="nv-auto-note">{t("auto.starting")}</div>}
        {a.status === "error" && <div className="nv-auto-note is-error" data-tip={a.detail}>{t(a.error ?? "")}</div>}
        {a.status === "on" && <div className="nv-auto-name" data-tip={a.name}>{a.name}</div>}
        {player && a.status === "on" && (
          <div className="nv-auto-player">
            <IconButton icon={a.playing ? "pause" : "play"} tip={t(a.playing ? "auto.pause" : "auto.play")} onClick={togglePlay} />
            <Fader value={a.position} min={0} max={Math.max(1, a.length)} thickness={14} onChange={(v) => seek(v)} />
            <span>{fmt(a.position)}</span>
            <IconButton icon="skip" tip={t("auto.nextTrack")} onClick={() => nextTrack()} />
          </div>
        )}
      </div>
    </Panel>
  );
}

/** spectrum, beat and section */
function Listen() {
  const t = useT();
  const cv = useRef<HTMLCanvasElement>(null), bpm = useRef<HTMLSpanElement>(null), dots = useRef<HTMLDivElement>(null);
  const section = useAuto((s) => (s.report?.signal ? s.report.section : ""));
  const drop = useAuto((s) => Math.ceil(s.report?.dropIn ?? 0));
  const sure = useAuto((s) => s.report?.dropSure ?? false);
  const p = useAuto((s) => Math.round((s.report?.dropP ?? 0) * 10) * 10);
  const kind = useAuto((s) => (s.report?.signal ? s.report.kind : null));
  const conf = useAuto((s) => Math.round((s.report?.confidence ?? 0) * 10) * 10);
  useReport((r) => {
    const c = cv.current;
    if (c) {
      const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio;
      if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
      const g = c.getContext("2d")!;
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, w, h);
      const n = r.bands.length, bw = w / n;
      for (let i = 0; i < n; i++) {
        g.fillStyle = `hsl(${212 - i * 1.5} 80% ${45 + r.bands[i] * 25}%)`;
        const v = r.signal ? Math.max(1.5, r.bands[i] * h) : 1.5;
        g.fillRect(i * bw + 0.5, h - v, bw - 1.5, v);
      }
    }
    if (bpm.current) bpm.current.textContent = r.confidence > 0.12 ? r.bpm.toFixed(1) : "—";
    const ds = dots.current?.children;
    if (ds) for (let i = 0; i < 4; i++) (ds[i] as HTMLElement).className = r.signal && r.beat === i ? (i === 0 ? "is-one" : "is-on") : "";
  });
  return (
    <div className="nv-auto-listen">
      <canvas ref={cv} />
      <div className="nv-auto-tempo" data-tip={t("auto.conf", { n: conf })}>
        <b ref={bpm}>—</b><small>BPM</small>
        <div className="nv-auto-dots" ref={dots}><i /><i /><i /><i /></div>
        <button className="nv-auto-one" data-tip={t("auto.oneTip")} disabled={!section} onPointerDown={() => sendToEngine({ t: "auto.cmd", cmd: "one" })} onKeyDown={(e) => { if (!e.repeat && (e.key === "Enter" || e.key === " ")) sendToEngine({ t: "auto.cmd", cmd: "one" }); }}>1</button>
        <span className={"nv-auto-sec is-" + (section || "none")}>{section ? t("auto.s." + section) : t("auto.noSignal")}</span>
      </div>
      <div className={"nv-auto-drop" + (drop > 0 ? " is-on" : "")}>{drop > 0 ? t(sure ? "auto.dropSure" : "auto.dropIn", { n: drop, p }) : kind ? <span>{t("auto.kind." + kind)}</span> : ""}</div>
    </div>
  );
}

/** what it remembers of the music */
function Memory() {
  const t = useT();
  const learn = useAutoDoc().params.learn;
  const signal = useAuto((s) => s.report?.signal ?? false);
  const state = useAuto((s) => s.report?.memory.state ?? "learning");
  const min = useAuto((s) => Math.round(s.report?.memory.minutes ?? 0));
  const forget = () => void confirmDialog({ title: t("auto.mem.forget"), message: t("auto.mem.forgetMsg"), okLabel: t("auto.mem.forget"), danger: true }).then((ok) => { if (ok) sendToEngine({ t: "auto.forget" }); });
  return (
    <div className="nv-auto-mem">
      <div className="nv-auto-mem-row">
        <Toggle value={learn} label={t("auto.mem.learn")} onChange={(v) => setParams({ learn: v })} />
        <IconButton icon="trash" size={13} tip={t("auto.mem.forget")} onClick={forget} />
      </div>
      <div className={"nv-auto-mem-state is-" + (learn && signal ? state : "off")}>
        {!learn ? t("auto.mem.off") : !signal ? t("auto.mem.idle", { n: min }) : t("auto.mem." + state, { n: min })}
      </div>
    </div>
  );
}

export function AudioPanel() {
  const t = useT();
  return (
    <div className="nv-auto-side">
      <Source />
      <Panel title={t("auto.hears")} icon="speaker" fill>
        <Listen />
        <Memory />
        <div className="nv-auto-meters">
          {AUDIO_KEYS.map((k) => (
            <Meter key={k} label={t("auto.a." + k)} tip={TIPS.includes(k) ? t("auto.ah." + k) : undefined} read={(r) => r.audio[k]} color={COLORS[k] ?? "var(--accent-2)"} />
          ))}
        </div>
      </Panel>
    </div>
  );
}
