import type { JSX } from "react"
import { DEFAULT_TRUSS_WIDTH_PX } from "../constants";
import { nextId } from "../helpers";
import { getDmxValue } from "../../context/dmxStore";
import { notifyError } from "../../../../shared/utils/notifications";
import type { ChannelT } from "./Channel";

interface Channel {
    key: number;
    value: number;
    name: string
}

export default class Device {
    static ID: string
    static LABEL: string
    static DESCRIPTION: string
    static SUPPORT: [ChannelT, boolean][] = []
    static icon: JSX.Element
    static device: boolean = true

    public ID: string
    public LABEL: string
    public DESCRIPTION: string
    public id: string
    public name: string
    public channels: Array<Channel>
    public position: { x: number; y: number }
    public positionIndex?: number
    public enabled: boolean = true
    public assigned_channel: number = 0
    public device_type?: string
    public device_type_id?: string
    public folder_id?: string
    public folderId?: string
    public selected: boolean = false
    public multiSelected: boolean = false
    public device: boolean = true
    public draggable: boolean = true
    public dmxValues: Record<number, number> = {}
    public resizable: boolean = false
    public rotable: boolean = true
    public width?: number
    public rotation?: number
    public color?: string
    public label?: string
    public step: number = 5
    public rotation_step: number = 5
    public beam_height?: number
    public height?: number

    constructor(id: string, name: string, channels: Array<Channel>, position: { x: number; y: number }) {
        this.ID = (this.constructor as any).ID;
        this.LABEL = (this.constructor as any).LABEL;
        this.DESCRIPTION = (this.constructor as any).DESCRIPTION;
        this.device = (this.constructor as any).device ?? true;
        this.id = id;
        this.name = name;
        this.channels = channels;
        this.position = {
            x: position?.x ?? 0,
            y: position?.y ?? 0,
        };
    }

    static create(
        scene: string,
        position: { x: number; y: number },
        deviceTypeId?: string,
    ): Promise<any> {
        return new Promise(async (resolve, reject) => {
            try {
                if (!scene || scene === "none") return reject("Not scene loaded");
                const isDecoration = (this as any).device === false;
                if (isDecoration) {
                    const api = (window as any).nevealdj;
                    if (!api?.readLightingScene || !api?.setLightingTrusses) {
                        return reject("Lighting API unavailable");
                    }
                    const safePosition = {
                        x: position?.x ?? 0,
                        y: position?.y ?? 0,
                    };
                    const id = String(nextId());
                    const label =
                        typeof (this as any).LABEL === "string" && (this as any).LABEL.trim()
                            ? (this as any).LABEL.trim()
                            : "Decoration";
                    let existing: any[] = [];
                    try {
                        const sceneData = await api.readLightingScene(scene);
                        existing = Array.isArray(sceneData?.decorations)
                            ? sceneData.decorations
                            : Array.isArray(sceneData?.trusses)
                                ? sceneData.trusses
                                : [];
                    } catch (err) {
                        console.warn("[Device.create] Failed to read decorations from scene", err);
                        return reject(err);
                    }
                    const type = String((this as any).ID ?? "").toUpperCase() || "TRUSS";
                    const width = DEFAULT_TRUSS_WIDTH_PX;
                    const height =
                        type === "STAGE"
                            ? Math.max(40, Math.round(width * 0.3))
                            : undefined;
                    const decoration = {
                        id,
                        label,
                        type,
                        x: safePosition.x,
                        y: safePosition.y,
                        width,
                        height,
                        rotation: 0,
                    };
                    await api.setLightingTrusses({
                        path: scene,
                        trusses: [...existing, decoration],
                    });
                    const decorationDevice: Device = new this(id, label, [], safePosition);
                    decorationDevice.device_type = type;
                    decorationDevice.width = width;
                    if (height !== undefined) {
                        decorationDevice.height = height;
                    }
                    decorationDevice.rotation = decoration.rotation;
                    decorationDevice.label = decoration.label;
                    window.dispatchEvent(
                        new CustomEvent('nevealdj:palette-device-created', { detail: { device: decorationDevice, node: decoration } }),
                    );
                    resolve({ device: decorationDevice, node: decoration });
                    return;
                }

                const updated = await (window as any).nevealdj?.addLightingDevice?.(
                    scene,
                    this.ID,
                    deviceTypeId,
                );
                const node = updated?.devices?.[updated.devices.length - 1];
                if (!node) {
                    notifyError("Failed to create device.", "lighting");
                    return reject("Failed to create device");
                }
                if (position) {
                    try {
                        await (window as any).nevealdj?.setLightingDeviceMeta?.({
                            path: scene,
                            deviceId: String(node.id),
                            x: position.x,
                            y: position.y,
                        });
                        node.position = { x: position.x, y: position.y };
                    } catch (err) {
                        console.warn("[Device.create] Failed to persist device position", err);
                    }
                }
                const device: Device = new this(node.id, node.name, node.channels, position);
                if (deviceTypeId) {
                    device.device_type_id = deviceTypeId;
                }
                window.dispatchEvent(new CustomEvent('nevealdj:palette-device-created', { detail: { device, node } }));
                resolve({ device, node });
            } catch (err) {
                const message =
                    err instanceof Error
                        ? err.message
                        : typeof err === "string"
                            ? err
                            : "Failed to add device.";
                notifyError(message, "lighting");
                console.warn("Failed to add device", err);
                return reject(err);
            }
        })
    }

