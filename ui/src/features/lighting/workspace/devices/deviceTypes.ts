import Device from "./Device";
import type DeviceType from "./DeviceType";
import type { Channel } from "./Channel";
import { Channels } from "./Channel";
import { PALETTE } from "../constants";
import { nextId } from "../helpers";

export type DeviceTypeEntry = DeviceType & { id: string; deviceId: string; channelCount?: number };

const DEFAULT_DEVICE_TYPE_ID =
    String(PALETTE.find((entry) => (entry as any).device !== false)?.ID ?? "").trim() || "CUSTOM";
export const DEVICE_LABEL_KEYS: Record<string, string> = {
    TRUSS: "lighting.deviceLabel.truss",
    PAR_LED: "lighting.deviceLabel.parLed",
    STROBE: "lighting.deviceLabel.strobe",
};
const channelById = new Map<string, Channel>(
    Object.values(Channels).map((channel) => [channel.id, channel]),
);
const paletteById = new Map<string, typeof Device>();
PALETTE.forEach((entry) => {
    const id = String((entry as any).ID ?? "").toUpperCase();
    if (id) paletteById.set(id, entry);
});

const normalizeDeviceId = (value: unknown) => {
    if (typeof value !== "string") return "";
    return value.trim().toUpperCase();
};

const normalizeTypeEntryId = (value: unknown) => {
    if (typeof value !== "string") return "";
    return value.trim();
};

const normalizeChannel = (raw: any): Channel | null => {
    if (!raw) return null;
    const id =
        typeof raw?.id === "string"
            ? raw.id.trim()
            : typeof raw === "string"
                ? raw.trim()
                : "";
    if (!id) return null;
    const known = channelById.get(id);
    const name =
        typeof raw?.name === "string" && raw.name.trim()
            ? raw.name.trim()
            : known?.name ?? id;
    const description =
        typeof raw?.description === "string" && raw.description.trim()
            ? raw.description.trim()
            : known?.description ?? "";
    return { id, name, description };
};

export const getDeviceLabelKey = (deviceOrId: unknown): string | null => {
    if (!deviceOrId) return null;
    const raw =
        typeof deviceOrId === "string"
            ? deviceOrId
            : (deviceOrId as any)?.ID ?? (deviceOrId as any)?.deviceId;
    if (!raw) return null;
    const normalized = String(raw).trim().toUpperCase();
    return DEVICE_LABEL_KEYS[normalized] ?? null;
};

export const normalizeSceneDeviceTypes = (input: any[]): DeviceTypeEntry[] => {
    if (!Array.isArray(input)) return [];
    const next: DeviceTypeEntry[] = [];
    input.forEach((raw) => {
        const id = normalizeTypeEntryId(raw?.id) || nextId();
        const deviceIdRaw = normalizeDeviceId(
            raw?.device ?? raw?.deviceId ?? raw?.device_id ?? raw?.type ?? raw?.id,
        );
        const deviceId = deviceIdRaw || DEFAULT_DEVICE_TYPE_ID;
        const device = paletteById.get(deviceId) ?? Device;
        const rawName = typeof raw?.name === "string" ? raw.name : "";
        const name =
            rawName.trim()
                ? rawName
                : (device as any).LABEL ?? (device as any).ID ?? deviceId;
        const rawConfig = Array.isArray(raw?.config) ? raw.config : [];
        const config = rawConfig
            .map(normalizeChannel)
            .filter((channel): channel is Channel => Boolean(channel));
        const rawCount = Number(raw?.channel_count ?? raw?.channelCount ?? raw?.channels);
        const channelCount = Number.isFinite(rawCount)
            ? Math.min(32, Math.max(1, Math.round(rawCount)))
            : config.length || 18;
        next.push({ id, name, device, config, deviceId, channelCount });
    });
    return next;
};

export const serializeSceneDeviceTypes = (input: DeviceTypeEntry[]) =>
    input.map((entry) => {
        const rawCount =
            entry.channelCount ??
            (Array.isArray(entry.config) ? entry.config.length : undefined) ??
            18;
        const numericCount = Number(rawCount);
        const baseCount = Number.isFinite(numericCount)
            ? Math.round(numericCount)
            : (Array.isArray(entry.config) ? entry.config.length : 18);
        const channel_count = Math.min(32, Math.max(1, baseCount));
        return {
            id: entry.id,
            name: entry.name,
            device: entry.deviceId,
            channel_count,
            config: (Array.isArray(entry.config) ? entry.config : [])
                .map((channel) => {
                    const id = typeof channel?.id === "string" ? channel.id.trim() : "";
                    return {
                        id: id || Channels.None.id,
                        name: "",
                        description: "",
                    };
                }),
        };
    });
