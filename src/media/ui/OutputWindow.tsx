/**
 * Fullscreen output window (route `#/output/<outputId>`). Runs its own lightweight compositor of the same
 * sources, driven by the main window's media engine over BroadcastChannel("neveal-media"): snapshot
 * (media items, screen layer configs, outputs) + ~30 Hz packed runtime state, extrapolated locally per frame.
 * Never starts the lighting engine or the visualizer.
 */
import { useEffect, useRef, useState } from "react";
import "../../i18n/media.ts";
import "./media.css";
import { useT } from "../../i18n/index.ts";
import type { MediaItem } from "../../show/types.ts";
import { Compositor, newScreenDraw, type ScreenDraw } from "../Compositor.ts";
import { fxIndex } from "../fx.ts";
import type { Target } from "../gl.ts";
import { MAX_LAYERS, OUTPUT_MAX, type MediaLayerCfg, type ScreenOutputEx } from "../model.ts";
import { fillScreenDraw, MEDIA_CHANNEL, MEDIA_STRIDE, newLayerRt, SCREEN_STRIDE, STATE_HEAD, type ChannelMsg, type LayerRt, type MediaSnapshot } from "../runtime.ts";

interface OutScreen {
  id: string;
  index: number;
  cfg: MediaLayerCfg[];
  fx: number;
  xfade: number;
  layers: LayerRt[];
  draw: ScreenDraw;
  target: Target | null;
}

type Status = "waiting" | "ok" | "missing";

function outputIdFromHash(): string {
  const m = /^#\/output\/([^/?#]+)/.exec(location.hash);
  return m ? decodeURIComponent(m[1]) : "";
}