    async delete(scene: string | null | undefined): Promise<void> {
        try {
            if (!scene || scene === "none") {
                throw new Error("Not scene loaded");
            }
            const api = (window as any).nevealdj;
            const type = String(this.ID ?? this.device_type ?? "").toUpperCase();
            if (this.device === false || type === "TRUSS") {
                if (!api?.readLightingScene || !api?.setLightingTrusses) {
                    throw new Error("Lighting API unavailable");
                }
                const sceneData = await api.readLightingScene(scene);
                const decorations = Array.isArray(sceneData?.decorations)
                    ? sceneData.decorations
                    : Array.isArray(sceneData?.trusses)
                        ? sceneData.trusses
                        : [];
                const next = decorations.filter((entry: any) => String(entry?.id) !== String(this.id));
                await api.setLightingTrusses({ path: scene ?? undefined, trusses: next });
            } else {
                if (!api?.deleteLightingDevice) {
                    throw new Error("Lighting API unavailable");
                }
                await api.deleteLightingDevice({
                    path: scene ?? undefined,
                    deviceId: String(this.id),
                });
            }
            window.dispatchEvent(
                new CustomEvent("dmx-device-removed", {
                    detail: { deviceId: String(this.id) },
                }),
            );
        } catch (err) {
            console.warn("[Device.delete] Failed to delete device", err);
            throw err;
        }
    }

    ch(channel: string) {
        const key = this.channels.find((ch) => ch.name == channel)?.key;
        if (key !== undefined)
            return getDmxValue(key + this.assigned_channel);
        return 0;
    }

    chIdx(channel: string) {
        const key = this.channels?.find((c) => c.name === channel)?.key;
        if (key === undefined) return null;
        return key + this.assigned_channel;
    }
}


// const spawnFromPalette = async (paletteItem: PaletteItem, point?: { x: number; y: number }) => {
//     const widthPercent =
//         paletteItem.kind === "TRUSS"
//             ? widthPercentFromPx(DEFAULT_TRUSS_WIDTH_PX) ?? undefined
//             : undefined;

//     const newItem: StageItem = {
//         id: nextId(),
//         kind: paletteItem.kind,
//         label: paletteItem.label,
//         position: { x: location.x, y: location.y },
//         width: paletteItem.kind === "TRUSS" ? widthPercent : undefined,
//         height: paletteItem.kind === "TRUSS" ? TRUSS_HEIGHT : undefined,
//         rotation: paletteItem.kind === "TRUSS" ? DEFAULT_ROTATION : undefined,
//     };
//     // elimmine createsDevice, usar != "TRUSS"
//     if (paletteItem.createsDevice && onCreateDevice) {
//         try {
//             const created = await onCreateDevice(paletteItem.kind);
//             if (created) {
//                 newItem.deviceId = created.id;
//                 newItem.label = created.name || paletteItem.label;
//             }
//         } catch (err) {
//             console.warn("[Workspace] failed to create device from spawn", err);
//         }
//     }

//     applyItems((prev) => [...prev, newItem]);
//     setSelectedIds([newItem.id]);
//     if (newItem.deviceId && onFocusDevice) {
//         onFocusDevice(newItem.deviceId);
//     }
// };
