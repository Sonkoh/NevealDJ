import type { JSX } from "react"
import { useLightingContext } from "../../../contexts/LightingContext";

interface Channel {
    key: number;
    value: number;
    name: string
}

export default class Device {
    static ID: string
    static LABEL: string
    static DESCRIPTION: string
    static icon: JSX.Element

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
    public selected: boolean = false
    public device: boolean = true
    public draggable: boolean = true
    
    constructor(id: string, name: string, channels: Array<Channel>, position: { x: number; y: number }) {
        this.ID = (this.constructor as any).ID;
        this.LABEL = (this.constructor as any).LABEL;
        this.DESCRIPTION = (this.constructor as any).DESCRIPTION;
        this.id = id;
        this.name = name;
        this.channels = channels;
        this.position = {
            x: position?.x ?? 0,
            y: position?.y ?? 0,
        };
    }

    static create(scene: string, position: { x: number; y: number }): Promise<any> {
        return new Promise(async (resolve, reject) => {
            try {
                switch (this.ID) {
                    case 'TRUSS':

                        break;
                    default:
                        if (!scene || scene === "none") return reject("Not scene loaded");
                        const updated = await (window as any).nevealdj?.addLightingDevice?.(scene, this.ID);
                        const node = updated?.devices?.[updated.devices.length - 1];
                        if (!node) return reject("Failed to create device");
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
                        window.dispatchEvent(new CustomEvent('nevealdj:palette-device-created', { detail: { device, node } }));
                        resolve({ device: Device, node });
                        break;
                }
            } catch (err) {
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
            if (!api?.deleteLightingDevice) {
                throw new Error("Lighting API unavailable");
            }
            await api.deleteLightingDevice({
                path: scene ?? undefined,
                deviceId: String(this.id),
            });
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
        if (key)
            return this.dmxValues[key + this.assigned_channel] ?? 0;
        return 0;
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
