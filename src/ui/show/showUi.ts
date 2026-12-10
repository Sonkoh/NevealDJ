import { create } from "zustand";
import { sendToEngine, useLive } from "../../app/engineBridge.ts";
import type { PlaybackStatus } from "../../engine/protocol.ts";
import { useApp } from "../../app/store.ts";
import { useProgrammer } from "../../app/programmer.ts";
import { presetAttrs } from "../../app/cues.ts";
import type { LauncherCell } from "../../show/types.ts";
import { getTemplates } from "../program/model/templates.ts";
import { t } from "../../i18n/index.ts";

const LS = "neveal.show.ui";
interface Persisted { slots: number; rows: number; cols: number }
function load(): Persisted {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(LS) ?? "{}") as Partial<Persisted>;
    return { slots: v.slots ?? 10, rows: v.rows ?? 8, cols: v.cols ?? 8 };
  } catch {
    return { slots: 10, rows: 8, cols: 8 };
  }
}

interface ShowUi extends Persisted {
  page: number;
  launcherEdit: boolean;
  /** local fader levels while the engine has not reported one (cuelistId -> 0..1) */
  levels: Record<string, number>;
  /** preset cells currently applied ("row,col") */
  activePresets: Record<string, boolean>;
}

export const useShowUi = create<ShowUi>(() => ({ ...load(), page: 1, launcherEdit: false, levels: {}, activePresets: {} }));
useShowUi.subscribe((s, p) => {
  if (s.slots !== p.slots || s.rows !== p.rows || s.cols !== p.cols) {
    globalThis.localStorage?.setItem(LS, JSON.stringify({ slots: s.slots, rows: s.rows, cols: s.cols }));
  }
});

export function usePlayback(cuelistId: string | null | undefined): PlaybackStatus | undefined {
  return useLive((s) => (cuelistId ? s.playbacks.find((p) => p.cuelistId === cuelistId) : undefined));
}
export function playbackOf(cuelistId: string): PlaybackStatus | undefined {
  return useLive.getState().playbacks.find((p) => p.cuelistId === cuelistId);
}

export const pb = {
  go: (id: string) => sendToEngine({ t: "pb.go", cuelistId: id }),
  back: (id: string) => sendToEngine({ t: "pb.back", cuelistId: id }),
  off: (id: string) => sendToEngine({ t: "pb.off", cuelistId: id }),
  pause: (id: string) => sendToEngine({ t: "pb.pause", cuelistId: id }),
  goto: (id: string, cueIndex: number, fade?: number) => sendToEngine({ t: "pb.goto", cuelistId: id, cueIndex, fade }),
  flash: (id: string, down: boolean) => sendToEngine({ t: "pb.flash", cuelistId: id, down }),
  fader: (id: string, level: number) => {
    useShowUi.setState((s) => ({ levels: { ...s.levels, [id]: level } }));
    sendToEngine({ t: "pb.fader", cuelistId: id, level });
  },
  offAll: () => sendToEngine({ t: "pb.offAll" }),
};

export function faderLevel(id: string, status: PlaybackStatus | undefined, levels: Record<string, number>): number {
  return levels[id] ?? status?.level ?? 1;
}

// ------------------------------------------------------------------ launcher

export const cellKey = (c: { row: number; col: number }): string => c.row + "," + c.col;

function cellTargets(groupId?: string): string[] {
  const st = useApp.getState();
  if (groupId) return st.show.groups.find((g) => g.id === groupId)?.fixtureIds ?? [];
  return st.selection.fixtures;
}

export function isCellActive(cell: LauncherCell, playbacks: PlaybackStatus[], effectIds: Set<string>, activePresets: Record<string, boolean>): boolean {
  const a = cell.action;
  if (a.kind === "cuelist") return !!playbacks.find((p) => p.cuelistId === a.cuelistId)?.active;
  if (a.kind === "effect") return effectIds.has(a.effect.id);
  return !!activePresets[cellKey(cell)];
}

/** fire a launcher cell (press = down true; flash cells also get the release) */
export function fireCell(cell: LauncherCell, down: boolean): void {
  const a = cell.action;
  if (a.kind === "cuelist") {
    if (a.mode === "flash") { pb.flash(a.cuelistId, down); return; }
    if (!down) return;
    if (a.mode === "go") { pb.go(a.cuelistId); return; }
    if (playbackOf(a.cuelistId)?.active) pb.off(a.cuelistId);
    else pb.go(a.cuelistId);
    return;
  }
  if (!down) return;
  const prog = useProgrammer.getState();
  if (a.kind === "effect") {
    if (prog.effects.some((e) => e.id === a.effect.id)) prog.removeEffect(a.effect.id);
    else {
      let eff = structuredClone(a.effect);
      if (!eff.fixtureIds.length) {
        const ids = useApp.getState().selection.fixtures;
        const tp = getTemplates().find((x) => x.id === eff.templateId);
        eff = tp && ids.length ? { ...tp.make(ids), id: eff.id, name: eff.name } : { ...eff, fixtureIds: ids };
      }
      prog.addEffect({ ...eff, name: t(eff.name) });
    }
    return;
  }
  const preset = useApp.getState().show.presets.find((p) => p.id === a.presetId);
  if (!preset) return;
  const key = cellKey(cell);
  const ids = cellTargets(a.groupId);
  const active = !!useShowUi.getState().activePresets[key];
  if (active) {
    prog.releaseAttrs(presetAttrs(preset.family) ?? [], { fixtureIds: ids, elements: null });
  } else {
    prog.applyPreset(preset, { fixtureIds: ids, elements: null });
  }
  useShowUi.setState((s) => ({ activePresets: { ...s.activePresets, [key]: !active } }));
}
