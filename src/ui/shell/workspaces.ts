/**
 * Workspace registry. Build / Patch / Settings are shell-owned and static; Program, Show and Media
 * come from other modules and are loaded lazily so a missing / broken module only disables its tab.
 */
import { create } from "zustand";
import type { WorkspaceDef } from "../workspace.ts";
import type { Workspace } from "../../app/store.ts";
import { BuildWorkspace } from "../build/BuildWorkspace.tsx";
import { PatchWorkspace } from "../patch/PatchWorkspace.tsx";
import { SettingsWorkspace } from "../settings/SettingsWorkspace.tsx";

export type WsEntry = { status: "ok"; def: WorkspaceDef } | { status: "loading" } | { status: "missing"; error: string };

export const WS_META: Record<Workspace, { icon: string; label: string }> = {
  build: { icon: "cube", label: "ws.build" },
  patch: { icon: "table", label: "ws.patch" },
  program: { icon: "sliders", label: "ws.program" },
  show: { icon: "play", label: "ws.show" },
  auto: { icon: "music", label: "ws.auto" },
  media: { icon: "screen", label: "ws.media" },
  settings: { icon: "settings", label: "ws.settings" },
};

export const useWorkspaces = create<Record<Workspace, WsEntry>>(() => ({
  build: { status: "ok", def: BuildWorkspace },
  patch: { status: "ok", def: PatchWorkspace },
  settings: { status: "ok", def: SettingsWorkspace },
  program: { status: "loading" },
  show: { status: "loading" },
  auto: { status: "loading" },
  media: { status: "loading" },
}));

let started = false;
export function loadExternalWorkspaces(): void {
  if (started) return;
  started = true;
  import("../program/index.ts")
    .then((m) => {
      useWorkspaces.setState({
        program: m.ProgramWorkspace ? { status: "ok", def: m.ProgramWorkspace } : { status: "missing", error: "ProgramWorkspace export missing" },
        show: m.ShowWorkspace ? { status: "ok", def: m.ShowWorkspace } : { status: "missing", error: "ShowWorkspace export missing" },
      });
    })
    .catch((e: unknown) => {
      console.warn("[shell] program module unavailable", e);
      const error = e instanceof Error ? e.message : String(e);
      useWorkspaces.setState({ program: { status: "missing", error }, show: { status: "missing", error } });
    });
  import("../auto/AutoWorkspace.tsx")
    .then((m) => useWorkspaces.setState({ auto: { status: "ok", def: m.AutoWorkspace } }))
    .catch((e: unknown) => {
      console.warn("[shell] autoshow module unavailable", e);
      useWorkspaces.setState({ auto: { status: "missing", error: e instanceof Error ? e.message : String(e) } });
    });
  import("../../media/ui/MediaWorkspace.tsx")
    .then((m) => {
      useWorkspaces.setState({ media: m.MediaWorkspace ? { status: "ok", def: m.MediaWorkspace } : { status: "missing", error: "MediaWorkspace export missing" } });
    })
    .catch((e: unknown) => {
      console.warn("[shell] media module unavailable", e);
      useWorkspaces.setState({ media: { status: "missing", error: e instanceof Error ? e.message : String(e) } });
    });
}
