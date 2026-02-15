import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

export function useFullscreen() {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();

    let unlistenResize: (() => void) | undefined;
    let cancelled = false;
    let resizeTimeout: any = null;

    const sync = async () => {
      try {
        const fs = await win.isFullscreen();
        if (!cancelled) {
          setIsFullscreen(prev => (prev !== fs ? fs : prev));
        }
      } catch {
        // ignore errors silently
      }
    };

    const setup = async () => {
      // Estado inicial
      await sync();

      // En Tauri v2 no existe onFullscreenChanged
      // En macOS el fullscreen dispara resize
      unlistenResize = await win.onResized(() => {
        // Debounce pequeño para evitar múltiples renders
        if (resizeTimeout) clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(sync, 100);
      });
    };

    setup();

    return () => {
      cancelled = true;
      if (resizeTimeout) clearTimeout(resizeTimeout);
      if (unlistenResize) unlistenResize();
    };
  }, []);

  return isFullscreen;
}
