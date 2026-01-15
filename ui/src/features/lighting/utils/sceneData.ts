import type Device from "../workspace/devices/Device";
import { DEFAULT_TRUSS_WIDTH_PX, MOVE_STEP_PX } from "../workspace/constants";
import type { DeviceTypeEntry } from "../workspace/devices/deviceTypes";
import type { DeviceFolderEntry, SceneCueEntry } from "../context/LightingContext";

const normalizeTypeId = (val: any): string | undefined => {
  if (val === null || val === undefined) return undefined;
  const str = String(val);
  if (!str) return undefined;
  return str
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toUpperCase();
};

const snapToGrid = (value: number, step = MOVE_STEP_PX) => {
  if (!Number.isFinite(value)) return 0;
  if (!Number.isFinite(step) || step <= 0) return value;
  return Math.round(value / step) * step;
};

export const normalizeDevices = (
  input: any[],
  deviceTypes: DeviceTypeEntry[],
  getDefaultName: (index: number) => string,
  parentId = "device",
): Device[] => {
  if (!Array.isArray(input)) return [];
  const typeById = new Map<string, DeviceTypeEntry>();
  deviceTypes.forEach((entry) => {
    if (entry?.id) {
      typeById.set(entry.id, entry);
    }
  });
  return input.map((item, index) => {
    const raw = item ?? {};
    const id = String(item?.id ?? `${parentId}-${index}`);
    const name =
      typeof item?.name === "string" && item.name.trim()
        ? item.name.trim()
        : getDefaultName(index);
    const typeEntryId = raw?.device_type_id ?? raw?.deviceTypeId ?? null;
    const typeEntry = typeEntryId ? typeById.get(String(typeEntryId)) : undefined;
    const device_type = normalizeTypeId(
      typeEntry?.deviceId ?? raw?.device_type ?? raw?.deviceType ?? raw?.type,
    );
    const rawPos =
      raw && typeof raw.position === "object" && raw.position !== null
        ? raw.position
        : { x: raw?.x ?? 50, y: raw?.y ?? 50 };
    const position = {
      x: snapToGrid(Number(rawPos?.x ?? 50)),
      y: snapToGrid(Number(rawPos?.y ?? 50)),
    };
    const positionIndex =
      typeof raw?.position === "number" && Number.isFinite(raw.position) ? raw.position : raw?.positionIndex;
    const { x: _x, y: _y, position: _position, ...rest } = raw;
    const folderIdRaw = raw?.folder_id ?? raw?.folderId ?? null;
    const folderId =
      typeof folderIdRaw === "string" && folderIdRaw.trim() ? folderIdRaw.trim() : undefined;
    const enabled =
      raw?.enabled === undefined || raw?.enabled === null ? true : Boolean(raw.enabled);
    const channels =
      typeEntry?.config?.length
        ? typeEntry.config.map((channel, idx) => ({
            key: idx,
            name: channel.id,
          }))
        : Array.isArray(item?.channels)
          ? item.channels
          : [];
    return {
      ...rest,
      id,
      name,
      device_type,
      deviceType: undefined,
      type: undefined,
      children: null,
      device_type_id: typeEntry?.id ?? raw?.device_type_id ?? raw?.deviceTypeId,
      enabled,
      channels,
      assigned_channel:
        item?.assigned_channel !== undefined ? item.assigned_channel : item?.assignedChannel ?? null,
      position,
      positionIndex,
      folder_id: folderId,
      folderId,
    } as Device;
  });
};

export const normalizeDecorations = (input: any[], fallbackLabel: string): any[] => {
  if (!Array.isArray(input)) return [];
  return input.map((item, index) => {
    const raw = item ?? {};
    const id = String(raw?.id ?? `truss-${index}`);
    const rawType =
      raw?.type ?? raw?.device_type ?? raw?.deviceType ?? raw?.kind ?? "TRUSS";
    const decorationType = normalizeTypeId(rawType) ?? "TRUSS";
    const label =
      typeof raw?.label === "string" && raw.label.trim()
        ? raw.label.trim()
        : fallbackLabel;
    const x = snapToGrid(Number.isFinite(raw?.x) ? raw.x : 50);
    const y = snapToGrid(Number.isFinite(raw?.y) ? raw.y : 50);
    const width = Number.isFinite(raw?.width) ? raw.width : DEFAULT_TRUSS_WIDTH_PX;
    const height = Number.isFinite(raw?.height) ? raw.height : undefined;
    const rotation = Number.isFinite(raw?.rotation) ? raw.rotation : 0;
    const color = typeof raw?.color === "string" && raw.color.trim() ? raw.color : undefined;
    return {
      id,
      name: label,
      label,
      device_type: decorationType,
      position: { x, y },
      width,
      height,
      rotation,
      color,
      channels: [],
      assigned_channel: null,
      device: false,
    };
  });
};

