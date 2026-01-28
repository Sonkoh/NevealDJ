/* @refresh skip */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SceneCueTimeline } from '../types';
import type { TimelineRow } from '@xzdarcy/react-timeline-editor';
import usePaletteDeviceCreated from '../hooks/usePaletteDeviceCreated';
import { PALETTE } from '../workspace/constants';
import { setDmxUniverseInStore, setDmxValueInStore } from './dmxStore';
import { getStoreValue, onStoreValueChanged, setStoreValue } from '../../../shared/utils/tauriStore';
import type { DeviceTypeEntry } from '../workspace/devices/deviceTypes';

type DevicesScenesContextType = {
  devices: any[];
  setDevices: (d: any[] | ((prev: any[]) => any[])) => void;
  addDevice: (d: any) => void;
  deviceTypes: DeviceTypeEntry[];
  setDeviceTypes: (types: DeviceTypeEntry[]) => void;
  selectedDeviceIds: string[];
  setSelectedDeviceIds: (ids: string[]) => void;
  activeDeviceId: string | null;
  setActiveDeviceId: (id: string | null) => void;
  scenes: Array<{ path: string; name: string; fileName: string }>;
  setScenes: (s: Array<{ path: string; name: string; fileName: string }>) => void;
  scenesDir: string | null;
  setScenesDir: (d: string | null) => void;
};

export type SceneCueChannel = {
  id: string;
  value: number;
  deviceIds?: string[];
};

export type SceneCueDmx = {
  channel: number;
  value: number;
};

export type SceneCueEntry = {
  id: string;
  name: string;
  channels?: SceneCueChannel[];
  dmx?: SceneCueDmx[];
  timeline?: SceneCueTimeline;
};

export type DeviceFolderEntry = {
  id: string;
  name: string;
  parentId?: string | null;
  position?: number;
};

type CueContextType = {
  cues: SceneCueEntry[];
  setCues: (next: SceneCueEntry[] | ((prev: SceneCueEntry[]) => SceneCueEntry[])) => void;
  cueSmoothMs: number;
  setCueSmoothMs: (value: number) => void;
};

type SelectedSceneContextType = {
  selectedScene: string;
  setSelectedScene: (value: string) => void;
};

type DmxContextType = {
  setDmxValue: (channel: number, value: number) => void;
  refreshDmxUniverse: () => Promise<void>;
};

type AlignmentGuides = {
  x: number[];
  y: number[];
  diagonals: Array<{ x: number; y: number; angle: number }>;
};

type AlignmentGuidesContextType = {
  alignmentGuides: AlignmentGuides;
  setAlignmentGuides: (guides: AlignmentGuides) => void;
};

type LayoutUnitContextType = {
  sceneLayoutUnit: string | null;
  setSceneLayoutUnit: (value: string | null) => void;
  sceneLoadedPath: string | null;
  setSceneLoadedPath: (value: string | null) => void;
  sceneName: string | null;
  setSceneName: (value: string | null) => void;
};

type LightingContextType = DevicesScenesContextType &
  SelectedSceneContextType &
  {
    configScenePath: string | null;
    setConfigScenePath: (value: string | null) => void;
    configError: boolean;
    setConfigError: (value: boolean) => void;
    deviceFolders: DeviceFolderEntry[];
    setDeviceFolders: (folders: DeviceFolderEntry[]) => void;
    timelineEditorData: TimelineRow[];
    setTimelineEditorData: (next: TimelineRow[] | ((prev: TimelineRow[]) => TimelineRow[])) => void;
  } & DmxContextType &
  AlignmentGuidesContextType &
  LayoutUnitContextType &
  CueContextType;

const STORAGE_KEY = 'nevealdj:selectedScene';

const globalScope =
  typeof window !== "undefined"
    ? (window as unknown as Record<string, unknown>)
    : (globalThis as Record<string, unknown>);
const LightingContext = (globalScope.__nevealdjLightingContext as
  | React.Context<LightingContextType | null>
  | undefined) ?? createContext<LightingContextType | null>(null);
if (!globalScope.__nevealdjLightingContext) {
  globalScope.__nevealdjLightingContext = LightingContext;
}

type TimelineContextType = {
  timelineEditorData: TimelineRow[];
  setTimelineEditorData: (next: TimelineRow[] | ((prev: TimelineRow[]) => TimelineRow[])) => void;
};


