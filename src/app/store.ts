/**
 * Central app store (zustand). CORE API (stable, used by every module):
 *
 *   useApp(selector)                 React hook
 *   useApp.getState().show           current Show document (immutable)
 *   useApp.getState().updateShow(fn, label?, opts?)  replace show with fn(show); pushes undo history
 *                                    unless opts.history === false (use for live drags; then commit once)
 *   undo() / redo()
 *   selection: { fixtures: string[] (ordered = selection order), stage: string[] }
 *   setSelection(sel)
 *
 * Modules may add their own slices in their own files with separate zustand stores if they need
 * high-frequency state (e.g. live values) to avoid re-rendering the whole app.
 */
import { create } from "zustand";
import type { Show } from "../show/types.ts";
import { createEmptyShow } from "../show/defaults.ts";

export interface Selection {
  fixtures: string[];
  stage: string[];
}

export type Workspace = "build" | "program" | "show" | "media" | "patch" | "settings" | "auto";

interface HistoryEntry {
  show: Show;
  label: string;
}

export interface AppState {
  show: Show;
  /** file path of the current show (desktop) */
  filePath: string | null;
  dirty: boolean;
  past: HistoryEntry[];
  future: HistoryEntry[];
  selection: Selection;
  workspace: Workspace;

  updateShow(fn: (s: Show) => Show, label?: string, opts?: { history?: boolean }): void;
  /** replace whole show (open file / new show): clears history */
  loadShow(show: Show, filePath?: string | null): void;
  undo(): void;
  redo(): void;
  setSelection(sel: Partial<Selection>): void;
  setWorkspace(w: Workspace): void;
  markSaved(filePath: string | null): void;
}

const HISTORY_LIMIT = 200;

/**
 * The planner draft (room, equipment list) is not undoable: undo / redo only restores what the
 * planner had placed in the scene at that point.
 */
function keepPlan(target0: Show, current: Show): Show {
  // the same goes for Autoshow (controls and learned scenes)
  const target = target0.autoshow === current.autoshow ? target0 : { ...target0, autoshow: current.autoshow };
  if (!current.planner || target.planner === current.planner) return target;
  const was = target.planner?.applied;
  const now = current.planner.applied;
  if (!was && !now) return { ...target, planner: current.planner };
  // ids that do not exist in the restored scene are ignored when a proposal is applied again
  const applied = { template: "frontal" as const, stage: [], groups: {}, ...was, fixtures: { ...now?.fixtures, ...was?.fixtures } };
  return { ...target, planner: { ...current.planner, applied } };
}

export const useApp = create<AppState>((set, get) => ({
  show: createEmptyShow(),
  filePath: null,
  dirty: false,
  past: [],
  future: [],
  selection: { fixtures: [], stage: [] },
  workspace: "build",

  updateShow(fn, label = "edit", opts) {
    const prev = get().show;
    const next = fn(prev);
    if (next === prev) return;
    if (opts?.history === false) {
      set({ show: next, dirty: true });
      return;
    }
    const past = get().past.concat({ show: prev, label });
    if (past.length > HISTORY_LIMIT) past.shift();
    set({ show: next, past, future: [], dirty: true });
  },

  loadShow(show, filePath = null) {
    set({ show, filePath, dirty: false, past: [], future: [], selection: { fixtures: [], stage: [] } });
  },

  undo() {
    const { past, show, future } = get();
    const entry = past[past.length - 1];
    if (!entry) return;
    set({ show: keepPlan(entry.show, show), past: past.slice(0, -1), future: [{ show, label: entry.label }, ...future], dirty: true });
  },

  redo() {
    const { past, show, future } = get();
    const entry = future[0];
    if (!entry) return;
    set({ show: keepPlan(entry.show, show), future: future.slice(1), past: past.concat({ show, label: entry.label }), dirty: true });
  },

  setSelection(sel) {
    const cur = get().selection;
    set({ selection: { fixtures: sel.fixtures ?? cur.fixtures, stage: sel.stage ?? cur.stage } });
  },

  setWorkspace(w) {
    set({ workspace: w });
  },

  markSaved(filePath) {
    set({ filePath, dirty: false });
  },
}));
