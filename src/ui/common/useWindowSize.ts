import { useSyncExternalStore } from "react";

const sub = (fn: () => void) => { window.addEventListener("resize", fn); return () => window.removeEventListener("resize", fn); };
/** size of the app window in CSS pixels */
export function useWindowSize(): { w: number; h: number } {
  return { w: useSyncExternalStore(sub, () => window.innerWidth), h: useSyncExternalStore(sub, () => window.innerHeight) };
}
