import { Category } from "./Categories";
import type { CategoryClass } from "./Categories";
import type { ChannelType } from "./Channel";
import { ChannelController } from "@/lighting/channels/ChannelSystem";
import * as THREE from "three";

export type DevicePluginInspectorControl = {
    type: "fader";
    min: number;
    max: number;
    step?: number;
    orientation?: "vertical" | "horizontal";
};

export type DevicePluginDefinition<TValue = unknown> = {
    readonly label: string;
    readonly defaultValue: TValue;
    normalize: (value: unknown) => TValue;
    readonly inspector?: DevicePluginInspectorControl | null;
};

export type DevicePluginMap = Record<string, DevicePluginDefinition<unknown>>;
export type DevicePluginState = Record<string, unknown>;

export type DevicePluginInspectorEntry = {
    key: string;
    label: string;
    value: unknown;
    control: DevicePluginInspectorControl;
};

export type DeviceRenderContext = {
    position: {
        x: number;
        y: number;
        z: number;
    };
    rotation?: {
        x?: number;
        y?: number;
        z?: number;
    };
    mountNormal?: {
        x: number;
        y: number;
        z: number;
    };
    lookAt?: {
        x: number;
        y: number;
        z: number;
    };
    boneDirectionX?: number;
    channel?: number;
    channelsGroup?: string;
    variant?: "default" | "hub" | "large";
    axis?: "x" | "y" | "z";
    plugins?: DevicePluginState;
};

export type DeviceChannelBinding = {
    readonly ids: readonly (string | null)[];
    readonly values: readonly number[];
    getByIndex: (index: number) => number;
    getByType: (channel: ChannelType) => number;
    subscribe: (listener: () => void) => () => void;
    dispose: () => void;
};

export type DevicePluginBinding = {
    readonly values: DevicePluginState;
    get: <TValue = unknown>(key: string) => TValue | undefined;
};

export type DeviceControllerContext = {
    object: THREE.Object3D;
    modelId: string;
    entityId: string;
    renderContext: DeviceRenderContext;
    channels: DeviceChannelBinding;
    plugins: DevicePluginBinding;
};

export type DeviceController = {
    dispose: () => void;
};

const imageModules = import.meta.glob("./**/image.png", {
    eager: true,
    import: "default",
}) as Record<string, string>;

const imagesByFolder = new Map<string, string>();
Object.entries(imageModules).forEach(([rawPath, image]) => {
    const normalizedPath = rawPath.replace(/\\/g, "/");
    const relativePath = normalizedPath.startsWith("./") ? normalizedPath.slice(2) : normalizedPath;
    const suffix = "/image.png";
    if (!relativePath.toLowerCase().endsWith(suffix)) return;
    const folder = relativePath.slice(0, -suffix.length).toLowerCase();
    if (!folder) return;
    imagesByFolder.set(folder, image);
});

export class DeviceModel {
    public static ID = "";
    public static LABEL = "";
    public static BRAND = "Unknown";
    public static MODEL = "Unknown";
    public static CATEGORY: CategoryClass = Category;
    public static CHANNELS: readonly ChannelType[] = [];
    public static PLUGINS: DevicePluginMap = {};
    public static IMAGE = "";
    public static PRESERVE_PLACEMENT_PREVIEW_OPACITY = false;
    private static readonly MIN_CHANNEL_INDEX = 1;
    private static readonly MAX_CHANNEL_INDEX = 512;
    private static readonly DEFAULT_CHANNEL_GROUP = "A";

    public static preservePlacementPreviewOpacity(): boolean {
        return this.PRESERVE_PLACEMENT_PREVIEW_OPACITY;
    }

    private static resolveChannelGroup(rawGroup: string | undefined): string {
        const candidate = (rawGroup ?? this.DEFAULT_CHANNEL_GROUP).trim().toUpperCase().slice(0, 1);
        if (candidate >= "A" && candidate <= "P") return candidate;
        return this.DEFAULT_CHANNEL_GROUP;
    }

    private static isRecord(value: unknown): value is Record<string, unknown> {
        return value !== null && typeof value === "object" && !Array.isArray(value);
    }

    private static getPluginDefinitions(): DevicePluginMap {
        const rawPlugins = (this as typeof DeviceModel & { PLUGINS?: unknown }).PLUGINS;
        if (!this.isRecord(rawPlugins)) return {};

        const entries = Object.entries(rawPlugins).filter(([, definition]) => {
            if (!this.isRecord(definition)) return false;
            return typeof definition.normalize === "function";
        });

        return Object.fromEntries(entries) as DevicePluginMap;
    }

    public static normalizePluginState(rawState: unknown): DevicePluginState {
        const source = this.isRecord(rawState) ? rawState : {};
        const definitions = this.getPluginDefinitions();
        const normalized: DevicePluginState = {};

        Object.entries(definitions).forEach(([key, definition]) => {
            normalized[key] = definition.normalize(source[key]);
        });

        return normalized;
    }

    public static getPluginValue<TValue = unknown>(rawState: unknown, key: string): TValue | undefined {
        const definitions = this.getPluginDefinitions();
        const definition = definitions[key];
        if (!definition) return undefined;
        const source = this.isRecord(rawState) ? rawState : {};
        return definition.normalize(source[key]) as TValue;
    }

