import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useI18n } from "../../../i18n";
import { useLightingContext } from "../context/LightingContext";
import { getDmxValue, subscribeDmxChannels } from "../context/dmxStore";
import Fader from "../../../shared/components/Fader";
import { Channels } from "../workspace/devices/Channel";
import DMXChannel from "./DMXChannel";

const clampByte = (value: number) => {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
};

const toHexByte = (value: number) => clampByte(value).toString(16).padStart(2, "0");

const rgbToHex = (r: number, g: number, b: number) =>
  `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;

const parseRgbValue = (raw: unknown, fallback: { r: number; g: number; b: number }) => {
  if (raw && typeof raw === "object") {
    const r = (raw as any).r;
    const g = (raw as any).g;
    const b = (raw as any).b;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return { r: clampByte(r), g: clampByte(g), b: clampByte(b) };
    }
  }
  if (typeof raw === "string") {
    const value = raw.trim();
    if (!value) return fallback;
    const rgbMatches = value.match(/\d+/g);
    if (rgbMatches && rgbMatches.length >= 3) {
      const [r, g, b] = rgbMatches.map((entry) => Number(entry));
      return { r: clampByte(r), g: clampByte(g), b: clampByte(b) };
    }
    const hex = value.startsWith("#") ? value.slice(1) : value;
    if (/^[0-9a-fA-F]{6}$/.test(hex)) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return { r: clampByte(r), g: clampByte(g), b: clampByte(b) };
    }
    if (/^[0-9a-fA-F]{3}$/.test(hex)) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      return { r: clampByte(r), g: clampByte(g), b: clampByte(b) };
    }
    if (value.includes(",")) {
      const [r, g, b] = value.split(",").map((entry) => Number(entry));
      return { r: clampByte(r), g: clampByte(g), b: clampByte(b) };
    }
  }
  if (typeof raw === "number") {
    const r = (raw >> 16) & 0xff;
    const g = (raw >> 8) & 0xff;
    const b = raw & 0xff;
    return { r: clampByte(r), g: clampByte(g), b: clampByte(b) };
  }
  return fallback;
};

const COLOR_WHEEL_STOPS = [
  { name: "Open", color: "#ffffff" },
  { name: "Red", color: "#ff3b30" },
  { name: "Orange", color: "#ff9500" },
  { name: "Yellow", color: "#ffd60a" },
  { name: "Green", color: "#34c759" },
  { name: "Cyan", color: "#32ade6" },
  { name: "Blue", color: "#007aff" },
  { name: "Magenta", color: "#af52de" },
];

const COLOR_WHEEL = COLOR_WHEEL_STOPS.map((entry, idx, all) => ({
  ...entry,
  value: Math.round((idx / Math.max(1, all.length - 1)) * 255),
  rgb: parseRgbValue(entry.color, { r: 0, g: 0, b: 0 }),
}));

const getWheelStopByValue = (value: number) => {
  const v = clampByte(value);
  return COLOR_WHEEL.reduce((best, entry) => {
    if (!best) return entry;
    const bestDist = Math.abs(best.value - v);
    const nextDist = Math.abs(entry.value - v);
    return nextDist < bestDist ? entry : best;
  }, null as (typeof COLOR_WHEEL)[number] | null) ?? COLOR_WHEEL[0];
};

const getWheelStopByColor = (hex: string) => {
  const rgb = parseRgbValue(hex, { r: 0, g: 0, b: 0 });
  return COLOR_WHEEL.reduce((best, entry) => {
    if (!best) return entry;
    const bestDist =
      (best.rgb.r - rgb.r) ** 2 + (best.rgb.g - rgb.g) ** 2 + (best.rgb.b - rgb.b) ** 2;
    const nextDist =
      (entry.rgb.r - rgb.r) ** 2 + (entry.rgb.g - rgb.g) ** 2 + (entry.rgb.b - rgb.b) ** 2;
    return nextDist < bestDist ? entry : best;
  }, null as (typeof COLOR_WHEEL)[number] | null) ?? COLOR_WHEEL[0];
};


const isDecorationDevice = (device: any) => {
  if (!device) return false;
  if (device.device === false) return true;
  const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
  return type === "TRUSS" || type === "STAGE";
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
  timelineRecording,
  isChanged,
  isTimelineChanged,
}: {
  id: string;
  channels: number[];
  onChange: (value: number) => void;
  onToggle?: (id: string, value: number) => void;
  recording?: boolean;
  timelineRecording?: boolean;
  isChanged?: boolean;
  isTimelineChanged?: boolean;
}) {
  const { t } = useI18n();
  const value = useDmxGroupValue(channels);
  const labelKey = channelNameKey(id);
  const label = id;
  const title = labelKey ? t(labelKey, id) : id;
  const highlight = Boolean((recording && isChanged) || (timelineRecording && isTimelineChanged));
  return (
    <main>
      <div
        className={`module p-1 cursor-grab active:cursor-grabbing ${highlight ? "bg-red-500/10" : ""}`}
        onClick={() => {
          if (recording) onToggle?.(id, value);
        }}
      >
        <p
          className={`text-sm text-center font-bold text-[.8em] module ${highlight ? "text-red-400" : "text-gray-400"}`}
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

function ColorGroupStrip({
  red,
  green,
  blue,
  onChange,
}: {
  red: ChannelGroup;
  green: ChannelGroup;
  blue: ChannelGroup;
  onChange: (id: string, channels: number[], value: number) => void;
}) {
  const redValue = useDmxGroupValue(red.channels);
  const greenValue = useDmxGroupValue(green.channels);
  const blueValue = useDmxGroupValue(blue.channels);
  const colorHex = rgbToHex(redValue, greenValue, blueValue);
  return (
    <div className="module p-1 cursor-grab active:cursor-grabbing">
      <input
        type="color"
        value={colorHex}
        onChange={(event) => {
          const parsed = parseRgbValue(event.target.value, {
            r: redValue,
            g: greenValue,
            b: blueValue,
          });
          onChange(red.id, red.channels, parsed.r);
          onChange(green.id, green.channels, parsed.g);
          onChange(blue.id, blue.channels, parsed.b);
        }}
        className="w-full h-6 bg-transparent border-0 cursor-pointer"
      />
    </div>
  );
}

function ColorWheelStrip({
  group,
  onChange,
}: {
  group: ChannelGroup;
  onChange: (id: string, channels: number[], value: number) => void;
}) {
  const value = useDmxGroupValue(group.channels);
  const wheelStop = getWheelStopByValue(value);
  return (
    <div className="module p-1 cursor-grab active:cursor-grabbing">
      <input
        type="color"
        value={wheelStop.color}
        onChange={(event) => {
          const stop = getWheelStopByColor(event.target.value);
          onChange(group.id, group.channels, stop.value);
        }}
        className="w-full h-6 bg-transparent border-0 cursor-pointer"
        title={wheelStop.name}
      />
    </div>
  );
}

type Props = {
  recording?: boolean;
  highlightedChannelIds?: Set<string>;
  timelineRecording?: boolean;
  timelineHighlightedChannelIds?: Set<string>;
  onChannelChange?: (id: string, value: number) => void;
  onChannelToggle?: (id: string, value: number) => void;
  page?: number;
  pageSize?: number;
  onTotalChange?: (total: number) => void;
};

export default function DMXChannelsView({
  recording = false,
  highlightedChannelIds,
  timelineRecording = false,
  timelineHighlightedChannelIds,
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
  const colorGroupStartIndex = (() => {
    for (let idx = 0; idx <= pageGroups.length - 3; idx += 1) {
      if (
        pageGroups[idx]?.id === "CH_RED" &&
        pageGroups[idx + 1]?.id === "CH_GREEN" &&
        pageGroups[idx + 2]?.id === "CH_BLUE"
      ) {
        return idx;
      }
    }
    return -1;
  })();

  const renderItems: Array<
    | { kind: "group"; group: ChannelGroup }
    | { kind: "color"; groups: ChannelGroup[] }
  > = [];
  for (let idx = 0; idx < pageGroups.length; idx += 1) {
    if (idx === colorGroupStartIndex) {
      renderItems.push({
        kind: "color",
        groups: pageGroups.slice(idx, idx + 3),
      });
      idx += 2;
      continue;
    }
    renderItems.push({ kind: "group", group: pageGroups[idx] });
  }

  return (
    <main className="flex flex-row h-full max-w-[calc(100vw-301px)] overflow-x-scroll">
      {renderItems.map((item) => {
        if (item.kind === "color") {
          const [red, green, blue] = item.groups;
          if (!red || !green || !blue) {
            return item.groups.map((group) => (
              <ChannelGroupStrip
                key={group.id}
                id={group.id}
                channels={group.channels}
                onChange={(value) => handleGroupChange(group.id, group.channels, value)}
                onToggle={handleGroupToggle}
                recording={recording}
                timelineRecording={timelineRecording}
                isChanged={highlightedChannelIds?.has(group.id)}
                isTimelineChanged={timelineHighlightedChannelIds?.has(group.id)}
              />
            ));
          }
          return (
            <div key={item.groups.map((group) => group.id).join("-")} className="flex flex-col">
              <div className="flex flex-row h-full">
                {item.groups.map((group) => (
                  <ChannelGroupStrip
                    key={group.id}
                    id={group.id}
                    channels={group.channels}
                    onChange={(value) => handleGroupChange(group.id, group.channels, value)}
                    onToggle={handleGroupToggle}
                    recording={recording}
                    timelineRecording={timelineRecording}
                    isChanged={highlightedChannelIds?.has(group.id)}
                    isTimelineChanged={timelineHighlightedChannelIds?.has(group.id)}
                  />
                ))}
              </div>
              <ColorGroupStrip red={red} green={green} blue={blue} onChange={handleGroupChange} />
            </div>
          );
        }
        if (item.group.id === Channels.Color.id) {
          return (
            <div key={item.group.id} className="flex flex-col">
              <ChannelGroupStrip
                id={item.group.id}
                channels={item.group.channels}
                onChange={(value) => handleGroupChange(item.group.id, item.group.channels, value)}
                onToggle={handleGroupToggle}
                recording={recording}
                timelineRecording={timelineRecording}
                isChanged={highlightedChannelIds?.has(item.group.id)}
                isTimelineChanged={timelineHighlightedChannelIds?.has(item.group.id)}
              />
              <ColorWheelStrip group={item.group} onChange={handleGroupChange} />
            </div>
          );
        }
        return (
          <ChannelGroupStrip
            key={item.group.id}
            id={item.group.id}
            channels={item.group.channels}
            onChange={(value) => handleGroupChange(item.group.id, item.group.channels, value)}
            onToggle={handleGroupToggle}
            recording={recording}
            timelineRecording={timelineRecording}
            isChanged={highlightedChannelIds?.has(item.group.id)}
            isTimelineChanged={timelineHighlightedChannelIds?.has(item.group.id)}
          />
        );
      })}
      <div className="module-1 w-full"></div>
    </main>
  );
}
