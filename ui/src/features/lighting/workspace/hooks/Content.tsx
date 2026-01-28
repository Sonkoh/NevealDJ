/* @refresh skip */
import { memo, useMemo } from "react";
import type { CSSProperties } from "react";
import type Device from "../devices/Device";
import { useLightingContext } from "../../context/LightingContext";
import { useWorkspaceViewContext } from "../../context/WorkspaceViewContext";
import { useI18n } from "../../../../i18n";
import { clamp } from "../helpers";
import {
    DEFAULT_TRUSS_WIDTH_PX,
    PAR_LED_BEAM_HEIGHT_DEFAULT,
    PAR_LED_BEAM_HEIGHT_MAX,
    PAR_LED_BEAM_HEIGHT_MIN,
} from "../constants";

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

const getDeviceTypeId = (device: any) => {
    const raw = device?.ID ?? device?.device_type ?? device?.deviceType ?? device?.type ?? device?.kind;
    return raw == null ? "" : String(raw).toUpperCase();
};

const isCanvasDevice = (device: any) => {
    const type = getDeviceTypeId(device);
    return type === "PAR_LED" || type === "TRUSS" || type === "STAGE";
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
    const type = getDeviceTypeId(device);
    return type === "TRUSS" || type === "STAGE";
};

const isStage = (device: any) => getDeviceTypeId(device) === "STAGE";

const getDecorationWidth = (device: any) => {
    const width = normalizeNumber(device?.width, DEFAULT_TRUSS_WIDTH_PX);
    return width > 0 ? width : DEFAULT_TRUSS_WIDTH_PX;
};

