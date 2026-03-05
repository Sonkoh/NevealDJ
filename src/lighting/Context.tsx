import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { mkdir, readDir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { useNotify } from "@/notifications/NotificationsContext";
import { EMPTY_SCENE, normalizeScene, serializeScene, type SceneData, type SceneRaw } from "@/lighting/scenes/SceneSystem";

type SceneEntry = {
  name: string;
  path: string;
};

type LightingContextValue = {
  scenesDir: string | null;
  scenes: SceneEntry[];
  selectedScenePath: string | null;
  setSelectedScenePath: (path: string | null) => void;
  refreshScenes: () => Promise<void>;
  sceneData: SceneData | null;
  sceneLoading: boolean;
  saveScene: (next: SceneData) => Promise<void>;
};

const LightingContext = createContext<LightingContextValue | null>(null);

export function LightingProvider({ children }: { children: ReactNode }) {
  const notify = useNotify();
  const [scenesDir, setScenesDir] = useState<string | null>(null);
  const [scenes, setScenes] = useState<SceneEntry[]>([]);
  const [selectedScenePath, setSelectedScenePath] = useState<string | null>(null);
  const [sceneData, setSceneData] = useState<SceneData | null>(null);
  const [sceneRaw, setSceneRaw] = useState<SceneRaw>({});
  const [sceneLoading, setSceneLoading] = useState(false);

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
      setSceneRaw(raw);
      setSceneData(data);
    } catch (error) {
      console.warn("failed to read scene", error);
      notify({ message: "Failed to read scene", kind: "error" });
      setSceneRaw({});
      setSceneData(EMPTY_SCENE);
    } finally {
      setSceneLoading(false);
    }
  }, [notify]);

  const saveScene = useCallback(async (next: SceneData) => {
    if (!selectedScenePath) return;
    try {
      const payload = serializeScene(sceneRaw, next);
      await writeTextFile(selectedScenePath, JSON.stringify(payload, null, 2));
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
      setSceneLoading(false);
      return;
    }
    void loadScene(selectedScenePath);
  }, [selectedScenePath, loadScene]);

  const value = useMemo(
    () => ({
      scenesDir,
      scenes,
      selectedScenePath,
      setSelectedScenePath,
      refreshScenes,
      sceneData,
      sceneLoading,
      saveScene,
    }),
    [scenesDir, scenes, selectedScenePath, refreshScenes, sceneData, sceneLoading, saveScene],
  );

  return (
    <LightingContext.Provider value={value}>{children}</LightingContext.Provider>
  );
}

export function useLighting() {
  const ctx = useContext(LightingContext);
  if (!ctx) {
    throw new Error("useLighting must be used within LightingProvider");
  }
  return ctx;
}
