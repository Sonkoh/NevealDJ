import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useI18n } from "../../../i18n";
import { useLightingContext } from "../context/LightingContext";
import { getDmxValue, subscribeDmxChannels } from "../context/dmxStore";
import Fader from "../../../shared/components/Fader";
import { Channels } from "../workspace/devices/Channel";
import DMXChannel from "./DMXChannel";

const isDecorationDevice = (device: any) => {
  if (!device) return false;
  if (device.device === false) return true;
  const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
  return type === "TRUSS" || type === "SCENARY";
};

const channelNameKey = (id: unknown) => {
  if (typeof id !== "string") return null;
  const trimmed = id.trim();
  if (!/^CH_[A-Z0-9_]+$/.test(trimmed)) return null;
  return `lighting.channelName.${trimmed.toLowerCase()}`;
};

const useDmxGroupValue = (channels: number[]) => {
  const stableChannels = useMemo(() => {
    const unique = new Set<number>();
    channels.forEach((ch) => {
      const idx = Math.floor(Number(ch));
      if (Number.isFinite(idx) && idx >= 0) unique.add(idx);
    });
    return Array.from(unique.values());
  }, [channels]);

  const getSnapshot = useCallback(() => {
    if (!stableChannels.length) return 0;
    const values = stableChannels.map((ch) => getDmxValue(ch));
    const first = values[0] ?? 0;
    const allSame = values.every((val) => val === first);
    if (allSame) return first;
    const avg = values.reduce((acc, val) => acc + val, 0) / values.length;
    return Math.round(avg);
  }, [stableChannels]);

  const subscribe = useCallback(
    (listener: () => void) => subscribeDmxChannels(stableChannels, listener),
    [stableChannels],
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
};

type ChannelGroup = {
  id: string;
  channels: number[];
};

function ChannelGroupStrip({
  id,
  channels,
  onChange,
  onToggle,
  recording,
  isChanged,
}: {
  id: string;
  channels: number[];
  onChange: (value: number) => void;
  onToggle?: (id: string, value: number) => void;
  recording?: boolean;
  isChanged?: boolean;
}) {
  const { t } = useI18n();
  const value = useDmxGroupValue(channels);
  const labelKey = channelNameKey(id);
  const label = id;
  const title = labelKey ? t(labelKey, id) : id;
  const highlight = Boolean(recording && isChanged);
  return (
    <main>
      <div
        className="module p-1 cursor-grab active:cursor-grabbing"
        onClick={() => {
          if (recording) onToggle?.(id, value);
        }}
      >
        <p
          className={`text-sm text-center font-bold text-[.8em] module`}
          style={{ color: highlight ? "oklch(70.4% 0.191 22.216)" : "#99a1af" }}
          title={title}
        >
          {label}
        </p>
      </div>
      <div className="module-1 h-full p-2 px-4 flex justify-center flex-col items-center">
        <DMXChannel value={value} />
        <Fader
          value={value}
          height={200}
          ticks={25}
          min={0}
          max={255}
          onChange={(next) => onChange(next)}
          progressive={true}
        />
      </div>
    </main>
  );
}

type Props = {
  recording?: boolean;
  highlightedChannelIds?: Set<string>;
  onChannelChange?: (id: string, value: number) => void;
  onChannelToggle?: (id: string, value: number) => void;
  page?: number;
  pageSize?: number;
  onTotalChange?: (total: number) => void;
};

export default function DMXChannelsView({
  recording = false,
  highlightedChannelIds,
  onChannelChange,
  onChannelToggle,
  page = 0,
  pageSize = 32,
  onTotalChange,
}: Props) {
  const { t } = useI18n();
  const { devices, selectedDeviceIds, deviceTypes, setDmxValue } = useLightingContext();

  const selectedIdSet = useMemo(
    () => new Set(selectedDeviceIds.map((id) => String(id))),
    [selectedDeviceIds],
  );

  const channelGroups = useMemo<ChannelGroup[]>(() => {
    if (!selectedIdSet.size) return [];
    const channelMap = new Map<string, Set<number>>();
    const orderIndex = new Map<string, number>();
    Object.values(Channels).forEach((channel, idx) => {
      if (channel.id !== Channels.None.id) {
        orderIndex.set(channel.id, idx);
      }
    });

    devices.forEach((device: any) => {
      const id = String(device?.id ?? "");
      if (!id || !selectedIdSet.has(id)) return;
      if (isDecorationDevice(device)) return;
      const typeEntryId = device?.device_type_id ?? device?.deviceTypeId ?? null;
      const typeEntry = deviceTypes.find((entry) => entry.id === typeEntryId);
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
        if (!name || name === Channels.None.id) return;
        const key = typeof ch?.key === "number" ? ch.key : idx;
        const channelNumber = base + key;
        if (!Number.isFinite(channelNumber)) return;
        let set = channelMap.get(name);
        if (!set) {
          set = new Set<number>();
          channelMap.set(name, set);
        }
        set.add(channelNumber);
      });
    });

    const groups = Array.from(channelMap.entries()).map(([id, set]) => ({
      id,
      channels: Array.from(set.values()).sort((a, b) => a - b),
    }));

    groups.sort((a, b) => {
      const ai = orderIndex.get(a.id);
      const bi = orderIndex.get(b.id);
      if (ai !== undefined && bi !== undefined) return ai - bi;
      if (ai !== undefined) return -1;
      if (bi !== undefined) return 1;
      return a.id.localeCompare(b.id);
    });

    return groups;
  }, [devices, deviceTypes, selectedIdSet]);

  useEffect(() => {
    onTotalChange?.(channelGroups.length);
  }, [channelGroups.length, onTotalChange]);

  const handleGroupChange = useCallback(
    (id: string, channels: number[], value: number) => {
      channels.forEach((channel) => {
        setDmxValue(channel, value);
      });
      onChannelChange?.(id, value);
    },
    [onChannelChange, setDmxValue],
  );

  const handleGroupToggle = useCallback(
    (id: string, value: number) => {
      onChannelToggle?.(id, value);
    },
    [onChannelToggle],
  );

  if (!channelGroups.length) {
    return (
      <div className="module-1 h-full flex items-center justify-center">
        <p className="text-sm text-gray-500">{t("lighting.channels.empty")}</p>
      </div>
    );
  }

  const safePageSize = Math.max(1, Math.floor(pageSize));
  const maxPage = Math.max(0, Math.ceil(channelGroups.length / safePageSize) - 1);
  const safePage = Math.max(0, Math.min(maxPage, Math.floor(page)));
  const start = safePage * safePageSize;
  const pageGroups = channelGroups.slice(start, start + safePageSize);

  return (
    <main className="flex flex-row h-full max-w-[calc(100vw-301px)] overflow-x-scroll">
      {pageGroups.map((group) => (
        <ChannelGroupStrip
          key={group.id}
          id={group.id}
          channels={group.channels}
          onChange={(value) => handleGroupChange(group.id, group.channels, value)}
          onToggle={handleGroupToggle}
          recording={recording}
          isChanged={highlightedChannelIds?.has(group.id)}
        />
      ))}
      <div className="module-1 w-full"></div>
    </main>
  );
}
