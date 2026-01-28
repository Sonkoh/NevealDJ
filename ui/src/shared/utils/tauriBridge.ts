import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";

type ExpandWindowPayload = {
  id?: string | number;
  rect: { x: number; y: number; width: number; height: number };
  cursor?: { x: number; y: number };
};

type WindowState = {
  isMaximized: boolean;
  isMinimized: boolean;
  isFullScreen: boolean;
};

let appWindow: ReturnType<typeof getCurrentWindow> | null = null;
const getAppWindow = () => {
  if (appWindow) return appWindow;
  try {
    appWindow = getCurrentWindow();
  } catch (err) {
    return null;
  }
  return appWindow;
};

const getWindowState = async (): Promise<WindowState> => {
  const win = getAppWindow();
  if (!win) {
    return { isMaximized: false, isMinimized: false, isFullScreen: false };
  }
  return {
    isMaximized: await win.isMaximized(),
    isMinimized: await win.isMinimized(),
    isFullScreen: await win.isFullscreen(),
  };
};

const onWindowState = (callback: (state: WindowState) => void) => {
  let alive = true;
  let scheduled: number | null = null;
  let inFlight = false;
  let lastState: WindowState | null = null;
  const emitState = async () => {
    if (!alive || inFlight) return;
    inFlight = true;
    try {
      const next = await getWindowState();
      const changed =
        !lastState
        || lastState.isMaximized !== next.isMaximized
        || lastState.isMinimized !== next.isMinimized
        || lastState.isFullScreen !== next.isFullScreen;
      if (changed) {
        lastState = next;
        callback(next);
      }
    } finally {
      inFlight = false;
    }
  };
  const schedule = () => {
    if (!alive || scheduled !== null) return;
    if (typeof window === "undefined") {
      void emitState();
      return;
    }
    scheduled = window.setTimeout(() => {
      scheduled = null;
      void emitState();
    }, 500);
  };
  const win = getAppWindow();
  const unsubscribers: Array<() => void> = [];
  if (win) {
    win.onResized(schedule).then((unsub) => unsubscribers.push(unsub));
    win.onFocusChanged(schedule).then((unsub) => unsubscribers.push(unsub));
  }
  schedule();
  return () => {
    alive = false;
    if (scheduled !== null && typeof window !== "undefined") {
      window.clearTimeout(scheduled);
    }
    unsubscribers.forEach((unsub) => unsub());
  };
};

const openDeckWindow = async (payload: ExpandWindowPayload) => {
  if (!payload?.rect) return;
  const rect = payload.rect;
  const width = Math.max(200, Math.round(rect.width || 0));
  const height = Math.max(120, Math.round(rect.height || 0));
  const x = payload.cursor?.x ?? rect.x;
  const y = payload.cursor?.y ?? rect.y;
  const deckId = payload.id !== undefined ? String(payload.id) : undefined;
  const params = new URLSearchParams({ view: "deck" });
  if (deckId) params.set("deckId", deckId);
  const label = `deck-${deckId ?? Date.now()}`;
  new WebviewWindow(label, {
    url: `index.html?${params.toString()}`,
    width,
    height,
    x: Number.isFinite(x) ? Math.round(x) : undefined,
    y: Number.isFinite(y) ? Math.round(y) : undefined,
    decorations: false,
    resizable: true,
    title: deckId ? `Deck ${deckId}` : "Deck",
  });
};