export const normalizeCues = (input: any[]): SceneCueEntry[] => {
  if (!Array.isArray(input)) return [];
  return input
    .map((raw, idx) => {
      const id = typeof raw?.id === "string" && raw.id.trim() ? raw.id.trim() : `C${idx + 1}`;
      const name = typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim() : id;
      const channels = Array.isArray(raw?.channels)
        ? raw.channels
            .map((entry: any) => ({
              id: typeof entry?.id === "string" ? entry.id.trim() : "",
              value: Number(entry?.value ?? entry?.val ?? entry?.v),
              deviceIds: Array.isArray(entry?.deviceIds)
                ? entry.deviceIds.map((id: any) => String(id))
                : Array.isArray(entry?.device_ids)
                  ? entry.device_ids.map((id: any) => String(id))
                  : undefined,
            }))
            .filter((entry: any) => entry.id && Number.isFinite(entry.value))
        : [];
      const dmx = Array.isArray(raw?.dmx)
        ? raw.dmx
            .map((entry: any) => ({
              channel: Number(entry?.channel ?? entry?.ch),
              value: Number(entry?.value ?? entry?.val ?? entry?.v),
            }))
            .filter((entry: any) => Number.isFinite(entry.channel) && Number.isFinite(entry.value))
        : [];
      const timelineRaw = raw?.timeline ?? raw?.timelineCue ?? raw?.timeline_cue;
      let timeline = undefined;
      if (timelineRaw && typeof timelineRaw === "object") {
        const actions = Array.isArray(timelineRaw?.actions)
          ? timelineRaw.actions
              .map((action: any) => ({
                id: String(action?.id ?? ""),
                start: Number(action?.start),
                end: Number(action?.end),
                effectId: String(action?.effectId ?? action?.effect_id ?? "record_point"),
              }))
              .filter((action: any) => action.id && Number.isFinite(action.start) && Number.isFinite(action.end))
          : [];
        const records = Array.isArray(timelineRaw?.records)
          ? timelineRaw.records
              .map((record: any) => ({
                time: Number(record?.time),
                deviceId: String(record?.deviceId ?? record?.device_id ?? ""),
                channelId: String(record?.channelId ?? record?.channel_id ?? ""),
                value: Number(record?.value),
                actionId: String(record?.actionId ?? record?.action_id ?? ""),
              }))
              .filter(
                (record: any) =>
                  Number.isFinite(record.time) &&
                  record.deviceId &&
                  record.channelId &&
                  Number.isFinite(record.value) &&
                  record.actionId,
              )
          : [];
        const automationRaw = timelineRaw?.automation;
        const automation: Record<string, Array<{ id: string; x: number; y: number }>> = {};
        if (automationRaw && typeof automationRaw === "object") {
          Object.entries(automationRaw).forEach(([key, points]) => {
            if (!Array.isArray(points)) return;
            const normalized = points
              .map((point: any) => ({
                id: String(point?.id ?? ""),
                x: Number(point?.x),
                y: Number(point?.y),
              }))
              .filter((point) => point.id && Number.isFinite(point.x) && Number.isFinite(point.y));
            if (normalized.length) {
              automation[key] = normalized;
            }
          });
        }
        const endTimeRaw = Number(timelineRaw?.endTime ?? timelineRaw?.end_time);
        const endTimeCandidates = [
          Number.isFinite(endTimeRaw) ? endTimeRaw : 0,
          ...actions.map((action) => action.end),
          ...records.map((record) => record.time),
        ];
        const endTime = Math.max(0, ...endTimeCandidates);
        const loop = typeof timelineRaw?.loop === "boolean" ? timelineRaw.loop : false;
        if (actions.length && records.length) {
          timeline = { actions, records, automation, endTime, loop };
        }
      }
      return { id, name, channels, dmx, timeline };
    })
    .filter((cue) => cue.id);
};

export const normalizeDeviceFolders = (input: any[]): DeviceFolderEntry[] => {
  if (!Array.isArray(input)) return [];
  return input
    .map((raw, idx) => {
      const id = typeof raw?.id === "string" && raw.id.trim() ? raw.id.trim() : `folder-${idx}`;
      const name =
        typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim() : `Folder ${idx + 1}`;
      const parentIdRaw = raw?.parent_id ?? raw?.parentId ?? null;
      const parentId =
        typeof parentIdRaw === "string" && parentIdRaw.trim() ? parentIdRaw.trim() : null;
      const positionRaw = raw?.position ?? raw?.positionIndex;
      const position = Number.isFinite(Number(positionRaw)) ? Number(positionRaw) : undefined;
      return {
        id,
        name,
        parentId,
        position,
      };
    })
    .filter((folder) => folder.id && folder.name);
};
