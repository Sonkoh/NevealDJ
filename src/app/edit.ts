/**
 * Live-edit helper on top of the core store: continuous edits (scrubbing a number, dragging a fader)
 * update the show without history ("live"), and the final "commit" pushes ONE undo entry whose
 * previous state is the show before the drag started.
 */
import { useApp } from "./store.ts";
import type { Show } from "../show/types.ts";
import type { EditPhase } from "../ui/common/NumberField.tsx";

let liveBase: Show | null = null;
const HISTORY_LIMIT = 200;

export function editShow(fn: (s: Show) => Show, label = "edit", phase: EditPhase = "commit"): void {
  const st = useApp.getState();
  if (phase === "live") {
    if (!liveBase) liveBase = st.show;
    st.updateShow(fn, label, { history: false });
    return;
  }
  if (liveBase) {
    const base = liveBase;
    liveBase = null;
    const next = fn(st.show);
    if (next === base) return;
    const past = st.past.concat({ show: base, label });
    if (past.length > HISTORY_LIMIT) past.shift();
    useApp.setState({ show: next, past, future: [], dirty: true });
    return;
  }
  st.updateShow(fn, label);
}

/** abort a live edit (e.g. Esc during scrub): restores the base show */
export function cancelLive(): void {
  if (!liveBase) return;
  const base = liveBase;
  liveBase = null;
  useApp.setState({ show: base });
}

/** update show settings without polluting undo history (masters, haze, quality...) */
export function setSettings(patch: Partial<Show["settings"]>): void {
  useApp.getState().updateShow((s) => ({ ...s, settings: { ...s.settings, ...patch } }), "settings", { history: false });
}
