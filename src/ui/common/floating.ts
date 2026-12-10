/**
 * Floating windows: any registered panel can be popped out into a draggable / resizable in-app
 * window. Positions, sizes and open state persist in localStorage.
 *
 *   registerPanel({ id: "patch.dmxMonitor", titleKey: "patch.dmxMonitor", component: DmxMonitor })
 *   openFloating("patch.dmxMonitor")  /  closeFloating(id)  /  useFloating(s => s.wins[id]?.open)
 *   <DockSlot panelId="..."/>  renders the panel docked (with a pop-out button) or a placeholder when floating.
 */
import type { FC } from "react";
import { create } from "zustand";

export interface PanelDef {
  id: string;
  /** i18n key of the window title */
  titleKey: string;
  icon?: string;
  component: FC;
  defaultSize?: { w: number; h: number };
  /** listed in the "Windows" menu of the top bar (default true) */
  listed?: boolean;
}

export interface WinState {
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  open: boolean;
}

const LS_KEY = "neveal.floating";

interface FloatingState {
  wins: Record<string, WinState>;
  /** bumps when the panel registry changes */
  regVersion: number;
  zTop: number;
  open(id: string): void;
  close(id: string): void;
  toggle(id: string): void;
  focus(id: string): void;
  setRect(id: string, r: Partial<Pick<WinState, "x" | "y" | "w" | "h">>, persist?: boolean): void;
}

const registry = new Map<string, PanelDef>();

function load(): Record<string, WinState> {
  try {
    const raw = globalThis.localStorage?.getItem(LS_KEY);
    if (raw) return JSON.parse(raw) as Record<string, WinState>;
  } catch {
    /* ignore */
  }
  return {};
}

function save(wins: Record<string, WinState>) {
  try {
    globalThis.localStorage?.setItem(LS_KEY, JSON.stringify(wins));
  } catch {
    /* ignore */
  }
}

function initialRect(id: string, n: number): WinState {
  const def = registry.get(id)?.defaultSize ?? { w: 520, h: 380 };
  const W = globalThis.innerWidth || 1600;
  const H = globalThis.innerHeight || 900;
  return { x: Math.max(20, Math.round((W - def.w) / 2) + n * 24), y: Math.max(60, Math.round((H - def.h) / 3) + n * 24), w: def.w, h: def.h, z: 1, open: false };
}

export const useFloating = create<FloatingState>((set, get) => {
  const wins = load();
  let zTop = 1;
  for (const k in wins) zTop = Math.max(zTop, wins[k].z || 1);
  return {
    wins,
    regVersion: 0,
    zTop,
    open(id) {
      const s = get();
      const cur = s.wins[id] ?? initialRect(id, Object.values(s.wins).filter((w) => w.open).length);
      const z = s.zTop + 1;
      const W = globalThis.innerWidth || 1600;
      const H = globalThis.innerHeight || 900;
      const x = Math.min(Math.max(0, cur.x), Math.max(0, W - 120));
      const y = Math.min(Math.max(40, cur.y), Math.max(40, H - 60));
      const next = { ...s.wins, [id]: { ...cur, x, y, open: true, z } };
      set({ wins: next, zTop: z });
      save(next);
    },
    close(id) {
      const s = get();
      const cur = s.wins[id];
      if (!cur) return;
      const next = { ...s.wins, [id]: { ...cur, open: false } };
      set({ wins: next });
      save(next);
    },
    toggle(id) {
      if (get().wins[id]?.open) get().close(id);
      else get().open(id);
    },
    focus(id) {
      const s = get();
      const cur = s.wins[id];
      if (!cur || cur.z === s.zTop) return;
      const z = s.zTop + 1;
      set({ wins: { ...s.wins, [id]: { ...cur, z } }, zTop: z });
    },
    setRect(id, r, persist = true) {
      const s = get();
      const cur = s.wins[id];
      if (!cur) return;
      const next = { ...s.wins, [id]: { ...cur, ...r } };
      set({ wins: next });
      if (persist) save(next);
    },
  };
});

export function registerPanel(def: PanelDef): void {
  registry.set(def.id, def);
  useFloating.setState((s) => ({ regVersion: s.regVersion + 1 }));
}
export function getPanel(id: string): PanelDef | undefined {
  return registry.get(id);
}
export function getPanels(): PanelDef[] {
  return [...registry.values()];
}
export const openFloating = (id: string): void => useFloating.getState().open(id);
export const closeFloating = (id: string): void => useFloating.getState().close(id);
export const toggleFloating = (id: string): void => useFloating.getState().toggle(id);
