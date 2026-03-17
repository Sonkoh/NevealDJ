import { DMXGroup, isDMXGroup } from "../Channels";

export type DeviceProperties = {
  size?: {
    width?: number;
    height?: number;
  };
  bone_direction_x?: number;
  rotation?: {
    x?: number;
    y?: number;
    z?: number;
  };
  position: {
    x: number;
    y: number;
    z?: number;
  };
};

export type DevicePluginStore = Record<string, unknown>;

export type SceneDevice = {
  id: string;
  label: string;
  channel: number;
  channels_group: DMXGroup;
  device_model: string;
  plugins: DevicePluginStore;
  properties: DeviceProperties;
  folderId?: string | null;
};

export type SceneFolder = {
  id: string;
  label: string;
  parentId?: string | null;
};

export type SceneDecoration = {
  id: string;
  label: string;
  decoration_model: string;
  properties: DeviceProperties;
  folderId?: string | null;
};

export type SceneData = {
  title?: string;
  devices: SceneDevice[];
  decorations: SceneDecoration[];
  folders: SceneFolder[];
};

export type SceneRaw = Record<string, unknown>;

const DEFAULT_POSITION = { x: 0, y: 0 };
const MIN_DEVICE_CHANNEL = 1;
const MAX_DEVICE_CHANNEL = 512;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function toNumber(value: unknown, fallback: number): number {
  return Number.isFinite(value) ? Number(value) : fallback;
}

function normalizeDeviceChannel(value: unknown): number {
  const parsed = Number.isFinite(value) ? Math.trunc(Number(value)) : MIN_DEVICE_CHANNEL;
  return Math.max(MIN_DEVICE_CHANNEL, Math.min(MAX_DEVICE_CHANNEL, parsed));
}

function normalizeDevicePlugins(value: unknown): DevicePluginStore {
  if (!isRecord(value)) return {};
  const normalized: DevicePluginStore = {};
  Object.entries(value).forEach(([key, entry]) => {
    if (!key) return;
    normalized[key] = entry;
  });
  return normalized;
}

function normalizeDevice(raw: unknown): SceneDevice | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) return null;
  const label = typeof raw.label === "string" ? raw.label : id;
  const channel = normalizeDeviceChannel(raw.channel);
  const channelsGroup = isDMXGroup(raw.channels_group) ? raw.channels_group : DMXGroup.A;
  const deviceModel = typeof raw.device_model === "string" ? raw.device_model : "";
  const plugins = normalizeDevicePlugins(raw.plugins);

  const propsRaw = isRecord(raw.properties) ? raw.properties : {};
  const posRaw = isRecord(propsRaw.position) ? propsRaw.position : {};
  const position = {
    x: toNumber(posRaw.x, DEFAULT_POSITION.x),
    y: toNumber(posRaw.y, DEFAULT_POSITION.y),
    z: toNumber(posRaw.z, 0),
  };
  const sizeRaw = isRecord(propsRaw.size) ? propsRaw.size : undefined;
  const size = sizeRaw
    ? {
        width: Number.isFinite(sizeRaw.width) ? Number(sizeRaw.width) : undefined,
        height: Number.isFinite(sizeRaw.height) ? Number(sizeRaw.height) : undefined,
      }
    : undefined;
  const rotationRaw = isRecord(propsRaw.rotation) ? propsRaw.rotation : undefined;
  const rotation = rotationRaw
    ? {
        x: Number.isFinite(rotationRaw.x) ? Number(rotationRaw.x) : undefined,
        y: Number.isFinite(rotationRaw.y) ? Number(rotationRaw.y) : undefined,
        z: Number.isFinite(rotationRaw.z) ? Number(rotationRaw.z) : undefined,
      }
    : undefined;
  const hasRotation = !!rotation && (
    rotation.x !== undefined ||
    rotation.y !== undefined ||
    rotation.z !== undefined
  );
  const boneDirectionX = Number.isFinite(propsRaw.bone_direction_x)
    ? Number(propsRaw.bone_direction_x)
    : undefined;

  const folderId = typeof raw.folderId === "string"
    ? raw.folderId
    : raw.folderId == null
      ? null
      : undefined;

  const properties: DeviceProperties = {
    position,
    ...(size ? { size } : {}),
    ...(boneDirectionX !== undefined ? { bone_direction_x: boneDirectionX } : {}),
    ...(hasRotation ? { rotation } : {}),
  };

  return {
    id,
    label,
    channel,
    channels_group: channelsGroup,
    device_model: deviceModel,
    plugins,
    properties,
    ...(folderId !== undefined ? { folderId } : {}),
  };
}