const areTimelineActionsEqual = (a: TimelineRow["actions"][number], b: TimelineRow["actions"][number]) =>
  a.id === b.id
  && a.start === b.start
  && a.end === b.end
  && a.effectId === b.effectId
  && Boolean(a.selected) === Boolean(b.selected)
  && Boolean(a.movable) === Boolean(b.movable)
  && Boolean(a.flexible) === Boolean(b.flexible)
  && Number(a.minStart ?? 0) === Number(b.minStart ?? 0)
  && Number(a.maxEnd ?? 0) === Number(b.maxEnd ?? 0);

const areTimelineRowsEqual = (prev: TimelineRow[], next: TimelineRow[]) => {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const prevRow = prev[i];
    const nextRow = next[i];
    if (prevRow.id !== nextRow.id) return false;
    const prevActions = prevRow.actions ?? [];
    const nextActions = nextRow.actions ?? [];
    if (prevActions.length !== nextActions.length) return false;
    for (let j = 0; j < prevActions.length; j += 1) {
      if (!areTimelineActionsEqual(prevActions[j], nextActions[j])) return false;
    }
  }
  return true;
};

const normalizeSelectedScene = (value: string | null) => {
  if (!value) return 'none';
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'none' || trimmed === 'add') return 'none';
  if (trimmed.includes('=>') || trimmed.includes('function')) return 'none';
  return trimmed;
};

const normalizeDeviceTypeId = (value: unknown) => {
  if (value === null || value === undefined) return undefined;
  const str = String(value);
  if (!str) return undefined;
  const snake = str
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toUpperCase();
  return snake || undefined;
};

