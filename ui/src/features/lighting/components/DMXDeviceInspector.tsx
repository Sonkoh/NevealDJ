import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { useI18n } from "../../../i18n";
import DMXChannel from "./DMXChannel";
import { useLightingContext } from "../context/LightingContext";
import { notifyError } from "../../../shared/utils/notifications";
import type Device from "../workspace/devices/Device";
import Fader from "../../../shared/components/Fader";
import { useDmxValue } from "../context/dmxStore";

type Props = {
  device: Device | null;
  onChannelChange?: (deviceId: string, channelId: string, value: number) => void;
};

const sanitizeChannelDigits = (raw: string) => raw.replace(/\D/g, "").slice(-3);

const formatChannel = (digits: string) => {
  const clean = sanitizeChannelDigits(digits);
  const base = clean === "" ? "0" : clean;
  return base.padStart(3, "0").slice(-3);
};

const getAssignedChannel = (dev: Device | null) => {
  if (!dev) return "";
  const value =
    // @ts-ignore
    dev.assigned_channel ?? (dev as any).assignedChannel ?? null;
  if (value === null || value === undefined) return "";
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return "";
  return String(Math.floor(num));
};

const DEVICE_TYPE_LABEL_KEYS: Record<string, string> = {
  CUSTOM: "lighting.deviceType.custom",
  PAR_LED: "lighting.deviceType.parLed",
  WASH_MOVING_HEAD: "lighting.deviceType.washMovingHead",
  BEAM_MOVING_HEAD: "lighting.deviceType.beamMovingHead",
  SPOT_MOVING_HEAD: "lighting.deviceType.spotMovingHead",
  STROBE: "lighting.deviceType.strobe",
  FOG_MACHINE: "lighting.deviceType.fogMachine",
  HAZER: "lighting.deviceType.hazer",
  CO2: "lighting.deviceType.co2",
  SPARKULAR: "lighting.deviceType.sparkular",
  DMX_FAN: "lighting.deviceType.dmxFan",
  PIXEL_BAR: "lighting.deviceType.pixelBar",
  MATRIX_PANEL: "lighting.deviceType.matrixPanel",
  LASER: "lighting.deviceType.laser",
  DMX_NODE: "lighting.deviceType.dmxNode",
  DIMMER_PACK: "lighting.deviceType.dimmerPack",
  RELAY: "lighting.deviceType.relay",
};

const normalizeType = (raw: unknown) => {
  const val = raw ?? "";
  const str = String(val);
  if (!str) return "CUSTOM";
  const snake = str
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toUpperCase();
  return snake || "CUSTOM";
};

const channelNameKey = (id: unknown) => {
  if (typeof id !== "string") return null;
  const trimmed = id.trim();
  if (!/^CH_[A-Z0-9_]+$/.test(trimmed)) return null;
  return `lighting.channelName.${trimmed.toLowerCase()}`;
};

const channelDescriptionKey = (id: unknown) => {
  if (typeof id !== "string") return null;
  const trimmed = id.trim();
  if (!/^CH_[A-Z0-9_]+$/.test(trimmed)) return null;
  return `lighting.channel.${trimmed.toLowerCase()}`;
};

function ChannelFader({
  channel,
  onChange,
}: {
  channel: number;
  onChange: (channel: number, value: number) => void;
}) {
  const value = useDmxValue(channel);
  return (
    <Fader
      value={value}
      ticks={10}
      min={0}
      max={255}
      onChange={(next) => onChange(channel, next)}
      progressive={true}
      orientation="horizontal"
      style={{ maxWidth: "100%" }}
    />
  );
}

