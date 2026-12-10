/** Media workspace UI state (not persisted in the show). */
import { create } from "zustand";
import type { Show } from "../../show/types.ts";
import { useApp } from "../../app/store.ts";
import type { EditPhase } from "../../ui/common/index.ts";

export interface MediaUiState {
  screenId: string | null;
  mediaId: string | null;
  bottomTab: "outputs" | "maps";
}

export const useMediaUi = create<MediaUiState>(() => ({ screenId: null, mediaId: null, bottomTab: "outputs" }));

let gestureBase: Show | null = null;

/**
 * Show edit with live/commit phases: "live" updates without history (scrubbing), "commit" records ONE
 * undo step relative to the state before the gesture started.
 */
export function editShow(fn: (s: Show) => Show, label: string, phase: EditPhase = "commit"): void {
  const st = useApp.getState();
  if (phase === "live") {
    if (!gestureBase) gestureBase = st.show;
    st.updateShow(fn, label, { history: false });
    return;
  }
  if (gestureBase) {
    const base = gestureBase;
    gestureBase = null;
    st.updateShow(() => base, label, { history: false });
  }
  useApp.getState().updateShow(fn, label);
}
