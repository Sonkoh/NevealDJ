/**
 * Global keyboard shortcuts (shell). Workspace-specific keys (programmer H/C/Space, builder V/G/R)
 * live in their modules. Ignored while typing in inputs.
 */
import { useApp, type Workspace } from "./store.ts";
import { newShow, openShow, saveShow } from "./fileOps.ts";
import { clearSelection, deleteSelection, duplicateSelection, selectAllScene } from "./sceneOps.ts";
import { cancelLive } from "./edit.ts";

export const WORKSPACE_ORDER: Workspace[] = ["build", "patch", "program", "show", "auto", "media", "settings"];

/** handlers that may consume Escape first (e.g. a pending placement tool). Return true if handled. */
const escHandlers = new Set<() => boolean>();
export function onEscape(fn: () => boolean): () => void {
  escHandlers.add(fn);
  return () => escHandlers.delete(fn);
}

export function isTypingTarget(el: EventTarget | null): boolean {
  const e = el as HTMLElement | null;
  if (!e || !e.tagName) return false;
  const tag = e.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (e as HTMLInputElement).type;
    return !["checkbox", "radio", "range", "button", "color"].includes(type);
  }
  return e.isContentEditable;
}

export interface ShortcutInfo {
  keys: string;
  /** i18n key */
  label: string;
  group: "file" | "edit" | "view" | "build" | "camera";
}

/** reference list for the settings page (includes module keys handled elsewhere) */
export const SHORTCUTS: ShortcutInfo[] = [
  { keys: "Ctrl+N", label: "file.new", group: "file" },
  { keys: "Ctrl+O", label: "file.open", group: "file" },
  { keys: "Ctrl+S", label: "file.save", group: "file" },
  { keys: "Ctrl+Shift+S", label: "file.saveAs", group: "file" },
  { keys: "Ctrl+Z", label: "edit.undo", group: "edit" },
  { keys: "Ctrl+Y / Ctrl+Shift+Z", label: "edit.redo", group: "edit" },
  { keys: "Ctrl+A", label: "edit.selectAll", group: "edit" },
  { keys: "Esc", label: "edit.deselect", group: "edit" },
  { keys: "Del", label: "edit.delete", group: "edit" },
  { keys: "Ctrl+D", label: "edit.duplicate", group: "edit" },
  { keys: "F1 … F7", label: "shortcut.workspaces", group: "view" },
  { keys: "V", label: "build.tool.select", group: "build" },
  { keys: "G", label: "build.tool.move", group: "build" },
  { keys: "R", label: "build.tool.rotate", group: "build" },
  { keys: "N", label: "build.snap", group: "build" },
  { keys: "RMB + W A S D", label: "shortcut.fly", group: "camera" },
  { keys: "RMB + Q / E", label: "shortcut.flyUpDown", group: "camera" },
  { keys: "Shift", label: "shortcut.fast", group: "camera" },
  { keys: "1 / 3 / 7 / 0", label: "shortcut.camPresets", group: "camera" },
];

export function startShortcuts(): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return;
    const typing = isTypingTarget(e.target);
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const st = useApp.getState();

    // function keys work everywhere (also block browser F1 help / F5 reload)
    if (/^F[1-7]$/.test(e.key) && !ctrl && !e.altKey) {
      e.preventDefault();
      st.setWorkspace(WORKSPACE_ORDER[Number(e.key.slice(1)) - 1]);
      return;
    }
    if (ctrl && k === "s") {
      e.preventDefault();
      void saveShow(e.shiftKey);
      return;
    }
    if (ctrl && k === "o") {
      e.preventDefault();
      void openShow();
      return;
    }
    if (ctrl && k === "n") {
      e.preventDefault();
      void newShow();
      return;
    }
    if (typing) return;

    if (ctrl && k === "z") {
      e.preventDefault();
      cancelLive();
      if (e.shiftKey) st.redo();
      else st.undo();
      return;
    }
    if (ctrl && k === "y") {
      e.preventDefault();
      cancelLive();
      st.redo();
      return;
    }
    if (ctrl && k === "a") {
      e.preventDefault();
      selectAllScene(st.workspace === "build");
      return;
    }
    if (ctrl && k === "d") {
      e.preventDefault();
      if (st.workspace === "build" || st.workspace === "patch") duplicateSelection();
      return;
    }
    if ((e.key === "Delete" || (e.key === "Backspace" && ctrl)) && (st.workspace === "build" || st.workspace === "patch")) {
      e.preventDefault();
      deleteSelection();
      return;
    }
    if (e.key === "Escape") {
      for (const h of [...escHandlers].reverse()) if (h()) return;
      clearSelection();
    }
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
