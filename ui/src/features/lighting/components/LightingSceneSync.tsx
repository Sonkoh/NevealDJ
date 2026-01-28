import { useEffect, useRef } from "react";
import { useLightingContext } from "../context/LightingContext";
import { normalizeSceneDeviceTypes } from "../workspace/devices/deviceTypes";
import { useI18n } from "../../../i18n";
import {
  normalizeCues,
  normalizeDecorations,
  normalizeDeviceFolders,
  normalizeDevices,
} from "../utils/sceneData";

type LightingSceneSyncProps = {
  activeScene: string | null;
  refreshToken?: number;
  onSceneError?: (message: string) => void;
};

const MAX_SCENE_RETRIES = 10;
const RETRY_BASE_MS = 400;
const RETRY_MAX_MS = 2000;
const SCENE_CACHE_PREFIX = "lighting.scene.cache.";
const STORE_FILE = "lighting_cache.json";
let storePromise: Promise<any> | null = null;

const getSceneCacheKey = (path: string) => `${SCENE_CACHE_PREFIX}${encodeURIComponent(path)}`;

const getStore = async () => {
  if (!storePromise) {
    storePromise = import("@tauri-apps/plugin-store").then(({ Store }) => new Store(STORE_FILE));
  }
  return storePromise;
};

const readSceneCache = async (path: string) => {
  try {
    const store = await getStore();
    const value = await store.get(getSceneCacheKey(path));
    return value && typeof value === "object" ? value : null;
  } catch (err) {
    return null;
  }
};

const writeSceneCache = async (path: string, payload: any) => {
  try {
    const store = await getStore();
    await store.set(getSceneCacheKey(path), payload);
    await store.save();
  } catch (err) {
    // ignore storage errors
  }
};

