import type React from "react";
import { useEffect, useState } from "react";
import type Device from "./devices/Device";
import { useI18n } from "../../../i18n";
import { getDeviceLabelKey } from "./devices/deviceTypes";

type PaletteEntry =
    | typeof Device
    | {
        id: string;
        device: typeof Device;
        name?: string;
    };

const getPaletteDevice = (entry: PaletteEntry) =>
    (entry as any).device ? (entry as any).device : (entry as typeof Device);

const getPaletteKey = (entry: PaletteEntry) =>
    typeof (entry as any).id === "string" && (entry as any).id.trim()
        ? (entry as any).id
        : getPaletteDevice(entry).ID;

export default function PaletteBar({palette}:{palette:PaletteEntry[]}) {
    const [hovered, setHovered] = useState<string | null>(null);
    const { t } = useI18n();

    useEffect(() => {
        const clear = () => {
            (window as any).__nevealdjPaletteDrag = null;
            window.dispatchEvent(new CustomEvent("lighting:palette-drag-end"));
        };
        window.addEventListener("pointerup", clear);
        return () => window.removeEventListener("pointerup", clear);
    }, []);
    return (
        <div>
            <div className="flex gap-1 overflow-visible">
                {palette.map((entry: PaletteEntry) => {
                    const device = getPaletteDevice(entry);
                    const deviceLabelKey = getDeviceLabelKey(device);
                    const deviceLabel = deviceLabelKey ? t(deviceLabelKey) : device.LABEL;
                    const label =
                        typeof (entry as any).name === "string" && (entry as any).name.trim()
                            ? (entry as any).name
                            : deviceLabel;
                    const key = getPaletteKey(entry);
                    return (
                    <div key={key} className="relative">
                        <button
                            onPointerDown={() => {
                                const deviceTypeId =
                                    typeof (entry as any).id === "string" && (entry as any).id.trim()
                                        ? (entry as any).id.trim()
                                        : undefined;
                                const payload = {
                                    deviceId: device.ID,
                                    deviceTypeId,
                                };
                                (window as any).__nevealdjPaletteDrag = payload;
                                window.dispatchEvent(
                                    new CustomEvent("lighting:palette-drag-start", { detail: payload }),
                                );
                            }}
                            onMouseEnter={() => setHovered(key)}
                            onMouseLeave={() => setHovered((prev) => (prev === key ? null : prev))}
                            className="size-10 border border-gray-700 text-gray-100 bg-gray-800 hover:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-grab active:cursor-grabbing"
                        >
                            {device.icon}
                        </button>
                        {hovered === key ? (
                            <span className="pointer-events-none absolute left-1/2 top-0 z-50 -translate-y-1/2 -translate-x-1/2 rounded bg-black/80 px-2 py-0.5 text-[10px] text-gray-200 border border-white/10 whitespace-nowrap">
                                {label == "Qh" ? deviceLabel : label}
                            </span>
                        ) : null}
                    </div>
                    );
                })}
            </div>
        </div>
    );
}