const getStageHeight = (device: any, width: number) => {
    const height = normalizeNumber(device?.height, 0);
    if (height > 0) return height;
    return Math.max(40, Math.round(width * 0.3));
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

const CanvasDeviceRenderer = memo(
    function CanvasDeviceRenderer({ device, selected, multiSelected, t, lightsDimmed }: DeviceRendererProps & { lightsDimmed?: boolean }) {
        if (device.selected !== selected) {
            device.selected = selected;
        }
        if (device.multiSelected !== multiSelected) {
            device.multiSelected = multiSelected;
        }
        if (!device.enabled) return null;
        const type = getDeviceTypeId(device);
        const isDecoration = type === "TRUSS" || type === "STAGE";
        const dimStyle = lightsDimmed && isDecoration ? { opacity: 0.2 } : undefined;
        const rotation =
            typeof device.rotation === "number" && Number.isFinite(device.rotation)
                ? device.rotation
                : 0;
        const pos = getDevicePosition(device);
        if (type === "PAR_LED") {
            const canRotate =
                typeof device.rotable === "boolean" ? device.rotable : true;
            const beamHeightRaw = Number((device as any).beam_height);
            const beamHeight = clamp(
                Number.isFinite(beamHeightRaw) ? beamHeightRaw : PAR_LED_BEAM_HEIGHT_DEFAULT,
                PAR_LED_BEAM_HEIGHT_MIN,
                PAR_LED_BEAM_HEIGHT_MAX,
            );
            const beamOffsetPx = beamHeight * 0.04;
            return (
                <div
                    key={device.id}
                    data-device-id={device.id}
                    className="absolute cursor-grab active:cursor-grabbing"
                    style={{
                        left: `${pos.x}px`,
                        top: `${pos.y}px`,
                        transform: "translate(-50%, -50%)",
                        ...dimStyle,
                    }}
                >
                    <div className="relative flex flex-col items-center gap-1 select-none">
                        {selected && !multiSelected && canRotate ? (
                            <div
                                data-rotate-handle
                                className="absolute -top-5 left-1/2 -translate-x-1/2 h-4 w-4 rounded-full bg-blue-400 border border-blue-200 shadow-[0_0_8px_rgba(59,130,246,0.7)] cursor-grab active:cursor-grabbing"
                                title={t("lighting.handle.rotate", "Rotate")}
                            />
                        ) : null}
                        <div
                            className="relative flex flex-col items-center gap-1"
                            style={{ transform: `rotate(${rotation}deg)` }}
                        >
                            <div className="relative flex flex-col items-center gap-1">
                                <div className="size-12 rounded-full opacity-0" />
                            </div>
                            {selected && !multiSelected ? (
                                <div
                                    data-beam-handle
                                    className="absolute z-10 h-3 w-3 rounded-full bg-amber-300 border border-amber-100 shadow-[0_0_8px_rgba(251,191,36,0.6)] cursor-ns-resize"
                                    style={{
                                        left: "50%",
                                        top: `calc(32% - ${beamOffsetPx}px)`,
                                        transform: "translate(-50%, -50%)",
                                    }}
                                    title={t("lighting.handle.beamRange", "Beam range")}
                                />
                            ) : null}
                        </div>
                        <div
                            className={`${selected ? "opacity-100" : "opacity-40"} flex items-center gap-1 px-2 py-1 rounded bg-black/70 border border-white/5 text-[10px] uppercase tracking-wide text-gray-200`}
                        >
                            <span>{device.name}</span>
                        </div>
                    </div>
                </div>
            );
        }
        if (type === "TRUSS") {
            const canResize =
                typeof device.resizable === "boolean" ? device.resizable : true;
            const canRotate =
                typeof device.rotable === "boolean" ? device.rotable : true;
            const width = getDecorationWidth(device);
            return (
                <div
                    key={device.id}
                    data-device-id={device.id}
                    data-device-kind="decoration"
                    className="absolute cursor-grab active:cursor-grabbing"
                    style={{
                        left: `${pos.x}px`,
                        top: `${pos.y}px`,
                        transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                        width: `${width}px`,
                        height: 24,
                        ...dimStyle,
                    }}
                >
                    <div className="relative h-full w-full">
                        {selected && !multiSelected && canResize ? (
                            <>
                                <div
                                    data-resize-edge="left"
                                    className="absolute top-1/2 -left-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                                />
                                <div
                                    data-resize-edge="right"
                                    className="absolute top-1/2 -right-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                                />
                            </>
                        ) : null}
                        {selected && !multiSelected && canRotate ? (
                            <div
                                data-rotate-handle
                                className="absolute -top-5 left-1/2 -translate-x-1/2 h-4 w-4 rounded-full bg-blue-400 border border-blue-200 shadow-[0_0_8px_rgba(59,130,246,0.7)] cursor-grab active:cursor-grabbing"
                                title={t("lighting.handle.rotate", "Rotate")}
                            />
                        ) : null}
                    </div>
                </div>
            );
        }
        if (type === "STAGE") {
            const canResize =
                typeof device.resizable === "boolean" ? device.resizable : true;
            const width = getDecorationWidth(device);
            const height = getStageHeight(device, width);
            return (
                <div
                    key={device.id}
                    data-device-id={device.id}
                    data-device-kind="decoration"
                    className="absolute cursor-grab active:cursor-grabbing"
                    style={{
                        left: `${pos.x}px`,
                        top: `${pos.y}px`,
                        transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                        width: `${width}px`,
                        height: `${height}px`,
                        ...dimStyle,
                    }}
                >
                    <div className="relative h-full w-full">
                        {selected && !multiSelected && canResize ? (
                            <>
                                <div
                                    data-resize-edge="left"
                                    className="absolute top-1/2 -left-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                                />
                                <div
                                    data-resize-edge="right"
                                    className="absolute top-1/2 -right-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                                />
                            </>
                        ) : null}
                    </div>
                </div>
            );
        }
        return null;
    },
    (prev, next) => prev.renderSig === next.renderSig,
);

type DevicesLayerProps = {
    devices: Device[];
    selectedIdSet: Set<string>;
    multiSelected: boolean;
    t: (key: string, fallback?: string) => string;
    locale: string;
    lightsDimmed?: boolean;
};

const DevicesLayer = memo(
    function DevicesLayer({ devices, selectedIdSet, multiSelected, t, locale, lightsDimmed }: DevicesLayerProps & { lightsDimmed?: boolean }) {
        const { scenaries, decorations, normalDevices } = useMemo(() => {
            const nextScenaries: Device[] = [];
            const nextDecorations: Device[] = [];
            const nextDevices: Device[] = [];
            devices.forEach((device) => {
                if (isDecoration(device)) {
                    if (isStage(device)) {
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
            if (!device) {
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
            if (isCanvasDevice(device)) {
                return (
                    <CanvasDeviceRenderer
                        key={key}
                        device={device}
                        selected={selected}
                        multiSelected={deviceMultiSelected}
                        renderSig={renderSig}
                        t={t}
                        lightsDimmed={lightsDimmed}
                    />
                );
            }
            if (typeof (device as any).render !== "function") {
                return null;
            }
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

function Content({ devices, lightsDimmed = false }: { devices: Device[]; lightsDimmed?: boolean }) {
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
                lightsDimmed={lightsDimmed}
            />
        </div>
    );
}

export default Content;
