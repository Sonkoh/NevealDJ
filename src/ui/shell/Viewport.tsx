import { useEffect, useRef } from "react";
import type { Visualizer } from "../../viz/api.ts";
import { setViz, vizEventForwarder } from "../../app/vizBridge.ts";
import { attachViz } from "../../app/vizSync.ts";
import { useUi } from "../../app/uiState.ts";
import { useT } from "../../i18n/index.ts";
import { Icon } from "../common/icons.tsx";

export const DND_MIME = "application/x-neveal-item";

type DropHandler = (payload: string, clientX: number, clientY: number) => void;
let dropHandler: DropHandler | null = null;
/** the builder registers what happens when a palette item is dropped on the viewport */
export function setViewportDropHandler(fn: DropHandler | null): void {
  dropHandler = fn;
}

/**
 * The single persistent 3D viewport. Created once for the app lifetime (never unmounted: hidden
 * workspaces only cover it).
 */
export function Viewport() {
  const t = useT();
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const status = useUi((s) => s.viz);
  const error = useUi((s) => s.vizError);

  useEffect(() => {
    const canvas = canvasRef.current!;
    let viz: Visualizer | null = null;
    let detach: (() => void) | null = null;
    let disposed = false;
    import("../../viz/Visualizer.ts")
      .then((m) => {
        if (disposed) return;
        try {
          viz = m.createVisualizer(canvas, vizEventForwarder);
          setViz(viz);
          detach = attachViz(viz);
          useUi.setState({ viz: "ok", vizError: undefined });
        } catch (e) {
          console.error("[viewport] createVisualizer failed", e);
          useUi.setState({ viz: "error", vizError: e instanceof Error ? e.message : String(e) });
        }
      })
      .catch((e: unknown) => {
        console.warn("[viewport] visualizer module unavailable", e);
        useUi.setState({ viz: "missing", vizError: e instanceof Error ? e.message : String(e) });
      });
    const ro = new ResizeObserver(() => {
      try {
        viz?.resize();
      } catch (e) {
        console.error(e);
      }
    });
    ro.observe(hostRef.current!);
    return () => {
      disposed = true;
      ro.disconnect();
      detach?.();
      if (viz) {
        setViz(null);
        viz.dispose();
      }
    };
  }, []);

  return (
    <div
      ref={hostRef}
      className="nv-viewport"
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DND_MIME)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(e) => {
        const payload = e.dataTransfer.getData(DND_MIME);
        if (!payload) return;
        e.preventDefault();
        dropHandler?.(payload, e.clientX, e.clientY);
      }}
    >
      <canvas ref={canvasRef} className="nv-viewport-canvas" tabIndex={-1} />
      {status !== "ok" && (
        <div className="nv-viewport-status">
          {status === "loading" ? (
            <>
              <div className="nv-spinner" />
              <span>{t("viewport.loading")}</span>
            </>
          ) : (
            <>
              <Icon name="warning" size={22} />
              <strong>{t(status === "missing" ? "viewport.missing" : "viewport.error")}</strong>
              {error && <code>{error}</code>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
