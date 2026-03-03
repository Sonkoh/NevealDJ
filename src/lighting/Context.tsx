import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { mkdir, readDir } from "@tauri-apps/plugin-fs";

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
};

const LightingContext = createContext<LightingContextValue | null>(null);

export function LightingProvider({ children }: { children: ReactNode }) {
  const [scenesDir, setScenesDir] = useState<string | null>(null);
  const [scenes, setScenes] = useState<SceneEntry[]>([]);
  const [selectedScenePath, setSelectedScenePath] = useState<string | null>(null);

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

  const value = useMemo(
    () => ({
      scenesDir,
      scenes,
      selectedScenePath,
      setSelectedScenePath,
      refreshScenes,
    }),
    [scenesDir, scenes, selectedScenePath, refreshScenes],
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
