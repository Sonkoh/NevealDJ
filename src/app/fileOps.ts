/**
 * Show file handling: new / open / save / save as / demo, validation, dirty title, autosave.
 */
import type { Show } from "../show/types.ts";
import { createEmptyShow } from "../show/defaults.ts";
import { platform } from "../platform/index.ts";
import { loadRawProfile } from "../core/profile/library.ts";
import { useApp } from "./store.ts";
import { getViz } from "./vizBridge.ts";
import { getLastCamera } from "./vizSync.ts";
import { t } from "../i18n/index.ts";
import { choiceDialog } from "../ui/common/Modal.tsx";
import { toast } from "../ui/common/Toasts.tsx";

/** fresh show with the floor locked (so clicks on the ground do not select it) */
export function freshShow(): Show {
  const s = createEmptyShow(t("file.untitled"));
  return { ...s, stage: s.stage.map((o) => (o.type === "floor" ? { ...o, name: t("stage.floor"), locked: true } : o)) };
}

export function serializeShow(show: Show): string {
  const cam = getLastCamera();
  const s: Show = cam ? { ...show, settings: { ...show.settings, camera: cam } } : show;
  return JSON.stringify(s);
}

/** validate + normalize a parsed show document (fills missing arrays/settings with defaults) */
export function validateShow(raw: unknown): Show {
  if (!raw || typeof raw !== "object") throw new Error(t("file.err.notJson"));
  const o = raw as Partial<Show> & Record<string, unknown>;
  // "neveal3" = current format; legacy "neveal2" documents are structurally identical and converted on open
  if (o.format !== "neveal3" && (o.format as unknown) !== "neveal2") throw new Error(t("file.err.format"));
  const base = createEmptyShow(typeof o.name === "string" ? o.name : t("file.untitled"));
  const arr = <T,>(v: unknown, d: T[]): T[] => (Array.isArray(v) ? (v as T[]) : d);
  const settings = { ...base.settings, ...(o.settings && typeof o.settings === "object" ? o.settings : {}) };
  settings.dmx = { ...base.settings.dmx, ...(settings.dmx ?? {}) };
  settings.dmx.outputs = arr(settings.dmx.outputs, []);
  const show: Show = {
    ...base,
    ...o,
    format: "neveal3",
    version: 1,
    name: base.name,
    profiles: o.profiles && typeof o.profiles === "object" ? (o.profiles as Record<string, unknown>) : {},
    fixtures: arr(o.fixtures, []),
    stage: arr(o.stage, base.stage),
    groups: arr(o.groups, []),
    presets: arr(o.presets, []),
    cuelists: arr(o.cuelists, []),
    executors: arr(o.executors, []),
    launcher: arr(o.launcher, []),
    media: arr(o.media, []),
    mediaBanks: arr(o.mediaBanks, []),
    screenBanks: o.screenBanks && typeof o.screenBanks === "object" ? o.screenBanks : {},
    outputs: arr(o.outputs, []),
    pixelMaps: arr(o.pixelMaps, []),
    settings,
  };
  for (const f of show.fixtures) {
    if (!f || typeof f.id !== "string" || typeof f.profileId !== "string") throw new Error(t("file.err.fixture"));
    if (!f.transform) f.transform = { position: [0, 0, 0], rotation: [0, 0, 0] };
  }
  return show;
}

/** make sure every fixture's profile is embedded; fetch missing ones from the builtin/library, drop the rest */
async function repairProfiles(show: Show): Promise<Show> {
  const missing = [...new Set(show.fixtures.map((f) => f.profileId).filter((id) => !(id in show.profiles)))];
  if (!missing.length) return show;
  const profiles = { ...show.profiles };
  const lost = new Set<string>();
  for (const id of missing) {
    try {
      profiles[id] = await loadRawProfile(id);
    } catch {
      lost.add(id);
    }
  }
  if (lost.size) toast(t("file.missingProfiles", { n: lost.size }), "warn", { detail: [...lost].join(", ") });
  return { ...show, profiles, fixtures: show.fixtures.filter((f) => !lost.has(f.profileId)) };
}

