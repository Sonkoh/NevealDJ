import { memo, useMemo } from "react";
import type { CSSProperties } from "react";
import type Device from "../devices/Device";
import { useLightingContext } from "../../context/LightingContext";
import { useWorkspaceViewContext } from "../../context/WorkspaceViewContext";
import { useI18n } from "../../../../i18n";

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

const buildChannelSignature = (device: any) => {
    const channels = Array.isArray(device?.channels) ? device.channels : [];
    if (!channels.length) return "";
    const channelParts: string[] = [];
    channels.forEach((ch: any, idx: number) => {
        const key = normalizeNumber(ch?.key, idx);
        const name = typeof ch?.name === "string" ? ch.name : "";
        channelParts.push(name ? `${key}:${name}` : String(key));
    });
    return channelParts.join(",");
};

const buildRenderSignature = (
    device: any,
    selected: boolean,
    multiSelected: boolean,
    channelSig: string,
    locale?: string,
) => {
    const position = getDevicePosition(device);
    const rotation = normalizeNumber(device?.rotation);
    const width = normalizeNumber(device?.width);
    const beamHeight = normalizeNumber(device?.beam_height ?? device?.beamHeight);
    const height = normalizeNumber(device?.height);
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
        multiSelected ? 1 : 0,
        position.x,
        position.y,
        width,
        height,
        rotation,
        beamHeight,
        name,
        label,
        channelSig,
        color,
        assigned,
        locale ?? "",
    ].join("|");
};

const isDecoration = (device: any) => {
    if (!device) return false;
    if (device.device === false) return true;
    const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
    return type === "TRUSS" || type === "SCENARY";
};

const isScenary = (device: any) => {
    if (!device) return false;
    const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
    return type === "SCENARY";
};

type DeviceRendererProps = {
    device: Device;
    selected: boolean;
    multiSelected: boolean;
    renderSig: string;
    t: (key: string, fallback?: string) => string;
};

const DeviceRenderer = memo(
    function DeviceRenderer({ device, selected, multiSelected, t }: DeviceRendererProps) {
        if (device.selected !== selected) {
            device.selected = selected;
        }
        if (device.multiSelected !== multiSelected) {
            device.multiSelected = multiSelected;
        }
        if (!device.enabled) return null;
        return device.render(t);
    },
    (prev, next) => prev.renderSig === next.renderSig,
);

type DevicesLayerProps = {
    devices: Device[];
    selectedIdSet: Set<string>;
    multiSelected: boolean;
    t: (key: string, fallback?: string) => string;
    locale: string;
};

const DevicesLayer = memo(
    function DevicesLayer({ devices, selectedIdSet, multiSelected, t, locale }: DevicesLayerProps) {
        const { scenaries, decorations, normalDevices } = useMemo(() => {
            const nextScenaries: Device[] = [];
            const nextDecorations: Device[] = [];
            const nextDevices: Device[] = [];
            devices.forEach((device) => {
                if (isDecoration(device)) {
                    if (isScenary(device)) {
                        nextScenaries.push(device);
                    } else {
                        nextDecorations.push(device);
                    }
                } else {
                    nextDevices.push(device);
                }
            });
            return { scenaries: nextScenaries, decorations: nextDecorations, normalDevices: nextDevices };
        }, [devices]);

        const renderDevice = (device: Device, index: number) => {
            if (!device || typeof (device as any).render !== "function") {
                return null;
            }
            const id = String((device as any)?.id ?? "");
            const selected = selectedIdSet.has(id);
            const deviceMultiSelected = selected && multiSelected;
            const channelSig = buildChannelSignature(device);
            const renderSig = buildRenderSignature(
                device,
                selected,
                deviceMultiSelected,
                channelSig,
                locale,
            );
            const key = id || `device-${index}`;
            return (
                <DeviceRenderer
                    key={key}
                    device={device}
                    selected={selected}
                    multiSelected={deviceMultiSelected}
                    renderSig={renderSig}
                    t={t}
                />
            );
        };

        return (
            <>
                {scenaries.map(renderDevice)}
                {decorations.map(renderDevice)}
                {normalDevices.map(renderDevice)}
            </>
        );
    },
    (prev, next) =>
        prev.devices === next.devices &&
        prev.selectedIdSet === next.selectedIdSet &&
        prev.multiSelected === next.multiSelected,
);

function Content({ devices }: { devices: Device[] }) {
    const { t, language } = useI18n();
    const { pan, zoom } = useWorkspaceViewContext();
    const { selectedDeviceIds } = useLightingContext();
    const selectedIdSet = useMemo(
        () => new Set(selectedDeviceIds.map((id) => String(id))),
        [selectedDeviceIds],
    );
    const multiSelected = selectedDeviceIds.length > 1;
    if (devices.length === 0)
        return (
            <div className="absolute inset-0 flex items-center justify-center text-gray-500 text-sm">
                {t("lighting.workspace.empty")}
            </div>
        );

    const style: CSSProperties = {
        position: 'absolute',
        inset: 0,
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        transformOrigin: '0 0',
    };

    return (
        <div style={style}>
            <DevicesLayer
                devices={devices}
                selectedIdSet={selectedIdSet}
                multiSelected={multiSelected}
                t={t}
                locale={language}
            />
        </div>
    );
}

export default Content;
