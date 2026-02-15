import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

export function useMaximized() {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();

    let unlistenResize: (() => void) | undefined;
    let unlistenMove: (() => void) | undefined;
    let cancelled = false;
    let resizeTimeout: ReturnType<typeof setTimeout> | null = null;

    const sync = async () => {
      try {
        const maximized = await win.isMaximized();
        if (!cancelled) {
          setIsMaximized((prev) => (prev !== maximized ? maximized : prev));
        }
      } catch {
        // Ignore errors silently.
      }
    };

    const setup = async () => {
      await sync();

      unlistenResize = await win.onResized(() => {
        if (resizeTimeout) clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(sync, 100);
      });

      unlistenMove = await win.onMoved(sync);
    };

    setup();

    return () => {
      cancelled = true;
      if (resizeTimeout) clearTimeout(resizeTimeout);
      if (unlistenResize) unlistenResize();
      if (unlistenMove) unlistenMove();
    };
  }, []);

  return isMaximized;
}
