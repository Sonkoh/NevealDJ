/* @refresh skip */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { emit, listen } from '@tauri-apps/api/event';
import { useI18n } from '../../i18n';
import useLightingSceneModal from './hooks/useLightingSceneModal';
import { useLightingContext } from './context/LightingContext';
import { notifyError, notifySuccess } from '../../shared/utils/notifications';
import ConfigDevicesWindow from './components/ConfigDevicesWindow';
import { getDmxValue } from './context/dmxStore';
import type { TimelineCueApi, TimelineCueSnapshot } from './components/DMXTimeline';
import { Group, Panel, Separator, type Layout, useGroupRef } from 'react-resizable-panels';
import LightingSidebar from './components/LightingSidebar';
import { getStoreValue, onStoreValueChanged, removeStoreValue, setStoreValue } from '../../shared/utils/tauriStore';
import LightingWorkspacePanel from './components/LightingWorkspacePanel';
import LightingInspectorPanel from './components/LightingInspectorPanel';
import LightingCuesPanel from './components/LightingCuesPanel';
import LightingDmxPanel from './components/LightingDmxPanel';
import LightingTimelinePanel from './components/LightingTimelinePanel';
import LightingSceneSync from './components/LightingSceneSync';
import type { AutomationPoint } from './components/AutomatizationClips';
import { generatorScripts } from './generate_scripts';

type LightingModeProps = {
  variant?: "full" | "bottom" | "cues" | "workspace";
};

