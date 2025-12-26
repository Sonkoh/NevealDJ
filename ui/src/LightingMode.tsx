import { useEffect, useState, useMemo, useRef, type DragEvent as ReactDragEvent } from 'react';
import Workspace from './components/Workspace';
import DMXDevicesList from './components/DMXDevicesList';
import DMXDeviceInspector from './components/DMXDeviceInspector';
import { useI18n } from './i18n';
import useLightingSceneModal from './hooks/useLightingSceneModal';
import type { LightingDevice } from './types/lighting';
import type { TreeApi } from 'react-arborist';
import DMXView from './components/DMXView';
import PaletteBar from './components/Workspace/PaletteBar';
import { PALETTE } from './components/Workspace/constants';
import type { PaletteItem, StageKind, WorkspaceHandle } from './components/Workspace/types';

function LightingMode() {
  const { t } = useI18n();
  const connectingText = useMemo(() => t('lighting.connecting'), [t]);
  const readyText = useMemo(() => t('lighting.ready'), [t]);
  const notConnectedText = useMemo(() => t('lighting.notConnected'), [t]);
  const [status, setStatus] = useState<string>(connectingText);
  const [lastScenePath, setLastScenePath] = useState<string | null>(null);
  const [configScenePath, setConfigScenePath] = useState<string | null>(null);
  const [configError, setConfigError] = useState<boolean>(false);
  const [scenes, setScenes] = useState<Array<{ path: string; name: string; fileName: string }>>([]);
  const [selectedScene, setSelectedScene] = useState<string>("none");
  const [scenesDir, setScenesDir] = useState<string | null>(null);
  const [devicesRefresh, setDevicesRefresh] = useState<number>(0);
  const [focusDeviceId, setFocusDeviceId] = useState<string | number | null>(null);
  const [activeDevice, setActiveDevice] = useState<LightingDevice | null>(null);
  const tree = useRef<TreeApi<LightingDevice> | null>(null);
  const workspaceRef = useRef<WorkspaceHandle | null>(null);

  const proxyPaletteDragStart = (paletteItem: PaletteItem) => (event: ReactDragEvent<HTMLButtonElement>) => {
    const handler = workspaceRef.current?.handlePaletteDragStart(paletteItem);
    if (handler) {
      handler(event);
    }
  };

  const proxySpawnFromPalette = (paletteItem: PaletteItem, point?: { x: number; y: number }) =>
    workspaceRef.current?.spawnFromPalette(paletteItem, point);

  const proxyClearLayout = () => workspaceRef.current?.clearLayout();
  const addDevice = async (device_type: StageKind | null): Promise<LightingDevice | null> => {
    try {
      const target = configScenePath || selectedScene;
      if (!target || target === "none") return null;
      const updated = await (window as any).nevealdj?.addLightingDevice?.(target, device_type);
      const last = updated?.devices?.[updated.devices.length - 1];
      setFocusDeviceId(last?.id ?? null);
      setActiveDevice(last ?? null);
      setDevicesRefresh((n) => n + 1);
      return last ?? null;
    } catch (err) {
      console.warn("Failed to add device", err);
      return null;
    }
  };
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
        setLastScenePath(path);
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
        const response = await (window as any).nevealdj?.lightingPing?.();
        if (!mounted) return;
        setStatus(response || readyText);
      } catch (error) {
        console.error("lighting ping failed", error);
        if (!mounted) return;
        setStatus(notConnectedText);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [readyText, notConnectedText]);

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
        setLastScenePath(storedPath);
        setSelectedScene(storedPath || "none");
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

  useEffect(() => {
    if (!focusDeviceId || !tree.current) return;
    const id = String(focusDeviceId);
    const raf = requestAnimationFrame(() => {
      tree.current?.select(id);
    });
    return () => cancelAnimationFrame(raf);
  }, [focusDeviceId, devicesRefresh]);

  useEffect(() => {
    const handleDeviceUpdate = (event: CustomEvent) => {
      const detail = event.detail || {};
      const deviceId = detail.deviceId ?? detail.id;
      if (!deviceId || !activeDevice || String(activeDevice.id) !== String(deviceId)) return;
      setActiveDevice((prev) => {
        if (!prev) return prev;
        const nextType = detail.device_type ?? detail.deviceType;
        return {
          ...prev,
          name: detail.name !== undefined ? detail.name : prev.name,
          enabled: detail.enabled !== undefined ? detail.enabled : prev.enabled,
          device_type: nextType !== undefined ? nextType : (prev as any).device_type,
          deviceType: undefined,
          channels: detail.channels !== undefined ? detail.channels : (prev as any).channels,
          assigned_channel:
            detail.channel !== undefined ? detail.channel : (prev as any).assigned_channel,
          assignedChannel: undefined,
        };
      });
    };
    // @ts-ignore CustomEvent typing
    window.addEventListener("dmx-device-updated", handleDeviceUpdate as EventListener);
    return () => {
      // @ts-ignore
      window.removeEventListener("dmx-device-updated", handleDeviceUpdate as EventListener);
    };
  }, [activeDevice]);

  return (
    <main className="grid grid-cols-[300px_1fr] h-full">
      <main className="grid grid-rows-[auto_minmax(0,1fr)_minmax(0,1fr)] h-full">
        <main className="space-y-1">
          <div className="module flex justify-between p-1">
            <p className="text-sm text-gray-400 font-bold">Agregar Dispositivo</p>
          </div>
          <div className="module p-1">
            <PaletteBar
              palette={PALETTE}
              onPaletteDragStart={proxyPaletteDragStart}
              onSpawn={proxySpawnFromPalette}
              onReset={proxyClearLayout}
            />
          </div>
        </main>
        <main className="min-h-0 overflow-hidden flex flex-col h-full">
          <div className="module flex justify-between p-1">
            <p className="text-sm text-gray-400 font-bold">{t('lighting.devices')}</p>
            {/* {configScenePath && !configError ? (
              <div className="flex gap-1">
                <button
                  onClick={() => {
                    addDevice();
                  }}
                  className='border-gray-700 border-solid border rounded-full size-5 flex items-center justify-center bg-gray-800 cursor-pointer'
                  title="Agregar dispositivo"
                >
                  <i className="pi pi-plus text-gray-500 text-[.6em]"></i>
                </button>
              </div>
            ) : null} */}
          </div>
          <div className="module h-full">
            <DMXDevicesList
              scenePath={configScenePath}
              refreshToken={devicesRefresh}
              focusDeviceId={focusDeviceId}
              // treeRef={tree}
              onSelectDevice={(device) => {
                setActiveDevice(device);
                setFocusDeviceId(device?.id ?? null);
              }}
            />
          </div>
        </main>
        <main className="min-h-0 overflow-hidden grid h-full">
          {activeDevice && Boolean(configScenePath) && !configError ? (
            <div className="h-full min-h-0 overflow-hidden">
              <DMXDeviceInspector
                device={activeDevice}
                hasScene={Boolean(configScenePath)}
                hasConfigError={configError}
                scenePath={configScenePath}
              />
            </div>
          ) : (
            <main className="h-full min-h-0 overflow-hidden">
              <div className="module flex justify-between p-1">
                <p className="text-sm text-gray-400 font-bold">{t("lighting.inspectorTitle")}</p>
              </div>
              <div className="module-1 h-full"></div>
            </main>
          )}
        </main>
      </main>
      <main className="grid grid-rows-[calc(100vh-336px)_300px] h-full">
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
          <main className="min-h-0 overflow-hidden flex flex-col h-full">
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
                      setSelectedScene((prev) => prev);
                      openCreator();
                      return;
                    }
                    setSelectedScene(value);
                    if (value === "none") {
                      setConfigScenePath(null);
                      setLastScenePath(null);
                      (window as any).nevealdj?.setConfig?.({ lighting: { path: null } }).catch?.((err: any) => {
                        console.warn("lighting config update failed", err);
                      });
                      return;
                    }
                    setConfigScenePath(value);
                    setLastScenePath(value);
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
                  className='border-gray-700 border-solid border rounded-full size-5 flex items-center justify-center bg-gray-800 cursor-pointer'
                  title={scenesDir ? `${t('lighting.openDir')} (${scenesDir})` : t('lighting.openDir')}
                >
                  <i className="pi pi-folder-open text-gray-500 text-[.8em]"></i>
                </button>
                <button className='border-gray-700 border-solid border rounded-full size-5 flex items-center justify-center bg-gray-800 cursor-pointer'><i className="pi pi-window-maximize text-gray-500 text-[.8em]"></i></button>
              </div>
            </div>
            <div className="h-full min-h-0 min-w-0 overflow-y-auto">
              {configScenePath && !configError ? (
                <Workspace
                  ref={workspaceRef}
                  scenePath={configScenePath}
                  onCreateDevice={addDevice}
                  onFocusDevice={(deviceId) => {
                    setFocusDeviceId(deviceId);
                  }}
                />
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
        <main>
          <DMXView range={[...Array(512).keys()]} />
        </main>
      </main>
      {/* <main className='grid grid-rows-[1fr_300px]'>
        <main>
          
        <main>
          <DMXView range={[...Array(512).keys()]} />
        </main>
      </main> */}
    </main>
  );
}

export default LightingMode;
