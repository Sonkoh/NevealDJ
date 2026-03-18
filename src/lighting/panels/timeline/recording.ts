import type { RecordingEntry } from "@/lighting/Context";
import { getDeviceModelById } from "@/lighting/devices/List";
import { MAX_CHANNEL_INDEX, MIN_CHANNEL_INDEX } from "./constants";

export function resolveRecordingChannelId(record: RecordingEntry): string | null {
    const DeviceClass = getDeviceModelById(record.device.device_model);
    if (!DeviceClass) return null;

    const channelOffset = DeviceClass.CHANNELS.findIndex((channelType) => channelType.id === record.channel.id);
    if (channelOffset < 0) return null;

    const baseChannelRaw = Number.isFinite(record.device.channel)
        ? Math.trunc(Number(record.device.channel))
        : MIN_CHANNEL_INDEX;
    const baseChannel = Math.max(MIN_CHANNEL_INDEX, Math.min(MAX_CHANNEL_INDEX, baseChannelRaw));
    const absoluteChannel = baseChannel + channelOffset;
    if (absoluteChannel < MIN_CHANNEL_INDEX || absoluteChannel > MAX_CHANNEL_INDEX) return null;

    return `${record.device.channels_group}${absoluteChannel.toString().padStart(3, "0")}`;
}
