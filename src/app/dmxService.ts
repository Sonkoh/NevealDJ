/**
 * DMX output service: pushes the output configuration to the platform when it changes,
 * polls the output status at 1 Hz into `useUi.dmx`, and implements the output panic.
 */
import { platform } from "../platform/index.ts";
import { useApp } from "./store.ts";
import { useUi } from "./uiState.ts";

export function startDmxService(): () => void {
  let lastCfg: unknown = null;
  const configure = () => {
    const dmx = useApp.getState().show.settings.dmx;
    if (dmx === lastCfg) return;
    lastCfg = dmx;
    platform.configureDmx(dmx.outputs, dmx.rate || 40).catch((e: unknown) => console.warn("[dmx] configure failed", e));
  };
  configure();
  const unsub = useApp.subscribe((s, p) => {
    if (s.show.settings.dmx !== p.show.settings.dmx) configure();
  });

  let busy = false;
  const poll = async () => {
    if (busy) return;
    busy = true;
    try {
      const outs = useApp.getState().show.settings.dmx.outputs;
      const st = await platform.dmxStatus();
      const enabled = outs.filter((o) => o.enabled);
      const list = st.map((x) => ({ id: x.id, ok: x.ok, text: x.message, fps: x.fps }));
      const ok = enabled.length > 0 && enabled.every((o) => list.find((x) => x.id === o.id)?.ok);
      useUi.setState({ dmx: { ok, outputs: list, simulated: !platform.isDesktop, raw: st } });
    } catch (e) {
      useUi.setState({ dmx: { ok: false, outputs: [], simulated: !platform.isDesktop, raw: String(e) } });
    } finally {
      busy = false;
    }
  };
  void poll();
  const timer = window.setInterval(poll, 1000);

  const unsubUi = useUi.subscribe((u, pu) => {
    if (u.dmxPanic !== pu.dmxPanic) platform.blackoutAll(u.dmxPanic).catch((e: unknown) => console.warn("[dmx] blackoutAll failed", e));
  });

  return () => {
    unsub();
    unsubUi();
    window.clearInterval(timer);
  };
}

export function setDmxPanic(on: boolean): void {
  useUi.setState({ dmxPanic: on });
}
