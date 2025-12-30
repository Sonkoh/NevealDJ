import React, { useEffect, useRef, useState } from 'react';
import Workspace from './workspace/core';
import DMXDevicesList from './components/DMXDevicesList';
import DMXDeviceInspector from './components/DMXDeviceInspector';
import { useI18n } from '../../i18n';
import useLightingSceneModal from './hooks/useLightingSceneModal';
import { useLightingContext } from './context/LightingContext';
import { notifyError } from '../../shared/utils/notifications';
import DMXView from './components/DMXView';
import PaletteBar from './workspace/PaletteBar';
import { WorkspaceViewProvider } from './context/WorkspaceViewContext';
import Truss from './workspace/devices/Truss';
import ConfigDevicesWindow from './components/ConfigDevicesWindow';

class SceneErrorBoundary extends React.Component<
  { onError: (error: Error) => void; children: React.ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

function LightingMode() {
  const { t } = useI18n();
  const {
    scenes,
    setScenes,
    scenesDir,
    setScenesDir,
    selectedScene,
    setSelectedScene,
    devices,
    deviceTypes,
    setSelectedDeviceIds,
    activeDeviceId,
    setActiveDeviceId,
    configScenePath,
    setConfigScenePath,
    configError,
    setConfigError,
  } = useLightingContext();
  const [devicesRefresh, setDevicesRefresh] = useState<number>(0);
  const [showConfigDevicesWindow, setShowConfigDevicesWindow] = useState<boolean>(false);
  const layoutRef = useRef<HTMLElement>(null);
  const {
    sceneName,
    setSceneName,
    showCreator,
    creating,
    open: openCreator,
    close: closeCreator,
    handleCreateScene,
  } = useLightingSceneModal({
    t,
    onCreated: (path) => {
      if (path) {
        setConfigError(false);
        setConfigScenePath(path);
        setSelectedScene(path);
        loadScenes();
        (window as any).nevealdj?.setActiveLightingScene?.(path)?.catch?.((err: any) =>
          console.warn("lighting set active failed", err),
        );
        (window as any).nevealdj?.setConfig?.({ lighting: { path } }).catch?.((err: any) => {
          console.warn("lighting config update failed", err);
        });
      }
    },
  });

  const loadScenes = async () => {
    try {
      const [list, dir] = await Promise.all([
        (window as any).nevealdj?.listLightingScenes?.(),
        (window as any).nevealdj?.getLightingScenesDir?.(),
      ]);
      if (Array.isArray(list)) {
        setScenes(list);
      }
      if (typeof dir === "string" && dir.trim()) {
        setScenesDir(dir);
      }
    } catch (error) {
      console.warn("lighting scene list failed", error);
    }
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const cfg = await (window as any).nevealdj?.getConfig?.();
        if (!mounted) return;
        const storedPath = typeof cfg?.lighting?.path === "string" && cfg.lighting.path.trim()
          ? cfg.lighting.path
          : null;
        setConfigScenePath(storedPath);
        setSelectedScene(storedPath || "none");
        setConfigError(false);
        if (storedPath) {
          (window as any).nevealdj?.setActiveLightingScene?.(storedPath)?.catch?.((err: any) =>
            console.warn("lighting set active failed", err),
          );
        }
      } catch (error) {
        console.warn("lighting config load failed", error);
        if (!mounted) return;
        setConfigError(true);
        setConfigScenePath(null);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    loadScenes();
  }, []);

  const handleSceneError = (raw: unknown) => {
    const message =
      typeof raw === "string" && raw.trim()
        ? raw.trim()
        : raw && typeof (raw as any).message === "string"
          ? (raw as any).message
          : t("lighting.error.sceneLoadFailed");
    notifyError(message, "lighting");
    setConfigError(true);
    setConfigScenePath(null);
    setSelectedScene("none");
    setSelectedDeviceIds([]);
    setActiveDeviceId(null);
    setShowConfigDevicesWindow(false);
    (window as any).nevealdj?.setConfig?.({ lighting: { path: null } }).catch?.((err: any) => {
      console.warn("lighting config update failed", err);
    });
  };

  const activeDevice =
    activeDeviceId !== null
      ? devices.find((device) => String(device.id) === activeDeviceId) ?? null
      : null;
  const canConfigureDevices = Boolean(configScenePath) && !configError;

  return (
    // <main className="grid grid-cols-[300px_1fr_300px] h-full">
    <main ref={layoutRef} className="grid grid-cols-[300px_1fr] h-full relative">
      <main className='grid grid-rows-[auto_1fr]'>
        <main>
          <div className="module flex justify-between p-1">
            <p className="text-sm text-gray-400 font-bold">{t("lighting.palette.addDevice")}</p>
            {canConfigureDevices ? (
              <button
                className='border-gray-700 border-solid border rounded-full size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer'
                onClick={() => setShowConfigDevicesWindow(true)}
              >
                <i className="pi pi-ellipsis-h text-gray-500 text-[.8em]"></i>
              </button>
            ) : null}
          </div>
          <div className="module p-1">
            {deviceTypes ?
              <>
                <b className="text-gray-500 text-sm">{t("lighting.palette.yours")}</b>
                <PaletteBar palette={deviceTypes} />
                <b className="text-gray-500 text-sm">{t("lighting.palette.others")}</b>
                </>
              : <></>
            }

            <PaletteBar palette={[Truss]} />
          </div>
        </main>
        <main className='h-full'>
          <main className="overflow-hidden flex flex-col h-full">
            <div className="module flex justify-between p-1">
              <p className="text-sm text-gray-400 font-bold">{t('lighting.devices')}</p>
            </div>
            <div className="module-1 h-full">
              <DMXDevicesList
                refreshToken={devicesRefresh}
                onSceneError={handleSceneError}
              />
            </div>
          </main>
          <main className="overflow-scroll grid h-full module-1">
            {Boolean(configScenePath) && !configError && activeDevice ? (
              <div className="h-full overflow-hidden space-y-2">
                <DMXDeviceInspector device={activeDevice} />
              </div>
            ) : null}
          </main>
        </main>
      </main>
      <main className="grid grid-rows-[1fr_300px] h-full">
        <main>
          {showCreator && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
              <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl w-[420px] max-w-[90vw] p-6">
                <h4 className="text-lg font-semibold mb-3">{t('lighting.newSceneTitle')}</h4>
                <p className="text-sm text-neutral-300 mb-4">
                  {t('lighting.sceneNameHint')}
                </p>
                <form
                  className="flex flex-col gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleCreateScene();
                  }}
                >
                  <label className="text-sm text-neutral-200">
                    {t('lighting.sceneNameLabel')}
                    <input
                      className="mt-1 w-full px-3 py-2 rounded border border-neutral-600 bg-neutral-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
                      value={sceneName}
                      onChange={(e) => setSceneName(e.target.value)}
                      placeholder={t('lighting.scenePlaceholder')}
                      autoFocus
                    />
                  </label>
                  <div className="flex justify-end gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => {
                        closeCreator();
                      }}
                      className="px-3 py-2 rounded border border-neutral-600 bg-neutral-800 hover:bg-neutral-700 cursor-pointer"
                    >
                      {t('common.cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={!sceneName.trim() || creating}
                      className="px-3 py-2 rounded bg-amber-500 text-black font-semibold hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                    >
                      {creating ? t('common.saving') : t('common.save')}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
          <main className="overflow-hidden flex flex-col h-full">
            <div className="module flex justify-between p-1">
              <label
                htmlFor="scenary"
                className="text-sm text-gray-500 w-100px flex items-center justify-between gap-1 cursor-pointer"
              >
                <i className="pi pi-angle-left"></i>
                <select
                  id="scenary"
                  className="text-center border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer"
                  value={selectedScene}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === "add") {
                      openCreator();
                      return;
                    }
                    setSelectedScene(value);
                    if (value === "none") {
                      setConfigScenePath(null);
                      setConfigError(false);
                      (window as any).nevealdj?.setConfig?.({ lighting: { path: null } }).catch?.((err: any) => {
                        console.warn("lighting config update failed", err);
                      });
                      return;
                    }
                    setConfigScenePath(value);
                    setConfigError(false);
                    (window as any).nevealdj?.setActiveLightingScene?.(value)?.catch?.((err: any) =>
                      console.warn("lighting set active failed", err),
                    );
                    (window as any).nevealdj?.setConfig?.({ lighting: { path: value } }).catch?.((err: any) => {
                      console.warn("lighting config update failed", err);
                    });
                  }}
                >
                  <option value="none">{t('lighting.none')}</option>
                  {scenes.map((scene) => (
                    <option key={scene.path} value={scene.path}>{scene.name}</option>
                  ))}
                  <option value="add">{t('lighting.addScene')}</option>
                </select>
                <i className="pi pi-angle-right"></i>
              </label>
              <div className="flex gap-1">
                <button
                  onClick={() => (window as any).nevealdj?.openLightingScenesDir?.()}
                  className='border-gray-700 border-solid border rounded-full size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer'
                  title={scenesDir ? `${t('lighting.openDir')} (${scenesDir})` : t('lighting.openDir')}
                >
                  <i className="pi pi-folder-open text-gray-500 text-[.8em]"></i>
                </button>
                <button className='border-gray-700 border-solid border rounded-full size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer'><i className="pi pi-window-maximize text-gray-500 text-[.8em]"></i></button>
              </div>
            </div>
            <div className="h-full min-w-0 overflow-y-auto">
              {configScenePath && !configError ? (
                <WorkspaceViewProvider>
                  <SceneErrorBoundary key={configScenePath} onError={handleSceneError}>
                    <Workspace
                      onCreateDevice={(node: any) => {
                        setDevicesRefresh((n) => n + 1);
                        if (node?.id) {
                          const id = String(node.id);
                          setSelectedDeviceIds([id]);
                          setActiveDeviceId(id);
                        }
                      }}
                      onFocusDevice={(deviceId) => {
                        if (deviceId) {
                          const id = String(deviceId);
                          setSelectedDeviceIds([id]);
                          setActiveDeviceId(id);
                        }
                      }}
                    />
                  </SceneErrorBoundary>
                </WorkspaceViewProvider>
              ) : (
                <div className="flex h-full justify-center items-center">
                  <p className="text-center text-gray-500">
                    {t('lighting.noSceneLoaded')}
                  </p>
                </div>
              )}
            </div>
          </main>
        </main>
        <main className='overflow-hidden'>
          <DMXView range={[...Array(32).keys()]} />
          {/* <DMXView range={[...Array(512).keys()]} /> */}
        </main>
      </main>
      {showConfigDevicesWindow && (
        <ConfigDevicesWindow
          containerRef={layoutRef}
          onClose={() => setShowConfigDevicesWindow(false)}
        />
      )}
      {/* <main>
        ...
      </main> */}
    </main>
  );
}

export default LightingMode;