const LightingSceneSync = function LightingSceneSync({
  activeScene,
  refreshToken = 0,
  onSceneError,
}: LightingSceneSyncProps) {
  const { t } = useI18n();
  const {
    setDevices,
    setDeviceTypes,
    setDeviceFolders,
    setCues,
    setCueSmoothMs,
    setSceneLayoutUnit,
    setSceneLoadedPath,
    setSceneName,
  } = useLightingContext();
  const lastLoadedSceneRef = useRef<string | null>(null);
  const lastRefreshRef = useRef<number | null>(null);
  const retryRef = useRef<{ scene: string | null; attempt: number; timer?: number }>({
    scene: null,
    attempt: 0,
  });

  useEffect(() => {
    if (!activeScene) {
      setDevices([]);
      setDeviceTypes([]);
      setDeviceFolders([]);
      setCues([]);
      setCueSmoothMs(0);
      setSceneLayoutUnit(null);
      setSceneLoadedPath(null);
      setSceneName(null);
      lastLoadedSceneRef.current = null;
      lastRefreshRef.current = null;
      return;
    }

    if (lastLoadedSceneRef.current === activeScene && lastRefreshRef.current === refreshToken) {
      return;
    }

    let mounted = true;
    if (retryRef.current.timer) {
      window.clearTimeout(retryRef.current.timer);
      retryRef.current.timer = undefined;
    }
    retryRef.current.scene = activeScene;
    retryRef.current.attempt = 0;
    lastLoadedSceneRef.current = activeScene;
    lastRefreshRef.current = refreshToken;

    const applyScenePayload = (scene: any, loadedPath: string) => {
      const rawDeviceTypes = Array.isArray(scene?.device_types)
        ? scene.device_types
        : Array.isArray(scene?.deviceTypes)
          ? scene.deviceTypes
          : [];
      const normalizedTypes = normalizeSceneDeviceTypes(rawDeviceTypes);
      const deviceNameTemplate = t("lighting.device.defaultName", "Device {index}");
      const getDefaultDeviceName = (index: number) =>
        deviceNameTemplate.replace("{index}", String(index + 1));
      const list = normalizeDevices(
        Array.isArray(scene?.devices) ? scene.devices : [],
        normalizedTypes,
        getDefaultDeviceName,
      );
      const decorations = normalizeDecorations(
        Array.isArray(scene?.decorations)
          ? scene.decorations
          : Array.isArray(scene?.trusses)
            ? scene.trusses
            : [],
        t("lighting.deviceLabel.truss"),
      );
      const folders = normalizeDeviceFolders(
        Array.isArray(scene?.device_folders)
          ? scene.device_folders
          : Array.isArray(scene?.deviceFolders)
            ? scene.deviceFolders
            : [],
      );
      const cues = normalizeCues(Array.isArray(scene?.cues) ? scene.cues : []);
      const smoothRaw = scene?.cue_smooth_ms ?? scene?.cueSmoothMs ?? scene?.cueSmooth;
      const smoothMs = Number(smoothRaw);
      const sceneName =
        typeof scene?.name === "string" && scene.name.trim()
          ? scene.name.trim()
          : null;
      const layoutUnit =
        typeof scene?.layout_unit === "string"
          ? scene.layout_unit
          : typeof scene?.layoutUnit === "string"
            ? scene.layoutUnit
            : null;
      setDevices([...decorations, ...list]);
      setDeviceTypes(normalizedTypes);
      setDeviceFolders(folders);
      setCues(cues);
      setCueSmoothMs(Number.isFinite(smoothMs) ? Math.max(0, Math.round(smoothMs)) : 0);
      setSceneLayoutUnit(layoutUnit);
      setSceneLoadedPath(loadedPath);
      setSceneName(sceneName);
    };

    let cachedScene: any = null;
    void (async () => {
      const cached = await readSceneCache(activeScene);
      if (!mounted) return;
      if (cached) {
        cachedScene = cached;
        applyScenePayload(cached, activeScene);
      }
    })();

    const loadScene = async (attempt: number) => {
      try {
        const scene = await (window as any).nevealdj?.readLightingScene?.(activeScene);
        if (!mounted) return;
        if (!scene || typeof scene !== "object") {
          throw new Error("Scene data unavailable");
        }
        applyScenePayload(scene, activeScene);
        void writeSceneCache(activeScene, {
          device_types: Array.isArray(scene?.device_types) ? scene.device_types : scene?.deviceTypes ?? [],
          devices: Array.isArray(scene?.devices) ? scene.devices : [],
          decorations: Array.isArray(scene?.decorations)
            ? scene.decorations
            : Array.isArray(scene?.trusses)
              ? scene.trusses
              : [],
          device_folders: Array.isArray(scene?.device_folders)
            ? scene.device_folders
            : Array.isArray(scene?.deviceFolders)
              ? scene.deviceFolders
              : [],
          cues: Array.isArray(scene?.cues) ? scene.cues : [],
          cue_smooth_ms: scene?.cue_smooth_ms ?? scene?.cueSmoothMs ?? scene?.cueSmooth ?? 0,
          name: scene?.name ?? null,
          layout_unit: scene?.layout_unit ?? scene?.layoutUnit ?? null,
        });
      } catch (err: any) {
        if (!mounted) return;
        if (attempt < MAX_SCENE_RETRIES) {
          retryRef.current.attempt = attempt + 1;
          const delay = Math.min(RETRY_BASE_MS * (attempt + 1), RETRY_MAX_MS);
          retryRef.current.timer = window.setTimeout(() => {
            void loadScene(attempt + 1);
          }, delay);
          return;
        }
        const fallback = cachedScene ?? (await readSceneCache(activeScene));
        if (fallback) {
          applyScenePayload(fallback, activeScene);
          return;
        }
        const message =
          typeof err?.message === "string" && err.message.trim()
            ? err.message.trim()
            : t("lighting.error.sceneLoadFailed");
        setDevices([]);
        setDeviceTypes([]);
        setDeviceFolders([]);
        setCues([]);
        setCueSmoothMs(0);
        setSceneLayoutUnit(null);
        setSceneLoadedPath(null);
        setSceneName(null);
        onSceneError?.(message);
      }
    };

    void loadScene(0);

    return () => {
      mounted = false;
      if (retryRef.current.timer) {
        window.clearTimeout(retryRef.current.timer);
        retryRef.current.timer = undefined;
      }
    };
  }, [
    activeScene,
    onSceneError,
    refreshToken,
    setCueSmoothMs,
    setCues,
    setDeviceFolders,
    setDeviceTypes,
    setDevices,
    setSceneLayoutUnit,
    setSceneLoadedPath,
    t,
  ]);

  return null;
};

export default LightingSceneSync;
