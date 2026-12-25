import { useEffect, useMemo, useRef, useState } from "react";
import { answer, forgetEverything, laserCheck, runShow, setParams, setScenes, useAuto, useAutoDoc } from "../../app/autoshow.ts";
import { sendToEngine } from "../../app/engineBridge.ts";
import { holdBlackout, holdWhite } from "../../app/uiState.ts";
import { useApp } from "../../app/store.ts";
import { BOOK, storyOf } from "../../auto/cues.ts";
import { SHOW_KEYS, type AutoParams, type Knob, type Scene, type ShowKey, type Suggestion } from "../../auto/types.ts";
import { useT } from "../../i18n/index.ts";
import { Button, confirmDialog, Icon, IconButton } from "../common/index.ts";
import { Meter, useReport } from "./Meter.tsx";
import { PauseButton, SceneFader } from "./SceneFader.tsx";

const HINT: ShowKey[] = ["arc", "reserve", "fatigue", "darkness", "room", "variety"];
const SEC_COLOR = ["#3a3a3c", "#5b7a99", "#3f7f55", "#b8791f", "#c2375a", "#6b56b0"];

/** dark, or white, while it is pressed (mouse, touch, or Space / Enter with the focus on it) */
function Hold({ kind, act }: { kind: "black" | "white"; act: (on: boolean) => void }) {
  const t = useT();
  const [on, setOn] = useState(false);
  const hold = (v: boolean) => { setOn(v); act(v); };
  useEffect(() => {
    // never leave the room like that if the release is lost
    const off = () => { setOn(false); act(false); };
    window.addEventListener("blur", off);
    return () => { window.removeEventListener("blur", off); off(); };
  }, [act]);
  const key = (e: React.KeyboardEvent, v: boolean) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); if (!e.repeat) hold(v); } };
  return (
    <button type="button" className={"nv-auto-hold is-" + kind + (on ? " is-on" : "")} aria-pressed={on} data-tip={t(`auto.${kind}Tip`)}
      onPointerDown={(e) => { if (e.button !== 0) return; hold(true); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onLostPointerCapture={() => hold(false)}
      onKeyDown={(e) => key(e, true)} onKeyUp={(e) => key(e, false)} onBlur={() => hold(false)} onContextMenu={(e) => e.preventDefault()}>
      {t("auto." + kind)}
    </button>
  );
}

function Transport() {
  const t = useT();
  const running = useAuto((s) => s.running);
  const has = useApp((s) => s.show.fixtures.length > 0);
  const look = useAuto((s) => s.report?.look ?? "");
  const scene = useAuto((s) => (s.running && s.report?.running ? s.report.scene : null));
  const recalled = useAuto((s) => !!s.report?.recalled);
  const riff = useAuto((s) => !!s.report?.riff);
  const locked = useAuto((s) => !!s.report?.locked);
  const paused = useAuto((s) => !!s.report?.paused);
  const melt = useAuto((s) => !!s.report?.melt);
  const few = useAuto((s) => s.report?.few ?? 0);
  const clap = useAuto((s) => !!s.report?.clapping);
  const moment = useAuto((s) => s.report?.moment ?? "warmup");
  const time = useAuto((s) => Math.floor(s.report?.elapsed ?? 0));
  const drops = useAuto((s) => s.report?.drops ?? 0);
  const palette = useAuto((s) => s.report?.palette);
  const clock = (time >= 3600 ? Math.floor(time / 3600) + ":" : "") + String(Math.floor(time / 60) % 60).padStart(2, "0") + ":" + String(time % 60).padStart(2, "0");
  const cmd = (c: "hit" | "next" | "like" | "dislike" | "lock" | "unlock") => sendToEngine({ t: "auto.cmd", cmd: c });
  return (
    <div className="nv-auto-transport">
      <Button variant={running ? "danger" : "primary"} size="md" icon={running ? "stop" : "play"} disabled={!running && !has} onClick={() => runShow(!running)}>
        {t(running ? "auto.stop" : "auto.start")}
      </Button>
      {running ? (
        <>
          <div className="nv-auto-clock"><b>{clock}</b><span>{t("auto.m." + moment)} · {t("auto.drops")}: {drops}</span></div>
          <div className="nv-auto-holds"><Hold kind="black" act={holdBlackout} /><Hold kind="white" act={holdWhite} /></div>
          <PauseButton />
          <Button size="sm" className="nv-auto-lock" icon={locked ? "lock" : "unlock"} active={locked} aria-pressed={locked} tip={t("auto.lockTip")} onClick={() => cmd(locked ? "unlock" : "lock")}>
            {t(locked ? "auto.locked" : "auto.lock")}
          </Button>
          <div className="nv-auto-btns">
            <Button size="sm" icon="zap" tip={t("auto.hitTip")} onClick={() => cmd("hit")}>{t("auto.hit")}</Button>
            <Button size="sm" icon="refresh" disabled={paused} tip={t("auto.nextTip")} onClick={() => cmd("next")}>{t("auto.next")}</Button>
            <Button size="sm" icon="heart" tip={t("auto.likeTip")} onClick={() => cmd("like")}>{t("auto.like")}</Button>
            <Button size="sm" icon="x" tip={t("auto.dislikeTip")} onClick={() => cmd("dislike")}>{t("auto.dislike")}</Button>
          </div>
          {scene && (
            <div className="nv-auto-now">
              <span className="nv-auto-pal">{palette?.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
              <span className="nv-auto-nowname">{paused ? t("auto.paused") : clap ? t("auto.clapNow") : few > 0 ? t("auto.fewNow") : melt ? t("auto.meltNow") : riff ? t("auto.riffNow") : look ? t("auto.k." + look) : <>{t("auto.d." + scene.dim)}, {t("auto.f." + scene.form)}</>}</span>
              <small>{t(recalled ? "auto.recalled" : "auto.invented")}</small>
            </div>
          )}
        </>
      ) : (
        <div className="nv-auto-note">{has ? t("auto.startHint") : <><b>{t("auto.noRig")}.</b> {t("auto.noRigBody")}</>}</div>
      )}
    </div>
  );
}

function State() {
  const t = useT();
  const cv = useRef<HTMLCanvasElement>(null);
  const last = useRef(-1);
  useReport((r) => {
    const c = cv.current, sec = Math.floor(r.elapsed);
    if (!c || (sec === last.current && c.width > 0 && r.running)) return;
    last.current = sec;
    const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio;
    c.width = Math.round(w * d); c.height = Math.round(h * d);
    const g = c.getContext("2d")!;
    g.scale(d, d);
    const n = r.history.length / 3, x = (i: number) => (i / (n - 1)) * w;
    let first = 0;
    while (first < n && r.history[first * 3] === 0) first++;
    for (let i = first; i < n; i++) { g.fillStyle = SEC_COLOR[r.history[i * 3 + 2]] ?? SEC_COLOR[0]; g.fillRect(x(i) - w / n / 2, h - 4, w / n + 1, 4); }
    const line = (k: number, col: string) => {
      g.beginPath();
      for (let i = first; i < n; i++) g.lineTo(x(i), 3 + (1 - r.history[i * 3 + k]) * (h - 11));
      g.strokeStyle = col; g.lineWidth = 1.5; g.lineJoin = "round"; g.stroke();
    };
    line(1, "#8b8b93");
    line(0, "#ff9f0a");
  });
  return (
    <div className="nv-auto-box">
      <h4>{t("auto.showState")}</h4>
      <canvas ref={cv} className="nv-auto-graph" data-tip={t("auto.graph")} />
      <div className="nv-auto-meters is-two">
        {SHOW_KEYS.map((k) => (
          <Meter key={k} label={t("auto.w." + k)} tip={HINT.includes(k) ? t("auto.wh." + k) : undefined} read={(r) => r.show[k]} color={k === "fatigue" ? "var(--fam-color)" : k === "darkness" ? "#8b8b93" : "var(--fam-gobo)"} />
        ))}
      </div>
    </div>
  );
}

function change(t: ReturnType<typeof useT>, p: AutoParams, s: Suggestion): string {
  return Object.entries(s.change ?? {}).map(([k, v]) => {
    if (k === "moment") return t("auto.moment") + ": " + t("auto.m." + v);
    if (k === "palette") return t("auto.palette") + ": " + t("auto.p." + v);
    return `${t("auto.k." + k)} ${Math.round(p[k as Knob] * 100)} → ${Math.round((v as number) * 100)}%`;
  }).join(" · ");
}

function Suggestions() {
  const t = useT();
  const p = useAutoDoc().params;
  const running = useAuto((s) => s.running);
  const ids = useAuto((s) => s.report?.suggestions.map((x) => x.id).join() ?? "");
  const list = ids && running ? (useAuto.getState().report?.suggestions ?? []) : [];
  const stage = useApp((s) => s.show.stage), fixtures = useApp((s) => s.show.fixtures), profiles = useApp((s) => s.show.profiles);
  const lasers = useMemo(() => laserCheck({ stage, fixtures, profiles }).count, [stage, fixtures, profiles]);
  const [noLasers, setNoLasers] = useState(false);
  const ask = lasers > 0 && !p.roles.lasers && !noLasers, count = list.length + (ask ? 1 : 0);
  return (
    <div className="nv-auto-box">
      <h4>{t("auto.sugs")}{count > 0 && <em>{count}</em>}</h4>
      <div className="nv-auto-scroll">
        {!count && <div className="nv-auto-note">{t("auto.sugsEmpty")}</div>}
        {ask && (
          <div className="nv-auto-sug is-alert" role="status">
            <Icon name="laser" size={15} />
            <div>
              <p>{t("auto.laserAsk", { n: lasers })}</p>
              <div className="nv-auto-sug-row">
                <Button size="sm" variant="primary" onClick={() => setParams({ roles: { ...p.roles, lasers: true } })}>{t("auto.laserUse")}</Button>
                <Button size="sm" onClick={() => setNoLasers(true)}>{t("auto.dismiss")}</Button>
              </div>
            </div>
          </div>
        )}
        {list.map((s) => (
          <div key={s.id} className={"nv-auto-sug is-" + s.level} role="status">
            <Icon name={s.level === "alert" ? "warning" : s.level === "info" ? "info" : "bulb"} size={15} />
            <div>
              <p>{t("auto.x." + s.id, s.args)}</p>
              <div className="nv-auto-sug-row">
                {s.change && <Button size="sm" variant="primary" onClick={() => answer(s, true)}>{t("auto.apply")}</Button>}
                <Button size="sm" onClick={() => answer(s, false)}>{t("auto.dismiss")}</Button>
                {s.change && <span>{change(t, p, s)}</span>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Scenes() {
  const t = useT();
  const { scenes, taste } = useAutoDoc();
  const now = useAuto((s) => (s.running ? s.report?.sceneId : ""));
  const running = useAuto((s) => s.running);
  const edit = (id: string, fn: (s: Scene) => Scene | null) => setScenes((l) => l.flatMap((s) => { const r = s.id === id ? fn(s) : s; return r ? [r] : []; }));
  return (
    <div className="nv-auto-box">
      <h4>
        {t("auto.scenes")}
        {(scenes.length > 0 || taste) && (
          <IconButton icon="trash" size={13} tip={t("auto.forget")} onClick={() => void confirmDialog({ title: t("auto.forget"), message: t("auto.forgetMsg"), okLabel: t("auto.forget"), danger: true }).then((ok) => { if (ok) forgetEverything(); })} />
        )}
      </h4>
      <div className="nv-auto-scroll">
        {!scenes.length && <div className="nv-auto-note">{t("auto.scenesEmpty")}</div>}
        {scenes.map((s) => (
          <div key={s.id} className={"nv-auto-scene" + (s.id === now ? " is-now" : "")}>
            <button type="button" disabled={!running} onClick={() => sendToEngine({ t: "auto.scene", id: s.id })}>
              <i className={"nv-auto-sec is-" + s.section}>{t("auto.s." + s.section)}</i>
              <span>{BOOK[s.section][storyOf(s)].slice(0, 2).map((k) => t("auto.k." + k)).join(", ")}</span>
            </button>
            <IconButton icon="star" size={13} active={!!s.pinned} tip={t(s.pinned ? "auto.unpin" : "auto.pin")} onClick={() => edit(s.id, (k) => ({ ...k, pinned: !k.pinned }))} />
            <IconButton icon="x" size={13} tip={t("auto.del")} onClick={() => edit(s.id, () => null)} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function LiveBar() {
  return (
    <div className="nv-auto-live">
      <div className="nv-auto-first"><SceneFader /><Transport /></div>
      <State />
      <Suggestions />
      <Scenes />
    </div>
  );
}