function LightingMode({ variant = "full" }: LightingModeProps) {
  const renderStatsRef = useRef({ count: 0, lastLog: 0 });
  const renderTrackRef = useRef<{
    devicesRefresh: number;
    sceneSyncToken: number;
    showConfigDevicesWindow: boolean;
    showAutoAssignModal: boolean;
    autoAssigning: boolean;
    activeBottomTab: "dmx" | "channels";
    isCueRecording: boolean;
    cueRecordMode: "dmx" | "channels";
    shiftHeld: boolean;
    dmxPage: number;
    channelsPage: number;
    channelsTotal: number;
    isTimelineCueRecording: boolean;
    cuePage: number;
    cuePageSize: number;
    windowWidth: number;
    devicesRef: any[];
    deviceTypesRef: typeof deviceTypes;
    selectedDeviceIdsRef: string[];
    scenesRef: typeof scenes;
    cuesRef: typeof cues;
    deviceFoldersRef: typeof deviceFolders;
    alignmentGuidesRef: typeof alignmentGuides;
  } | null>(null);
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
    setDeviceTypes,
    setDevices,
    selectedDeviceIds,
    deviceFolders,
    setDeviceFolders,
    cues,
    setCues,
    cueSmoothMs,
    setCueSmoothMs,
    setSelectedDeviceIds,
    setDmxValue,
    activeDeviceId,
    setActiveDeviceId,
    sceneLoadedPath,
    setSceneLoadedPath,
    setSceneName: setSceneNameInContext,
    configScenePath,
    setConfigScenePath,
    configError,
    setConfigError,
    alignmentGuides,
  } = useLightingContext();
  const [devicesRefresh, setDevicesRefresh] = useState<number>(0);
  const [sceneSyncToken, setSceneSyncToken] = useState<number>(0);
  const activeSceneKey = "nevealdj:lighting:active-scene";
  const cueEventKey = "nevealdj:lighting:cue-event";
  const cuePageStateKey = "nevealdj:lighting:cue-page";
  const windowIdRef = useRef<string>(Math.random().toString(36).slice(2));
  const externalCueEventRef = useRef<((payload: any) => void) | null>(null);
  const keybindsLightingRef = useRef<Record<string, string>>({});
  const keybindsByCodeRef = useRef<Record<string, string>>({});
  const keybindsActiveRef = useRef<Set<string>>(new Set());
  const cuePlaybackOwnerRef = useRef<Set<string>>(new Set());
  const cuePageStateRef = useRef<string | null>(null);
  const cuePageStateIgnoreRef = useRef<boolean>(false);
  const sceneResyncStampRef = useRef<number>(0);
  const devicesRefreshToken = devicesRefresh + sceneSyncToken;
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
  const [timelineActiveChannelsByDevice, setTimelineActiveChannelsByDevice] = useState<Map<string, Set<string>>>(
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
  const [isTimelineRecording, setIsTimelineRecording] = useState(false);
  const timelineCueApiRef = useRef<TimelineCueApi | null>(null);
  const lastAudioPathRef = useRef<string | null>(null);
  const [timelineCueSnapshots, setTimelineCueSnapshots] = useState<Record<string, TimelineCueSnapshot>>({});
  const timelineCueSnapshotsRef = useRef<Record<string, TimelineCueSnapshot>>({});
  const [timelineCueProgress, setTimelineCueProgress] = useState<Record<string, { progress: number; playing: boolean }>>({});
  const timelineCueLoopOverrideRef = useRef<Map<string, boolean>>(new Map());
  const [activeInspector, setActiveInspector] = useState<"device" | "clip" | null>(null);
  const [autoClipPoints, setAutoClipPoints] = useState<AutomationPoint[] | null>(null);
  const [autoClipLoopCount, setAutoClipLoopCount] = useState(1);
  const autoClipActionIdRef = useRef<string | null>(null);
  const autoClipLoopByIdRef = useRef(new Map<string, number>());
  const layoutRef = useRef<HTMLElement>(null);
  const mainGroupRef = useGroupRef();
  const topGroupRef = useGroupRef();
  const bottomGroupRef = useGroupRef();
  const panelLayoutSaveRef = useRef<number | null>(null);
  const panelLayoutsRef = useRef<{
    mainVertical?: Layout;
    topRow?: Layout;
    bottomRow?: Layout;
  }>({});
  const [panelLayouts, setPanelLayouts] = useState<{
    mainVertical?: Layout;
    topRow?: Layout;
    bottomRow?: Layout;
  } | null>(null);
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth);

  useEffect(() => {
    if (typeof window === "undefined" || typeof performance === "undefined") return;
    const debugFlag = (window as typeof window & { __LIGHTING_MODE_DEBUG?: boolean })
      .__LIGHTING_MODE_DEBUG;
    if (!debugFlag) return;
    renderStatsRef.current.count += 1;
    const now = performance.now();
    if (now - renderStatsRef.current.lastLog >= 1000) {
      const count = renderStatsRef.current.count;
      renderStatsRef.current.count = 0;
      renderStatsRef.current.lastLog = now;
      console.debug(`[LightingMode] renders/sec: ${count}`);
    }
    const prev = renderTrackRef.current;
    const next = {
      devicesRefresh,
      sceneSyncToken,
      showConfigDevicesWindow,
      showAutoAssignModal,
      autoAssigning,
      activeBottomTab,
      isCueRecording,
      cueRecordMode,
      shiftHeld,
      dmxPage,
      channelsPage,
      channelsTotal,
      isTimelineCueRecording,
      cuePage,
      cuePageSize,
      windowWidth,
      devicesRef: devices,
      deviceTypesRef: deviceTypes,
      selectedDeviceIdsRef: selectedDeviceIds,
      scenesRef: scenes,
      cuesRef: cues,
      deviceFoldersRef: deviceFolders,
      alignmentGuidesRef: alignmentGuides,
    };
    if (prev) {
      const changes: string[] = [];
      if (prev.devicesRefresh !== next.devicesRefresh) changes.push(`devicesRefresh ${prev.devicesRefresh}→${next.devicesRefresh}`);
      if (prev.sceneSyncToken !== next.sceneSyncToken) changes.push(`sceneSyncToken ${prev.sceneSyncToken}→${next.sceneSyncToken}`);
      if (prev.showConfigDevicesWindow !== next.showConfigDevicesWindow) changes.push(`showConfigDevicesWindow ${prev.showConfigDevicesWindow}→${next.showConfigDevicesWindow}`);
      if (prev.showAutoAssignModal !== next.showAutoAssignModal) changes.push(`showAutoAssignModal ${prev.showAutoAssignModal}→${next.showAutoAssignModal}`);
      if (prev.autoAssigning !== next.autoAssigning) changes.push(`autoAssigning ${prev.autoAssigning}→${next.autoAssigning}`);
      if (prev.activeBottomTab !== next.activeBottomTab) changes.push(`activeBottomTab ${prev.activeBottomTab}→${next.activeBottomTab}`);
      if (prev.isCueRecording !== next.isCueRecording) changes.push(`isCueRecording ${prev.isCueRecording}→${next.isCueRecording}`);
      if (prev.cueRecordMode !== next.cueRecordMode) changes.push(`cueRecordMode ${prev.cueRecordMode}→${next.cueRecordMode}`);
      if (prev.shiftHeld !== next.shiftHeld) changes.push(`shiftHeld ${prev.shiftHeld}→${next.shiftHeld}`);
      if (prev.dmxPage !== next.dmxPage) changes.push(`dmxPage ${prev.dmxPage}→${next.dmxPage}`);
      if (prev.channelsPage !== next.channelsPage) changes.push(`channelsPage ${prev.channelsPage}→${next.channelsPage}`);
      if (prev.channelsTotal !== next.channelsTotal) changes.push(`channelsTotal ${prev.channelsTotal}→${next.channelsTotal}`);
      if (prev.isTimelineCueRecording !== next.isTimelineCueRecording) changes.push(`isTimelineCueRecording ${prev.isTimelineCueRecording}→${next.isTimelineCueRecording}`);
      if (prev.cuePage !== next.cuePage) changes.push(`cuePage ${prev.cuePage}→${next.cuePage}`);
      if (prev.cuePageSize !== next.cuePageSize) changes.push(`cuePageSize ${prev.cuePageSize}→${next.cuePageSize}`);
      if (prev.windowWidth !== next.windowWidth) changes.push(`windowWidth ${prev.windowWidth}→${next.windowWidth}`);
      if (prev.devicesRef !== next.devicesRef) changes.push("devices ref changed");
      if (prev.deviceTypesRef !== next.deviceTypesRef) changes.push("deviceTypes ref changed");
      if (prev.selectedDeviceIdsRef !== next.selectedDeviceIdsRef) changes.push("selectedDeviceIds ref changed");
      if (prev.scenesRef !== next.scenesRef) changes.push("scenes ref changed");
      if (prev.cuesRef !== next.cuesRef) changes.push("cues ref changed");
      if (prev.deviceFoldersRef !== next.deviceFoldersRef) changes.push("deviceFolders ref changed");
      if (prev.alignmentGuidesRef !== next.alignmentGuidesRef) changes.push("alignmentGuides ref changed");
      if (changes.length) {
        console.debug(`[LightingMode] changes: ${changes.join(", ")}`);
      }
    }
    renderTrackRef.current = next;
  });
  const {
    sceneName: sceneNameDraft,
    setSceneName: setSceneNameDraft,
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
  const activeScenePath = getActiveScenePath();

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

  const handleShowConfigDevices = useCallback(() => {
    setShowConfigDevicesWindow(true);
  }, []);

  const handleShowAutoAssignModal = useCallback(() => {
    setShowAutoAssignModal(true);
  }, []);

  const handleCreateFolder = useCallback(() => {
    window.dispatchEvent(new CustomEvent("lighting:create-folder"));
  }, []);

  const handleOpenScenesDir = useCallback(() => {
    (window as any).nevealdj?.openLightingScenesDir?.();
  }, []);

  const handleSceneNameChange = useCallback(
    (value: string) => {
      setSceneNameDraft(value);
    },
    [setSceneNameDraft],
  );

  const handleSceneChange = useCallback(
    (value: string) => {
      if (value === "add") {
        openCreator();
        return;
      }
      setSelectedDeviceIds([]);
      setActiveDeviceId(null);
      setDevices([]);
      setDeviceTypes([]);
      setDeviceFolders([]);
      setCues([]);
      setCueSmoothMs(0);
      setSceneLoadedPath(null);
      setSceneNameInContext(null);
      setSelectedScene(value);
      if (value === "none") {
        setConfigScenePath(null);
        setConfigError(false);
        void removeStoreValue(activeSceneKey);
        (window as any).nevealdj?.setConfig?.({ lighting: { path: null } }).catch?.((err: any) => {
          console.warn("lighting config update failed", err);
        });
        return;
      }
      void setStoreValue(activeSceneKey, value);
      setConfigScenePath(value);
      setConfigError(false);
      setSceneSyncToken((prev) => prev + 1);
      (window as any).nevealdj?.setActiveLightingScene?.(value)?.catch?.((err: any) =>
        console.warn("lighting set active failed", err),
      );
      (window as any).nevealdj?.setConfig?.({ lighting: { path: value } }).catch?.((err: any) => {
        console.warn("lighting config update failed", err);
      });
    },
    [
      activeSceneKey,
      openCreator,
      setActiveDeviceId,
      setConfigError,
      setConfigScenePath,
      setCues,
      setCueSmoothMs,
      setDeviceFolders,
      setDeviceTypes,
      setDevices,
      setSceneLoadedPath,
      setSceneNameInContext,
      setSelectedDeviceIds,
      setSelectedScene,
      setSceneSyncToken,
    ],
  );

  const handleWorkspaceCreateDevice = useCallback(
    (node: any) => {
      setDevicesRefresh((value) => value + 1);
      if (node?.id) {
        const id = String(node.id);
        setSelectedDeviceIds([id]);
        setActiveDeviceId(id);
        setActiveInspector("device");
        window.dispatchEvent(new CustomEvent("nevealdj:lighting:clear-timeline-selection"));
      }
    },
    [setActiveDeviceId, setSelectedDeviceIds],
  );

  const handleWorkspaceFocusDevice = useCallback(
    (deviceId?: string) => {
      if (deviceId) {
        const id = String(deviceId);
        setSelectedDeviceIds([id]);
        setActiveDeviceId(id);
        setActiveInspector("device");
        window.dispatchEvent(new CustomEvent("nevealdj:lighting:clear-timeline-selection"));
      }
    },
    [setActiveDeviceId, setSelectedDeviceIds],
  );

  useEffect(() => {
    if (!selectedDeviceIds.length) return;
    window.dispatchEvent(new CustomEvent("nevealdj:lighting:clear-timeline-selection"));
    setActiveInspector("device");
  }, [selectedDeviceIds]);

  useEffect(() => {
    const handleClearDevices = () => {
      setSelectedDeviceIds([]);
      setActiveDeviceId(null);
      setActiveInspector((prev) => (prev === "clip" ? "clip" : null));
    };
    window.addEventListener("nevealdj:lighting:clear-device-selection", handleClearDevices as EventListener);
    return () => {
      window.removeEventListener("nevealdj:lighting:clear-device-selection", handleClearDevices as EventListener);
    };
  }, [setActiveDeviceId, setSelectedDeviceIds]);

  useEffect(() => {
    const handleSelectClip = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      const selected = Boolean(detail?.selected);
      if (selected) {
        setAutoClipPoints(Array.isArray(detail?.points) ? detail.points : null);
        autoClipActionIdRef.current = typeof detail?.actionId === "string" ? detail.actionId : null;
        const actionId = autoClipActionIdRef.current;
        const loopValue = actionId
          ? Math.max(1, autoClipLoopByIdRef.current.get(actionId) ?? 1)
          : 1;
        setAutoClipLoopCount(loopValue);
        setActiveInspector("clip");
        return;
      }
      setAutoClipPoints(null);
      autoClipActionIdRef.current = null;
      setAutoClipLoopCount(1);
      if (activeDeviceId) {
        setActiveInspector("device");
        return;
      }
      setActiveInspector(null);
    };
    window.addEventListener("nevealdj:lighting:select-autoclip", handleSelectClip as EventListener);
    return () => {
      window.removeEventListener("nevealdj:lighting:select-autoclip", handleSelectClip as EventListener);
    };
  }, [activeDeviceId]);

  const handleAutoClipPointsChange = useCallback((points: AutomationPoint[]) => {
    setAutoClipPoints(points);
    const actionId = autoClipActionIdRef.current;
    if (!actionId) return;
    window.dispatchEvent(
      new CustomEvent("nevealdj:lighting:update-autoclip", {
        detail: { actionId, points },
      }),
    );
  }, []);

  const handleAutoClipLoopChange = useCallback((next: number) => {
    const normalized = Math.max(1, Math.min(16, Math.floor(next)));
    setAutoClipLoopCount(normalized);
    const actionId = autoClipActionIdRef.current;
    if (!actionId) return;
    autoClipLoopByIdRef.current.set(actionId, normalized);
    window.dispatchEvent(
      new CustomEvent("nevealdj:lighting:update-autoclip-loop", {
        detail: { actionId, loopCount: normalized },
      }),
    );
  }, []);

  const handleProvideTimelineRecorder = useCallback(
    (fn: ((channelId: string, raw: number, deviceId?: string) => void) | null) => {
      timelineRecordChannelRef.current = fn;
    },
    [],
  );

  const handleProvideTimelineCueApi = useCallback((api: TimelineCueApi | null) => {
    timelineCueApiRef.current = api;
  }, []);

  useEffect(() => {
    const handleAudioClipLoad = (event: Event) => {
      const detail = (event as CustomEvent)?.detail as { path?: string } | undefined;
      if (detail?.path) {
        lastAudioPathRef.current = detail.path;
      }
    };
    window.addEventListener("nevealdj:timeline:load-audio-clip", handleAudioClipLoad as EventListener);
    return () => {
      window.removeEventListener("nevealdj:timeline:load-audio-clip", handleAudioClipLoad as EventListener);
    };
  }, []);

  const runGenerator = useCallback(async (scriptId: string) => {
    const resolved = scriptId?.trim();
    if (!resolved) {
      console.warn("[lighting] generator: script name required");
      return null;
    }
    const script = generatorScripts.find((entry) => entry.id === resolved);
    if (!script) {
      console.warn("[lighting] generator: script not found", resolved);
      return null;
    }
    const trackPath = lastAudioPathRef.current;
    if (!trackPath) {
      console.warn("[lighting] generator: no audio clip loaded");
      return null;
    }
    if (timelineCueApiRef.current?.loadCueSnapshot) {
      const snapshot = timelineCueApiRef.current.captureSnapshot?.() ?? null;
      const audioActions =
        snapshot?.actions?.filter((action: any) => action.effectId === "audio_clip") ?? [];
      timelineCueApiRef.current.loadCueSnapshot({
        actions: audioActions,
        records: [],
        automation: {},
        endTime: audioActions.reduce(
          (max: number, action: any) => Math.max(max, Number(action.end) || 0),
          0,
        ),
        loop: false,
      });
    }
    const api = (window as any).nevealdj;
    if (!api?.readAudioBytes) {
      console.warn("[lighting] generator: readAudioBytes unavailable");
      return null;
    }
    const raw = await api.readAudioBytes(trackPath);
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw ?? []);
    if (!bytes.length) {
      console.warn("[lighting] generator: empty audio bytes");
      return null;
    }
    const show = script.run(devices.filter(device => device.device), bytes) as any;
    if (show?.analyzeDevices) {
      show.analyzeDevices();
    }
    if (show?.analyze && !show?.skipAnalyze) {
      await show.analyze();
    }
    const timeline = show?.export?.();
    if (!timeline) {
      console.warn("[lighting] generator: script returned no timeline");
      return null;
    }
    timelineCueApiRef.current?.loadCueSnapshot?.(timeline);
    return timeline;
  }, [devices]);

  useEffect(() => {
    const handleRun = (event: Event) => {
      const detail = (event as CustomEvent)?.detail as { id?: string } | undefined;
      const id = detail?.id ?? "";
      void runGenerator(id);
    };
    window.addEventListener("nevealdj:lighting:run-generator", handleRun as EventListener);
    return () => {
      window.removeEventListener("nevealdj:lighting:run-generator", handleRun as EventListener);
    };
  }, [runGenerator]);

  const handleBottomTabDmx = useCallback(() => {
    setActiveBottomTab("dmx");
  }, []);

  const handleBottomTabChannels = useCallback(() => {
    setActiveBottomTab("channels");
  }, []);

  const savePanelLayouts = useCallback((nextLayouts: {
    mainVertical?: Layout;
    topRow?: Layout;
    bottomRow?: Layout;
  }) => {
    panelLayoutsRef.current = nextLayouts;
    if (panelLayoutSaveRef.current) {
      window.clearTimeout(panelLayoutSaveRef.current);
    }
    panelLayoutSaveRef.current = window.setTimeout(() => {
      (window as any).nevealdj?.setConfig?.({ lighting: { panelLayouts: panelLayoutsRef.current } }).catch?.(
        (err: any) => {
          console.warn("lighting layout config update failed", err);
        },
      );
    }, 200);
  }, []);

  const handlePanelLayoutChange = useCallback(
    (key: "mainVertical" | "topRow" | "bottomRow", layout: Layout) => {
      const nextLayouts = { ...panelLayoutsRef.current, [key]: layout };
      savePanelLayouts(nextLayouts);
    },
    [savePanelLayouts],
  );

  const PAGE_SIZE = 8;
  const dmxTotal = 512;
  const dmxMaxPage = Math.max(0, Math.ceil(dmxTotal / PAGE_SIZE) - 1);
  const channelsMaxPage = Math.max(0, Math.ceil(channelsTotal / PAGE_SIZE) - 1);

  const handleBottomPrev = useCallback(() => {
    if (activeBottomTab === "dmx") {
      setDmxPage((prev) => Math.max(0, prev - 1));
    } else {
      setChannelsPage((prev) => Math.max(0, prev - 1));
    }
  }, [activeBottomTab]);

  const handleBottomNext = useCallback(() => {
    if (activeBottomTab === "dmx") {
      setDmxPage((prev) => Math.min(dmxMaxPage, prev + 1));
    } else {
      setChannelsPage((prev) => Math.min(channelsMaxPage, prev + 1));
    }
  }, [activeBottomTab, dmxMaxPage, channelsMaxPage]);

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
        let storedPath = typeof cfg?.lighting?.path === "string" && cfg.lighting.path.trim()
          ? cfg.lighting.path
          : null;
        if (typeof window !== "undefined") {
          const activePath = await getStoreValue(activeSceneKey);
          if (typeof activePath === "string" && activePath.trim()) {
            storedPath = activePath.trim();
          }
        }
        setConfigScenePath(storedPath);
        setSelectedScene(storedPath || "none");
        setConfigError(false);
        if (cfg?.lighting?.panelLayouts && typeof cfg.lighting.panelLayouts === "object") {
          const layouts = cfg.lighting.panelLayouts as {
            mainVertical?: Layout;
            topRow?: Layout;
            bottomRow?: Layout;
          };
          panelLayoutsRef.current = layouts;
          setPanelLayouts(layouts);
        }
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
  }, [activeSceneKey, variant]);

  useEffect(() => {
    const unsubscribeStore = onStoreValueChanged((payload) => {
      if (payload.key === activeSceneKey) {
        const nextPath =
          typeof payload.value === "string" && payload.value.trim()
            ? payload.value.trim()
            : null;
        setConfigError(false);
        setConfigScenePath(nextPath);
        setSelectedScene(nextPath ?? "none");
        setSceneSyncToken((prev) => prev + 1);
        return;
      }
      if (payload.key === cuePageStateKey) {
        const next = payload.value as any;
        if (!next || next.sourceId === windowIdRef.current) return;
        const nextPage = Number.isFinite(next?.page) ? Math.max(0, Math.floor(next.page)) : null;
        const nextPageSize = Number.isFinite(next?.pageSize)
          ? Math.max(1, Math.floor(next.pageSize))
          : null;
        const shouldUpdatePage = nextPage !== null && nextPage !== cuePageRef.current;
        const shouldUpdateSize = nextPageSize !== null && nextPageSize !== cuePageSizeRef.current;
        cuePageStateRef.current = JSON.stringify(next);
        if (shouldUpdatePage || shouldUpdateSize) {
          cuePageStateIgnoreRef.current = true;
        }
        if (shouldUpdatePage && nextPage !== null) {
          setCuePage(nextPage);
        }
        if (shouldUpdateSize && nextPageSize !== null) {
          setCuePageSize(nextPageSize);
        }
      }
    });

    const unsubscribeCue = listen(cueEventKey, (event) => {
      const payload = event.payload as any;
      if (!payload || payload.sourceId === windowIdRef.current) return;
      externalCueEventRef.current?.(payload);
    });

    return () => {
      unsubscribeStore();
      unsubscribeCue.then((fn) => fn()).catch(() => undefined);
    };
  }, [activeSceneKey, cueEventKey, cuePageStateKey, setConfigError, setConfigScenePath, setSelectedScene]);

  useEffect(() => {
    if (!panelLayouts) return;
    if (panelLayouts.mainVertical && mainGroupRef.current?.setLayout) {
      mainGroupRef.current.setLayout(panelLayouts.mainVertical);
    }
    if (panelLayouts.topRow && topGroupRef.current?.setLayout) {
      topGroupRef.current.setLayout(panelLayouts.topRow);
    }
    if (panelLayouts.bottomRow && bottomGroupRef.current?.setLayout) {
      bottomGroupRef.current.setLayout(panelLayouts.bottomRow);
    }
  }, [panelLayouts, mainGroupRef, topGroupRef, bottomGroupRef]);

  useEffect(() => {
    loadScenes();
  }, [loadScenes]);

  useEffect(() => {
    if (!configScenePath || configError) return;
    setSceneSyncToken((prev) => prev + 1);
  }, [configError, configScenePath, setSceneSyncToken]);

  useEffect(() => {
    if (!activeScenePath || configError) return;
    if (sceneLoadedPath === activeScenePath) return;
    const now = Date.now();
    if (now - sceneResyncStampRef.current < 1000) return;
    sceneResyncStampRef.current = now;
    const timer = window.setTimeout(() => {
      setSceneSyncToken((prev) => prev + 1);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [activeScenePath, configError, sceneLoadedPath, setSceneSyncToken]);

  useEffect(() => {
    if (configScenePath || configError) return;
    if (!selectedScene || selectedScene === "none") return;
    setConfigError(false);
    setConfigScenePath(selectedScene);
    setSceneSyncToken((prev) => prev + 1);
  }, [
    configError,
    configScenePath,
    selectedScene,
    setConfigError,
    setConfigScenePath,
    setSceneSyncToken,
  ]);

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

  const handleSceneError = useCallback((raw: unknown) => {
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
  }, [
    setActiveDeviceId,
    setConfigError,
    setConfigScenePath,
    setSelectedDeviceIds,
    setSelectedScene,
    setShowConfigDevicesWindow,
    t,
  ]);

  const activeDevice =
    activeDeviceId !== null
      ? devices.find((device) => String(device.id) === activeDeviceId) ?? null
      : null;
  const canConfigureDevices = Boolean(configScenePath) && !configError;
  const cueScenePath =
    configScenePath ??
    (selectedScene && selectedScene !== "none" ? selectedScene : null) ??
    sceneLoadedPath ??
    null;
  const cueGridRef = useRef<HTMLDivElement | null>(null);
  const [cuePage, setCuePage] = useState(0);
  const [cuePageSize, setCuePageSize] = useState(20);
  const cuePageRef = useRef<number>(0);
  const cuePageSizeRef = useRef<number>(20);
  const cueColumns = 3;
  const cueMinRowHeight = 36;
  const cueTotal = 100;
  const cueMaxPage = Math.max(0, Math.ceil(cueTotal / cuePageSize) - 1);
  useEffect(() => {
    cuePageRef.current = cuePage;
  }, [cuePage]);

  useEffect(() => {
    cuePageSizeRef.current = cuePageSize;
  }, [cuePageSize]);
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const stored = await getStoreValue(cuePageStateKey);
      if (!mounted || !stored || typeof stored !== "object") return;
      const payload = stored as any;
      const nextPage = Number.isFinite(payload?.page) ? Math.max(0, Math.floor(payload.page)) : null;
      const nextPageSize = Number.isFinite(payload?.pageSize)
        ? Math.max(1, Math.floor(payload.pageSize))
        : null;
      const shouldUpdatePage = nextPage !== null && nextPage !== cuePageRef.current;
      const shouldUpdateSize = nextPageSize !== null && nextPageSize !== cuePageSizeRef.current;
      cuePageStateRef.current = JSON.stringify(payload);
      if (shouldUpdatePage || shouldUpdateSize) {
        cuePageStateIgnoreRef.current = true;
      }
      if (shouldUpdatePage && nextPage !== null) {
        setCuePage(nextPage);
      }
      if (shouldUpdateSize && nextPageSize !== null) {
        setCuePageSize(nextPageSize);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [cuePageStateKey]);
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

  useEffect(() => {
    const element = cueGridRef.current;
    if (variant !== "full") return;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect?.height) return;
      const rows = Math.max(1, Math.floor(rect.height / cueMinRowHeight));
      const nextSize = Math.max(1, rows * cueColumns - 1);
      setCuePageSize((prev) => (prev === nextSize ? prev : nextSize));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [cueColumns, cueMinRowHeight, variant]);

  useEffect(() => {
    if (cuePageStateIgnoreRef.current) {
      cuePageStateIgnoreRef.current = false;
      return;
    }
    const payload = {
      page: cuePage,
      pageSize: cuePageSize,
      sourceId: windowIdRef.current,
    };
    const nextValue = JSON.stringify(payload);
    if (cuePageStateRef.current === nextValue) return;
    cuePageStateRef.current = nextValue;
    void setStoreValue(cuePageStateKey, payload);
  }, [cuePage, cuePageSize, cuePageStateKey]);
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

  const handleTimelineRecordingChange = useCallback((recording: boolean) => {
    setIsTimelineRecording(recording);
    if (!recording) {
      setTimelineActiveChannelsByDevice(new Map());
    }
  }, []);

  const handleTimelineActiveChannelsChange = useCallback((next: Map<string, Set<string>>) => {
    setTimelineActiveChannelsByDevice(next);
  }, []);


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
    const union = new Set<string>();
    ids.forEach((id) => {
      const set = changedChannelsByDevice.get(id);
      if (!set) return;
      set.forEach((entry) => union.add(entry));
    });
    return union;
  }, [changedChannelsByDevice, selectedDeviceIdSet]);

  const timelineHighlightedChannelIds = useMemo(() => {
    const ids = Array.from(selectedDeviceIdSet.values());
    if (!ids.length) return new Set<string>();
    const union = new Set<string>();
    ids.forEach((id) => {
      const set = timelineActiveChannelsByDevice.get(id);
      if (!set) return;
      set.forEach((entry) => union.add(entry));
    });
    return union;
  }, [selectedDeviceIdSet, timelineActiveChannelsByDevice]);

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
    (channel: number, _value?: number) => {
      if (!isCueRecording) return;
      if (Number.isFinite(channel)) {
        setChangedDmxChannels((prev) => {
          if (prev.has(channel)) return prev;
          const next = new Set(prev);
          next.add(channel);
          return next;
        });
      }
      if (!cueModeWarnedRef.current) {
        notifyError(t("lighting.cues.modeLocked", "Solo puedes grabar canales."));
        cueModeWarnedRef.current = true;
      }
    },
    [isCueRecording, t],
  );

  const toggleDmxRecord = useCallback(
    (channel: number, _value?: number) => {
      if (!isCueRecording) return;
      if (Number.isFinite(channel)) {
        setChangedDmxChannels((prev) => {
          if (prev.has(channel)) return prev;
          const next = new Set(prev);
          next.add(channel);
          return next;
        });
      }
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

  const broadcastCueEvent = useCallback(
    (payload: { kind: string; cueId?: string; loop?: boolean; progress?: number; playing?: boolean }) => {
      void emit(cueEventKey, {
        ...payload,
        sourceId: windowIdRef.current,
        ts: Date.now(),
      });
    },
    [cueEventKey],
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
      broadcastCueEvent({ kind: "reset" });
    },
    [applyCueTargets, broadcastCueEvent, isCueRecording, stopCueRecording],
  );

  const applyCue = useCallback(
    (
      cue: (typeof cues)[number],
      options?: { skipRecord?: boolean; skipBroadcast?: boolean },
    ) => {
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
      if (!options?.skipRecord) {
        recordCueToTimeline(cue);
      }
      applyCueTargets(targets);
      if (!options?.skipBroadcast) {
        broadcastCueEvent({ kind: "apply", cueId: String(cue.id) });
      }
    },
    [applyCueTargets, broadcastCueEvent, clampByte, recordCueToTimeline, resolveChannelTargets],
  );

  const handleExternalCueEvent = useCallback(
    (payload: any) => {
      if (!payload || typeof payload !== "object") return;
      const kind = String(payload.kind || "");
      const cueId = payload.cueId ? String(payload.cueId) : "";
      if (kind === "reset") {
        timelineCueApiRef.current?.stopAllCuePlayback?.();
        const targets = new Map<number, number>();
        for (let i = 0; i < 512; i += 1) {
          targets.set(i, 0);
        }
        applyCueTargets(targets);
        return;
      }
      if (!cueId) return;
      if (kind === "apply") {
        const cue = cueById.get(cueId);
        if (!cue) return;
        applyCue(cue, { skipRecord: true, skipBroadcast: true });
        return;
      }
      if (kind === "timeline-progress") {
        const rawProgress = Number(payload.progress);
        const progress = Number.isFinite(rawProgress) ? rawProgress : 0;
        const playing = Boolean(payload.playing);
        setTimelineCueProgress((prev) => {
          if (!playing) {
            if (!prev[cueId]) return prev;
            const next = { ...prev };
            delete next[cueId];
            return next;
          }
          return { ...prev, [cueId]: { progress, playing: true } };
        });
        return;
      }
      if (kind === "timeline-keydown" || kind === "timeline-keyup") {
        const snapshot =
          timelineCueSnapshotsRef.current[cueId]
          ?? timelineCueSnapshots[cueId]
          ?? cueById.get(cueId)?.timeline;
        if (!snapshot) return;
        const api = timelineCueApiRef.current;
        if (!api) return;
        if (kind === "timeline-keydown") {
          api.cueKeyDown(cueId, snapshot);
          return;
        }
        const loop = typeof payload.loop === "boolean" ? payload.loop : Boolean(snapshot.loop);
        const playbackSnapshot = loop ? { ...snapshot, loop: true } : snapshot;
        api.cueKeyUp(cueId, playbackSnapshot);
        api.setCueLoop(cueId, loop);
      }
    },
    [applyCue, applyCueTargets, cueById, setTimelineCueProgress, timelineCueSnapshots],
  );

  useEffect(() => {
    externalCueEventRef.current = handleExternalCueEvent;
  }, [handleExternalCueEvent]);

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
      const path = cueScenePath ?? sceneLoadedPath ?? null;
      if (!path) {
        console.warn("[LightingMode] persistCues skipped: no scene path");
        return;
      }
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
    [cueScenePath, cueSmoothMs, normalizeCuesForSave, sceneLoadedPath],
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
      broadcastCueEvent({ kind: "timeline-keydown", cueId });
    },
    [broadcastCueEvent, isCueRecording, isTimelineCueRecording],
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
      broadcastCueEvent({ kind: "timeline-keyup", cueId, loop: loopEnabled });
      cuePlaybackOwnerRef.current.add(cueId);
    },
    [broadcastCueEvent, isCueRecording, isTimelineCueRecording, setTimelineCueLoop],
  );

  const triggerTimelineCueDown = useCallback(
    (cueId: string) => {
      if (isCueRecording || isTimelineCueRecording) return;
      const snapshot = timelineCueSnapshotsRef.current[cueId];
      if (!snapshot) return;
      const api = timelineCueApiRef.current;
      if (api?.isRecording?.()) {
        timelineCueLoopOverrideRef.current.delete(cueId);
        api.loadCueSnapshot(snapshot);
        return;
      }
      api?.cueKeyDown(cueId, snapshot);
      broadcastCueEvent({ kind: "timeline-keydown", cueId });
    },
    [broadcastCueEvent, isCueRecording, isTimelineCueRecording],
  );

  const triggerTimelineCueUp = useCallback(
    (cueId: string) => {
      if (isCueRecording || isTimelineCueRecording) return;
      const snapshot = timelineCueSnapshotsRef.current[cueId];
      if (!snapshot) return;
      const api = timelineCueApiRef.current;
      if (api?.isRecording?.()) {
        timelineCueLoopOverrideRef.current.delete(cueId);
        return;
      }
      const loopEnabled = Boolean(snapshot.loop);
      const playbackSnapshot = loopEnabled ? { ...snapshot, loop: true } : snapshot;
      api?.cueKeyUp(cueId, playbackSnapshot);
      api?.setCueLoop(cueId, loopEnabled);
      broadcastCueEvent({ kind: "timeline-keyup", cueId, loop: loopEnabled });
      cuePlaybackOwnerRef.current.add(cueId);
    },
    [broadcastCueEvent, isCueRecording, isTimelineCueRecording],
  );

  const updateLightingKeybinds = useCallback((lightingMap: Record<string, string>) => {
    keybindsLightingRef.current = lightingMap;
    const byCode: Record<string, string> = {};
    Object.entries(lightingMap).forEach(([action, code]) => {
      if (!code || typeof code !== "string") return;
      const trimmed = code.trim();
      if (!trimmed) return;
      byCode[trimmed] = action;
    });
    keybindsByCodeRef.current = byCode;
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const config = await (window as any).nevealdj?.getConfig?.();
        if (!active || !config) return;
        const lighting = typeof config?.keybinds?.lighting === "object" && config?.keybinds?.lighting
          ? config.keybinds.lighting
          : {};
        updateLightingKeybinds(lighting);
      } catch (err) {
        // ignore config load failures
      }
    })();
    const handleKeybinds = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      const lighting = typeof detail?.lighting === "object" && detail?.lighting ? detail.lighting : {};
      updateLightingKeybinds(lighting);
    };
    window.addEventListener("nevealdj:config:keybinds", handleKeybinds as EventListener);
    return () => {
      active = false;
      window.removeEventListener("nevealdj:config:keybinds", handleKeybinds as EventListener);
    };
  }, [updateLightingKeybinds]);

  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      if (el.closest("[data-config-modal='true']")) return true;
      return Boolean(el.closest("input, textarea, select, [contenteditable='true']"));
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (isEditableTarget(event.target)) return;
      if (event.repeat) return;
      const action = keybindsByCodeRef.current[event.code];
      if (!action) return;
      if (keybindsActiveRef.current.has(event.code)) return;
      keybindsActiveRef.current.add(event.code);
      if (action === "reset") {
        handleResetCue();
        return;
      }
      if (action.startsWith("cue-")) {
        const index = Number(action.split("-")[1]);
        if (!Number.isFinite(index) || index <= 0) return;
        triggerTimelineCueDown(`C${index}`);
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      const action = keybindsByCodeRef.current[event.code];
      if (!action) return;
      keybindsActiveRef.current.delete(event.code);
      if (action.startsWith("cue-")) {
        const index = Number(action.split("-")[1]);
        if (!Number.isFinite(index) || index <= 0) return;
        triggerTimelineCueUp(`C${index}`);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [handleResetCue, triggerTimelineCueDown, triggerTimelineCueUp]);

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
      const isOwner = cuePlaybackOwnerRef.current.has(cueId);
      if (!playing) {
        if (isOwner) {
          broadcastCueEvent({ kind: "timeline-progress", cueId, progress: clamped, playing: false });
        }
        cuePlaybackOwnerRef.current.delete(cueId);
        return;
      }
      if (isOwner) {
        broadcastCueEvent({ kind: "timeline-progress", cueId, progress: clamped, playing });
      }
    },
    [broadcastCueEvent],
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

  const sceneSync = (
    <LightingSceneSync
      activeScene={activeScenePath}
      refreshToken={sceneSyncToken}
      onSceneError={handleSceneError}
    />
  );

  const workspacePanel = (
    <LightingWorkspacePanel
      t={t}
      scenes={scenes}
      selectedScene={selectedScene}
      scenesDir={scenesDir}
      configScenePath={configScenePath}
      configError={configError}
      showCreator={showCreator}
      sceneName={sceneNameDraft}
      creating={creating}
      onSceneNameChange={handleSceneNameChange}
      onSceneChange={handleSceneChange}
      onRefreshScenes={loadScenes}
      onOpenCreator={openCreator}
      onCloseCreator={closeCreator}
      onCreateScene={handleCreateScene}
      onOpenScenesDir={handleOpenScenesDir}
      onSceneError={handleSceneError}
      onCreateDevice={handleWorkspaceCreateDevice}
      onFocusDevice={handleWorkspaceFocusDevice}
    />
  );

  const cuesPanel = (
    <LightingCuesPanel
      t={t}
      cueSlots={cueSlots}
      cueById={cueById}
      cueIsSet={cueIsSet}
      cuePage={cuePage}
      cueMaxPage={cueMaxPage}
      onCuePagePrev={handleCuePagePrev}
      onCuePageNext={handleCuePageNext}
      onResetCue={handleResetCue}
      onCueClick={handleCueClick}
      onCuePointerDown={handleTimelineCuePointerDown}
      onCuePointerUp={handleTimelineCuePointerUp}
      onCueLoopClick={handleTimelineCueLoopClick}
      isCueRecording={isCueRecording}
      isTimelineCueRecording={isTimelineCueRecording}
      shiftHeld={shiftHeld}
      timelineCueSnapshots={timelineCueSnapshots}
      timelineCueSnapshotsRef={timelineCueSnapshotsRef}
      timelineCueProgress={timelineCueProgress}
      smoothDisplay={smoothDisplay}
      cueSmoothMs={cueSmoothMs}
      onSmoothChange={handleSmoothChange}
      cueGridRef={cueGridRef}
    />
  );

  const bottomGroup = (
    <Group
      orientation="horizontal"
      className="h-full"
      groupRef={bottomGroupRef}
      defaultLayout={panelLayouts?.bottomRow}
      onLayoutChange={(layout) => handlePanelLayoutChange("bottomRow", layout)}
    >
      <Panel id="lighting-panel-cues" defaultSize={25} minSize={18} className="min-w-0">
        {cuesPanel}
      </Panel>
      <Separator className="panel-resize-handle" />
      <Panel id="lighting-panel-dmx" defaultSize={35} minSize={20} className="min-w-0">
        <LightingDmxPanel
          t={t}
          activeBottomTab={activeBottomTab}
          windowWidth={windowWidth}
          dmxPage={dmxPage}
          dmxMaxPage={dmxMaxPage}
          channelsPage={channelsPage}
          channelsMaxPage={channelsMaxPage}
          onTabDmx={handleBottomTabDmx}
          onTabChannels={handleBottomTabChannels}
          onPrevPage={handleBottomPrev}
          onNextPage={handleBottomNext}
          isCueRecording={isCueRecording}
          onToggleCueRecording={toggleCueRecording}
          changedDmxChannels={changedDmxChannels}
          highlightedChannelIds={highlightedChannelIds}
          timelineRecording={isTimelineRecording}
          timelineHighlightedChannelIds={timelineHighlightedChannelIds}
          onDmxChannelChange={recordDmxChange}
          onDmxChannelToggle={toggleDmxRecord}
          onChannelIdChange={recordChannelIdChange}
          onChannelIdToggle={toggleChannelIdRecord}
          pageSize={PAGE_SIZE}
          onChannelsTotalChange={setChannelsTotal}
        />
      </Panel>
      <Separator className="panel-resize-handle" />
      <Panel id="lighting-panel-timeline" defaultSize={40} minSize={25} className="min-w-0">
        <LightingTimelinePanel
          recordingDeviceIds={recordingDeviceIdSet}
          selectedChannelIds={selectedChannelSets.channelIds}
          resolveChannelTargets={resolveChannelTargets}
          setDmxValue={setDmxValue}
          isCueRecording={isCueRecording}
          stopCueRecording={stopCueRecording}
          isTimelineCueRecording={isTimelineCueRecording}
          onToggleTimelineCueRecording={toggleTimelineCueRecording}
          onTimelineRecordingChange={handleTimelineRecordingChange}
          onTimelineActiveChannelsChange={handleTimelineActiveChannelsChange}
          onProvideRecorder={handleProvideTimelineRecorder}
          onProvideCueApi={handleProvideTimelineCueApi}
          onCueProgress={handleTimelineCueProgress}
        />
      </Panel>
    </Group>
  );

  if (variant === "bottom") {
    return (
      <main ref={layoutRef} className="h-full">
        {sceneSync}
        {bottomGroup}
      </main>
    );
  }

  if (variant === "workspace") {
    return (
      <main ref={layoutRef} className="h-full">
        {sceneSync}
        {workspacePanel}
      </main>
    );
  }

  if (variant === "cues") {
    return (
      <main ref={layoutRef} className="h-full">
        {sceneSync}
        {cuesPanel}
      </main>
    );
  }

  return (
    <main ref={layoutRef} className="h-full">
      <Group
        orientation="vertical"
        className="h-full"
        groupRef={mainGroupRef}
        defaultLayout={panelLayouts?.mainVertical}
        onLayoutChange={(layout) => handlePanelLayoutChange("mainVertical", layout)}
      >
        <Panel id="lighting-main-top" defaultSize={70} minSize={30} className="min-h-0">
          <Group
            orientation="horizontal"
            className="h-full"
            groupRef={topGroupRef}
            defaultLayout={panelLayouts?.topRow}
            onLayoutChange={(layout) => handlePanelLayoutChange("topRow", layout)}
          >
            <Panel id="lighting-panel-left" defaultSize={250} minSize={200} maxSize={300} className="min-w-0">
              <LightingSidebar
                t={t}
                deviceTypes={deviceTypes}
                canConfigureDevices={canConfigureDevices}
                devicesRefresh={devicesRefreshToken}
                onSceneError={handleSceneError}
                onShowConfig={handleShowConfigDevices}
                onShowAutoAssign={handleShowAutoAssignModal}
                onCreateFolder={handleCreateFolder}
              />
            </Panel>
            <Separator className="panel-resize-handle" />
            <Panel id="lighting-panel-center" defaultSize={60} minSize={25} className="min-w-0">
              {workspacePanel}
            </Panel>
            <Separator className="panel-resize-handle" />
            <Panel id="lighting-panel-right" defaultSize={250} minSize={200} maxSize={300} className="min-w-0">
              <LightingInspectorPanel
                t={t}
                configScenePath={configScenePath}
                configError={configError}
                activeDevice={activeDevice}
                showAudioClipInspector={activeInspector === "clip"}
                autoClipPoints={autoClipPoints}
                onAutoClipPointsChange={handleAutoClipPointsChange}
                autoClipLoopCount={autoClipLoopCount}
                onAutoClipLoopChange={handleAutoClipLoopChange}
                onChannelChange={recordChannelForDevice}
              />
            </Panel>
          </Group>
        </Panel>
        <Separator className="panel-resize-handle" />
        <Panel id="lighting-main-bottom" defaultSize={35} minSize={200} maxSize={600} className="min-h-0">
          {bottomGroup}
        </Panel>
      </Group>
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
    </main>
  );
}

export default LightingMode;