/** ask to save unsaved changes. resolves true when it is OK to continue */
export async function confirmDiscard(): Promise<boolean> {
  if (!useApp.getState().dirty) return true;
  const r = await choiceDialog({ title: t("file.unsavedTitle"), message: t("file.unsavedMsg", { name: useApp.getState().show.name }), okLabel: t("file.save"), altLabel: t("file.dontSave"), cancelLabel: t("common.cancel") });
  if (r === "cancel") return false;
  if (r === "ok") return await saveShow(false);
  return true;
}

function applyLoaded(show: Show, path: string | null) {
  useApp.getState().loadShow(show, path);
  if (show.settings.camera) getViz()?.setCamera(show.settings.camera);
}

export async function newShow(): Promise<void> {
  if (!(await confirmDiscard())) return;
  applyLoaded(freshShow(), null);
  getViz()?.setCameraPreset("perspective");
  toast(t("file.newDone"), "ok");
}

export async function openShow(): Promise<void> {
  if (!(await confirmDiscard())) return;
  let picked: { path: string; json: string } | null;
  try {
    picked = await platform.openShowDialog();
  } catch (e) {
    toast(t("file.err.open"), "error", { detail: String(e) });
    return;
  }
  if (!picked) return;
  await openFromJson(picked.json, platform.isDesktop ? picked.path : null);
}

export async function openFromJson(json: string, path: string | null): Promise<boolean> {
  try {
    const show = await repairProfiles(validateShow(JSON.parse(json)));
    applyLoaded(show, path);
    toast(t("file.opened", { name: show.name }), "ok");
    return true;
  } catch (e) {
    toast(t("file.err.open"), "error", { detail: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/** save (or save as); resolves true on success */
export async function saveShow(saveAs: boolean): Promise<boolean> {
  const st = useApp.getState();
  try {
    const json = serializeShow(st.show);
    const path = await platform.saveShowDialog(json, st.show.name, st.filePath, saveAs);
    if (!path) return false;
    const cam = getLastCamera();
    if (cam) useApp.setState((s) => ({ show: { ...s.show, settings: { ...s.show.settings, camera: cam } } }));
    useApp.getState().markSaved(platform.isDesktop ? path : null);
    toast(t("file.saved", { name: st.show.name }), "ok");
    return true;
  } catch (e) {
    toast(t("file.err.save"), "error", { detail: String(e) });
    return false;
  }
}

export async function loadDemoShow(): Promise<void> {
  if (!(await confirmDiscard())) return;
  try {
    const { createDemoShow } = await import("./demoShow.ts");
    const show = createDemoShow();
    applyLoaded(show, null);
    getViz()?.setCameraPreset("audience");
    toast(t("file.demoLoaded"), "ok", { detail: t("file.demoDetail", { n: show.fixtures.length }) });
  } catch (e) {
    console.error(e);
    toast(t("file.err.demo"), "error", { detail: String(e) });
  }
}

export async function restoreAutosave(): Promise<void> {
  const json = await platform.loadAutosave();
  if (!json) {
    toast(t("file.noAutosave"), "info");
    return;
  }
  if (!(await confirmDiscard())) return;
  if (await openFromJson(json, null)) useApp.setState({ dirty: true });
}

export function renameShow(name: string): void {
  const n = name.trim();
  if (!n) return;
  useApp.getState().updateShow((s) => ({ ...s, name: n }), t("history.rename"));
}

/** Neveal Debug puts stages for testing in the program: they must never replace the saved work of the user */
export const autosave = { hold: false };

/** window title with dirty marker, autosave every 60 s, unload guard. Returns cleanup. */
export function startFileServices(): () => void {
  const title = () => {
    const st = useApp.getState();
    document.title = (st.dirty ? "● " : "") + st.show.name + " — Neveal 3";
  };
  title();
  const unsub = useApp.subscribe((s, p) => {
    if (s.dirty !== p.dirty || s.show.name !== p.show.name) title();
  });
  let lastSaved: Show | null = null;
  const timer = window.setInterval(() => {
    const st = useApp.getState();
    if (autosave.hold || !st.dirty || st.show === lastSaved) return;
    lastSaved = st.show;
    void platform.appDataAutosave(serializeShow(st.show));
  }, 60_000);
  const onUnload = (e: BeforeUnloadEvent) => {
    if (useApp.getState().dirty && !platform.isDesktop) {
      e.preventDefault();
    }
  };
  window.addEventListener("beforeunload", onUnload);
  return () => {
    unsub();
    window.clearInterval(timer);
    window.removeEventListener("beforeunload", onUnload);
  };
}