function normalizeDecoration(raw: unknown): SceneDecoration | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) return null;
  const label = typeof raw.label === "string" ? raw.label : id;
  const decorationModel = typeof raw.decoration_model === "string" ? raw.decoration_model : "";

  const propsRaw = isRecord(raw.properties) ? raw.properties : {};
  const posRaw = isRecord(propsRaw.position) ? propsRaw.position : {};
  const position = {
    x: toNumber(posRaw.x, DEFAULT_POSITION.x),
    y: toNumber(posRaw.y, DEFAULT_POSITION.y),
    z: toNumber(posRaw.z, 0),
  };
  const sizeRaw = isRecord(propsRaw.size) ? propsRaw.size : undefined;
  const size = sizeRaw
    ? {
        width: Number.isFinite(sizeRaw.width) ? Number(sizeRaw.width) : undefined,
        height: Number.isFinite(sizeRaw.height) ? Number(sizeRaw.height) : undefined,
      }
    : undefined;
  const rotationRaw = isRecord(propsRaw.rotation) ? propsRaw.rotation : undefined;
  const rotation = rotationRaw
    ? {
        x: Number.isFinite(rotationRaw.x) ? Number(rotationRaw.x) : undefined,
        y: Number.isFinite(rotationRaw.y) ? Number(rotationRaw.y) : undefined,
        z: Number.isFinite(rotationRaw.z) ? Number(rotationRaw.z) : undefined,
      }
    : undefined;
  const hasRotation = !!rotation && (
    rotation.x !== undefined ||
    rotation.y !== undefined ||
    rotation.z !== undefined
  );

  const folderId = typeof raw.folderId === "string"
    ? raw.folderId
    : raw.folderId == null
      ? null
      : undefined;

  const properties: DeviceProperties = {
    position,
    ...(size ? { size } : {}),
    ...(hasRotation ? { rotation } : {}),
  };

  return {
    id,
    label,
    decoration_model: decorationModel,
    properties,
    ...(folderId !== undefined ? { folderId } : {}),
  };
}

function normalizeFolder(raw: unknown): SceneFolder | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) return null;
  const label = typeof raw.label === "string" ? raw.label : id;
  const parentId = typeof raw.parentId === "string"
    ? raw.parentId
    : raw.parentId == null
      ? null
      : undefined;

  return {
    id,
    label,
    ...(parentId !== undefined ? { parentId } : {}),
  };
}

export function normalizeScene(raw: unknown): { data: SceneData; raw: SceneRaw } {
  const rawObject: SceneRaw = isRecord(raw) ? (raw as SceneRaw) : {};
  const title = typeof rawObject.title === "string" ? rawObject.title : undefined;
  const devicesRaw = Array.isArray(rawObject.devices) ? rawObject.devices : [];
  const decorationsRaw = Array.isArray(rawObject.decorations) ? rawObject.decorations : [];
  const foldersRaw = Array.isArray(rawObject.folders) ? rawObject.folders : [];

  const devices = devicesRaw
    .map(normalizeDevice)
    .filter((device): device is SceneDevice => device !== null);
  const decorations = decorationsRaw
    .map(normalizeDecoration)
    .filter((decoration): decoration is SceneDecoration => decoration !== null);
  const folders = foldersRaw
    .map(normalizeFolder)
    .filter((folder): folder is SceneFolder => folder !== null);

  return { data: { title, devices, decorations, folders }, raw: rawObject };
}

export function serializeScene(raw: SceneRaw, data: SceneData): SceneRaw {
  return {
    ...raw,
    ...(data.title !== undefined ? { title: data.title } : {}),
    devices: data.devices,
    decorations: data.decorations,
    folders: data.folders,
  };
}

export const EMPTY_SCENE: SceneData = { title: undefined, devices: [], decorations: [], folders: [] };