export const LightingProvider = ({ children }: { children: ReactNode }) => {
  const [devices, _setDevices] = useState<any[]>([]);
  const [deviceTypes, setDeviceTypes] = useState<DeviceTypeEntry[]>([]);
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<string[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [scenes, setScenes] = useState<Array<{ path: string; name: string; fileName: string }>>([]);
  const [scenesDir, setScenesDir] = useState<string | null>(null);
  const [cues, setCues] = useState<SceneCueEntry[]>([]);
  const [cueSmoothMs, setCueSmoothMs] = useState<number>(0);
  const [timelineEditorData, setTimelineEditorData] = useState<TimelineRow[]>([]);
  const [configScenePath, setConfigScenePath] = useState<string | null>(null);
  const [configError, setConfigError] = useState<boolean>(false);
  const [deviceFolders, setDeviceFolders] = useState<DeviceFolderEntry[]>([]);
  const [alignmentGuides, setAlignmentGuides] = useState<AlignmentGuides>({
    x: [],
    y: [],
    diagonals: [],
  });
  const [sceneLayoutUnit, setSceneLayoutUnit] = useState<string | null>(null);
  const [sceneLoadedPath, setSceneLoadedPath] = useState<string | null>(null);
  const [sceneName, setSceneName] = useState<string | null>(null);
  const pendingDmxRef = useRef<Map<number, number>>(new Map());
  const dmxFlushRef = useRef<number | null>(null);

  const [selectedScene, setSelectedSceneState] = useState<string>('none');

  const setSelectedScene = (value: string) => {
    const next = normalizeSelectedScene(value);
    void setStoreValue(STORAGE_KEY, next);
    setSelectedSceneState(next);
  };

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const raw = normalizeSelectedScene(await getStoreValue(STORAGE_KEY));
      if (mounted && raw !== selectedScene) setSelectedSceneState(raw);
    })();
    const unsubscribe = onStoreValueChanged((payload) => {
      if (payload.key !== STORAGE_KEY) return;
      const next = normalizeSelectedScene(payload.value);
      setSelectedSceneState((prev) => (prev === next ? prev : next));
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [selectedScene]);

  const refreshDmxUniverse = useCallback(async () => {
    try {
      const universe = await (window as any).nevealdj?.getDmxUniverse?.();
      if (!Array.isArray(universe)) return;
      setDmxUniverseInStore(universe);
    } catch (err) {
      console.warn("[LightingContext] failed to load DMX universe", err);
    }
  }, []);

  const setTimelineEditorDataSafe = useCallback(
    (next: TimelineRow[] | ((prev: TimelineRow[]) => TimelineRow[])) => {
      setTimelineEditorData((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next;
        if (areTimelineRowsEqual(prev, resolved)) return prev;
        return resolved;
      });
    },
    [],
  );

  const setDmxValue = useCallback((channel: number, raw: number) => {
    const result = setDmxValueInStore(channel, raw);
    if (!result) return;
    pendingDmxRef.current.set(result.channel, result.value);
    if (typeof window !== "undefined" && dmxFlushRef.current === null) {
      dmxFlushRef.current = window.requestAnimationFrame(() => {
        dmxFlushRef.current = null;
        const entries = Array.from(pendingDmxRef.current.entries());
        pendingDmxRef.current.clear();
        if (!entries.length) return;
        // const api = (window as any).nevealdj;
        for (const [ch, value] of entries) {
          try {
            // api?.setDmxValue?.(ch, value);
          } catch (err) {
            console.warn("[LightingContext] failed to persist DMX value", err);
            break;
          }
        }
      });
    }
  }, []);

  useEffect(() => {
    void refreshDmxUniverse();
  }, [refreshDmxUniverse]);

  useEffect(() => {
    return () => {
      if (dmxFlushRef.current !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(dmxFlushRef.current);
      }
    };
  }, []);

  const deviceTypeById = useMemo(() => {
    const map = new Map<string, DeviceTypeEntry>();
    deviceTypes.forEach((entry) => {
      if (entry?.id) {
        map.set(entry.id, entry);
      }
    });
    return map;
  }, [deviceTypes]);

  const reviveDeviceIfNeeded = useCallback((item: any): any => {
    if (!item) return item;
    const typeEntryId = item.device_type_id ?? item.deviceTypeId ?? null;
    const typeEntry = typeEntryId ? deviceTypeById.get(String(typeEntryId)) : undefined;
    const typeId =
      typeEntry?.deviceId ??
      item.device_type ??
      item.deviceType ??
      item.type ??
      item.ID ??
      item.kind;
    const normalized = normalizeDeviceTypeId(typeId);
    const positionIndex =
      typeof item.position === 'number' && Number.isFinite(item.position) ? item.position : item.positionIndex;
    const folderIdRaw = item.folder_id ?? item.folderId ?? item.folder;
    const folderId =
      typeof folderIdRaw === "string" && folderIdRaw.trim() ? folderIdRaw.trim() : undefined;
    const nextEnabled =
      item.enabled === undefined || item.enabled === null ? true : Boolean(item.enabled);

    if (typeof item.render === 'function') {
      if (typeEntry?.config?.length) {
        item.channels = typeEntry.config.map((channel, idx) => ({
          key: idx,
          name: channel.id,
        }));
      }
      if (normalized) {
        item.device_type = normalized;
      }
      if (typeEntry?.id) {
        item.device_type_id = typeEntry.id;
      }
      if (folderId) {
        item.folder_id = folderId;
        item.folderId = folderId;
      }
      if (item.enabled === undefined || item.enabled === null) {
        item.enabled = nextEnabled;
      }
      return item;
    }

    if (normalized) {
      for (const C of PALETTE) {
        try {
          if ((C as any).ID === normalized || String((C as any).ID) === String(typeId)) {
            const id = item.id ?? item.deviceId ?? item.uid ?? `${Date.now()}`;
            const name = item.name ?? item.label ?? "";
            const channels =
              typeEntry?.config?.length
                ? typeEntry.config.map((channel, idx) => ({
                    key: idx,
                    name: channel.id,
                  }))
                : item.channels ?? item.channelMap ?? [];
            const position = (item && typeof item.position === 'object' && item.position !== null)
              ? item.position
              : { x: item.x ?? 50, y: item.y ?? 50 };
            const instance: any = new (C as any)(id, name, channels, position);
            if (typeof positionIndex === 'number' && Number.isFinite(positionIndex)) {
              instance.positionIndex = positionIndex;
            }
            if (item.enabled !== undefined) instance.enabled = item.enabled;
            if (item.assigned_channel !== undefined) instance.assigned_channel = item.assigned_channel;
            if (item.assignedChannel !== undefined) instance.assigned_channel = item.assignedChannel;
            if (normalized) {
              instance.device_type = normalized;
            } else if (item.device_type !== undefined) {
              instance.device_type = item.device_type;
            } else if (item.deviceType !== undefined) {
              instance.device_type = item.deviceType;
            }
            if (typeEntry?.id) {
              instance.device_type_id = typeEntry.id;
            } else if (item.device_type_id !== undefined) {
              instance.device_type_id = item.device_type_id;
            } else if (item.deviceTypeId !== undefined) {
              instance.device_type_id = item.deviceTypeId;
            }
            if (folderId) {
              instance.folder_id = folderId;
              instance.folderId = folderId;
            }
            if (instance.enabled === undefined || instance.enabled === null) {
              instance.enabled = nextEnabled;
            }
            if (channels !== undefined) instance.channels = channels;
            if (item.label !== undefined) instance.label = item.label;
            const width = Number(item.width);
            if (Number.isFinite(width)) instance.width = width;
            const height = Number(item.height);
            if (Number.isFinite(height)) instance.height = height;
            const rotation = Number(item.rotation);
            if (Number.isFinite(rotation)) instance.rotation = rotation;
            const beamHeight = Number(item.beam_height ?? item.beamHeight);
            if (Number.isFinite(beamHeight)) instance.beam_height = beamHeight;
            if (item.color !== undefined) instance.color = item.color;
            if (position && typeof position === 'object') {
                instance.position = { x: position.x ?? 0, y: position.y ?? 0 };
            }
            return instance;
          }
        } catch (e) {
          // ignore ctor errors and continue
        }
      }
    }

    return item;
  }, [deviceTypeById]);

  const addDevice = (d: any) => {
    const revived = reviveDeviceIfNeeded(d);
    if (!revived) return;
    const id = revived?.id ?? d?.id;
    if (!id) {
      _setDevices((prev) => [...prev, revived]);
      return;
    }
    _setDevices((prev) => {
      const idx = prev.findIndex((item) => String(item?.id) === String(id));
      if (idx < 0) return [...prev, revived];
      const next = [...prev];
      const existing = prev[idx];
      if (existing && typeof (existing as any).render === 'function') {
        Object.assign(existing as any, revived);
        next[idx] = existing;
        return next;
      }
      const merged =
        existing && typeof existing === 'object'
          ? { ...(existing as any), ...(revived as any) }
          : revived;
      next[idx] = reviveDeviceIfNeeded(merged);
      return next;
    });
  };

  const setDevices = (listOrFn: any[] | ((prev: any[]) => any[])) => {
    if (typeof listOrFn === 'function') {
      _setDevices((prev) => {
        try {
          const result = (listOrFn as (p: any[]) => any[])(prev);
          return Array.isArray(result) ? result.map((i) => reviveDeviceIfNeeded(i)) : prev;
        } catch (e) {
          return prev;
        }
      });
    } else {
      const revived = Array.isArray(listOrFn) ? listOrFn.map((i) => reviveDeviceIfNeeded(i)) : [];
      _setDevices(revived);
    }
  };

  useEffect(() => {
    _setDevices((prev) => prev.map((item) => reviveDeviceIfNeeded(item)));
  }, [deviceTypeById, reviveDeviceIfNeeded]);

  usePaletteDeviceCreated(({ device }) => {
    if (!device) return;
    addDevice(device);
  }, []);

  useEffect(() => {
    const handleDeviceUpdate = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      const deviceId = detail.deviceId ?? detail.id;
      if (!deviceId) return;
      const updates: Record<string, any> = {};
      if (detail.name !== undefined) updates.name = detail.name;
      if (detail.enabled !== undefined) updates.enabled = detail.enabled;
      if (detail.channel !== undefined) updates.assigned_channel = detail.channel;
      if (detail.beam_height !== undefined || detail.beamHeight !== undefined) {
        const nextBeam = Number(detail.beam_height ?? detail.beamHeight);
        if (Number.isFinite(nextBeam)) updates.beam_height = nextBeam;
      }
      if (detail.position && typeof detail.position === 'object') {
        updates.position = detail.position;
      } else if (detail.x !== undefined || detail.y !== undefined) {
        updates.position = { x: detail.x, y: detail.y };
      }
      if (!Object.keys(updates).length) return;

      setDevices((prev) =>
        prev.map((d) => {
          if (String(d.id) !== String(deviceId)) return d;
          const next =
            d && typeof (d as any).render === 'function'
              ? Object.assign(d, updates)
              : (() => {
                  const proto = d && typeof d === 'object' ? Object.getPrototypeOf(d) : null;
                  return proto ? Object.assign(Object.create(proto), d, updates) : { ...d, ...updates };
                })();
          if (updates.position) {
            const current = (next as any).position;
            const base =
              current && typeof current === 'object'
                ? { x: current.x ?? 0, y: current.y ?? 0 }
                : { x: 0, y: 0 };
            if (updates.position.x !== undefined) base.x = updates.position.x;
            if (updates.position.y !== undefined) base.y = updates.position.y;
            (next as any).position = base;
          }
          (next as any).deviceType = undefined;
          return reviveDeviceIfNeeded(next);
        }),
      );
    };
    window.addEventListener('dmx-device-updated', handleDeviceUpdate as EventListener);
    return () => window.removeEventListener('dmx-device-updated', handleDeviceUpdate as EventListener);
  }, [reviveDeviceIfNeeded, setDevices]);

  useEffect(() => {
    const handleDeviceRemoved = (event: Event) => {
      const detail = (event as CustomEvent).detail || {};
      const deviceId = detail.deviceId ?? detail.id;
      if (!deviceId) return;
      setDevices((prev) => prev.filter((d) => String(d.id) !== String(deviceId)));
      setSelectedDeviceIds((prev) => prev.filter((id) => String(id) !== String(deviceId)));
      setActiveDeviceId((prev) => (prev && String(prev) === String(deviceId) ? null : prev));
    };
    window.addEventListener('dmx-device-removed', handleDeviceRemoved as EventListener);
    return () => window.removeEventListener('dmx-device-removed', handleDeviceRemoved as EventListener);
  }, [setActiveDeviceId, setDevices, setSelectedDeviceIds]);

  useEffect(() => {
    const handler = (ev: Event) => {
      try {
        const c = (ev as CustomEvent).detail;
        if (c && c.device) addDevice(c.device);
      } catch (e) {
        // ignore
      }
    };
    window.addEventListener('nevealdj:device-added', handler as EventListener);
    return () => window.removeEventListener('nevealdj:device-added', handler as EventListener);
  }, []);

  const value = useMemo(
    () => ({
      devices,
      setDevices,
      addDevice,
      deviceTypes,
      setDeviceTypes,
      selectedDeviceIds,
      setSelectedDeviceIds,
      activeDeviceId,
      setActiveDeviceId,
      scenes,
      setScenes,
      scenesDir,
      setScenesDir,
      cues,
      setCues,
      cueSmoothMs,
      setCueSmoothMs,
      configScenePath,
      setConfigScenePath,
      configError,
      setConfigError,
      deviceFolders,
      setDeviceFolders,
      selectedScene,
      setSelectedScene,
      setDmxValue,
      refreshDmxUniverse,
      alignmentGuides,
      setAlignmentGuides,
      sceneLayoutUnit,
      setSceneLayoutUnit,
      sceneLoadedPath,
      setSceneLoadedPath,
      sceneName,
      setSceneName,
      timelineEditorData,
      setTimelineEditorData: setTimelineEditorDataSafe,
    }),
    [
      devices,
      deviceTypes,
      selectedDeviceIds,
      activeDeviceId,
      scenes,
      scenesDir,
      cues,
      cueSmoothMs,
      configScenePath,
      configError,
      deviceFolders,
      setDeviceFolders,
      selectedScene,
      setDmxValue,
      refreshDmxUniverse,
      alignmentGuides,
      sceneLayoutUnit,
      sceneLoadedPath,
      sceneName,
      timelineEditorData,
      setTimelineEditorDataSafe,
    ],
  );

  return (
    <LightingContext.Provider value={value}>{children}</LightingContext.Provider>
  );
};

export const useLightingContext = () => {
  const ctx = useContext(LightingContext);
  if (!ctx) throw new Error('useLightingContext must be used within LightingProvider');
  return ctx;
};

export const useLightingTimelineContext = () => {
  const ctx = useContext(LightingContext);
  if (!ctx) throw new Error('useLightingTimelineContext must be used within LightingProvider');
  return {
    timelineEditorData: ctx.timelineEditorData,
    setTimelineEditorData: ctx.setTimelineEditorData,
  };
};
