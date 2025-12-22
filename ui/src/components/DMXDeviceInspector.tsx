import { useEffect, useState } from "react";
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

const getAssignedChannel = (dev: LightingDevice | null) => {
  if (!dev) return "";
  const value =
    // @ts-ignore
    dev.assigned_channel ?? dev.assignedChannel ?? null;
  if (value === null || value === undefined) return "";
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return "";
  return String(Math.floor(num));
};

function DMXDeviceInspector({ device, hasScene, hasConfigError, scenePath }: Props) {
  if (!hasScene || hasConfigError || !device) {
    return null;
  }

  const [channelDigits, setChannelDigits] = useState<string>(() =>
    sanitizeChannelDigits(getAssignedChannel(device)),
  );
  const [name, setName] = useState<string>(device.name ?? "");
  const [enabled, setEnabled] = useState<boolean>(Boolean(device.enabled ?? true));

  useEffect(() => {
    setChannelDigits(sanitizeChannelDigits(getAssignedChannel(device)));
    setName(device.name ?? "");
    setEnabled(Boolean(device.enabled ?? true));
  }, [device]);

  const displayChannel = formatChannel(channelDigits);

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

  const persistMeta = (nextName?: string, nextEnabled?: boolean) => {
    const payload: any = {
      path: scenePath ?? undefined,
      deviceId: String(device.id),
    };
    if (nextName !== undefined) payload.name = nextName;
    if (nextEnabled !== undefined) payload.enabled = nextEnabled;
    try {
      (window as any).nevealdj?.setLightingDeviceMeta?.(payload);
      window.dispatchEvent(
        new CustomEvent("dmx-device-updated", {
          detail: {
            deviceId: String(device.id),
            name: nextName,
            enabled: nextEnabled,
          },
        }),
      );
    } catch (err) {
      console.warn("Inspector: failed to persist metadata", err);
    }
  };

  return (
    <main>
      <div className="module">
        <div className="p-2 overflow-auto h-full">
          <pre className="text-xs text-gray-300 whitespace-pre-wrap break-words">
            {JSON.stringify(device, null, 2)}
          </pre>
        </div>
      </div>
      <div className="module flex justify-between p-1">
        <p className="text-sm text-gray-400 font-bold">Inspector</p>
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
      <div className="module-1 p-2 h-full">
        <div className="grid gap-2">

          <div className="grid grid-cols-2 gap-2">
            <strong className="text-[.9em] text-gray-400 text-end">Name:</strong>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                persistMeta(next, undefined);
              }}
              className="border-0 bg-gray-700 rounded-sm px-1 text-gray-400 outline-0"
              maxLength={48}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <strong className="text-[.9em] text-gray-400 text-end">Enabled:</strong>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => {
                const next = e.target.checked;
                setEnabled(next);
                persistMeta(undefined, next);
              }}
              className="border-0 bg-gray-700 rounded-sm px-1 text-gray-400 outline-0 float-start"
            />
          </div>
        </div>
      </div>
    </main>
  );
}

export default DMXDeviceInspector;