    public static setPluginValue(rawState: unknown, key: string, rawValue: unknown): DevicePluginState {
        const definitions = this.getPluginDefinitions();
        const definition = definitions[key];
        if (!definition) return this.normalizePluginState(rawState);

        const next = this.normalizePluginState(rawState);
        next[key] = definition.normalize(rawValue);
        return next;
    }

    public static getPluginInspectorEntries(rawState: unknown): DevicePluginInspectorEntry[] {
        const definitions = this.getPluginDefinitions();
        const normalized = this.normalizePluginState(rawState);
        const entries: DevicePluginInspectorEntry[] = [];

        Object.entries(definitions).forEach(([key, definition]) => {
            if (!definition.inspector) return;
            entries.push({
                key,
                label: definition.label,
                value: normalized[key],
                control: definition.inspector,
            });
        });

        return entries;
    }

    private static resolveChannelBase(rawChannel: number | undefined): number {
        if (!Number.isFinite(rawChannel)) return this.MIN_CHANNEL_INDEX;
        const normalized = Math.trunc(Number(rawChannel));
        return Math.max(this.MIN_CHANNEL_INDEX, Math.min(this.MAX_CHANNEL_INDEX, normalized));
    }

    private static resolveChannelIds(context: DeviceRenderContext): Array<string | null> {
        const channelCount = this.CHANNELS.length;
        if (channelCount === 0) return [];
        const baseChannel = this.resolveChannelBase(context.channel);
        const group = this.resolveChannelGroup(context.channelsGroup);
        return this.CHANNELS.map((_, channelOffset) => {
            const absoluteIndex = baseChannel + channelOffset;
            if (absoluteIndex < this.MIN_CHANNEL_INDEX || absoluteIndex > this.MAX_CHANNEL_INDEX) return null;
            return `${group}${absoluteIndex.toString().padStart(3, "0")}`;
        });
    }

    private static createChannelBinding(context: DeviceRenderContext): DeviceChannelBinding {
        const ids = this.resolveChannelIds(context);
        const values = new Array<number>(ids.length).fill(0);
        const idSet = new Set(ids.filter((id): id is string => typeof id === "string"));
        const channelIndexByTypeId = new Map<string, number>();
        this.CHANNELS.forEach((channelType, index) => {
            channelIndexByTypeId.set(channelType.id, index);
        });
        const controller = ChannelController.getInstance();

        const refresh = () => {
            ids.forEach((id, index) => {
                values[index] = id ? controller.getValue(id) : 0;
            });
        };
        if (idSet.size > 0) {
            controller.ensure([...idSet]);
            refresh();
        }

        const getByIndex = (index: number): number => {
            if (!Number.isInteger(index) || index < 0 || index >= values.length) return 0;
            return values[index];
        };
        const getByType = (channel: ChannelType): number => {
            const index = channelIndexByTypeId.get(channel.id);
            if (index === undefined) return 0;
            return values[index] ?? 0;
        };
        const subscribe = (listener: () => void): (() => void) => {
            if (idSet.size === 0) return () => {};
            return controller.subscribe((changedIds) => {
                if (!changedIds.some((id) => idSet.has(id))) return;
                refresh();
                listener();
            });
        };

        return {
            ids,
            values,
            getByIndex,
            getByType,
            subscribe,
            dispose: () => {},
        };
    }

    public static createControllerContext(
        object: THREE.Object3D,
        modelId: string,
        entityId: string,
        renderContext: DeviceRenderContext,
    ): DeviceControllerContext {
        const plugins = this.normalizePluginState(renderContext.plugins);
        return {
            object,
            modelId,
            entityId,
            renderContext,
            channels: this.createChannelBinding(renderContext),
            plugins: {
                values: plugins,
                get: <TValue = unknown>(key: string) => plugins[key] as TValue | undefined,
            },
        };
    }

    public static async render({ position, rotation }: DeviceRenderContext): Promise<THREE.Object3D> {
        const group = new THREE.Group();
        const geometry = new THREE.BoxGeometry(1, 1, 1);
        const material = new THREE.MeshStandardMaterial({
            color: "#95cfff",
            roughness: 0.35,
            metalness: 0.05,
        });
        const edges = new THREE.EdgesGeometry(geometry);
        const edgeMaterial = new THREE.LineBasicMaterial({
            color: "#0b1526",
            transparent: true,
            opacity: 0.95,
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(position.x + 0.5, position.y + 0.5, position.z + 0.5);
        if (rotation) {
            mesh.rotation.set(rotation.x ?? 0, rotation.y ?? 0, rotation.z ?? 0);
        }
        const edgeLines = new THREE.LineSegments(edges, edgeMaterial);
        mesh.add(edgeLines);
        group.add(mesh);

        return group;
    }

    public static controller(_context: DeviceControllerContext): DeviceController | null {
        return null;
    }

    public static get image(): string {
        if (typeof this.IMAGE === "string" && this.IMAGE.length > 0) {
            return this.IMAGE;
        }
        if (typeof this.ID !== "string" || this.ID.length === 0) {
            return "";
        }
        const id = this.ID.trim().toLowerCase();
        if (!id) return "";
        const direct = imagesByFolder.get(id);
        if (direct) return direct;

        for (const [folder, image] of imagesByFolder.entries()) {
            const folderName = folder.split("/").pop();
            if (folderName === id) return image;
        }

        return "";
    }
}
