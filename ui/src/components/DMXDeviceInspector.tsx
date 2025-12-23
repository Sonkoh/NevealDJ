import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../i18n";
import type { LightingDevice } from "../types/lighting";

type Props = {
  device: LightingDevice | null;
  hasScene: boolean;
  hasConfigError: boolean;
  scenePath?: string | null;
};

const sanitizeChannelDigits = (raw: string) => raw.replace(/\D/g, "").slice(-3);

const formatChannel = (digits: string) => {
  const clean = sanitizeChannelDigits(digits);
  const base = clean === "" ? "0" : clean;
  return base.padStart(3, "0").slice(-3);
};

const findDeviceById = (scene: any, id: string) =>
  Array.isArray(scene?.devices) ? scene.devices.find((d: any) => String(d.id) === id) : undefined;

const getAssignedChannel = (dev: LightingDevice | null) => {
  if (!dev) return "";
  const value =
    // @ts-ignore
    dev.assigned_channel ?? null;
  if (value === null || value === undefined) return "";
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return "";
  return String(Math.floor(num));
};

function DMXDeviceInspector({ device, hasScene, hasConfigError, scenePath }: Props) {
  if (!hasScene || hasConfigError || !device) {
    return null;
  }

  const { t } = useI18n();
  const normalizeType = (raw: any) => {
    const val = raw ?? "";
    const str = String(val);
    if (!str) return "CUSTOM";
    const snake = str
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/[\s-]+/g, "_")
      .toUpperCase();
    return snake || "CUSTOM";
  };

  const [availableTypes, setAvailableTypes] = useState<
    {
      id: string;
      description: string;
      translation_key?: string;
      translationKey?: string;
      channels: { id: string; name: string; description: string }[];
    }[]
  >([]);
  const [channelDigits, setChannelDigits] = useState<string>(() =>
    sanitizeChannelDigits(getAssignedChannel(device)),
  );
  const [channelsState, setChannelsState] = useState<any[]>([]);
  const [name, setName] = useState<string>(device.name ?? "");
  const [enabled, setEnabled] = useState<boolean>(Boolean(device.enabled ?? true));
  const [deviceType, setDeviceType] = useState<string>(
    normalizeType((device as any)?.device_type || (device as any)?.deviceType || (device as any)?.type || "CUSTOM"),
  );

  const deviceChannels = useMemo(
    () => {
      const fromDevice = Array.isArray((device as any)?.channels) ? (device as any).channels : [];
      console.log("[Inspector] device channels", device?.id, fromDevice);
      return fromDevice;
    },
    [device],
  );

  useEffect(() => {
    setChannelDigits(sanitizeChannelDigits(getAssignedChannel(device)));
    setName(device.name ?? "");
    setEnabled(Boolean(device.enabled ?? true));
    setDeviceType(
      normalizeType((device as any)?.device_type || (device as any)?.deviceType || (device as any)?.type || "CUSTOM"),
    );
    setChannelsState(Array.isArray((device as any)?.channels) ? (device as any).channels : []);
  }, [device]);

  useEffect(() => {
    (async () => {
      try {
        const list =
          ((await (window as any).nevealdj?.listLightingDeviceTypes?.()) as
            | { id: string; description: string; channels: any[] }[]
            | null
            | undefined) ?? [];
        if (Array.isArray(list) && list.length) {
          setAvailableTypes(
            list.map((t) => ({
              ...t,
              id: normalizeType(t.id),
              translation_key: (t as any).translation_key || (t as any).translationKey || t.description,
            })),
          );
        }
      } catch (err) {
        console.warn("Failed to load device types", err);
      }
    })();
  }, []);

  useEffect(() => {
    if (!availableTypes.length) return;
    const current = normalizeType(
      (device as any)?.device_type || (device as any)?.deviceType || (device as any)?.type || "CUSTOM",
    );
    const hasCurrent = availableTypes.some((t) => t.id === current);
    if (hasCurrent) {
      setDeviceType(current);
    } else {
      setDeviceType(availableTypes[0].id);
    }
  }, [availableTypes, device]);

  const displayChannel = "d" + formatChannel(channelDigits);

  const persistChannel = (digits: string) => {
    const formatted = formatChannel(digits);
    const channelNumber = Number(formatted);
    if (!Number.isFinite(channelNumber)) return;
    try {
      (window as any).nevealdj?.setLightingDeviceChannel?.({
        path: scenePath ?? undefined,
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
    }
  };

  const persistMeta = async (nextName?: string, nextEnabled?: boolean, nextType?: string) => {
    const payload: any = {
      path: scenePath ?? undefined,
      deviceId: String(device.id),
    };
    if (nextName !== undefined) payload.name = nextName;
    if (nextEnabled !== undefined) payload.enabled = nextEnabled;
    if (nextType !== undefined) payload.deviceType = nextType || null;
    try {
      const scene = await (window as any).nevealdj?.setLightingDeviceMeta?.(payload);
      let found = findDeviceById(scene, String(device.id));
      let channels = Array.isArray(found?.channels) ? found.channels : undefined;
      if (!channels && scenePath) {
        try {
          const refreshed = await (window as any).nevealdj?.readLightingScene?.(scenePath);
          found = findDeviceById(refreshed, String(device.id));
          channels = Array.isArray(found?.channels) ? found.channels : undefined;
        } catch (err) {
          console.warn("[Inspector] failed to refresh scene after meta update", err);
        }
      }
      window.dispatchEvent(
        new CustomEvent("dmx-device-updated", {
          detail: {
            deviceId: String(device.id),
            name: nextName,
            enabled: nextEnabled,
            device_type: nextType,
            channels,
          },
        }),
      );
    } catch (err) {
      console.warn("Inspector: failed to persist metadata", err);
    }
  };

  const persistChannels = async (channels: any[]) => {
    try {
      const clean = channels.map((ch, idx) => ({
        key: typeof (ch as any).key === "number" ? (ch as any).key : idx,
        name: (ch as any).name ?? undefined,
      }));
      const scene = await (window as any).nevealdj?.setLightingDeviceMeta?.({
        path: scenePath ?? undefined,
        deviceId: String(device.id),
        channels: clean,
      });
      let found = findDeviceById(scene, String(device.id));
      let persisted = Array.isArray(found?.channels) ? found.channels : undefined;
      if (!persisted && scenePath) {
        try {
          const refreshed = await (window as any).nevealdj?.readLightingScene?.(scenePath);
          found = findDeviceById(refreshed, String(device.id));
          persisted = Array.isArray(found?.channels) ? found.channels : undefined;
        } catch (err) {
          console.warn("[Inspector] failed to refresh scene after channels update", err);
        }
      }
      if (!persisted) {
        persisted = channels;
      }
      setChannelsState(persisted);
      window.dispatchEvent(
        new CustomEvent("dmx-device-updated", {
          detail: { deviceId: String(device.id), channels: persisted },
        }),
      );
    } catch (err) {
      console.warn("[Inspector] failed to persist channels", err);
    }
  };

  return (
    <main>
      {/* <div className="module">
        <div className="p-2 overflow-auto h-full">
          <pre className="text-xs text-gray-300 whitespace-pre-wrap wrap-break-words">
            {JSON.stringify(device, null, 2)}
          </pre>
        </div>
      </div> */}
      <div className="module flex justify-between p-1">
        <p className="text-sm text-gray-400 font-bold">{t("lighting.inspectorTitle")}</p>
        <div className="flex gap-1">
          <button
            className='border-gray-700 border-solid border rounded-full size-5 flex items-center justify-center bg-gray-800 cursor-pointer'
          >
            <i className="pi pi-trash text-gray-500 text-[.6em]"></i>
          </button>
        </div>
      </div>
      <div className="module py-2 flex justify-center">
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]{0,3}"
          placeholder="---"
          value={displayChannel}
          onChange={(e) => {
            const digits = sanitizeChannelDigits(e.target.value);
            setChannelDigits(digits);
            persistChannel(digits);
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
                setName(e.target.value);
              }}
              onBlur={() => {
                if (name === (device.name ?? "")) return;
                persistMeta(name, undefined);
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
                setEnabled(e.target.checked);
              }}
              onBlur={() => {
                if (enabled === Boolean(device.enabled ?? true)) return;
                persistMeta(undefined, enabled);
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
          <select
            value={deviceType}
            onChange={(e) => {
              const nextType = normalizeType(e.target.value);
              setDeviceType(nextType);
              persistMeta(undefined, undefined, nextType);
            }}
            className="text-center border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer"
          >
            {(availableTypes.length
              ? availableTypes
              : [{ id: "CUSTOM", description: "Custom fixture definition", channels: [] }]
            ).map((type) => (
              <option key={type.id} value={type.id}>
                {type.id.replace(/_/g, " ")} ({type.channels.length})
              </option>
            ))}
          </select>
          <i className="pi pi-angle-right"></i>
        </label>
      </div>
      <div className="module-1 p-1">
        <p className="text-gray-500 text-[.8em]">
          {
            (() => {
              const list =
                availableTypes.length
                  ? availableTypes
                  : [{ id: "CUSTOM", description: "lighting.deviceType.custom", translation_key: "lighting.deviceType.custom", channels: [] }];
              const found = list.find((x) => x.id === deviceType);
              if (!found) return "";
              const key = found.translation_key || (found as any).translationKey || found.description;
              return t(key, found.description || key);
            })()
          }
        </p>
      </div>
      <div className="module-1 p-1 h-full">
        {(() => {
          const list =
            availableTypes.length
              ? availableTypes
              : [{ id: "CUSTOM", description: "lighting.deviceType.custom", translation_key: "lighting.deviceType.custom", channels: [] }];
          const foundType = list.find((x) => x.id === deviceType);
          const typeChannels = foundType?.channels || [];
          const channels = channelsState.length
            ? channelsState
            : deviceChannels.length
              ? deviceChannels
              : typeChannels;
          if (!channels.length) return null;
          return (
            <div className="text-gray-400 text-xs space-y-1">
              {channels.map((ch, idx) => {
                const key = (ch as any).description;
                const desc = key ? t(key, key) : "";
                const label = ch.name;
                const channelKey = typeof (ch as any).key === "number" ? (ch as any).key : idx;
                const displayNumber = (channelKey + 1).toString().padStart(3, "0").slice(-3);
                return (
                  <div key={channelKey}>
                    <div className="flex items-center gap-3">
                      <div>
                        <span className="inline-flex items-center rounded-sm bg-gray-400/10 px-1 py-0.5 text-xs font-medium text-gray-400 mr-1">
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]{0,3}"
                            placeholder="---"
                            value={displayNumber}
                            readOnly
                            tabIndex={-1}
                            className="border-0 bg-transparent w-[3.3ch] sevenseg appearance-none outline-none text-[.8em] text-gray-300 text-center pointer-events-none select-none"
                          />
                        </span>
                        <input
                          type="text"
                          value={label}
                          onChange={(e) => {
                            const nextLabel = e.target.value;
                            setChannelsState((prev) => {
                              const base = prev.length ? prev : channels;
                              return base.map((c, cIdx) =>
                                cIdx === idx ? { ...c, name: nextLabel } : c,
                              );
                            });
                          }}
                          onBlur={() => {
                            const current = channelsState.length ? channelsState : channels;
                            if (!current.length) return;
                            persistChannels(current);
                          }}
                          className="border-0 bg-gray-700 rounded-sm px-1 text-gray-400 outline-0"
                          maxLength={48}
                        />
                      </div>
                    </div>
                    <p className="text-gray-500 relative -top-2">{desc}</p>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>
    </main>
  );
}

export default DMXDeviceInspector;