export default function OutputWindow() {
  const t = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<Status>("waiting");
  const [ident, setIdent] = useState<string | null>(null);

  useEffect(() => {
    const outputId = outputIdFromHash();
    const canvas = ref.current!;
    const prevBody = document.body.style.cssText;
    document.body.style.cssText = "margin:0;background:#000;overflow:hidden;cursor:none";
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: "high-performance" });
    if (!gl) {
      console.error("[media] output: WebGL2 unavailable");
      return;
    }
    const comp = new Compositor(gl);
    let snap: MediaSnapshot | null = null;
    let out: ScreenOutputEx | null = null;
    let screens: OutScreen[] = [];
    let state: Float32Array | null = null;
    let stateRev = -1;
    let recvAt = 0;
    let st: Status = "waiting";
    const setSt = (s: Status) => {
      if (s !== st) {
        st = s;
        setStatus(s);
      }
    };
    const pool = new Map<string, OutScreen>();

    const applySnapshot = (s: MediaSnapshot) => {
      snap = s;
      out = (s.outputs.find((o) => o.id === outputId) as ScreenOutputEx | undefined) ?? null;
      if (!out) {
        setSt("missing");
        screens = [];
        return;
      }
      document.title = "Neveal · " + out.name;
      const next: OutScreen[] = [];
      for (const id of out.screenIds) {
        const index = s.screens.findIndex((x) => x.id === id);
        if (index < 0) continue;
        const sc = s.screens[index];
        let o = pool.get(id);
        if (!o) {
          o = { id, index, cfg: sc.layers, fx: 0, xfade: sc.xfade, layers: Array.from({ length: MAX_LAYERS }, newLayerRt), draw: newScreenDraw(MAX_LAYERS), target: null };
          pool.set(id, o);
        }
        o.index = index;
        o.cfg = sc.layers;
        o.fx = fxIndex(sc.fx);
        o.xfade = sc.xfade || 0.5;
        next.push(o);
      }
      screens = next;
      if (canvas.width !== out.width || canvas.height !== out.height) {
        canvas.width = Math.max(16, Math.min(8192, out.width));
        canvas.height = Math.max(16, Math.min(8192, out.height));
      }
      setSt("ok");
    };

    const ch = new BroadcastChannel(MEDIA_CHANNEL);
    ch.onmessage = (e: MessageEvent<ChannelMsg>) => {
      const m = e.data;
      if (m.t === "snapshot") applySnapshot(m.snap);
      else if (m.t === "state") {
        state = m.data;
        stateRev = m.rev;
        recvAt = performance.now() / 1000;
      } else if (m.t === "identify" && m.outputId === outputId) {
        setIdent(out?.name ?? outputId);
        window.setTimeout(() => setIdent(null), 2500);
      }
    };
    ch.postMessage({ t: "hello", outputId } satisfies ChannelMsg);
    const aliveTimer = window.setInterval(() => ch.postMessage({ t: "alive", outputId } satisfies ChannelMsg), 1000);
    const onUnload = () => ch.postMessage({ t: "bye", outputId } satisfies ChannelMsg);
    window.addEventListener("beforeunload", onUnload);

    const mediaAt = (i: number): MediaItem | null => (i >= 0 && snap && i < snap.media.length ? snap.media[i] : null);
    const FULL: [number, number, number, number] = [0, 0, 1, 1];

    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const now = performance.now() / 1000;
      comp.clearCanvas();
      if (!snap || !out || !out.enabled || !state || stateRev !== snap.rev) return;
      const d = state;
      const el = Math.min(0.5, now - recvAt);
      const bpm = d[2] || 120;
      comp.setFrame(d[0] + el, d[1] + (el * bpm) / 60);
      // video sync
      const mo = STATE_HEAD + snap.screens.length * SCREEN_STRIDE;
      for (let i = 0; i < snap.media.length; i++) {
        const it = snap.media[i];
        if (it.kind !== "video") continue;
        const rate = d[mo + i * MEDIA_STRIDE + 1];
        if (rate <= 0) continue;
        const v = comp.sources.video(it, now);
        if (v) comp.sources.syncVideo(v, d[mo + i * MEDIA_STRIDE] + el * rate);
      }
      const cw = canvas.width;
      const chh = canvas.height;
      for (let s = 0; s < screens.length; s++) {
        const o = screens[s];
        const b = STATE_HEAD + o.index * SCREEN_STRIDE;
        const speed = d[b + 5];
        for (let l = 0; l < MAX_LAYERS; l++) {
          const L = o.layers[l];
          const q = b + 6 + l * 5;
          L.cur = mediaAt(d[q]);
          L.curT = d[q + 1] + el * speed;
          L.prev = mediaAt(d[q + 2]);
          L.prevT = d[q + 3] + el * speed;
          L.x = Math.min(1, d[q + 4] + el / o.xfade);
          L.restart = false;
        }
        const [rx, ry, rw, rh] = out.rects?.[o.id] ?? FULL; // rects are resolved by the main window
        const pw = Math.max(1, Math.min(OUTPUT_MAX, Math.round(rw * cw)));
        const ph = Math.max(1, Math.min(OUTPUT_MAX, Math.round(rh * chh)));
        fillScreenDraw(o.draw, pw, ph, o.cfg, o.layers, d[b], d[b + 1], d[b + 2], d[b + 3], speed, o.fx, d[b + 4]);
        if (!o.target) o.target = comp.createTarget(pw, ph);
        comp.renderScreen(o.draw, o.target);
        comp.drawToCanvas(o.target, Math.round(rx * cw), Math.round(ry * chh), pw, ph);
      }
    };
    raf = requestAnimationFrame(frame);
    const houseTimer = window.setInterval(() => comp.sources.housekeeping(performance.now() / 1000, snap ? new Set(snap.media.map((m) => m.id)) : null), 2000);

    return () => {
      cancelAnimationFrame(raf);
      clearInterval(aliveTimer);
      clearInterval(houseTimer);
      window.removeEventListener("beforeunload", onUnload);
      onUnload();
      ch.close();
      for (const o of pool.values()) if (o.target) comp.deleteTarget(o.target);
      comp.dispose();
      document.body.style.cssText = prevBody;
    };
  }, []);

  return (
    <div className="nv-media-output">
      <canvas ref={ref} className="nv-media-output-canvas" width={1920} height={1080} />
      {status !== "ok" && <div className="nv-media-output-msg">{status === "missing" ? t("media.noOutput") : t("media.waiting")}</div>}
      {ident && <div className="nv-media-output-ident">{ident}</div>}
    </div>
  );
}
