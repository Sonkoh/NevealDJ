import { useEffect } from "react";
import { TopBar } from "./ui/shell/TopBar.tsx";
import { AppLayout } from "./ui/shell/AppLayout.tsx";
import { loadExternalWorkspaces } from "./ui/shell/workspaces.ts";
import { startAutoshow } from "./app/autoshow.ts";
import { startEngineClient } from "./app/engineClient.ts";
import { startFileServices, freshShow } from "./app/fileOps.ts";
import { startShortcuts } from "./app/shortcuts.ts";
import { startDmxService } from "./app/dmxService.ts";
import { useApp } from "./app/store.ts";
import { checkForUpdate } from "./app/updateCheck.ts";
import { DialogHost } from "./ui/common/Modal.tsx";
import { ContextMenuHost } from "./ui/common/ContextMenu.tsx";
import { TooltipHost } from "./ui/common/Tooltip.tsx";
import { ToastHost } from "./ui/common/Toasts.tsx";
import { FloatingLayer } from "./ui/common/FloatingWindow.tsx";
import { useT } from "./i18n/index.ts";
import { startBuildVizSync } from "./ui/build/buildStore.ts";
import { startPlacement } from "./ui/build/placement.ts";

let servicesStarted = false;

function startServices(): void {
  if (servicesStarted) return;
  servicesStarted = true;
  // the initial empty document: lock its floor so clicking the ground does not select it
  const st = useApp.getState();
  if (!st.dirty && st.show.fixtures.length === 0 && st.past.length === 0) st.loadShow(freshShow(), null);
  loadExternalWorkspaces();
  startEngineClient();
  startAutoshow();
  startDmxService();
  startFileServices();
  startShortcuts();
  startBuildVizSync();
  startPlacement();
  void checkForUpdate();
  if (import.meta.env.VITE_NEVEAL_DEBUG) void import("./debug/link.ts").then((m) => m.startDebugLink());
}

export default function App() {
  useT(); // re-render the whole shell on language change
  useEffect(() => {
    startServices();
  }, []);
  return (
    <div className="nv-app">
      <TopBar />
      <AppLayout />
      <FloatingLayer />
      <DialogHost />
      <ContextMenuHost />
      <ToastHost />
      <TooltipHost />
    </div>
  );
}
