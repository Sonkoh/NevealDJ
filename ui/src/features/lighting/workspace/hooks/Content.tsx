import { memo, useMemo } from "react";
import type { CSSProperties } from "react";
import type Device from "../devices/Device";
import { useLightingContext } from "../../context/LightingContext";

const normalizeNumber = (value: unknown, fallback = 0) => {
    const num = Number(value);
    return Number.isFinite(num) ? num : fallback;
};

const getDevicePosition = (device: any) => {
    if (device?.position && typeof device.position === "object") {
        return {
            x: normalizeNumber(device.position.x),
            y: normalizeNumber(device.position.y),
        };
    }
    return { x: normalizeNumber(device?.x), y: normalizeNumber(device?.y) };
};

const buildDmxSignature = (device: any, dmxValues: Record<number, number>) => {
    const channels = Array.isArray(device?.channels) ? device.channels : [];
    if (!channels.length) return { dmxSig: "", channelSig: "" };
    const offset = normalizeNumber(
        device?.assigned_channel ?? device?.assignedChannel ?? 0,
        0,
    );
    const dmxParts: string[] = [];
    const channelParts: string[] = [];
    channels.forEach((ch: any, idx: number) => {
        const key = normalizeNumber(ch?.key, idx);
        const value = dmxValues[key + offset] ?? 0;
        const name = typeof ch?.name === "string" ? ch.name : "";
        dmxParts.push(String(value));
        channelParts.push(name ? `${key}:${name}` : String(key));
    });
    return { dmxSig: dmxParts.join(","), channelSig: channelParts.join(",") };
};

const buildRenderSignature = (device: any, selected: boolean, channelSig: string) => {
    const position = getDevicePosition(device);
    const rotation = normalizeNumber(device?.rotation);
    const width = normalizeNumber(device?.width);
    const beamHeight = normalizeNumber(device?.beam_height ?? device?.beamHeight);
    const type = String(device?.ID ?? device?.device_type ?? device?.deviceType ?? device?.type ?? "");
    const name = device?.name ?? "";
    const label = device?.label ?? "";
    const color = device?.color ?? "";
    const enabled = device?.enabled === false ? 0 : 1;
    const assigned = normalizeNumber(
        device?.assigned_channel ?? device?.assignedChannel ?? 0,
        0,
    );
    return [
        String(device?.id ?? ""),
        type,
        enabled,
        selected ? 1 : 0,
        position.x,
        position.y,
        width,
        rotation,
        beamHeight,
        name,
        label,
        channelSig,
        color,
        assigned,
    ].join("|");
};

const isTruss = (device: any) => {
    if (!device) return false;
    if (device.device === false) return true;
    const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
    return type === "TRUSS";
};

type DeviceRendererProps = {
    device: Device;
    dmxValues: Record<number, number>;
    selected: boolean;
    renderSig: string;
    dmxSig: string;
};

const DeviceRenderer = memo(
    function DeviceRenderer({ device, dmxValues, selected }: DeviceRendererProps) {
        if (device.selected !== selected) {
            device.selected = selected;
        }
        if (device.dmxValues !== dmxValues) {
            device.dmxValues = dmxValues;
        }
        if (!device.enabled) return null;
        return device.render(dmxValues);
    },
    (prev, next) => prev.renderSig === next.renderSig && prev.dmxSig === next.dmxSig,
);

function Content({ devices, zoom, pan }: { devices: Device[]; zoom: number; pan: { x: number; y: number } }) {
    const { selectedDeviceIds, dmxValues } = useLightingContext();
    if (devices.length === 0)
        return (
            <div className="absolute inset-0 flex items-center justify-center text-gray-500 text-sm">
                Arrastra luces o trusses desde la paleta para armar tu escenario.
            </div>
        );

    const { trusses, normalDevices } = useMemo(() => {
        const nextTrusses: Device[] = [];
        const nextDevices: Device[] = [];
        devices.forEach((device) => {
            if (isTruss(device)) {
                nextTrusses.push(device);
            } else {
                nextDevices.push(device);
            }
        });
        return { trusses: nextTrusses, normalDevices: nextDevices };
    }, [devices]);
    const selectedIdSet = useMemo(
        () => new Set(selectedDeviceIds.map((id) => String(id))),
        [selectedDeviceIds],
    );

    const style: CSSProperties = {
        position: 'absolute',
        inset: 0,
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        transformOrigin: '0 0',
    };

    const renderDevice = (device: Device, index: number) => {
        const id = String((device as any)?.id ?? "");
        const selected = selectedIdSet.has(id);
        const { dmxSig, channelSig } = buildDmxSignature(device, dmxValues);
        const renderSig = buildRenderSignature(device, selected, channelSig);
        const key = id || `device-${index}`;
        return (
            <DeviceRenderer
                key={key}
                device={device}
                dmxValues={dmxValues}
                selected={selected}
                renderSig={renderSig}
                dmxSig={dmxSig}
            />
        );
    };

    return (
        <div style={style}>
            {trusses.map(renderDevice)}
            {normalDevices.map(renderDevice)}
        </div>
    );
}

export default Content;
