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
    lastLoadedSceneRef.current = activeScene;
    lastRefreshRef.current = refreshToken;

    (async () => {
      try {
        const scene = await (window as any).nevealdj?.readLightingScene?.(activeScene);
        if (!mounted) return;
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
        setSceneLoadedPath(activeScene);
        setSceneName(sceneName);
      } catch (err: any) {
        if (!mounted) return;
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
    })();

    return () => {
      mounted = false;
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