const bridge = {
  ping: () => invoke<string>("ping_engine"),
  expandWindow: (payload: ExpandWindowPayload) => openDeckWindow(payload),
  startDragging: () => getAppWindow()?.startDragging(),
  minimizeWindow: () => getAppWindow()?.minimize(),
  maximizeWindow: () => getAppWindow()?.maximize(),
  restoreWindow: async () => {
    const win = getAppWindow();
    if (!win) return undefined;
    if (await win.isFullscreen()) {
      return win.setFullscreen(false);
    }
    if (await win.isMaximized()) {
      return win.unmaximize();
    }
    if (await win.isMinimized()) {
      return win.unminimize();
    }
    return undefined;
  },
  closeWindow: () => getAppWindow()?.close(),
  getWindowState,
  onWindowState,
  onOpenFile: (callback: (filePath: string) => void) => {
    const unlisten = listen<string>("app:open-file", (event) => callback(event.payload));
    return () => {
      unlisten.then((fn) => fn()).catch(() => undefined);
    };
  },
  getPendingOpenScene: () => invoke<string | null>("app_get_pending_open_scene"),
  getDecks: () => invoke("engine_get_decks"),
  getState: () => invoke("engine_get_state"),
  getDeck: (deckId: number) => invoke("engine_get_deck", { deckId }),
  loadDeck: (deckId: number, filePath: string) =>
    invoke("engine_load_deck", { payload: { deckId, filePath } }),
  toggleDeckPlayback: (deckId: number) =>
    invoke("engine_toggle_playback", { deckId }),
  setDeckVolume: (deckId: number, volume: number) =>
    invoke("engine_set_deck_volume", { deckId, volume }),
  setDeckPitch: (deckId: number, pitchPercent: number) =>
    invoke("engine_set_deck_pitch", { deckId, pitchPercent }),
  setDeckPosition: (deckId: number, positionSeconds: number) =>
    invoke("engine_set_deck_position", { deckId, positionSeconds }),
  setDeckEq: (deckId: number, lowDb: number, midDb: number, highDb: number) =>
    invoke("engine_set_deck_eq", { deckId, lowDb, midDb, highDb }),
  clearDeck: (deckId: number) => invoke("engine_clear_deck", { deckId }),
  listDirectories: (targetPath?: string) =>
    invoke("browser_list_directories", { targetPath }),
  getTrackMetadata: (filePath: string) =>
    invoke("metadata_get_track", { filePath }),
  getTrackBpm: (filePath: string) =>
    invoke("metadata_get_track_bpm", { filePath }),
  generateTrackWaveform: (filePath: string) =>
    invoke("audio_generate_waveform", { filePath }),
  readAudioBytes: (filePath: string) =>
    invoke("audio_read_bytes", { filePath }),
  lightingAudioState: () => invoke("lighting_audio_state"),
  lightingAudioLoad: (filePath: string) => invoke("lighting_audio_load", { filePath }),
  lightingAudioPlay: (positionSeconds: number) =>
    invoke("lighting_audio_play", { positionSeconds }),
  lightingAudioPause: () => invoke("lighting_audio_pause"),
  lightingAudioSeek: (positionSeconds: number) =>
    invoke("lighting_audio_seek", { positionSeconds }),
  lightingAudioSetRate: (rate: number) =>
    invoke("lighting_audio_set_rate", { rate }),
  lightingAudioClear: () => invoke("lighting_audio_clear"),
  setConfig: (partial: unknown) => invoke("config_set", { partial }),
  getConfig: () => invoke("config_get"),
  getLocale: () => invoke("config_get_locale"),
  getDeckTrackMetadata: (deckId: number) =>
    invoke("deck_get_track_metadata", { deckId }),
  lightingPing: () => invoke("lighting_ping"),
  createLightingScene: (name: string) => invoke("lighting_create_scene", { name }),
  listLightingScenes: () => invoke("lighting_list_scenes"),
  getLightingScenesDir: () => invoke("lighting_get_scenes_dir"),
  getLightingDefaultScenesDir: () => invoke("lighting_get_default_scenes_dir"),
  readLightingScene: (path?: string) => invoke("lighting_read_scene", { path }),
  createLightingDevice: () => invoke("lighting_new_device"),
  addLightingDevice: (path: string | undefined, device_type?: string, device_type_id?: string) =>
    invoke("lighting_add_device", { payload: { path, device_type, device_type_id } }),
  deleteLightingDevice: ({ path, deviceId }: { path?: string; deviceId: string }) =>
    invoke("lighting_delete_device", { path, deviceId }),
  setActiveLightingScene: (path: string) => invoke("lighting_set_active", { path }),
  getActiveLightingScene: () => invoke("lighting_get_active"),
  openLightingScenesDir: () => invoke("lighting_open_scenes_dir"),
  listLightingDeviceTypes: () => invoke("lighting_list_device_types"),
  setLightingDeviceChannel: ({
    path,
    deviceId,
    channel,
  }: {
    path?: string;
    deviceId: string;
    channel: number | null;
  }) => invoke("lighting_set_device_channel", { path, deviceId, channel }),
  setLightingDeviceMeta: (payload: Record<string, unknown>) =>
    invoke("lighting_set_device_meta", { payload }),
  setLightingDeviceTypes: ({ path, deviceTypes }: { path?: string; deviceTypes: unknown[] }) =>
    invoke("lighting_set_device_types", { payload: { path, deviceTypes } }),
  setLightingDeviceFolders: ({
    path,
    deviceFolders,
  }: {
    path?: string;
    deviceFolders: unknown[];
  }) => invoke("lighting_set_device_folders", { path, deviceFolders }),
  setLightingTrusses: ({ path, trusses }: { path?: string; trusses: unknown[] }) =>
    invoke("lighting_set_trusses", { payload: { path, decorations: trusses } }),
  setLightingSceneLayoutUnit: ({ path, unit }: { path?: string; unit: string }) =>
    invoke("lighting_set_layout_unit", { path, unit }),
  setLightingCues: ({
    path,
    cues,
    cueSmoothMs,
  }: {
    path?: string;
    cues: unknown[];
    cueSmoothMs?: number;
  }) => invoke("lighting_set_cues", { payload: { path, cues, cueSmoothMs } }),
  undoLightingScene: (path?: string) => invoke("lighting_undo_scene", { path }),
  getDmxValue: (channel: number) => invoke("lighting_get_dmx_value", { channel }),
  setDmxValue: (channel: number, value: number) =>
    invoke("lighting_set_dmx_value", { channel, value }),
  getDmxUniverse: () => invoke("lighting_get_dmx_universe"),
  subscribeToEngineState: (callback: (state: unknown) => void) => {
    const unlisten = listen("engine:state", (event) => callback(event.payload));
    return () => {
      unlisten.then((fn) => fn()).catch(() => undefined);
    };
  },
  logError: (payload: { message: string; stack?: string; extra?: unknown }) =>
    invoke("log_error", { payload }),
  showSnapOverlay: async () => {
    if (typeof navigator !== "undefined" && /mac os|macos|iphone|ipad|ipod/i.test(navigator.userAgent)) {
      return;
    }
    await getAppWindow()?.setFocus();
    return invoke("plugin:decorum|show_snap_overlay");
  },
};

if (typeof window !== "undefined") {
  (window as any).nevealdj = bridge;
}

export type { ExpandWindowPayload, WindowState };
