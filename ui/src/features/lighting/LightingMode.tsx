import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Workspace from './workspace/core';
import DMXDevicesList from './components/DMXDevicesList';
import DMXDeviceInspector from './components/DMXDeviceInspector';
import { useI18n } from '../../i18n';
import useLightingSceneModal from './hooks/useLightingSceneModal';
import { useLightingContext } from './context/LightingContext';
import { notifyError, notifySuccess } from '../../shared/utils/notifications';
import DMXView from './components/DMXView';
import DMXChannelsView from './components/DMXChannelsView';
import PaletteBar from './workspace/PaletteBar';
import { WorkspaceViewProvider } from './context/WorkspaceViewContext';
import Truss from './workspace/devices/Truss';
import ConfigDevicesWindow from './components/ConfigDevicesWindow';
import Fader from '../../shared/components/Fader';
import { getDmxValue } from './context/dmxStore';
import Stage from './workspace/devices/Stage';
import DMXTimeline, { type TimelineCueApi, type TimelineCueSnapshot } from './components/DMXTimeline';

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
    setDevices,
    selectedDeviceIds,
    cues,
    setCues,
    cueSmoothMs,
    setCueSmoothMs,
    setSelectedDeviceIds,
    setDmxValue,
    activeDeviceId,
    setActiveDeviceId,
    configScenePath,
    setConfigScenePath,
    configError,
    setConfigError,
  } = useLightingContext();
  const [devicesRefresh, setDevicesRefresh] = useState<number>(0);
  const [showConfigDevicesWindow, setShowConfigDevicesWindow] = useState<boolean>(false);
  const [showAutoAssignModal, setShowAutoAssignModal] = useState<boolean>(false);
  const [autoAssigning, setAutoAssigning] = useState<boolean>(false);
  const [activeBottomTab, setActiveBottomTab] = useState<"dmx" | "channels">("dmx");
  const [isCueRecording, setIsCueRecording] = useState<boolean>(false);
  const [cueRecordMode, setCueRecordMode] = useState<"dmx" | "channels">("dmx");
  const [shiftHeld, setShiftHeld] = useState<boolean>(false);
  const [dmxPage, setDmxPage] = useState<number>(0);
  const [channelsPage, setChannelsPage] = useState<number>(0);
  const [channelsTotal, setChannelsTotal] = useState<number>(0);
  const [changedDmxChannels, setChangedDmxChannels] = useState<Set<number>>(new Set());
  const [changedChannelsByDevice, setChangedChannelsByDevice] = useState<Map<string, Set<string>>>(
    new Map(),
  );
  const recordedDmxRef = useRef<Map<number, number>>(new Map());
  const recordedChannelRef = useRef<Map<string, { id: string; value: number; deviceIds: string[] }>>(
    new Map(),
  );
  const cueTransitionRef = useRef<number | null>(null);
  const cueModeWarnedRef = useRef<boolean>(false);
  const timelineRecordChannelRef = useRef<
    ((channelId: string, raw: number, deviceId?: string) => void) | null
  >(null);
  const [isTimelineCueRecording, setIsTimelineCueRecording] = useState(false);
  const timelineCueApiRef = useRef<TimelineCueApi | null>(null);
  const [timelineCueSnapshots, setTimelineCueSnapshots] = useState<Record<string, TimelineCueSnapshot>>({});
  const timelineCueSnapshotsRef = useRef<Record<string, TimelineCueSnapshot>>({});
  const [timelineCueProgress, setTimelineCueProgress] = useState<Record<string, { progress: number; playing: boolean }>>({});
  const timelineCueLoopOverrideRef = useRef<Map<string, boolean>>(new Map());
  const layoutRef = useRef<HTMLElement>(null);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);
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

  const getActiveScenePath = useCallback(() => {
    const path = configScenePath ?? selectedScene;
    if (!path || path === "none") return null;
    return path;
  }, [configScenePath, selectedScene]);

  const handleAutoAssignConfirm = useCallback(async () => {
    const path = getActiveScenePath();
    if (!path) {
      notifyError(t("lighting.error.noSceneActive"), "lighting");
      return;
    }
    if (autoAssigning) return;
    setAutoAssigning(true);
    try {
      const typeById = new Map<string, any>();
      deviceTypes.forEach((entry) => {
        if (entry?.id) typeById.set(String(entry.id), entry);
      });
      const sortedDevices = devices
        .filter((device: any) => device && device.device !== false)
        .slice()
        .sort((a: any, b: any) => {
          const aIndex = Number.isFinite(a?.positionIndex) ? a.positionIndex : Number.POSITIVE_INFINITY;
          const bIndex = Number.isFinite(b?.positionIndex) ? b.positionIndex : Number.POSITIVE_INFINITY;
          if (aIndex === bIndex) {
            return String(a?.name ?? "").localeCompare(String(b?.name ?? ""));
          }
          return aIndex - bIndex;
        });
      let nextChannel = 0;
      const assignedById = new Map<string, number>();
      sortedDevices.forEach((device: any) => {
        const typeEntry = typeById.get(String(device?.device_type_id ?? device?.deviceTypeId ?? ""));
        const rawCount =
          typeEntry?.channelCount ??
          (Array.isArray(typeEntry?.config) ? typeEntry.config.length : undefined) ??
          (Array.isArray(device?.channels) ? device.channels.length : undefined) ??
          1;
        const count = Math.min(32, Math.max(1, Math.round(Number(rawCount))));
        assignedById.set(String(device.id), nextChannel);
        nextChannel += count;
      });
      setDevices((prev) =>
        prev.map((device: any) => {
          const id = String(device?.id ?? "");
          if (!assignedById.has(id)) return device;
          const assigned_channel = assignedById.get(id) ?? 0;
          if (device && typeof device.render === "function") {
            device.assigned_channel = assigned_channel;
            return device;
          }
          return { ...device, assigned_channel };
        }),
      );
      const api = (window as any).nevealdj;
      if (!api?.setLightingDeviceChannel) {
        notifyError(t("lighting.error.apiUnavailable"), "lighting");
        return;
      }
      const results = await Promise.allSettled(
        Array.from(assignedById.entries()).map(([deviceId, channel]) =>
          api.setLightingDeviceChannel({ path, deviceId, channel }),
        ),
      );
      const failed = results.some((res) => res.status === "rejected");
      if (failed) {
        notifyError(t("lighting.autoAssign.failed"), "lighting");
      } else {
        notifySuccess(t("lighting.autoAssign.success"), "lighting");
      }
      assignedById.forEach((channel, deviceId) => {
        window.dispatchEvent(
          new CustomEvent("dmx-device-updated", { detail: { deviceId, channel } }),
        );
      });
      setShowAutoAssignModal(false);
    } finally {
      setAutoAssigning(false);
    }
  }, [autoAssigning, configScenePath, deviceTypes, devices, getActiveScenePath, selectedScene, setDevices, t]);

  const loadScenes = useCallback(async () => {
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
  }, [setScenes, setScenesDir]);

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
  }, [loadScenes]);

  useEffect(() => {
    const handleOpenScene = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      const pathValue =
        detail && typeof detail.path === "string" && detail.path.trim() ? detail.path.trim() : null;
      if (!pathValue) return;
      setConfigError(false);
      setConfigScenePath(pathValue);
      setSelectedScene(pathValue);
      loadScenes();
      (window as any).nevealdj?.setActiveLightingScene?.(pathValue)?.catch?.((err: any) =>
        console.warn("lighting set active failed", err),
      );
      (window as any).nevealdj?.setConfig?.({ lighting: { path: pathValue } })?.catch?.((err: any) => {
        console.warn("lighting config update failed", err);
      });
    };
    window.addEventListener("nevealdj:open-scene", handleOpenScene as EventListener);
    return () => {
      window.removeEventListener("nevealdj:open-scene", handleOpenScene as EventListener);
    };
  }, [loadScenes]);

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
  const cueScenePath =
    configScenePath ?? (selectedScene && selectedScene !== "none" ? selectedScene : null);
  const [cuePage, setCuePage] = useState(0);
  const cuePageSize = 20;
  const cueTotal = 100;
  const cueMaxPage = Math.max(0, Math.ceil(cueTotal / cuePageSize) - 1);
  const cueSlots = useMemo(() => {
    try {
      const start = cuePage * cuePageSize;
      return Array.from({ length: cuePageSize }, (_, idx) => {
        const number = start + idx + 1;
        const id = `C${number}`;
        return { id, name: id };
      }).filter((slot) => Number(slot.id.slice(1)) <= cueTotal);
    } catch (err) {
      console.error("useMemo(cueSlots) error:", err, { selectedScene, scenesCount: Array.isArray(scenes) ? scenes.length : null });
      return [] as Array<{ id: string; name: string }>;
    }
  }, [cuePage, cuePageSize, cueTotal, selectedScene, scenes]);
  const handleCuePagePrev = useCallback(() => {
    setCuePage((prev) => Math.max(0, prev - 1));
  }, []);
  const handleCuePageNext = useCallback(() => {
    setCuePage((prev) => Math.min(cueMaxPage, prev + 1));
  }, [cueMaxPage]);

  useEffect(() => {
    setCuePage((prev) => Math.max(0, Math.min(cueMaxPage, prev)));
  }, [cueMaxPage]);
  const cueById = useMemo(() => {
    try {
      const map = new Map<string, typeof cues[number]>();
      cues.forEach((cue) => {
        if (cue?.id) {
          map.set(String(cue.id), cue);
        }
      });
      return map;
    } catch (err) {
      console.error("useMemo(cueById) error:", err, { cuesLength: Array.isArray(cues) ? cues.length : null, selectedScene });
      return new Map<string, typeof cues[number]>();
    }
  }, [cues]);

  const smoothDisplay = useMemo(() => {
    try {
      const raw = Number(cueSmoothMs);
      const seconds = Number.isFinite(raw) ? raw / 1000 : 0;
      return seconds.toFixed(3);
    } catch (err) {
      console.error("useMemo(smoothDisplay) error:", err, { cueSmoothMs, selectedScene });
      return "0.000";
    }
  }, [cueSmoothMs]);
  const cueIsSet = useCallback(
    (cue?: (typeof cues)[number] | null, cueId?: string) => {
      const hasChannels = Boolean(cue?.channels?.length);
      const hasDmx = Boolean(cue?.dmx?.length);
      const id = String(cue?.id ?? cueId ?? "");
      const hasTimeline = id ? Boolean(timelineCueSnapshots[id]) : false;
      return hasChannels || hasDmx || hasTimeline;
    },
    [timelineCueSnapshots],
  );

  const PAGE_SIZE = 8;
  const dmxTotal = 512;
  const dmxMaxPage = Math.max(0, Math.ceil(dmxTotal / PAGE_SIZE) - 1);
  const channelsMaxPage = Math.max(0, Math.ceil(channelsTotal / PAGE_SIZE) - 1);

  useEffect(() => {
    setDmxPage((prev) => Math.max(0, Math.min(dmxMaxPage, prev)));
  }, [dmxMaxPage]);

  useEffect(() => {
    setChannelsPage((prev) => Math.max(0, Math.min(channelsMaxPage, prev)));
  }, [channelsMaxPage]);

  const resetCueRecording = useCallback(() => {
    recordedDmxRef.current.clear();
    recordedChannelRef.current.clear();
    setChangedDmxChannels(new Set());
    setChangedChannelsByDevice(new Map());
    cueModeWarnedRef.current = false;
  }, []);

  const stopCueRecording = useCallback(
    (reset = false) => {
      setIsCueRecording(false);
      if (reset) {
        resetCueRecording();
      }
    },
    [resetCueRecording],
  );

  const toggleCueRecording = useCallback(() => {
    setIsCueRecording((prev) => {
      const next = !prev;
      if (next) {
        setCueRecordMode("channels");
        setIsTimelineCueRecording(false);
      }
      return next;
    });
  }, []);

  const toggleTimelineCueRecording = useCallback(() => {
    setIsTimelineCueRecording((prev) => {
      const next = !prev;
      if (next) {
        stopCueRecording(false);
      }
      return next;
    });
  }, [stopCueRecording]);


  useEffect(() => {
    stopCueRecording(true);
  }, [cueScenePath, stopCueRecording]);

  useEffect(() => {
    setTimelineCueSnapshots({});
    setIsTimelineCueRecording(false);
  }, [cueScenePath]);

  useEffect(() => {
    setTimelineCueProgress({});
  }, [cueScenePath]);

  useEffect(() => {
    timelineCueSnapshotsRef.current = timelineCueSnapshots;
  }, [timelineCueSnapshots]);

  useEffect(() => {
    setTimelineCueSnapshots((prev) => {
      const next: Record<string, TimelineCueSnapshot> = {};
      const validIds = new Set<string>();
      cues.forEach((cue) => {
        const id = String(cue?.id ?? "");
        if (!id) return;
        validIds.add(id);
        if (cue.timeline) {
          next[id] = {
            ...cue.timeline,
            loop: cue.timeline.loop ?? prev[id]?.loop ?? false,
          };
        } else if (prev[id]) {
          next[id] = prev[id];
        }
      });
      if (Object.keys(next).length === Object.keys(prev).length && Object.keys(next).every((id) => prev[id])) {
        return prev;
      }
      return next;
    });
  }, [cues]);

  useEffect(() => {
    const validIds = new Set(cues.map((cue) => String(cue.id)));
    setTimelineCueProgress((prev) => {
      const entries = Object.entries(prev).filter(([id]) => validIds.has(id));
      if (entries.length === Object.keys(prev).length) return prev;
      return Object.fromEntries(entries);
    });
  }, [cues]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Shift") {
        setShiftHeld(true);
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Shift") {
        setShiftHeld(false);
      }
    };
    const handleBlur = () => setShiftHeld(false);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (cueTransitionRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(cueTransitionRef.current);
      }
    };
  }, []);

  const clampByte = useCallback((value: number) => {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return 0;
    return Math.min(255, Math.max(0, n));
  }, []);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const selectedDeviceIdSet = useMemo(() => {
    try {
      return new Set(selectedDeviceIds.map((id) => String(id)));
    } catch (err) {
      console.error("useMemo(selectedDeviceIdSet) error:", err, { selectedDeviceIdsLength: Array.isArray(selectedDeviceIds) ? selectedDeviceIds.length : null });
      return new Set<string>();
    }
  }, [selectedDeviceIds]);

  const recordingDeviceIdSet = selectedDeviceIdSet;

  const selectedChannelSets = useMemo(() => {
    try {
      const dmxChannels = new Set<number>();
      const channelIds = new Set<string>();
      if (!recordingDeviceIdSet.size) {
        return { dmxChannels, channelIds };
      }

      devices.forEach((device: any) => {
        const id = String(device?.id ?? "");
        if (!id || !recordingDeviceIdSet.has(id)) return;
        if (device?.device === false) return;
        const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
        if (type === "TRUSS") return;
        const typeEntryId = device?.device_type_id ?? device?.deviceTypeId ?? null;
        const typeEntry = typeEntryId
          ? deviceTypes.find((entry) => entry.id === typeEntryId)
          : undefined;
        const channels =
          typeEntry?.config?.length
            ? typeEntry.config.map((channel, idx) => ({
              key: idx,
              name: channel.id,
            }))
            : Array.isArray(device?.channels)
              ? device.channels
              : [];
        const baseRaw = device?.assigned_channel ?? device?.assignedChannel ?? 0;
        const base = Number(baseRaw);
        if (!Number.isFinite(base)) return;
        channels.forEach((ch: any, idx: number) => {
          const name = typeof ch?.name === "string" ? ch.name : "";
          if (!name || name === "CH_NONE") return;
          const key = typeof ch?.key === "number" ? ch.key : idx;
          const channelNumber = base + key;
          if (!Number.isFinite(channelNumber)) return;
          dmxChannels.add(channelNumber);
          channelIds.add(name);
        });
      });

      return { dmxChannels, channelIds };
    } catch (err) {
      console.error("useMemo(selectedChannelSets) error:", err, { devicesLength: Array.isArray(devices) ? devices.length : null, deviceTypesLength: Array.isArray(deviceTypes) ? deviceTypes.length : null });
      return { dmxChannels: new Set<number>(), channelIds: new Set<string>() };
    }
  }, [devices, deviceTypes, recordingDeviceIdSet]);

  const updateChangedChannelByDevice = useCallback(
    (deviceId: string, channelId: string, recorded: boolean) => {
      setChangedChannelsByDevice((prev) => {
        const id = String(deviceId);
        const next = new Map(prev);
        const current = next.get(id) ?? new Set<string>();
        const updated = new Set(current);
        if (recorded) {
          if (updated.has(channelId)) return prev;
          updated.add(channelId);
        } else {
          if (!updated.has(channelId)) return prev;
          updated.delete(channelId);
        }
        if (updated.size) {
          next.set(id, updated);
        } else {
          next.delete(id);
        }
        return next;
      });
    },
    [],
  );

  const highlightedChannelIds = useMemo(() => {
    const ids = Array.from(selectedDeviceIdSet.values());
    if (!ids.length) return new Set<string>();
    const sets = ids.map((id) => changedChannelsByDevice.get(id) ?? new Set<string>());
    if (!sets.length) return new Set<string>();
    const [first, ...rest] = sets;
    const intersection = new Set<string>(first);
    rest.forEach((set) => {
      Array.from(intersection.values()).forEach((entry) => {
        if (!set.has(entry)) intersection.delete(entry);
      });
    });
    return intersection;
  }, [changedChannelsByDevice, selectedDeviceIdSet]);

  const resolveChannelTargets = useCallback(
    (channelId: string, deviceFilter?: Set<string>) => {
      const targets = new Set<number>();
      const id = channelId.trim();
      if (!id) return targets;
      devices.forEach((device: any) => {
        if (!device) return;
        if (deviceFilter && !deviceFilter.has(String(device?.id ?? ""))) return;
        if (device.device === false) return;
        const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
        if (type === "TRUSS") return;
        const typeEntryId = device?.device_type_id ?? device?.deviceTypeId ?? null;
        const typeEntry = typeEntryId
          ? deviceTypes.find((entry) => entry.id === typeEntryId)
          : undefined;
        const channels =
          typeEntry?.config?.length
            ? typeEntry.config.map((channel, idx) => ({
              key: idx,
              name: channel.id,
            }))
            : Array.isArray(device?.channels)
              ? device.channels
              : [];
        const baseRaw = device?.assigned_channel ?? device?.assignedChannel ?? 0;
        const base = Number(baseRaw);
        if (!Number.isFinite(base)) return;
        channels.forEach((ch: any, idx: number) => {
          const name = typeof ch?.name === "string" ? ch.name : "";
          if (!name || name !== id) return;
          const key = typeof ch?.key === "number" ? ch.key : idx;
          const channelNumber = base + key;
          if (Number.isFinite(channelNumber)) {
            targets.add(channelNumber);
          }
        });
      });
      return targets;
    },
    [devices, deviceTypes],
  );

  const recordDmxChange = useCallback(
    () => {
      if (!isCueRecording) return;
      if (!cueModeWarnedRef.current) {
        notifyError(t("lighting.cues.modeLocked", "Solo puedes grabar canales."));
        cueModeWarnedRef.current = true;
      }
    },
    [isCueRecording, t],
  );

  const toggleDmxRecord = useCallback(
    () => {
      if (!isCueRecording) return;
      if (!cueModeWarnedRef.current) {
        notifyError(t("lighting.cues.modeLocked", "Solo puedes grabar canales."));
        cueModeWarnedRef.current = true;
      }
    },
    [isCueRecording, t],
  );

  const recordChannelIdChange = useCallback(
    (channelId: string, raw: number) => {
      const id = channelId.trim();
      if (!id) return;
      const value = clampByte(raw);
      timelineRecordChannelRef.current?.(id, raw);
      if (!isCueRecording) return;
      if (cueRecordMode === "dmx") {
        if (!cueModeWarnedRef.current) {
          notifyError(t("lighting.cues.modeLocked", "Solo puedes grabar DMX en este modo."));
          cueModeWarnedRef.current = true;
        }
        return;
      }
      if (cueRecordMode !== "channels") return;
      if (!recordingDeviceIdSet.size) return;
      if (!selectedChannelSets.channelIds.has(id)) return;
      const deviceIds = Array.from(recordingDeviceIdSet.values()).map((entry) => String(entry));
      deviceIds.forEach((deviceId) => {
        const key = `${id}::${deviceId}`;
        recordedChannelRef.current.set(key, { id, value, deviceIds: [deviceId] });
        updateChangedChannelByDevice(deviceId, id, true);
      });
    },
    [
      clampByte,
      cueRecordMode,
      isCueRecording,
      recordingDeviceIdSet,
      selectedChannelSets.channelIds,
      t,
      updateChangedChannelByDevice,
    ],
  );

  const recordChannelForDevice = useCallback(
    (deviceId: string, channelId: string, raw: number) => {
      const id = channelId.trim();
      if (!id || id === "CH_NONE") return;
      const device = String(deviceId ?? "");
      if (!device) return;
      const value = clampByte(raw);
      timelineRecordChannelRef.current?.(id, raw, device);
      if (!isCueRecording) return;
      if (cueRecordMode === "dmx") {
        if (!cueModeWarnedRef.current) {
          notifyError(t("lighting.cues.modeLocked", "Solo puedes grabar DMX en este modo."));
          cueModeWarnedRef.current = true;
        }
        return;
      }
      if (cueRecordMode !== "channels") return;
      if (!recordingDeviceIdSet.has(device)) return;
      const key = `${id}::${device}`;
      recordedChannelRef.current.set(key, { id, value, deviceIds: [device] });
      updateChangedChannelByDevice(device, id, true);
    },
    [
      clampByte,
      cueRecordMode,
      isCueRecording,
      recordingDeviceIdSet,
      t,
      updateChangedChannelByDevice,
    ],
  );

  const toggleChannelIdRecord = useCallback(
    (channelId: string, raw: number) => {
      if (!isCueRecording) return;
      if (cueRecordMode === "dmx") {
        if (!cueModeWarnedRef.current) {
          notifyError(t("lighting.cues.modeLocked", "Solo puedes grabar DMX en este modo."));
          cueModeWarnedRef.current = true;
        }
        return;
      }
      if (cueRecordMode !== "channels") return;
      if (!recordingDeviceIdSet.size) return;
      const id = channelId.trim();
      if (!id) return;
      if (!selectedChannelSets.channelIds.has(id)) return;
      const deviceIds = Array.from(recordingDeviceIdSet.values()).map((entry) => String(entry));
      const keys = deviceIds.map((deviceId) => `${id}::${deviceId}`);
      const allRecorded = keys.every((key) => recordedChannelRef.current.has(key));
      if (allRecorded) {
        deviceIds.forEach((deviceId) => {
          const key = `${id}::${deviceId}`;
          recordedChannelRef.current.delete(key);
          updateChangedChannelByDevice(deviceId, id, false);
        });
        return;
      }
      const value = clampByte(raw);
      deviceIds.forEach((deviceId) => {
        const key = `${id}::${deviceId}`;
        recordedChannelRef.current.set(key, { id, value, deviceIds: [deviceId] });
        updateChangedChannelByDevice(deviceId, id, true);
      });
    },
    [
      clampByte,
      cueRecordMode,
      isCueRecording,
      recordingDeviceIdSet,
      selectedChannelSets.channelIds,
      t,
      updateChangedChannelByDevice,
    ],
  );

  const mapDmxRecordToChannels = useCallback(
    (entries: Array<[number, number]>) => {
      if (!entries.length) return [];
      const lookup = new Map<number, Array<{ deviceId: string; channelId: string }>>();
      devices.forEach((device: any) => {
        if (!device) return;
        if (device.device === false) return;
        const deviceId = String(device?.id ?? "");
        if (!deviceId) return;
        const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
        if (type === "TRUSS") return;
        const typeEntryId = device?.device_type_id ?? device?.deviceTypeId ?? null;
        const typeEntry = typeEntryId ? deviceTypes.find((entry) => entry.id === typeEntryId) : undefined;
        const channels =
          typeEntry?.config?.length
            ? typeEntry.config.map((channel, idx) => ({
              key: idx,
              name: channel.id,
            }))
            : Array.isArray(device?.channels)
              ? device.channels
              : [];
        const baseRaw = device?.assigned_channel ?? device?.assignedChannel ?? 0;
        const base = Number(baseRaw);
        if (!Number.isFinite(base)) return;
        channels.forEach((ch: any, idx: number) => {
          const name = typeof ch?.name === "string" ? ch.name : "";
          if (!name || name === "CH_NONE") return;
          const key = typeof ch?.key === "number" ? ch.key : idx;
          const channelNumber = base + key;
          if (!Number.isFinite(channelNumber)) return;
          const list = lookup.get(channelNumber) ?? [];
          list.push({ deviceId, channelId: name });
          lookup.set(channelNumber, list);
        });
      });
      const mapped = new Map<string, { id: string; value: number; deviceIds: string[] }>();
      entries.forEach(([channel, value]) => {
        const hits =
          lookup.get(channel) ??
          lookup.get(channel + 1) ??
          (channel > 0 ? lookup.get(channel - 1) : undefined);
        if (!hits || !hits.length) return;
        hits.forEach(({ deviceId, channelId }) => {
          const key = `${deviceId}::${channelId}`;
          mapped.set(key, { id: channelId, value: clampByte(value), deviceIds: [deviceId] });
        });
      });
      return Array.from(mapped.values());
    },
    [clampByte, deviceTypes, devices],
  );

  const applyCueTargets = useCallback(
    (targets: Map<number, number>) => {
      if (!targets.size) return;
      const duration = Math.max(0, Math.round(Number(cueSmoothMs) || 0));
      if (cueTransitionRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(cueTransitionRef.current);
        cueTransitionRef.current = null;
      }
      if (duration <= 0 || typeof requestAnimationFrame === "undefined") {
        targets.forEach((value, channel) => {
          setDmxValue(channel, value);
        });
        return;
      }
      const startValues = new Map<number, number>();
      targets.forEach((_value, channel) => {
        startValues.set(channel, getDmxValue(channel));
      });
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        targets.forEach((target, channel) => {
          const from = startValues.get(channel) ?? 0;
          const next = Math.round(from + (target - from) * t);
          setDmxValue(channel, next);
        });
        if (t < 1) {
          cueTransitionRef.current = requestAnimationFrame(tick);
        } else {
          cueTransitionRef.current = null;
        }
      };
      cueTransitionRef.current = requestAnimationFrame(tick);
    },
    [cueSmoothMs, setDmxValue],
  );

  const recordCueToTimeline = useCallback(
    (cue: (typeof cues)[number]) => {
      const recordChannel = timelineRecordChannelRef.current;
      if (!recordChannel) return;
      const recordMap = new Map<string, { id: string; value: number; deviceId?: string }>();

      const addRecord = (id: string, value: number, deviceId?: string) => {
        if (!id) return;
        if (deviceId) {
          const device = String(deviceId);
          if (!device) return;
          recordMap.set(`${device}::${id}`, { id, value, deviceId: device });
          return;
        }
        recordMap.set(id, { id, value });
      };

      let hasChannelRecords = false;
      (cue.channels ?? []).forEach((entry) => {
        const id = typeof entry?.id === "string" ? entry.id.trim() : "";
        if (!id) return;
        const value = clampByte(entry?.value ?? 0);
        const rawDeviceIds = Array.isArray((entry as any)?.deviceIds)
          ? (entry as any).deviceIds
          : Array.isArray((entry as any)?.device_ids)
            ? (entry as any).device_ids
            : [];
        const deviceIds = rawDeviceIds.map((val: any) => String(val)).filter(Boolean);
        if (deviceIds.length) {
          hasChannelRecords = true;
          deviceIds.forEach((deviceId) => addRecord(id, value, deviceId));
          return;
        }
        addRecord(id, value);
        hasChannelRecords = true;
      });

      if (!hasChannelRecords && Array.isArray(cue?.dmx) && cue.dmx.length) {
        const dmxEntries: Array<[number, number]> = [];
        cue.dmx.forEach((entry) => {
          const channel = Number(entry?.channel);
          if (!Number.isFinite(channel)) return;
          dmxEntries.push([channel, Number(entry?.value ?? 0)]);
        });
        const mapped = mapDmxRecordToChannels(dmxEntries);
        mapped.forEach(({ id, value, deviceIds }) => {
          const list = Array.isArray(deviceIds) ? deviceIds : [];
          if (list.length) {
            list.forEach((deviceId) => addRecord(id, value, deviceId));
            return;
          }
          addRecord(id, value);
        });
      }

      recordMap.forEach((record) => {
        if (record.deviceId) {
          recordChannel(record.id, record.value, record.deviceId);
        } else {
          recordChannel(record.id, record.value);
        }
      });
    },
    [clampByte, mapDmxRecordToChannels],
  );

  const handleResetCue = useCallback(
    (event?: React.MouseEvent) => {
      event?.preventDefault();
      timelineCueApiRef.current?.stopAllCuePlayback?.();
      if (isCueRecording) {
        stopCueRecording(true);
      }
      const targets = new Map<number, number>();
      for (let i = 0; i < 512; i += 1) {
        targets.set(i, 0);
      }
      applyCueTargets(targets);
    },
    [applyCueTargets, isCueRecording, stopCueRecording],
  );

  const applyCue = useCallback(
    (cue: (typeof cues)[number]) => {
      const targets = new Map<number, number>();
      (cue.channels ?? []).forEach((entry) => {
        const id = typeof entry?.id === "string" ? entry.id.trim() : "";
        if (!id) return;
        const value = clampByte(entry?.value ?? 0);
        const rawDeviceIds = Array.isArray((entry as any)?.deviceIds)
          ? (entry as any).deviceIds
          : Array.isArray((entry as any)?.device_ids)
            ? (entry as any).device_ids
            : [];
        const deviceFilter =
          rawDeviceIds.length > 0 ? new Set(rawDeviceIds.map((val: any) => String(val))) : undefined;
        const mapped = resolveChannelTargets(id, deviceFilter);
        mapped.forEach((channel) => {
          targets.set(channel, value);
        });
      });
      (cue.dmx ?? []).forEach((entry) => {
        const channel = Math.floor(Number(entry?.channel));
        if (!Number.isFinite(channel) || channel < 0) return;
        targets.set(channel, clampByte(entry?.value ?? 0));
      });
      recordCueToTimeline(cue);
      applyCueTargets(targets);
    },
    [applyCueTargets, clampByte, recordCueToTimeline, resolveChannelTargets],
  );

  const normalizeCuesForSave = useCallback((items: typeof cues) => {
    return items.map((cue) => ({
      ...cue,
      channels: Array.isArray(cue?.channels) ? cue.channels : [],
      dmx: Array.isArray(cue?.dmx) ? cue.dmx : [],
      timeline: cue?.timeline ?? undefined,
    }));
  }, []);

  const persistCues = useCallback(
    async (nextCues: typeof cues, nextSmoothMs?: number) => {
      const path = cueScenePath;
      if (!path) return;
      const api = (window as any).nevealdj;
      if (!api?.setLightingCues) {
        console.warn("[LightingMode] setLightingCues not available");
        return;
      }
      try {
        await api.setLightingCues({
          path,
          cues: normalizeCuesForSave(nextCues),
          cueSmoothMs: nextSmoothMs ?? cueSmoothMs,
        });
      } catch (err) {
        console.warn("[LightingMode] failed to persist cues", err);
      }
    },
    [cueScenePath, cueSmoothMs, normalizeCuesForSave],
  );

  const setTimelineCueLoop = useCallback(
    (cueId: string, loop: boolean, persist = true) => {
      setTimelineCueSnapshots((prev) => {
        const fallback = cueById.get(cueId)?.timeline ?? timelineCueSnapshotsRef.current[cueId];
        const current = prev[cueId] ?? fallback;
        if (!current || current.loop === loop) return prev;
        return { ...prev, [cueId]: { ...current, loop } };
      });
      setCues((prevCues) => {
        let changed = false;
        const nextCues = prevCues.map((cue) => {
          if (String(cue.id) !== cueId) return cue;
          if (!cue.timeline) return cue;
          if (cue.timeline.loop === loop) return cue;
          changed = true;
          return { ...cue, timeline: { ...cue.timeline, loop } };
        });
        if (persist && changed) {
          void persistCues(nextCues);
        }
        return changed ? nextCues : prevCues;
      });
    },
    [cueById, persistCues, setCues],
  );

  const handleTimelineCuePointerDown = useCallback(
    (cueId: string, event: React.PointerEvent) => {
      if (event.button !== 0) return;
      if (event.shiftKey) return;
      if (isCueRecording || isTimelineCueRecording) return;
      const snapshot = timelineCueSnapshotsRef.current[cueId];
      if (!snapshot) return;
      event.preventDefault();
      const api = timelineCueApiRef.current;
      if (event.ctrlKey) {
        timelineCueLoopOverrideRef.current.set(cueId, true);
      } else {
        timelineCueLoopOverrideRef.current.delete(cueId);
      }
      if (api?.isRecording?.()) {
        timelineCueLoopOverrideRef.current.delete(cueId);
        api.loadCueSnapshot(snapshot);
        return;
      }
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      api?.cueKeyDown(cueId, snapshot);
    },
    [isCueRecording, isTimelineCueRecording],
  );

  const handleTimelineCuePointerUp = useCallback(
    (cueId: string, event: React.PointerEvent) => {
      if (event.button !== 0) return;
      if (event.shiftKey) return;
      if (isCueRecording || isTimelineCueRecording) return;
      const snapshot = timelineCueSnapshotsRef.current[cueId];
      if (!snapshot) return;
      event.preventDefault();
      const api = timelineCueApiRef.current;
      if (api?.isRecording?.()) {
        timelineCueLoopOverrideRef.current.delete(cueId);
        return;
      }
      const loopOverride = timelineCueLoopOverrideRef.current.get(cueId) ?? false;
      timelineCueLoopOverrideRef.current.delete(cueId);
      const loopEnabled = loopOverride ? true : Boolean(snapshot.loop);
      if (loopOverride) {
        setTimelineCueLoop(cueId, true);
      }
      (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
      const playbackSnapshot = loopOverride ? { ...snapshot, loop: true } : snapshot;
      api?.cueKeyUp(cueId, playbackSnapshot);
      api?.setCueLoop(cueId, loopEnabled);
    },
    [isCueRecording, isTimelineCueRecording, setTimelineCueLoop],
  );

  const handleTimelineCueLoopClick = useCallback(
    (event: React.MouseEvent, cueId: string) => {
      event.preventDefault();
      event.stopPropagation();
      const snapshot = timelineCueSnapshotsRef.current[cueId]
        ?? timelineCueSnapshots[cueId]
        ?? cueById.get(cueId)?.timeline;
      if (!snapshot) return;
      const api = timelineCueApiRef.current;
      const isPlaying = Boolean(timelineCueProgress[cueId]?.playing);
      const nextLoop = !snapshot.loop;
      setTimelineCueLoop(cueId, nextLoop);
      api?.setCueLoop(cueId, nextLoop);
      if (!isPlaying && nextLoop) {
        const playbackSnapshot = { ...snapshot, loop: true };
        api?.cueKeyDown?.(cueId, playbackSnapshot);
        api?.cueKeyUp?.(cueId, playbackSnapshot);
      }
    },
    [cueById, setTimelineCueLoop, timelineCueProgress, timelineCueSnapshots],
  );

  const handleTimelineCueProgress = useCallback(
    (cueId: string, progress: number, playing: boolean) => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
      setTimelineCueProgress((prev) => {
        if (!playing) {
          if (!prev[cueId]) return prev;
          const next = { ...prev };
          delete next[cueId];
          return next;
        }
        const prevEntry = prev[cueId];
        if (prevEntry && prevEntry.progress === clamped && prevEntry.playing === playing) {
          return prev;
        }
        return { ...prev, [cueId]: { progress: clamped, playing } };
      });
    },
    [],
  );

  const handleSmoothChange = useCallback(
    (next: number) => {
      const nextValue = Math.max(0, Math.round(Number(next) || 0));
      setCueSmoothMs(nextValue);
      void persistCues(cues, nextValue);
    },
    [cues, persistCues, setCueSmoothMs],
  );

  const handleCueClick = useCallback(
    (cueId: string, event?: React.MouseEvent) => {
      const id = String(cueId);
      const existing = cueById.get(id) ?? null;
      const isSet = cueIsSet(existing, id);
      const hasTimelineCue = Boolean(timelineCueSnapshotsRef.current[id]);
      if (event?.shiftKey) {
        if (!existing && !hasTimelineCue) return;
        if (hasTimelineCue) {
          setTimelineCueSnapshots((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
          });
          setTimelineCueProgress((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
        }
        if (!existing) return;
        const nextCues = cues.filter((cue) => String(cue.id) !== id);
        setCues(nextCues);
        void persistCues(nextCues);
        if (isCueRecording) {
          stopCueRecording(false);
        }
        return;
      }
      if (isTimelineCueRecording) {
        if (isSet) return;
        const snapshot = timelineCueApiRef.current?.captureSnapshot?.() ?? null;
        if (!snapshot) return;
        const existingLoop =
          existing?.timeline?.loop ?? timelineCueSnapshotsRef.current[id]?.loop ?? false;
        const snapshotWithLoop = { ...snapshot, loop: existingLoop };
        setTimelineCueSnapshots((prev) => ({ ...prev, [id]: snapshotWithLoop }));
        const nextCue = existing
          ? { ...existing, timeline: snapshotWithLoop }
          : { id, name: id, channels: [], dmx: [], timeline: snapshotWithLoop };
        const nextCues = cues.some((cue) => String(cue.id) === id)
          ? cues.map((cue) => (String(cue.id) === id ? nextCue : cue))
          : [...cues, nextCue];
        setCues(nextCues);
        void persistCues(nextCues);
        setIsTimelineCueRecording(false);
        return;
      }
      if (hasTimelineCue) return;
      if (isCueRecording) {
        if (isSet) return;
        const channels =
          cueRecordMode === "channels"
            ? Array.from(recordedChannelRef.current.values()).map(({ id: cid, value, deviceIds }) => ({
              id: cid,
              value,
              deviceIds,
            }))
            : cueRecordMode === "dmx"
              ? mapDmxRecordToChannels(Array.from(recordedDmxRef.current.entries()))
              : [];
        if (!channels.length) return;
        const nextCue = {
          id,
          name: existing?.name ?? id,
          channels,
          dmx: [],
          timeline: existing?.timeline,
        };
        const nextCues = cues.some((cue) => String(cue.id) === id)
          ? cues.map((cue) => (String(cue.id) === id ? nextCue : cue))
          : [...cues, nextCue];
        setCues(nextCues);
        void persistCues(nextCues);
        stopCueRecording(false);
        return;
      }
      if (!existing || !isSet) return;
      applyCue(existing);
    },
    [
      applyCue,
      cueById,
      cueIsSet,
      cueRecordMode,
      cues,
      isCueRecording,
      isTimelineCueRecording,
      mapDmxRecordToChannels,
      persistCues,
      setCues,
      stopCueRecording,
      setTimelineCueSnapshots,
    ],
  );

  return (
    <main ref={layoutRef} className="grid grid-rows-[1fr_300px] h-full">
      <main className="grid grid-cols-[300px_1fr_300px] h-full relative">
        <main className='grid grid-rows-[auto_1fr]'>
          <main>
            <div className="module flex justify-between items-center px-1 min-h-7">
              <p className="text-sm text-gray-400 font-bold">{t("lighting.palette.addDevice")}</p>
              {canConfigureDevices ? (
                <button
                  className='border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer'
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

              <PaletteBar palette={[Truss, Stage]} />
            </div>
          </main>
          <main className='h-full'>
            <main className="overflow-hidden flex flex-col h-full">
              <div className="module flex justify-between items-center px-1 min-h-7">
                <p className="text-sm text-gray-400 font-bold">{t('lighting.devices')}</p>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setShowAutoAssignModal(true)}
                    className="px-2 h-5 flex items-center text-[.6em] font-semibold rounded-sm border cursor-pointer border-gray-700 transition-colors bg-gray-800 hover:bg-gray-700 text-gray-400"
                  >
                    <span className="flex items-center gap-1">Auto</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      window.dispatchEvent(new CustomEvent("lighting:create-folder"));
                    }}
                    className="border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer"
                    title={t("lighting.folders.create", "Create folder")}
                  >
                    <i className="pi pi-folder-plus text-gray-500 text-[.8em]"></i>
                  </button>
                </div>
              </div>
              <div className="module-1 h-full">
                <DMXDevicesList
                  refreshToken={devicesRefresh}
                  onSceneError={handleSceneError}
                />
              </div>
            </main>
          </main>
        </main>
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
                      className="mt-1 w-full px-3 py-2 rounded border border-neutral-600 bg-neutral-800 focus:outline-none focus:ring-2 focus:ring-emerald-400"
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
                      className="px-3 py-2 rounded bg-emerald-500 text-black font-semibold hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
                    >
                      {creating ? t('common.saving') : t('common.save')}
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
                  className='border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer'
                  title={scenesDir ? `${t('lighting.openDir')} (${scenesDir})` : t('lighting.openDir')}
                >
                  <i className="pi pi-folder-open text-gray-500 text-[.8em]"></i>
                </button>
                <button className='border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer'><i className="pi pi-window-maximize text-gray-500 text-[.8em]"></i></button>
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
        {showConfigDevicesWindow && (
          <ConfigDevicesWindow
            containerRef={layoutRef}
            onClose={() => setShowConfigDevicesWindow(false)}
          />
        )}
        {showAutoAssignModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
            <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl w-[420px] max-w-[90vw] p-6">
              <h4 className="text-lg font-semibold mb-3">{t("lighting.autoAssign.title", "Regenerate DMX")}</h4>
              <p className="text-sm text-neutral-300 mb-4">
                {t(
                  "lighting.autoAssign.body",
                  "Regenerate DMX channels based on each device type channel count? This will overwrite current addresses.",
                )}
              </p>
              <div className="flex justify-end gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => setShowAutoAssignModal(false)}
                  className="px-3 py-2 rounded border border-neutral-600 bg-neutral-800 hover:bg-neutral-700 cursor-pointer"
                  disabled={autoAssigning}
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  onClick={handleAutoAssignConfirm}
                  className="px-3 py-2 rounded bg-amber-500 text-black font-semibold hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
                  disabled={autoAssigning}
                >
                  {autoAssigning ? t("common.saving") : t("common.save")}
                </button>
              </div>
            </div>
          </div>
        )}
        {/* RIGHT BAR */}
        <main className='h-full'>
          {/* INSPECTOR */}
          <main className="overflow-scroll grid h-full module-1">
            {Boolean(configScenePath) && !configError && activeDevice ? (
              <div className="h-full overflow-hidden space-y-2">
                <DMXDeviceInspector device={activeDevice} onChannelChange={recordChannelForDevice} />
              </div>
            ) : (
              <main className="grid grid-rows-[28px_1fr] h-full overflow-hidden">
                <div className="module flex justify-between items-center px-1 min-h-7">
                  <p className="text-sm text-gray-400 font-bold">{t("lighting.inspectorTitle")}</p>
                </div>
                <div className="module-1 h-full"></div>
              </main>
            )}
          </main>
        </main>
      </main>
      {/* BOTTOM */}
      <main className="grid grid-cols-2">
        <main className='grid grid-cols-[300px_auto]'>
          {/* CUES */}
          <main className="flex-row w-full">
            <main className='w-full'>
              <div className="module flex justify-between items-center px-1 min-h-7">
                <p className="text-sm text-gray-400 font-bold">{t("lighting.cues.title")}</p>
                <div className="flex gap-1 items-center">
                  <div className='border-gray-700 border-solid border rounded flex bg-gray-800 h-5'>
                    <button
                      className={`border-0 rounded h-full w-4 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer ${cuePage === 0 ? "opacity-40 cursor-not-allowed hover:bg-gray-800" : ""}`}
                      onClick={handleCuePagePrev}
                      disabled={cuePage === 0}
                    >
                      <i className="pi pi-angle-left text-gray-500 text-[.8em]"></i>
                    </button>
                    <button
                      className={`border-0 rounded h-full w-4 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer ${cuePage >= cueMaxPage ? "opacity-40 cursor-not-allowed hover:bg-gray-800" : ""}`}
                      onClick={handleCuePageNext}
                      disabled={cuePage >= cueMaxPage}
                    >
                      <i className="pi pi-angle-right text-gray-500 text-[.8em]"></i>
                    </button>
                  </div>
                  <button className="border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer">
                    <i className="pi pi-window-maximize text-gray-500 text-[.8em]"></i>
                  </button>
                </div>
              </div>
              <div className="module-1 h-full">
                <main className="grid grid-cols-3 h-full">
                  <div
                    className="module-1 flex-1 cursor-pointer px-2 pt-2 bg-red-500/10"
                    onClick={handleResetCue}
                    title="RESET"
                  >
                    <div className="h-px w-full bg-red-300/80"></div>
                    <div className="flex justify-between py-1 text-[.8em] items-center">
                      <i className="pi pi-refresh text-[.8em] text-red-300"></i>
                      <div>RESET</div>
                    </div>
                  </div>
                  {cueSlots.map((slot) => {
                    const cue = cueById.get(slot.id) ?? null;
                    const isSet = cueIsSet(cue, slot.id);
                    const cueId = String(slot.id);
                    const timelineSnapshot = timelineCueSnapshots[cueId]
                      ?? timelineCueSnapshotsRef.current[cueId]
                      ?? cue?.timeline;
                    const hasTimelineCue = Boolean(timelineSnapshot);
                    const isLoopEnabled = Boolean(timelineSnapshot?.loop);
                    const progressEntry = timelineCueProgress[slot.id];
                    const isTimelineCuePlaying = Boolean(progressEntry?.playing);
                    const progressValue = Math.max(0, Math.min(1, progressEntry?.progress ?? 0));
                    const highlight = (isCueRecording || isTimelineCueRecording) && !isSet;
                    const canDelete = shiftHeld && isSet;
                    const label = cue?.name ?? slot.name;
                    const cellClass = `module-1 flex-1 cursor-pointer px-2 pt-2 ${isTimelineCuePlaying
                      ? "bg-gray-500/20"
                      : isSet
                      ? canDelete
                        ? "bg-red-500/15"
                        : "bg-emerald-500/10"
                      : highlight
                        ? "bg-emerald-500/10"
                        : ""}`;
                    const lineClass = isSet
                      ? canDelete
                        ? "bg-red-300/80"
                        : "bg-emerald-300/80"
                      : highlight
                        ? "bg-amber-300/80 cue-blink-bg"
                        : "bg-white/40";
                    const iconClass = isSet
                      ? canDelete
                        ? "text-red-300"
                        : "text-emerald-300"
                      : highlight
                        ? "text-amber-300 cue-blink-text"
                        : "text-gray-400";
                    const loopIconClass = isLoopEnabled ? iconClass : "text-gray-500";
                    return (
                      <div
                        className={cellClass}
                        key={slot.id}
                        onClick={(event) => handleCueClick(slot.id, event)}
                        onPointerDown={(event) => handleTimelineCuePointerDown(slot.id, event)}
                        onPointerUp={(event) => handleTimelineCuePointerUp(slot.id, event)}
                        onPointerCancel={(event) => handleTimelineCuePointerUp(slot.id, event)}
                        title="Shift + Click para borrar."
                      >
                        {hasTimelineCue && isTimelineCuePlaying ? (
                          <div className="h-px w-full bg-white/30 relative overflow-hidden">
                            <div
                              className={`h-full ${lineClass}`}
                              style={{ width: `${progressValue * 100}%` }}
                            ></div>
                          </div>
                        ) : (
                          <div className={`h-px w-full ${lineClass}`}></div>
                        )}
                        <div className="flex justify-between py-1 text-[.8em] items-center">
                          <div className="flex items-center gap-1">
                            <i className={`pi ${hasTimelineCue ? "pi-wave-pulse" : "pi-play"} text-[.8em] ${iconClass}`}></i>
                            {hasTimelineCue ? (
                              <button
                                type="button"
                                onClick={(event) => handleTimelineCueLoopClick(event, slot.id)}
                                onPointerDown={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                }}
                                onPointerUp={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                }}
                                className="border-0 bg-transparent p-0 m-0 cursor-pointer"
                                title={isLoopEnabled ? "Loop on" : "Loop off"}
                              >
                                <i className={`pi pi-replay text-[.7em] ${loopIconClass}`}></i>
                              </button>
                            ) : null}
                          </div>
                          <div>{label}</div>
                        </div>
                      </div>
                    );
                  })}
                </main>
              </div>
            </main>
            <main>
              <div className="module flex items-center justify-center min-h-7">
                <p className="text-sm text-gray-400 font-bold">Smooth</p>
              </div>
              <div className="module-1 h-full py-2 flex flex-col">
                <span className="inline-flex items-center rounded-sm bg-gray-400/10 px-1 py-0.5 text-xs font-medium text-gray-400 m-2 mt-0">
                  <input
                    type="text"
                    value={smoothDisplay}
                    readOnly
                    tabIndex={-1}
                    className="border-0 bg-transparent w-[5.3ch] sevenseg appearance-none outline-none text-[.8em] text-gray-300 text-center pointer-events-none select-none"
                  />
                </span>
                <Fader
                  value={cueSmoothMs}
                  min={0}
                  max={1000}
                  style={{ height: "100%", maxHeight: "100%", margin: "0" }}
                  ticks={10}
                  onChange={handleSmoothChange}
                  progressive={true}
                  className='m-auto flex w-full'
                />
              </div>
            </main>
          </main>
          {/* DMX */}
          <main className='overflow-hidden'>
            <main className="flex flex-row module-1 justify-between min-h-[30px]">
              <main className="flex flex-row module-1">
                <button
                  type="button"
                  onClick={() => setActiveBottomTab("dmx")}
                  className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${activeBottomTab === "dmx"
                    ? "border-emerald-400 text-emerald-200"
                    : "border-transparent text-gray-500 hover:text-gray-300"}`}
                >
                  {t("lighting.tab.dmx")}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveBottomTab("channels")}
                  className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${activeBottomTab === "channels"
                    ? "border-emerald-400 text-emerald-200"
                    : "border-transparent text-gray-500 hover:text-gray-300"}`}
                >
                  {windowWidth >= 1200 ? (
                    <span>{t("lighting.tab.channels")}
                    </span>
                  ) : <i className='pi pi-sliders-v' />}
                </button>
              </main>
              <main className="flex flex-row module-1">
                <button
                  type="button"
                  onClick={() => {
                    if (activeBottomTab === "dmx") {
                      setDmxPage((prev) => Math.max(0, prev - 1));
                    } else {
                      setChannelsPage((prev) => Math.max(0, prev - 1));
                    }
                  }}
                  disabled={activeBottomTab === "dmx" ? dmxPage === 0 : channelsPage === 0}
                  className='module cursor-pointer border-transparent text-gray-500 hover:text-gray-300 disabled:opacity-40 disabled:cursor-not-allowed'
                  title={t("common.prev", "Prev")}
                >
                  <i className="pi pi-angle-left"></i>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeBottomTab === "dmx") {
                      setDmxPage((prev) => Math.min(dmxMaxPage, prev + 1));
                    } else {
                      setChannelsPage((prev) => Math.min(channelsMaxPage, prev + 1));
                    }
                  }}
                  disabled={activeBottomTab === "dmx" ? dmxPage >= dmxMaxPage : channelsPage >= channelsMaxPage}
                  className='module cursor-pointer border-transparent text-gray-500 hover:text-gray-300 disabled:opacity-40 disabled:cursor-not-allowed'
                  title={t("common.next", "Next")}
                >
                  <i className="pi pi-angle-right"></i>
                </button>
                <button
                  type="button"
                  onClick={toggleCueRecording}
                  className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${isCueRecording
                    ? "border-red-400 text-red-200"
                    : "border-transparent text-gray-500 hover:text-gray-300"}`}
                  title={isCueRecording ? t("lighting.cues.recording") : t("lighting.cues.record")}
                >
                  <i className={`pi ${isCueRecording ? "pi-stop" : "pi-circle-fill"} text-red-400`}></i>
                  {windowWidth >= 1150 ? (
                    <span className="ml-2">
                      {isCueRecording ? t("lighting.cues.recording") : t("lighting.cues.record")}
                    </span>
                  ) : null}
                </button>
              </main>
            </main>
            {activeBottomTab === "dmx" ? (
              <DMXView
                range={Array.from({ length: PAGE_SIZE }, (_, idx) => dmxPage * PAGE_SIZE + idx)}
                recording={isCueRecording}
                highlightedChannels={changedDmxChannels}
                onChannelChange={recordDmxChange}
                onChannelToggle={toggleDmxRecord}
              />
            ) : (
              <DMXChannelsView
                recording={isCueRecording}
                highlightedChannelIds={highlightedChannelIds}
                onChannelChange={recordChannelIdChange}
                onChannelToggle={toggleChannelIdRecord}
                page={channelsPage}
                pageSize={PAGE_SIZE}
                onTotalChange={setChannelsTotal}
              />
            )}
          </main>
        </main>
        <main className="h-full">
          <div className="h-full module-1">
            <DMXTimeline
              recordingDeviceIds={recordingDeviceIdSet}
              selectedChannelIds={selectedChannelSets.channelIds}
              resolveChannelTargets={resolveChannelTargets}
              setDmxValue={setDmxValue}
              isCueRecording={isCueRecording}
              stopCueRecording={stopCueRecording}
              isTimelineCueRecording={isTimelineCueRecording}
              onToggleTimelineCueRecording={toggleTimelineCueRecording}
              onProvideRecorder={(fn) => {
                timelineRecordChannelRef.current = fn;
              }}
              onProvideCueApi={(api) => {
                timelineCueApiRef.current = api;
              }}
              onCueProgress={handleTimelineCueProgress}
            />
          </div>
        </main>
      </main>
    </main>
  );
}

export default LightingMode;
