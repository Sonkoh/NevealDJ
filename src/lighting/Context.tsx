import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { mkdir, readDir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { useNotify } from "@/notifications/NotificationsContext";
import { EMPTY_SCENE, normalizeScene, serializeScene, type SceneData, type SceneRaw, type SceneDevice } from "@/lighting/scenes/SceneSystem";
import { invoke } from "@/tauri/invoke";
import type { ChannelType } from "./devices/Channel";

type SceneEntry = {
  name: string;
  path: string;
};

export type RecordingEntry = {
  device: SceneDevice;
  channel: ChannelType;
  value: number;
};

export type CueEntry = {
  device: string;
  channel: string;
  value: number;
};

type RecordingState = false | RecordingEntry[];
type CueMap = Record<string, CueEntry[]>;
type RekordboxVersion = "6.8.5" | "7.2.2";

export type RekordboxDeckTime = {
  deck: number;
  elapsedSeconds: number;
  trackTitle: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function isLegacyCueEntry(value: unknown): value is RecordingEntry {
  if (!isObject(value)) return false;
  if (!Number.isFinite(value.value)) return false;
  if (!isObject(value.device) || typeof value.device.id !== "string") return false;
  if (!isObject(value.channel) || typeof value.channel.id !== "string") return false;
  return true;
}

function isCompactCueEntry(value: unknown): value is CueEntry {
  if (!isObject(value)) return false;
  if (!Number.isFinite(value.value)) return false;
  if (typeof value.device !== "string") return false;
  if (typeof value.channel !== "string") return false;
  return true;
}

function normalizeCueMap(value: unknown): CueMap {
  if (!isObject(value)) return {};

  const entries = Object.entries(value);
  const next: CueMap = {};
  entries.forEach(([key, cue]) => {
    if (!Array.isArray(cue)) return;
    const records = cue.reduce<CueEntry[]>((acc, entry) => {
      if (isCompactCueEntry(entry)) {
        acc.push({
          device: entry.device,
          channel: entry.channel,
          value: Math.max(0, Math.min(255, Math.round(entry.value))),
        });
        return acc;
      }

      if (isLegacyCueEntry(entry)) {
        acc.push({
          device: entry.device.id,
          channel: entry.channel.id,
          value: Math.max(0, Math.min(255, Math.round(entry.value))),
        });
      }
      return acc;
    }, []);
    if (records.length === 0) return;
    next[key] = records;
  });
  return next;
}

type LightingContextValue = {
  scenesDir: string | null;
  scenes: SceneEntry[];
  selectedScenePath: string | null;
  setSelectedScenePath: (path: string | null) => void;
  editMode: boolean;
  setEditMode: (value: boolean) => void;
  refreshScenes: () => Promise<void>;
  sceneData: SceneData | null;
  sceneLoading: boolean;
  saveScene: (next: SceneData) => Promise<void>;
  cues: CueMap;
  saveCue: (index: number, records: RecordingEntry[]) => Promise<void>;
  recording: RecordingState;
  setRecording: Dispatch<SetStateAction<RecordingState>>;
  rekordboxVersion: RekordboxVersion | null;
  rekordboxDeckTimes: RekordboxDeckTime[];
};

type DeviceSelectionStore = {
  getSnapshot: () => SceneDevice[];
  subscribe: (listener: () => void) => () => void;
  setSelection: (next: SceneDevice[]) => void;
  clear: () => void;
  add: (device: SceneDevice) => void;
  remove: (deviceId: string) => void;
  toggle: (device: SceneDevice) => void;
  isSelected: (deviceId: string) => boolean;
};

type InspectorView =
  | { type: "none" }
  | { type: "device"; device: SceneDevice };

type InspectorStore = {
  getSnapshot: () => InspectorView;
  subscribe: (listener: () => void) => () => void;
  setView: (next: InspectorView) => void;
  clear: () => void;
  showDevice: (device: SceneDevice) => void;
};

const LightingContext = createContext<LightingContextValue | null>(null);
const DeviceSelectionContext = createContext<DeviceSelectionStore | null>(null);
const InspectorContext = createContext<InspectorStore | null>(null);

function createDeviceSelectionStore(onChange?: (devices: SceneDevice[]) => void): DeviceSelectionStore {
  let selected: SceneDevice[] = [];
  let selectedIds = new Set<string>();
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
    onChange?.(selected);
  };

  const syncSelection = (next: SceneDevice[]) => {
    const unique: SceneDevice[] = [];
    const ids = new Set<string>();
    for (const device of next) {
      if (!device || typeof device.id !== "string") continue;
      if (ids.has(device.id)) continue;
      ids.add(device.id);
      unique.push(device);
    }

    if (
      unique.length === selected.length &&
      unique.every((device, index) => selected[index]?.id === device.id)
    ) {
      return;
    }

    selected = unique;
    selectedIds = ids;
    emit();
  };

  const store: DeviceSelectionStore = {
    getSnapshot: () => selected,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSelection: (next) => {
      syncSelection(next);
    },
    clear: () => {
      if (selected.length === 0) return;
      selected = [];
      selectedIds = new Set();
      emit();
    },
    add: (device) => {
      if (!device || typeof device.id !== "string") return;
      if (selectedIds.has(device.id)) return;
      selected = [...selected, device];
      selectedIds = new Set(selectedIds);
      selectedIds.add(device.id);
      emit();
    },
    remove: (deviceId) => {
      if (!selectedIds.has(deviceId)) return;
      selected = selected.filter((device) => device.id !== deviceId);
      selectedIds = new Set(selectedIds);
      selectedIds.delete(deviceId);
      emit();
    },
    toggle: (device) => {
      if (!device || typeof device.id !== "string") return;
      if (selectedIds.has(device.id)) {
        store.remove(device.id);
      } else {
        store.add(device);
      }
    },
    isSelected: (deviceId) => selectedIds.has(deviceId),
  };

  return store;
}

function createInspectorStore(): InspectorStore {
  let view: InspectorView = { type: "none" };
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const setView = (next: InspectorView) => {
    if (next.type === view.type) {
      if (next.type === "device" && view.type === "device" && next.device !== view.device) {
        view = next;
        emit();
      }
      return;
    }
    view = next;
    emit();
  };

  const store: InspectorStore = {
    getSnapshot: () => view,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setView,
    clear: () => setView({ type: "none" }),
    showDevice: (device) => setView({ type: "device", device }),
  };

  return store;
}

export function LightingProvider({ children }: { children: ReactNode }) {
  const notify = useNotify();
  const [scenesDir, setScenesDir] = useState<string | null>(null);
  const [scenes, setScenes] = useState<SceneEntry[]>([]);
  const [selectedScenePath, setSelectedScenePath] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<boolean>(false);
  const [sceneData, setSceneData] = useState<SceneData | null>(null);
  const [sceneRaw, setSceneRaw] = useState<SceneRaw>({});
  const [sceneLoading, setSceneLoading] = useState(false);
  const [cues, setCues] = useState<CueMap>({});
  const [recording, setRecording] = useState<RecordingState>(false);
  const [rekordboxVersion, setRekordboxVersion] = useState<RekordboxVersion | null>(null);
  const [rekordboxDeckTimes, setRekordboxDeckTimes] = useState<RekordboxDeckTime[]>([]);
  const deviceSelectionStoreRef = useRef<DeviceSelectionStore | null>(null);
  const inspectorStoreRef = useRef<InspectorStore | null>(null);
  if (!inspectorStoreRef.current) {
    inspectorStoreRef.current = createInspectorStore();
  }
  const inspectorStore = inspectorStoreRef.current;
  const handleSelectedDevicesChange = (devices: SceneDevice[]) => {
    if (devices.length > 0) {
      inspectorStore.setView({ type: "device", device: devices[0] });
    } else {
      inspectorStore.clear();
    }
  };
  if (!deviceSelectionStoreRef.current) {
    deviceSelectionStoreRef.current = createDeviceSelectionStore(handleSelectedDevicesChange);
  }
  const deviceSelectionStore = deviceSelectionStoreRef.current;

  const refreshScenes = useCallback(async () => {
    const baseDir = await appConfigDir();
    const dir = scenesDir ?? await join(baseDir, "scenes");
    if (!scenesDir) setScenesDir(dir);
    await mkdir(dir, { recursive: true });

    const entries = await readDir(dir);
    const files = (
      await Promise.all(
        entries
          .filter((entry) => entry.isFile && entry.name.endsWith(".nveal.scene"))
          .map(async (entry) => ({
            name: entry.name,
            path: await join(dir, entry.name),
          })),
      )
    ).sort((a, b) => a.name.localeCompare(b.name));

    setScenes(files);
    if (selectedScenePath && !files.some((scene) => scene.path === selectedScenePath)) {
      setSelectedScenePath(null);
    }
  }, [scenesDir, selectedScenePath]);

  useEffect(() => {
    void refreshScenes();
  }, [refreshScenes]);

  const loadScene = useCallback(async (path: string) => {
    setSceneLoading(true);
    try {
      const text = await readTextFile(path);
      const parsed = JSON.parse(text);
      const { data, raw } = normalizeScene(parsed);
      const normalizedCues = normalizeCueMap(raw.cues);
      setSceneRaw({ ...raw, cues: normalizedCues });
      setSceneData(data);
      setCues(normalizedCues);
    } catch (error) {
      console.warn("failed to read scene", error);
      notify({ message: "Failed to read scene", kind: "error" });
      setSceneRaw({});
      setSceneData(EMPTY_SCENE);
      setCues({});
    } finally {
      setSceneLoading(false);
    }
  }, [notify]);

  const saveCue = useCallback(async (index: number, records: RecordingEntry[]) => {
    if (!selectedScenePath || !sceneData) return;

    const cueKey = String(index);
    const nextCues: CueMap = { ...cues };
    if (records.length === 0) {
      delete nextCues[cueKey];
    } else {
      nextCues[cueKey] = records.map((entry) => ({
        device: entry.device.id,
        channel: entry.channel.id,
        value: Math.max(0, Math.min(255, Math.round(entry.value))),
      }));
    }

    try {
      const payload = serializeScene({ ...sceneRaw, cues: nextCues }, sceneData);
      await writeTextFile(selectedScenePath, JSON.stringify(payload));
      setSceneRaw(payload);
      setCues(nextCues);
    } catch (error) {
      console.warn("failed to save cue", error);
      notify({ message: "Failed to save cue", kind: "error" });
    }
  }, [cues, notify, sceneData, sceneRaw, selectedScenePath]);

  const saveScene = useCallback(async (next: SceneData) => {
    if (!selectedScenePath) return;
    try {
      const payload = serializeScene(sceneRaw, next);
      await writeTextFile(selectedScenePath, JSON.stringify(payload));
      setSceneRaw(payload);
      setSceneData(next);
    } catch (error) {
      console.warn("failed to save scene", error);
      notify({ message: "Failed to save scene", kind: "error" });
    }
  }, [notify, sceneRaw, selectedScenePath]);

  useEffect(() => {
    if (!selectedScenePath) {
      setSceneRaw({});
      setSceneData(null);
      setCues({});
      setSceneLoading(false);
      return;
    }
    void loadScene(selectedScenePath);
  }, [selectedScenePath, loadScene]);

  useEffect(() => {
    deviceSelectionStore.clear();
    inspectorStore.clear();
  }, [selectedScenePath, deviceSelectionStore, inspectorStore]);

  useEffect(() => {
    let active = true;

    const syncRekordboxVersion = async () => {
      try {
        const response = await invoke<string | null>("get_rekordbox_version");
        if (!active) return;
        const normalized = response === "6.8.5" || response === "7.2.2"
          ? response
          : null;
        setRekordboxVersion((current) => (current === normalized ? current : normalized));
      } catch {
        if (!active) return;
        setRekordboxVersion(null);
      }
    };

    void syncRekordboxVersion();
    const intervalId = setInterval(() => {
      void syncRekordboxVersion();
    }, 2000);

    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    let active = true;

    if (!rekordboxVersion) {
      setRekordboxDeckTimes([]);
      return () => {
        active = false;
      };
    }

    const syncDeckTimes = async () => {
      try {
        const response = await invoke<RekordboxDeckTime[]>("get_rekordbox_deck_times", {
          version: rekordboxVersion,
        });
        if (!active) return;
        setRekordboxDeckTimes(Array.isArray(response) ? response : []);
      } catch {
        if (!active) return;
        setRekordboxDeckTimes([]);
      }
    };

    void syncDeckTimes();
    const intervalId = setInterval(() => {
      void syncDeckTimes();
    }, 600);

    return () => {
      active = false;
      clearInterval(intervalId);
    };
  }, [rekordboxVersion]);

  const value = useMemo(
    () => ({
      scenesDir,
      scenes,
      selectedScenePath,
      setSelectedScenePath,
      editMode,
      setEditMode,
      refreshScenes,
      sceneData,
      sceneLoading,
      saveScene,
      cues,
      saveCue,
      recording,
      setRecording,
      rekordboxVersion,
      rekordboxDeckTimes,
    }),
    [scenesDir, scenes, selectedScenePath, editMode, refreshScenes, sceneData, sceneLoading, saveScene, cues, saveCue, recording, rekordboxVersion, rekordboxDeckTimes],
  );

  return (
    <LightingContext.Provider value={value}>
      <InspectorContext.Provider value={inspectorStore}>
        <DeviceSelectionContext.Provider value={deviceSelectionStore}>
          {children}
        </DeviceSelectionContext.Provider>
      </InspectorContext.Provider>
    </LightingContext.Provider>
  );
}

export function useLighting() {
  const ctx = useContext(LightingContext);
  if (!ctx) {
    throw new Error("useLighting must be used within LightingProvider");
  }
  return ctx;
}

export function useSelectedDevices() {
  const store = useContext(DeviceSelectionContext);
  if (!store) {
    throw new Error("useSelectedDevices must be used within LightingProvider");
  }
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export function useDeviceSelectionActions() {
  const store = useContext(DeviceSelectionContext);
  if (!store) {
    throw new Error("useDeviceSelectionActions must be used within LightingProvider");
  }
  return store;
}

export function useInspectorView() {
  const store = useContext(InspectorContext);
  if (!store) {
    throw new Error("useInspectorView must be used within LightingProvider");
  }
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export function useInspectorActions() {
  const store = useContext(InspectorContext);
  if (!store) {
    throw new Error("useInspectorActions must be used within LightingProvider");
  }
  return store;
}