function DMXDeviceInspector({ device, onChannelChange }: Props) {
  const { configScenePath, configError, setDevices, setDmxValue, deviceTypes } = useLightingContext();
  const { t } = useI18n();
  const isActive = Boolean(configScenePath && !configError && device && (device as any).device !== false);
  const deviceTypeEntryId = (device as any)?.device_type_id ?? (device as any)?.deviceTypeId ?? null;
  const deviceTypeEntry = useMemo(
    () => deviceTypes.find((entry) => entry.id === deviceTypeEntryId) ?? null,
    [deviceTypes, deviceTypeEntryId],
  );
  const deviceTypeId = normalizeType(
    deviceTypeEntry?.deviceId ||
      (device as any)?.device_type ||
      (device as any)?.deviceType ||
      (device as any)?.type ||
      "CUSTOM",
  );
  const deviceTypeLabelKey = DEVICE_TYPE_LABEL_KEYS[deviceTypeId] ?? DEVICE_TYPE_LABEL_KEYS.CUSTOM;
  const [channelDigits, setChannelDigits] = useState<string>(() =>
    sanitizeChannelDigits(getAssignedChannel(device)),
  );
  const [name, setName] = useState<string>(device?.name ?? "");
  const nameRequestRef = useRef(0);
  const enabled = Boolean(device?.enabled ?? true);

  useEffect(() => {
    setName(device?.name ?? "");
  }, [device?.id, device?.name]);

  useEffect(() => {
    setChannelDigits(sanitizeChannelDigits(getAssignedChannel(device)));
  }, [
    device?.id,
    // @ts-ignore
    device?.assigned_channel,
    // @ts-ignore
    device?.assignedChannel,
  ]);

  const deviceChannels = useMemo(() => {
    if (deviceTypeEntry?.config?.length) {
      return deviceTypeEntry.config.map((channel, idx) => ({
        key: idx,
        name: channel.id,
        description: channel.description,
      }));
    }
    return Array.isArray((device as any)?.channels) ? (device as any).channels : [];
  }, [device, deviceTypeEntry]);

  useEffect(() => {
    setChannelDigits(sanitizeChannelDigits(getAssignedChannel(device)));
    if (!device) return;
    setName(device.name ?? "");
  }, [device]);

  const displayChannel = "d" + formatChannel(channelDigits);

  const persistChannel = async (digits: string) => {
    const formatted = formatChannel(digits);
    const channelNumber = Number(formatted);
    if (!Number.isFinite(channelNumber)) return;
    try {
      const api = (window as any).nevealdj;
      if (!api?.setLightingDeviceChannel) {
        notifyError(t("lighting.error.apiUnavailable"), "lighting");
        return;
      }
      await api.setLightingDeviceChannel({
        path: configScenePath ?? undefined,
        deviceId: String(device.id),
        channel: channelNumber,
      });
      window.dispatchEvent(
        new CustomEvent("dmx-device-updated", {
          detail: { deviceId: String(device.id), channel: channelNumber },
        }),
      );
    } catch (err) {
      console.warn("Inspector: failed to persist channel", err);
      notifyError(t("lighting.error.deviceChannelSaveFailed"), "lighting");
      setChannelDigits(sanitizeChannelDigits(getAssignedChannel(device)));
    }
  };

  const persistMeta = async (
    nextName?: string,
    nextEnabled?: boolean,
    options?: {
      requestId?: number;
      requestRef?: MutableRefObject<number>;
      errorMessage?: string;
    },
  ): Promise<boolean> => {
    const payload: any = {
      path: configScenePath ?? undefined,
      deviceId: String(device.id),
    };
    if (nextName !== undefined) payload.name = nextName;
    if (nextEnabled !== undefined) payload.enabled = nextEnabled;
    const requestId = options?.requestId;
    const requestRef = options?.requestRef;
    try {
      const api = (window as any).nevealdj;
      if (!api?.setLightingDeviceMeta) {
        notifyError(t("lighting.error.apiUnavailable"), "lighting");
        return false;
      }
      const scene = await api.setLightingDeviceMeta(payload);
      if (requestRef && requestId !== requestRef.current) return false;
      const detail: Record<string, any> = { deviceId: String(device.id) };
      if (nextName !== undefined) detail.name = nextName;
      if (nextEnabled !== undefined) detail.enabled = nextEnabled;
      window.dispatchEvent(
        new CustomEvent("dmx-device-updated", {
          detail,
        }),
      );
      return true;
    } catch (err) {
      if (requestRef && requestId !== requestRef.current) return false;
      console.warn("Inspector: failed to persist metadata", err);
      notifyError(options?.errorMessage ?? t("lighting.error.deviceUpdateFailed"), "lighting");
      return false;
    }
  };

  const updateEnabled = (nextEnabled: boolean) => {
    setDevices((prev) =>
      prev.map((item: any) => {
        if (String(item.id) !== String(device.id)) return item;
        if (item && typeof item.render === "function") {
          item.enabled = nextEnabled;
          return item;
        }
        return { ...item, enabled: nextEnabled };
      }),
    );
  };

  const persistEnabled = async (nextEnabled: boolean) => {
    const prevEnabled = Boolean(device.enabled ?? true);
    if (nextEnabled === prevEnabled) return;
    updateEnabled(nextEnabled);
    const ok = await persistMeta(undefined, nextEnabled, {
      errorMessage: t("lighting.error.deviceEnabledSaveFailed"),
    });
    if (!ok) {
      updateEnabled(prevEnabled);
    }
  };

  if (!isActive) {
    return null;
  }

  return (
    <main className="grid grid-rows-[28px_calc(100%-29px)] h-full overflow-hidden">
      <div className="module flex justify-between items-center px-1 min-h-7">
        <p className="text-sm text-gray-400 font-bold">{t("lighting.inspectorTitle")}</p>
        <div className="flex gap-1">
          <button
            className='border-gray-700 border-solid border rounded-full size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer'
            onClick={() => {
              device
                .delete?.(configScenePath ?? undefined)
                .catch(() => notifyError(t("lighting.error.deviceDeleteFailed"), "lighting"));
            }}
          >
            <i className="pi pi-trash text-gray-500 text-[.6em]"></i>
          </button>
        </div>
      </div>
      <main className="module-1 h-full overflow-y-scroll">
        <div className="module py-2 flex justify-center">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]{0,3}"
            placeholder={t("lighting.placeholder.channel")}
            value={displayChannel}
            onChange={(e) => {
              const digits = sanitizeChannelDigits(e.target.value);
              setChannelDigits(digits);
              void persistChannel(digits);
            }}
            onKeyDown={(e) => {
              const isDigit = /^[0-9]$/.test(e.key);
              if (!isDigit && e.key !== "Backspace" && e.key !== "Delete" && e.key !== "Tab") {
                e.preventDefault();
              }
            }}
            className="text-2xl text-gray-500 sevenseg appearance-none w-full bg-transparent border-0 outline-none text-center"
          />
        </div>
        <div className="module-1 p-2">
          <div className="grid gap-2">
            <div className="grid grid-cols-2 gap-2">
              <strong className="text-[.9em] text-gray-400 text-end">{t("lighting.field.name")}</strong>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setName(nextName);
                  const requestId = ++nameRequestRef.current;
                  void persistMeta(nextName, undefined, {
                    requestId,
                    requestRef: nameRequestRef,
                    errorMessage: t("lighting.error.deviceNameSaveFailed"),
                  });
                }}
                onKeyUp={(e) => {
                  const nextName = e.currentTarget.value;
                  window.dispatchEvent(
                    new CustomEvent("dmx-device-updated", {
                      detail: { deviceId: String(device.id), name: nextName },
                    }),
                  );
                }}
                className="border-0 bg-gray-700 rounded-sm px-1 text-gray-400 outline-0"
                maxLength={48}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <strong className="text-[.9em] text-gray-400 text-end">{t("lighting.field.enabled")}</strong>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => {
                  void persistEnabled(e.target.checked);
                }}
                className="border-0 bg-gray-700 rounded-sm px-1 text-gray-400 outline-0 float-start"
              />
            </div>
          </div>
        </div>
        <div className="module p-1">
          <label
            htmlFor="topbar-decks"
            className="text-sm text-gray-500 w-100px flex items-center justify-between gap-2 cursor-pointer"
          >
            <i className="pi pi-angle-left"></i>
            <span className="text-center border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer">{(device.LABEL)}</span>
            <i className="pi pi-angle-right"></i>
          </label>
        </div>
        <div className="module-1 p-1">
          <p className="text-gray-500 text-[.8em]">{t(deviceTypeLabelKey, deviceTypeLabelKey)}</p>
        </div>
        <div className="flex-1">
          <div className="module-1 p-1 h-full">
            {(() => {
              const channels = deviceChannels;
              if (!channels.length) return null;
              return (
                <div className="text-gray-400 text-xs space-y-1 flex flex-col">
                  {channels.map((ch, idx) => {
                    const channelId =
                      typeof (ch as any).name === "string" ? (ch as any).name : "";
                    const labelKey = channelNameKey(channelId);
                    const label = labelKey ? t(labelKey, channelId) : channelId;
                    const rawDescription =
                      typeof (ch as any).description === "string" ? (ch as any).description : "";
                    const descKey = rawDescription || channelDescriptionKey(channelId);
                    const desc = descKey ? t(descKey, descKey) : "";
                    const channelKey = typeof (ch as any).key === "number" ? (ch as any).key : idx;
                    const displayNumber = (channelKey + 1).toString().padStart(3, "0").slice(-3);
                    return (
                      <div key={channelKey}>
                        <div className="flex items-center gap-3">
                          <div>
                            <DMXChannel value={displayNumber} />
                            <input
                              type="text"
                              value={label}
                              readOnly
                              className="border-0 bg-gray-700 rounded-sm px-1 text-gray-400 outline-0"
                              maxLength={48}
                            />
                          </div>
                          <ChannelFader
                            channel={channelKey + device.assigned_channel}
                            onChange={(channel, value) => {
                              setDmxValue(channel, value);
                              const deviceId = String((device as any)?.id ?? "");
                              if (deviceId && channelId) {
                                onChannelChange?.(deviceId, channelId, value);
                              }
                            }}
                          />
                        </div>
                        <p className="text-gray-500 relative -top-2">{desc}</p>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      </main>
    </main>
  );
}

export default DMXDeviceInspector;
