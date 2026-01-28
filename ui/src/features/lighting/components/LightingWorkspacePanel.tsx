import React, { memo, useCallback, useRef, useState } from "react";
import Workspace from "../workspace/core";
import ContextMenu from "../workspace/hooks/ContextMenu";
import { WorkspaceViewProvider } from "../context/WorkspaceViewContext";
import SceneErrorBoundary from "./SceneErrorBoundary";

type LightingWorkspacePanelProps = {
  t: (key: string, fallback?: string) => string;
  scenes: Array<{ path: string; name: string }>;
  selectedScene: string;
  scenesDir: string | null;
  configScenePath: string | null;
  configError: boolean;
  showCreator: boolean;
  sceneName: string;
  creating: boolean;
  onSceneNameChange: (value: string) => void;
  onSceneChange: (value: string) => void;
  onRefreshScenes: () => void;
  onOpenCreator: () => void;
  onCloseCreator: () => void;
  onCreateScene: () => void;
  onOpenScenesDir: () => void;
  onSceneError: (error: Error) => void;
  onCreateDevice: (node: any) => void;
  onFocusDevice: (deviceId?: string) => void;
};

const LightingWorkspacePanel = memo(function LightingWorkspacePanel({
  t,
  scenes,
  selectedScene,
  scenesDir,
  configScenePath,
  configError,
  showCreator,
  sceneName,
  creating,
  onSceneNameChange,
  onSceneChange,
  onRefreshScenes,
  onOpenCreator,
  onCloseCreator,
  onCreateScene,
  onOpenScenesDir,
  onSceneError,
  onCreateDevice,
  onFocusDevice,
}: LightingWorkspacePanelProps) {
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const [sceneRefreshing, setSceneRefreshing] = useState(false);
  const allowNextOpenRef = useRef(false);
  const handleSceneSelectPointerDown = useCallback(
    async (event: React.PointerEvent<HTMLSelectElement>) => {
      if (allowNextOpenRef.current) {
        allowNextOpenRef.current = false;
        return;
      }
      event.preventDefault();
      if (sceneRefreshing) return;
      setSceneRefreshing(true);
      try {
        await onRefreshScenes();
      } finally {
        setSceneRefreshing(false);
      }
      const el = selectRef.current;
      if (!el) return;
      if (typeof (el as any).showPicker === "function") {
        try {
          (el as any).showPicker();
          return;
        } catch (err) {
          // fall through
        }
      }
      allowNextOpenRef.current = true;
      el.focus();
    },
    [onRefreshScenes, sceneRefreshing],
  );

  const sceneValue = configScenePath ?? selectedScene;
  const activeScene = sceneValue && sceneValue !== "none" ? sceneValue : null;

  return (
    <main className="h-full">
      {showCreator && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl w-[420px] max-w-[90vw] p-6">
            <h4 className="text-lg font-semibold mb-3">{t("lighting.newSceneTitle")}</h4>
            <p className="text-sm text-neutral-300 mb-4">{t("lighting.sceneNameHint")}</p>
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                onCreateScene();
              }}
            >
              <label className="text-sm text-neutral-200">
                {t("lighting.sceneNameLabel")}
                <input
                  className="mt-1 w-full px-3 py-2 rounded border border-neutral-600 bg-neutral-800 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                  value={sceneName}
                  onChange={(event) => onSceneNameChange(event.target.value)}
                  placeholder={t("lighting.scenePlaceholder")}
                  autoFocus
                />
              </label>
              <div className="flex justify-end gap-2 mt-2">
                <button
                  type="button"
                  onClick={onCloseCreator}
                  className="px-3 py-2 rounded border border-neutral-600 bg-neutral-800 hover:bg-neutral-700 cursor-pointer"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={!sceneName.trim() || creating}
                  className="px-3 py-2 rounded bg-emerald-500 text-black font-semibold hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                >
                  {creating ? t("common.saving") : t("common.save")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <main className="overflow-hidden flex flex-col h-full">
        <div className="module flex justify-between items-center px-1 min-h-7">
          <label
            htmlFor="stage"
            className="text-sm text-gray-500 w-100px flex items-center justify-between gap-1 cursor-pointer"
          >
            <i className="pi pi-angle-left"></i>
            <select
              id="stage"
              className="text-center border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer"
              value={sceneValue}
              ref={selectRef}
              onPointerDown={handleSceneSelectPointerDown}
              onChange={(event) => {
                const value = event.target.value;
                if (value === "add") {
                  onOpenCreator();
                  return;
                }
                onSceneChange(value);
              }}
            >
              <option value="none">{t("lighting.none")}</option>
              {scenes.map((scene) => (
                <option key={scene.path} value={scene.path}>
                  {scene.name}
                </option>
              ))}
              <option value="add">{t("lighting.addScene")}</option>
            </select>
            <i className="pi pi-angle-right"></i>
          </label>
          <div className="flex gap-1">
            <button
              onClick={onOpenScenesDir}
              className="border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer"
              title={scenesDir ? `${t("lighting.openDir")} (${scenesDir})` : t("lighting.openDir")}
            >
              <i className="pi pi-folder-open text-gray-500 text-[.8em]"></i>
            </button>
            <button className="border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer">
              <i className="pi pi-window-maximize text-gray-500 text-[.8em]"></i>
            </button>
          </div>
        </div>
        <div className="h-full min-w-0 overflow-y-auto">
          {activeScene && !configError ? (
            <WorkspaceViewProvider>
              <SceneErrorBoundary key={activeScene} onError={onSceneError}>
                <Workspace onCreateDevice={onCreateDevice} onFocusDevice={onFocusDevice} />
              </SceneErrorBoundary>
              <ContextMenu />
            </WorkspaceViewProvider>
          ) : (
            <div className="flex h-full justify-center items-center">
              <p className="text-center text-gray-500">{t("lighting.noSceneLoaded")}</p>
            </div>
          )}
        </div>
      </main>
    </main>
  );
});

export default LightingWorkspacePanel;
