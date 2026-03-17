import { useDeviceSelectionActions, useLighting, useSelectedDevices } from "@/lighting/Context";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Palette, type WorkspaceTool } from "./Palette";
import { DeviceModelEntry } from "../devices/DeviceModelWindow";
import { DMXGroup } from "@/lighting/Channels";
import { getDeviceModelById } from "@/lighting/devices/List";
import type { SceneData, SceneDecoration, SceneDevice } from "@/lighting/scenes/SceneSystem";
import { type DeviceController, type DeviceRenderContext } from "@/lighting/devices/DeviceModel";
import { useI18n } from "@/i18n";
import { InputWindow } from "@/components/ui/InputWindow";

type GridPosition = {
    x: number;
    y: number;
    z: number;
};

type ControlAction =
    | "move_forward"
    | "move_backward"
    | "move_left"
    | "move_right"
    | "move_fast"
    | "toggle_axis"
    | "rotate_device";

type ControlBinding = {
    code: KeyboardEvent["code"];
    action: ControlAction;
    mode: "hold" | "press";
};

type Control = {
    id: string;
    key: string;
    label: string;
    bindings?: ControlBinding[];
};

type TranslateFn = (key: string, fallback?: string) => string;

type BuildAxis = "x" | "y" | "z";

const BLOCK_SIZE = 1;
const PREVIEW_OPACITY = 0.35;
const KEYBOARD_MOVE_SPEED = 12;
const MAIN_GRID_SIZE = 16;
const MAIN_GRID_HALF_SIZE = MAIN_GRID_SIZE / 2;
const WORLD_GRID_SIZE = 192;
const WORLD_GRID_DIVISIONS = 12;
const GRID_OPACITY_EDIT = 1;
const GRID_OPACITY_VIEW = 0.2;
const DEVICE_ROTATION_STEP = Math.PI / 4;
const FULL_ROTATION = Math.PI * 2;
const SELECTED_DEVICE_OPACITY = 0.45;
const SELECTED_DEVICE_OUTLINE_OPACITY = 0.95;
const SELECTED_DEVICE_MATERIAL_STATE_KEY = "__selectedDeviceMaterialState";
const BONE_DIRECTION_LINE_LENGTH = 10;
const BONE_DIRECTION_RING_RADIUS = 0.95;
const BONE_DIRECTION_RING_TUBE_RADIUS = 0.03;
const BONE_DIRECTION_RING_HIT_RADIUS = 1;
const BONE_DIRECTION_RING_HIT_TUBE_RADIUS = 0.18;
const EDITOR_LIGHT_MIN = 0;
const EDITOR_LIGHT_MAX = 255;
const AMBIENT_BASE_INTENSITY = 0.8;
const KEY_LIGHT_BASE_INTENSITY = 1.7;
const FILL_LIGHT_BASE_INTENSITY = 0.55;
const HISTORY_LIMIT = 100;
type GizmoNodeKey = "origin" | "posX" | "negX" | "posY" | "negY" | "posZ" | "negZ";
type GizmoPivotKey = Exclude<GizmoNodeKey, "origin">;
const AXIS_MODEL_AXES: Record<string, readonly BuildAxis[]> = {
    TRUSS: ["x", "z", "y"],
};
const AREA_MODEL_IDS = new Set<string>(["FLOOR"]);
const BONE_DIRECTION_DISABLED_MODEL_IDS = new Set<string>(["BEAM_1"]);
const DEFAULT_MOUNT_NORMAL: GridPosition = { x: 0, y: -1, z: 0 };
const ATTACHMENT_DIRECTIONS: readonly GridPosition[] = [
    { x: 0, y: -1, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
];

const toGridKey = ({ x, y, z }: GridPosition) => `${x},${y},${z}`;

function toChunkIndex(value: number): number {
    return Math.floor((value + MAIN_GRID_HALF_SIZE) / MAIN_GRID_SIZE);
}

function toChunkKey({ x, z }: GridPosition): string {
    return `${toChunkIndex(x)},${toChunkIndex(z)}`;
}

function parseChunkKey(key: string): { chunkX: number; chunkZ: number } | null {
    const [rawX, rawZ] = key.split(",");
    const chunkX = Number(rawX);
    const chunkZ = Number(rawZ);
    if (!Number.isInteger(chunkX) || !Number.isInteger(chunkZ)) return null;
    return { chunkX, chunkZ };
}

type SceneRenderable = {
    id: string;
    modelId: string;
    position: GridPosition;
    source: "device" | "decoration";
    rotationZ: number;
    boneDirectionX: number;
    channel: number | null;
    channelsGroup: DMXGroup | null;
    plugins: Record<string, unknown> | null;
};

type SceneRenderInstruction = {
    id: string;
    modelId: string;
    context: DeviceRenderContext;
};

type SelectedDeviceMaterialState = {
    transparent: boolean;
    opacity: number;
    depthWrite: boolean;
};

type PendingDeleteConfirmation = {
    entityIds: string[];
    cascadeIds: string[];
    deviceCount: number;
    totalCount: number;
};

function normalizeGridPosition(position: { x: number; y: number; z?: number }): GridPosition {
    return {
        x: Math.trunc(position.x),
        y: Math.trunc(position.y),
        z: Math.trunc(position.z ?? 0),
    };
}

function cloneSceneDevice(device: SceneDevice): SceneDevice {
    return JSON.parse(JSON.stringify(device)) as SceneDevice;
}

function normalizeRotationAngle(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const normalized = ((value % FULL_ROTATION) + FULL_ROTATION) % FULL_ROTATION;
    return Math.abs(normalized) < 1e-6 ? 0 : normalized;
}

function getModelClass(modelId: string | null | undefined) {
    if (!modelId) return null;
    return getDeviceModelById(modelId);
}

function preservePlacementPreviewOpacityForModel(modelId: string | null | undefined): boolean {
    return getModelClass(modelId)?.preservePlacementPreviewOpacity() ?? false;
}

function normalizeBoneDirectionAngle(value: number): number {
    if (!Number.isFinite(value)) return 0;
    const normalized = ((value + 180) % 360 + 360) % 360 - 180;
    return Math.abs(normalized) < 1e-6 ? 0 : normalized;
}

function resolveMountNormalFromOccupiedSet(position: GridPosition, occupiedKeys: ReadonlySet<string>): GridPosition {
    for (const direction of ATTACHMENT_DIRECTIONS) {
        const neighborKey = toGridKey({
            x: position.x + direction.x,
            y: position.y + direction.y,
            z: position.z + direction.z,
        });
        if (!occupiedKeys.has(neighborKey)) continue;
        return { ...direction };
    }
    return { ...DEFAULT_MOUNT_NORMAL };
}

function resolveMountNormalFromEntityMap(
    position: GridPosition,
    entityId: string,
    entityIdByKey: ReadonlyMap<string, string>,
): GridPosition {
    for (const direction of ATTACHMENT_DIRECTIONS) {
        const neighborKey = toGridKey({
            x: position.x + direction.x,
            y: position.y + direction.y,
            z: position.z + direction.z,
        });
        const neighborEntityId = entityIdByKey.get(neighborKey);
        if (!neighborEntityId || neighborEntityId === entityId) continue;
        return { ...direction };
    }
    return { ...DEFAULT_MOUNT_NORMAL };
}

function extractRenderableSceneItems(scene: SceneData): SceneRenderable[] {
    const toRenderableFromDevice = (device: SceneDevice): SceneRenderable => ({
        id: `device:${device.id}`,
        modelId: device.device_model,
        position: normalizeGridPosition(device.properties.position),
        source: "device",
        rotationZ: normalizeRotationAngle(device.properties.rotation?.z ?? device.properties.rotation?.y ?? 0),
        boneDirectionX: normalizeBoneDirectionAngle(device.properties.bone_direction_x ?? 0),
        channel: Math.trunc(device.channel),
        channelsGroup: device.channels_group,
        plugins: device.plugins,
    });
    const toRenderableFromDecoration = (decoration: SceneDecoration): SceneRenderable => ({
        id: `decoration:${decoration.id}`,
        modelId: decoration.decoration_model,
        position: normalizeGridPosition(decoration.properties.position),
        source: "decoration",
        rotationZ: 0,
        boneDirectionX: 0,
        channel: null,
        channelsGroup: null,
        plugins: null,
    });
    return [
        ...scene.decorations.map(toRenderableFromDecoration),
        ...scene.devices.map(toRenderableFromDevice),
    ];
}

function buildOccupiedKeySet(scene: SceneData): Set<string> {
    const occupied = new Set<string>();
    scene.devices.forEach((device) => {
        occupied.add(toGridKey(normalizeGridPosition(device.properties.position)));
    });
    scene.decorations.forEach((decoration) => {
        occupied.add(toGridKey(normalizeGridPosition(decoration.properties.position)));
    });
    return occupied;
}

const occupiedKeySetCache = new WeakMap<SceneData, Set<string>>();

function getOccupiedKeySet(scene: SceneData): Set<string> {
    const cached = occupiedKeySetCache.get(scene);
    if (cached) return cached;
    const occupied = buildOccupiedKeySet(scene);
    occupiedKeySetCache.set(scene, occupied);
    return occupied;
}

function getBuildAxesForModel(modelId: string | null | undefined): readonly BuildAxis[] {
    if (!modelId) return [];
    return AXIS_MODEL_AXES[modelId] ?? [];
}

function supportsAxisLockedDrag(modelId: string | null | undefined): boolean {
    return getBuildAxesForModel(modelId).length > 0;
}

function isAreaDragModel(modelId: string | null | undefined): boolean {
    if (!modelId) return false;
    return AREA_MODEL_IDS.has(modelId);
}

function supportsDragSelectionForModel(modelId: string | null | undefined): boolean {
    return isAreaDragModel(modelId) || supportsAxisLockedDrag(modelId);
}

function supportsBoneDirectionForModel(modelId: string | null | undefined): boolean {
    if (!modelId) return false;
    return !BONE_DIRECTION_DISABLED_MODEL_IDS.has(modelId);
}

function getGuideAxesForModel(modelId: string | null | undefined): readonly BuildAxis[] {
    if (isAreaDragModel(modelId)) return ["x", "z"];
    return getBuildAxesForModel(modelId);
}

function coerceBuildAxis(modelId: string | null | undefined, axis: BuildAxis): BuildAxis {
    const allowedAxes = getBuildAxesForModel(modelId);
    if (allowedAxes.length === 0) return axis;
    return allowedAxes.includes(axis) ? axis : allowedAxes[0];
}

function getNextBuildAxis(modelId: string | null | undefined, axis: BuildAxis): BuildAxis | null {
    const allowedAxes = getBuildAxesForModel(modelId);
    if (allowedAxes.length === 0) return null;
    const axisIndex = allowedAxes.indexOf(axis);
    const nextIndex = axisIndex >= 0 ? (axisIndex + 1) % allowedAxes.length : 0;
    return allowedAxes[nextIndex];
}

function applyAxisConstraint(start: GridPosition, target: GridPosition, axis: BuildAxis): GridPosition {
    if (axis === "x") {
        return { x: target.x, y: start.y, z: start.z };
    }
    if (axis === "y") {
        return { x: start.x, y: target.y, z: start.z };
    }
    return { x: start.x, y: start.y, z: target.z };
}

function buildAxisLockedPositions(start: GridPosition, end: GridPosition, axis: BuildAxis): GridPosition[] {
    const constrainedEnd = applyAxisConstraint(start, end, axis);
    const startValue = start[axis];
    const endValue = constrainedEnd[axis];
    const delta = endValue - startValue;
    if (delta === 0) return [{ ...start }];

    const step = delta > 0 ? 1 : -1;
    const positions: GridPosition[] = [];
    for (let value = startValue; step > 0 ? value <= endValue : value >= endValue; value += step) {
        if (axis === "x") {
            positions.push({ x: value, y: start.y, z: start.z });
            continue;
        }
        if (axis === "y") {
            positions.push({ x: start.x, y: value, z: start.z });
            continue;
        }
        positions.push({ x: start.x, y: start.y, z: value });
    }
    return positions;
}

function buildFloorAreaPositions(start: GridPosition, end: GridPosition): GridPosition[] {
    const minX = Math.min(start.x, end.x);
    const maxX = Math.max(start.x, end.x);
    const minZ = Math.min(start.z, end.z);
    const maxZ = Math.max(start.z, end.z);
    const positions: GridPosition[] = [];
    for (let x = minX; x <= maxX; x += 1) {
        for (let z = minZ; z <= maxZ; z += 1) {
            positions.push({ x, y: start.y, z });
        }
    }
    return positions;
}

function buildDragSelectionPositions(
    start: GridPosition,
    end: GridPosition,
    modelId: string | null | undefined,
    axis: BuildAxis,
): GridPosition[] {
    if (isAreaDragModel(modelId)) {
        return buildFloorAreaPositions(start, end);
    }
    if (supportsAxisLockedDrag(modelId)) {
        return buildAxisLockedPositions(start, end, axis);
    }
    return [{ ...end }];
}

function buildControlHints(
    editMode: boolean,
    deleteMode: boolean,
    buildMode: boolean,
    building: DeviceModelEntry | null,
    buildAxis: BuildAxis,
    buildRotationZ: number,
    t: TranslateFn,
): Control[] {
    if (!editMode) return [];

    const hints: Control[] = [
        {
            id: "move",
            key: "W A S D",
            label: t("workspace.controls.move_camera"),
            bindings: [
                { code: "KeyW", action: "move_forward", mode: "hold" },
                { code: "KeyA", action: "move_left", mode: "hold" },
                { code: "KeyS", action: "move_backward", mode: "hold" },
                { code: "KeyD", action: "move_right", mode: "hold" },
            ],
        },
        {
            id: "speed",
            key: "SHIFT",
            label: t("workspace.controls.move_fast"),
            bindings: [
                { code: "ShiftLeft", action: "move_fast", mode: "hold" },
                { code: "ShiftRight", action: "move_fast", mode: "hold" },
            ],
        },
    ];

    if (deleteMode) {
        hints.push({
            id: "delete-click",
            key: t("workspace.controls.key.click"),
            label: t("workspace.controls.delete_click"),
        });
        hints.push({
            id: "delete-drag",
            key: t("workspace.controls.key.drag"),
            label: t("workspace.controls.delete_drag"),
        });
        hints.push({
            id: "delete-axis",
            key: "Q",
            label: `${t("workspace.controls.delete_axis")} (${buildAxis.toUpperCase()})`,
            bindings: [{ code: "KeyQ", action: "toggle_axis", mode: "press" }],
        });
        return hints;
    }

    if (!buildMode || !building) {
        hints.push({
            id: "build-select",
            key: t("workspace.controls.key.palette"),
            label: t("workspace.controls.select_model"),
        });
        return hints;
    }

    if (isAreaDragModel(building.id)) {
        hints.push({
            id: "build-floor",
            key: t("workspace.controls.key.drag"),
            label: t("workspace.controls.floor_area"),
        });
        return hints;
    }

    if (supportsAxisLockedDrag(building.id)) {
        hints.push({
            id: "build-axis",
            key: "Q",
            label: `${t("workspace.controls.axis_switch")} (${buildAxis.toUpperCase()})`,
            bindings: [{ code: "KeyQ", action: "toggle_axis", mode: "press" }],
        });
        hints.push({
            id: "build-drag",
            key: t("workspace.controls.key.drag"),
            label: t("workspace.controls.axis_drag"),
        });
        return hints;
    }

    if (building.categoryId !== "DECORATION") {
        const rotationDegrees = Math.round(THREE.MathUtils.radToDeg(buildRotationZ));
        hints.push({
            id: "build-rotate",
            key: "Q",
            label: `${t("workspace.controls.rotate_device")} (${rotationDegrees}deg)`,
            bindings: [{ code: "KeyQ", action: "rotate_device", mode: "press" }],
        });
    }

    hints.push({
        id: "build-click",
        key: t("workspace.controls.key.click"),
        label: t("workspace.controls.single_build"),
    });
    return hints;
}

const SUPPORT_DIRECTIONS: readonly GridPosition[] = [
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
];

type FloatingSupportContext = {
    entities: SceneRenderable[];
    entityById: Map<string, SceneRenderable>;
    entityIdByKey: Map<string, string>;
};

function createFloatingSupportContext(scene: SceneData): FloatingSupportContext {
    const entities = extractRenderableSceneItems(scene);
    return {
        entities,
        entityById: new Map(entities.map((entity) => [entity.id, entity])),
        entityIdByKey: new Map(entities.map((entity) => [toGridKey(entity.position), entity.id])),
    };
}

function collectFloatingEntityIds(
    scene: SceneData,
    removedEntityId?: string,
    context?: FloatingSupportContext,
): Set<string> {
    const supportContext = context ?? createFloatingSupportContext(scene);
    if (supportContext.entities.length === 0) return new Set<string>();

    const supportedIds = new Set<string>();
    const queue: SceneRenderable[] = [];

    supportContext.entities.forEach((entity) => {
        if (removedEntityId && entity.id === removedEntityId) return;
        // Any connected component that reaches ground (y <= 0) is considered supported.
        if (entity.position.y > 0) return;
        supportedIds.add(entity.id);
        queue.push(entity);
    });

    let queueIndex = 0;
    while (queueIndex < queue.length) {
        const current = queue[queueIndex++];
        for (const direction of SUPPORT_DIRECTIONS) {
            const neighborId = supportContext.entityIdByKey.get(toGridKey({
                x: current.position.x + direction.x,
                y: current.position.y + direction.y,
                z: current.position.z + direction.z,
            }));
            if (!neighborId || (removedEntityId && neighborId === removedEntityId) || supportedIds.has(neighborId)) continue;
            const neighbor = supportContext.entityById.get(neighborId);
            if (!neighbor) continue;
            supportedIds.add(neighborId);
            queue.push(neighbor);
        }
    }

    const floatingIds = new Set<string>();
    supportContext.entities.forEach((entity) => {
        if (removedEntityId && entity.id === removedEntityId) return;
        if (supportedIds.has(entity.id)) return;
        floatingIds.add(entity.id);
    });

    return floatingIds;
}

function collectDeleteCascadeEntityIds(
    scene: SceneData,
    rootEntityId: string,
    options?: {
        context?: FloatingSupportContext;
        floatingBefore?: Set<string>;
        floatingAfterCache?: Map<string, Set<string>>;
    },
): Set<string> {
    const supportContext = options?.context ?? createFloatingSupportContext(scene);
    const cascadeIds = new Set<string>([rootEntityId]);
    const floatingBefore = options?.floatingBefore ?? collectFloatingEntityIds(scene, undefined, supportContext);
    let floatingAfter: Set<string>;
    if (options?.floatingAfterCache) {
        const cached = options.floatingAfterCache.get(rootEntityId);
        if (cached) {
            floatingAfter = cached;
        } else {
            floatingAfter = collectFloatingEntityIds(scene, rootEntityId, supportContext);
            options.floatingAfterCache.set(rootEntityId, floatingAfter);
        }
    } else {
        floatingAfter = collectFloatingEntityIds(scene, rootEntityId, supportContext);
    }
    floatingAfter.forEach((id) => {
        if (floatingBefore.has(id)) return;
        cascadeIds.add(id);
    });
    return cascadeIds;
}

function buildSceneRenderInstructions(renderables: SceneRenderable[]): SceneRenderInstruction[] {
    const instructions: SceneRenderInstruction[] = [];
    const trussItems = renderables.filter((item) => item.modelId === "TRUSS");
    const nonTrussItems = renderables.filter((item) => item.modelId !== "TRUSS");
    const entityIdByKey = new Map(renderables.map((item) => [toGridKey(item.position), item.id]));

    const trussByKey = new Map(trussItems.map((item) => [toGridKey(item.position), item]));
    const sortedTruss = [...trussItems].sort((a, b) =>
        a.position.y - b.position.y ||
        a.position.z - b.position.z ||
        a.position.x - b.position.x);

    const hasNeighbor = (item: SceneRenderable, dx: number, dy: number, dz: number) =>
        trussByKey.has(toGridKey({
            x: item.position.x + dx,
            y: item.position.y + dy,
            z: item.position.z + dz,
        }));

    const isCornerNode = (item: SceneRenderable) => {
        const hasX = hasNeighbor(item, 1, 0, 0) || hasNeighbor(item, -1, 0, 0);
        const hasY = hasNeighbor(item, 0, 1, 0) || hasNeighbor(item, 0, -1, 0);
        const hasZ = hasNeighbor(item, 0, 0, 1) || hasNeighbor(item, 0, 0, -1);
        const axisCount = [hasX, hasY, hasZ].filter(Boolean).length;
        return axisCount >= 2;
    };

    const forcedHubIds = new Set<string>(
        sortedTruss.filter((item) => isCornerNode(item)).map((item) => item.id),
    );

    for (const item of sortedTruss) {
        if (!forcedHubIds.has(item.id)) continue;
        instructions.push({
            id: item.id,
            modelId: "TRUSS",
            context: {
                position: { ...item.position },
                variant: "hub",
            },
        });
    }

    const pairedTrussIds = new Set<string>();
    const pairCandidates = sortedTruss.filter((item) => !forcedHubIds.has(item.id));

    const tryPair = (item: SceneRenderable, dx: number, dy: number, dz: number, axis: "x" | "y" | "z") => {
        const neighbor = trussByKey.get(toGridKey({
            x: item.position.x + dx,
            y: item.position.y + dy,
            z: item.position.z + dz,
        }));
        if (!neighbor) return false;
        if (forcedHubIds.has(neighbor.id)) return false;
        if (pairedTrussIds.has(neighbor.id)) return false;

        pairedTrussIds.add(item.id);
        pairedTrussIds.add(neighbor.id);
        instructions.push({
            id: `truss-pair:${item.id}|${neighbor.id}`,
            modelId: "TRUSS",
            context: {
                position: { ...item.position },
                variant: "large",
                axis,
            },
        });
        return true;
    };

    for (const item of pairCandidates) {
        if (pairedTrussIds.has(item.id)) continue;
        if (tryPair(item, 1, 0, 0, "x")) continue;
        if (tryPair(item, 0, 0, 1, "z")) continue;
        if (tryPair(item, 0, 1, 0, "y")) continue;

        pairedTrussIds.add(item.id);
        instructions.push({
            id: item.id,
            modelId: "TRUSS",
            context: {
                position: { ...item.position },
                variant: "hub",
            },
        });
    }

    nonTrussItems.forEach((item) => {
        const mountNormal = resolveMountNormalFromEntityMap(item.position, item.id, entityIdByKey);
        instructions.push({
            id: item.id,
            modelId: item.modelId,
            context: {
                position: { ...item.position },
                rotation: item.source === "device" ? { z: item.rotationZ } : undefined,
                mountNormal: { ...mountNormal },
                boneDirectionX: item.source === "device"
                    ? item.boneDirectionX
                    : undefined,
                channel: item.source === "device" ? item.channel ?? undefined : undefined,
                channelsGroup: item.source === "device" ? item.channelsGroup ?? undefined : undefined,
                plugins: item.source === "device" ? item.plugins ?? undefined : undefined,
            },
        });
    });

    return instructions;
}

function buildRenderInstructionSignature(instruction: SceneRenderInstruction): string {
    const context = instruction.context;
    const pluginSignature = (() => {
        const plugins = context.plugins;
        if (!plugins || typeof plugins !== "object") return "";
        return Object.entries(plugins)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([key, value]) => `${key}:${JSON.stringify(value)}`)
            .join(",");
    })();
    return [
        instruction.modelId,
        context.position.x,
        context.position.y,
        context.position.z,
        context.rotation?.x ?? "",
        context.rotation?.y ?? "",
        context.rotation?.z ?? "",
        context.mountNormal?.x ?? "",
        context.mountNormal?.y ?? "",
        context.mountNormal?.z ?? "",
        context.boneDirectionX ?? "",
        context.channel ?? "",
        context.channelsGroup ?? "",
        context.variant ?? "",
        context.axis ?? "",
        pluginSignature,
    ].join("|");
}

function disposeObjectTree(root: THREE.Object3D) {
    root.traverse((node) => {
        const isDisposableNode =
            node instanceof THREE.Mesh ||
            node instanceof THREE.Line ||
            node instanceof THREE.Points;
        if (!isDisposableNode) return;
        const nodeUserData = node.userData as Record<string, unknown> | undefined;
        const skipGeometryDispose = nodeUserData?.__skipGeometryDispose === true;
        if (node.geometry && !skipGeometryDispose) node.geometry.dispose();
        if (Array.isArray(node.material)) {
            node.material.forEach((material) => material.dispose());
            return;
        }
        if (node.material) node.material.dispose();
    });
}

function snapToGrid(value: number) {
    return Math.floor(value / BLOCK_SIZE);
}

function disposeMaterial(material: THREE.Material | THREE.Material[]) {
    if (Array.isArray(material)) {
        material.forEach((item) => item.dispose());
        return;
    }
    material.dispose();
}

function setGridOpacity(grid: THREE.GridHelper, opacity: number) {
    const materials = Array.isArray(grid.material) ? grid.material : [grid.material];
    materials.forEach((material) => {
        material.transparent = opacity < 1;
        material.opacity = opacity;
        material.needsUpdate = true;
    });
}

function normalizeEditorLightLevel(value: number): number {
    if (!Number.isFinite(value)) return EDITOR_LIGHT_MAX;
    return Math.max(EDITOR_LIGHT_MIN, Math.min(EDITOR_LIGHT_MAX, Math.round(value)));
}

function getEditorLightFactor(level: number): number {
    return normalizeEditorLightLevel(level) / EDITOR_LIGHT_MAX;
}

export function Editor({ editorLightLevel }: { editorLightLevel: number }) {
    const { editMode, sceneData, saveScene } = useLighting();
    const deviceSelection = useDeviceSelectionActions();
    const selectedDevices = useSelectedDevices();
    const { t } = useI18n();
    const [building, setBuilding] = useState<DeviceModelEntry | null>(null);
    const [activeTool, setActiveTool] = useState<WorkspaceTool>("select");
    const deleteMode = activeTool === "delete";
    const buildMode = activeTool === "build";
    const [buildAxis, setBuildAxis] = useState<BuildAxis>("x");
    const [buildRotationZ, setBuildRotationZ] = useState(0);
    const [controls, setControls] = useState<Control[]>([]);
    const [pendingDeleteConfirmation, setPendingDeleteConfirmation] = useState<PendingDeleteConfirmation | null>(null);
    const buildingRef = useRef<DeviceModelEntry | null>(building);
    const activeToolRef = useRef<WorkspaceTool>(activeTool);
    const buildAxisRef = useRef<BuildAxis>(buildAxis);
    const buildRotationZRef = useRef<number>(buildRotationZ);
    const controlsRef = useRef<Control[]>(controls);
    const deviceSelectionRef = useRef(deviceSelection);
    const selectedDeviceIdsRef = useRef(new Set(selectedDevices.map((device) => device.id)));
    const latestSceneRef = useRef<SceneData | null>(sceneData);
    const saveSceneRef = useRef(saveScene);
    const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
    const syncSceneRenderRef = useRef<(() => Promise<void>) | null>(null);
    const editModeRef = useRef(editMode);
    const hoverPreviewGroupRef = useRef<THREE.Group | null>(null);
    const placementPreviewGroupRef = useRef<THREE.Group | null>(null);
    const syncBoneDirectionGizmoRef = useRef<(() => void) | null>(null);
    const clearPlacementPreviewRef = useRef<(() => void) | null>(null);
    const syncSelectedDeviceVisualsRef = useRef<(() => void) | null>(null);
    const mountRef = useRef<HTMLDivElement | null>(null);
    const marqueeSelectionBoxRef = useRef<HTMLDivElement | null>(null);
    const gizmoRef = useRef<HTMLDivElement | null>(null);
    const worldGridRef = useRef<THREE.GridHelper | null>(null);
    const chunkGridGroupRef = useRef<THREE.Group | null>(null);
    const axisGroupRef = useRef<THREE.Group | null>(null);
    const buildAxisGuideGroupRef = useRef<THREE.Group | null>(null);
    const focusCameraByPivotRef = useRef<((pivot: GizmoPivotKey) => void) | null>(null);
    const suppressPlacementRef = useRef(false);
    const applyEditorLightsRef = useRef<((level: number) => void) | null>(null);
    const executeDeleteSceneItemsRef = useRef<(entityIds: Set<string>, precomputedCascadeIds?: Set<string>) => void>(() => { });
    const undoStackRef = useRef<SceneData[]>([]);
    const redoStackRef = useRef<SceneData[]>([]);
    const historySnapshotRef = useRef<SceneData | null>(sceneData);
    const skipHistoryPushRef = useRef(false);
    const copiedDevicesRef = useRef<SceneDevice[]>([]);
    const gizmoNodesRef = useRef<Record<GizmoNodeKey, HTMLDivElement | null>>({
        origin: null,
        posX: null,
        negX: null,
        posY: null,
        negY: null,
        posZ: null,
        negZ: null,
    });

    useEffect(() => {
        buildingRef.current = building;
        const normalizedAxis = coerceBuildAxis(building?.id, buildAxisRef.current);
        if (normalizedAxis !== buildAxisRef.current) {
            buildAxisRef.current = normalizedAxis;
            setBuildAxis(normalizedAxis);
        }
        clearPlacementPreviewRef.current?.();
        syncBoneDirectionGizmoRef.current?.();
    }, [building]);

    useEffect(() => {
        if (activeTool !== "build") return;
        if (building) return;
        setActiveTool("select");
    }, [activeTool, building]);

    useEffect(() => {
        buildAxisRef.current = buildAxis;
    }, [buildAxis]);

    useEffect(() => {
        setControls(buildControlHints(editMode, deleteMode, buildMode, building, buildAxis, buildRotationZ, t));
    }, [editMode, deleteMode, buildMode, building, buildAxis, buildRotationZ, t]);

    useEffect(() => {
        buildRotationZRef.current = buildRotationZ;
    }, [buildRotationZ]);

    useEffect(() => {
        controlsRef.current = controls;
    }, [controls]);

    useEffect(() => {
        deviceSelectionRef.current = deviceSelection;
    }, [deviceSelection]);

    useEffect(() => {
        selectedDeviceIdsRef.current = new Set(selectedDevices.map((device) => device.id));
        syncSelectedDeviceVisualsRef.current?.();
        syncBoneDirectionGizmoRef.current?.();
    }, [selectedDevices]);

    useEffect(() => {
        activeToolRef.current = activeTool;
        if (activeTool !== "delete" && hoverPreviewGroupRef.current) {
            hoverPreviewGroupRef.current.clear();
            hoverPreviewGroupRef.current.visible = false;
        }
        if (activeTool !== "build") {
            clearPlacementPreviewRef.current?.();
        }
        syncBoneDirectionGizmoRef.current?.();
    }, [activeTool]);

    useEffect(() => {
        if (activeTool === "delete") return;
        setPendingDeleteConfirmation(null);
    }, [activeTool]);

    useEffect(() => {
        const previousSnapshot = historySnapshotRef.current;
        if (!sceneData) {
            undoStackRef.current = [];
            redoStackRef.current = [];
            historySnapshotRef.current = null;
            latestSceneRef.current = null;
            void syncSceneRenderRef.current?.();
            syncBoneDirectionGizmoRef.current?.();
            return;
        }

        const alreadySyncedScene = latestSceneRef.current === sceneData;

        if (skipHistoryPushRef.current) {
            skipHistoryPushRef.current = false;
        } else if (previousSnapshot && previousSnapshot !== sceneData) {
            undoStackRef.current.push(previousSnapshot);
            if (undoStackRef.current.length > HISTORY_LIMIT) {
                undoStackRef.current.splice(0, undoStackRef.current.length - HISTORY_LIMIT);
            }
            redoStackRef.current = [];
        }

        historySnapshotRef.current = sceneData;
        latestSceneRef.current = sceneData;
        if (!alreadySyncedScene) {
            void syncSceneRenderRef.current?.();
        }
        syncBoneDirectionGizmoRef.current?.();
    }, [sceneData]);

    useEffect(() => {
        saveSceneRef.current = saveScene;
    }, [saveScene]);

    useEffect(() => {
        applyEditorLightsRef.current?.(editorLightLevel);
    }, [editorLightLevel]);

    useEffect(() => {
        const mount = mountRef.current;
        if (!mount) return;
        const gizmo = gizmoRef.current;
        if (!gizmo) return;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color("#060b13");
        scene.fog = new THREE.Fog("#060b13", 96, 260);

        const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
        camera.position.set(20, 10, 0);

        const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        renderer.domElement.style.touchAction = "none";
        mount.appendChild(renderer.domElement);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = false;
        controls.target.set(0, 0.75, 0);
        controls.minDistance = 2;
        controls.maxDistance = 300;
        controls.minPolarAngle = 0.01;
        controls.maxPolarAngle = Math.PI - 0.01;
        controls.update();

        const ambient = new THREE.AmbientLight("#9cbbe1", AMBIENT_BASE_INTENSITY);
        scene.add(ambient);

        const keyLight = new THREE.DirectionalLight("#ffffff", KEY_LIGHT_BASE_INTENSITY);
        keyLight.position.set(15, 20, 8);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight("#4f7eff", FILL_LIGHT_BASE_INTENSITY);
        fillLight.position.set(-10, 8, -14);
        scene.add(fillLight);

        const applyEditorLights = (level: number) => {
            const factor = getEditorLightFactor(level);
            ambient.intensity = AMBIENT_BASE_INTENSITY * factor;
            keyLight.intensity = KEY_LIGHT_BASE_INTENSITY * factor;
            fillLight.intensity = FILL_LIGHT_BASE_INTENSITY * factor;
        };
        applyEditorLightsRef.current = applyEditorLights;
        applyEditorLights(editorLightLevel);
        const worldGrid = new THREE.GridHelper(
            WORLD_GRID_SIZE,
            WORLD_GRID_DIVISIONS,
            new THREE.Color("#223147"),
            new THREE.Color("#172132"),
        );
        worldGrid.position.y = -0.002;
        setGridOpacity(worldGrid, editMode ? GRID_OPACITY_EDIT : GRID_OPACITY_VIEW);
        worldGridRef.current = worldGrid;
        scene.add(worldGrid);

        const chunkGridGroup = new THREE.Group();
        chunkGridGroupRef.current = chunkGridGroup;
        scene.add(chunkGridGroup);

        const axisGroup = new THREE.Group();
        const axisY = 0.01;
        const axisXGeometry = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, axisY, 0),
            new THREE.Vector3(5, axisY, 0),
        ]);
        const axisZGeometry = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(0, axisY, 0),
            new THREE.Vector3(0, axisY, 5),
        ]);
        const axisXMaterial = new THREE.LineBasicMaterial({ color: "#d73a49" });
        const axisZMaterial = new THREE.LineBasicMaterial({ color: "#3b82f6" });
        axisGroup.add(new THREE.Line(axisXGeometry, axisXMaterial));
        axisGroup.add(new THREE.Line(axisZGeometry, axisZMaterial));
        axisGroup.visible = editMode;
        axisGroupRef.current = axisGroup;
        scene.add(axisGroup);

        const buildAxisGuideGroup = new THREE.Group();
        buildAxisGuideGroup.visible = false;
        buildAxisGuideGroup.renderOrder = 1000;
        buildAxisGuideGroupRef.current = buildAxisGuideGroup;
        scene.add(buildAxisGuideGroup);

        const axisGuideLength = 0.7;
        const axisGuideHeadLength = 0.25;
        const axisGuideHeadWidth = 0.16;
        const createAxisGuide = (direction: THREE.Vector3, color: THREE.ColorRepresentation) => {
            const guide = new THREE.ArrowHelper(
                direction,
                new THREE.Vector3(0, 0, 0),
                axisGuideLength,
                color,
                axisGuideHeadLength,
                axisGuideHeadWidth,
            );
            const materials = [guide.line.material, guide.cone.material].flatMap((material) =>
                Array.isArray(material) ? material : [material],
            );
            materials.forEach((material) => {
                material.depthTest = false;
                material.transparent = true;
                material.opacity = 0.95;
                material.needsUpdate = true;
            });
            guide.line.renderOrder = 1000;
            guide.cone.renderOrder = 1000;
            return guide;
        };
        const axisGuides: Record<BuildAxis, { positive: THREE.ArrowHelper; negative: THREE.ArrowHelper }> = {
            x: {
                positive: createAxisGuide(new THREE.Vector3(1, 0, 0), "#7f8ca0"),
                negative: createAxisGuide(new THREE.Vector3(-1, 0, 0), "#7f8ca0"),
            },
            y: {
                positive: createAxisGuide(new THREE.Vector3(0, 1, 0), "#7f8ca0"),
                negative: createAxisGuide(new THREE.Vector3(0, -1, 0), "#7f8ca0"),
            },
            z: {
                positive: createAxisGuide(new THREE.Vector3(0, 0, 1), "#7f8ca0"),
                negative: createAxisGuide(new THREE.Vector3(0, 0, -1), "#7f8ca0"),
            },
        };
        const axisGuideActiveColors: Record<BuildAxis, THREE.Color> = {
            x: new THREE.Color("#ef4444"),
            y: new THREE.Color("#22c55e"),
            z: new THREE.Color("#3b82f6"),
        };
        const axisGuideInactiveColor = new THREE.Color("#7f8ca0");
        (Object.values(axisGuides)).forEach((guide) => {
            buildAxisGuideGroup.add(guide.positive);
            buildAxisGuideGroup.add(guide.negative);
        });

        const placementPlane = new THREE.Mesh(
            new THREE.PlaneGeometry(1024, 1024),
            new THREE.MeshBasicMaterial({
                transparent: true,
                opacity: 0,
                side: THREE.DoubleSide,
                depthWrite: false,
            }),
        );
        placementPlane.rotation.x = -Math.PI / 2;
        placementPlane.position.y = 0;
        scene.add(placementPlane);

        const placementGroup = new THREE.Group();
        scene.add(placementGroup);
        const selectedDeviceOutlineGroup = new THREE.Group();
        selectedDeviceOutlineGroup.visible = false;
        selectedDeviceOutlineGroup.renderOrder = 998;
        scene.add(selectedDeviceOutlineGroup);
        const collisionGroup = new THREE.Group();
        scene.add(collisionGroup);
        const colliderGeometry = new THREE.BoxGeometry(BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
        const colliderMaterial = new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false,
            depthTest: false,
        });
        colliderMaterial.colorWrite = false;
        const hoverBoxGeometry = new THREE.EdgesGeometry(colliderGeometry);
        const hoverBoxMaterial = new THREE.LineBasicMaterial({
            color: "#ef4444",
            transparent: true,
            opacity: 0.95,
            depthTest: false,
        });
        const hoverPreviewGroup = new THREE.Group();
        hoverPreviewGroup.visible = false;
        hoverPreviewGroup.renderOrder = 999;
        hoverPreviewGroupRef.current = hoverPreviewGroup;
        scene.add(hoverPreviewGroup);
        const placementPreviewGroup = new THREE.Group();
        placementPreviewGroup.visible = false;
        placementPreviewGroupRef.current = placementPreviewGroup;
        scene.add(placementPreviewGroup);
        const boneDirectionGizmoGroup = new THREE.Group();
        boneDirectionGizmoGroup.visible = false;
        boneDirectionGizmoGroup.renderOrder = 1001;
        scene.add(boneDirectionGizmoGroup);
        const boneDirectionRingGeometry = new THREE.TorusGeometry(
            BONE_DIRECTION_RING_RADIUS,
            BONE_DIRECTION_RING_TUBE_RADIUS,
            12,
            72,
        );
        const boneDirectionRingHitGeometry = new THREE.TorusGeometry(
            BONE_DIRECTION_RING_HIT_RADIUS,
            BONE_DIRECTION_RING_HIT_TUBE_RADIUS,
            12,
            72,
        );
        const boneDirectionRingMaterial = new THREE.MeshBasicMaterial({
            color: "#ff3b5d",
            transparent: true,
            opacity: 0.95,
            depthTest: false,
            depthWrite: false,
        });
        const boneDirectionRingHitMaterial = new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthTest: false,
            depthWrite: false,
        });
        boneDirectionRingHitMaterial.colorWrite = false;
        const boneDirectionRingHitArea = new THREE.Mesh(boneDirectionRingHitGeometry, boneDirectionRingHitMaterial);
        boneDirectionRingHitArea.renderOrder = 1000;
        boneDirectionGizmoGroup.add(boneDirectionRingHitArea);
        const boneDirectionRing = new THREE.Mesh(boneDirectionRingGeometry, boneDirectionRingMaterial);
        boneDirectionRing.renderOrder = 1001;
        boneDirectionGizmoGroup.add(boneDirectionRing);
        const boneDirectionLineMaterial = new THREE.LineBasicMaterial({
            color: "#ffffff",
            transparent: true,
            opacity: 0.95,
            depthTest: false,
            depthWrite: false,
        });
        const boneDirectionLineGroup = new THREE.Group();
        boneDirectionLineGroup.visible = false;
        boneDirectionLineGroup.renderOrder = 1002;
        boneDirectionGizmoGroup.add(boneDirectionLineGroup);
        const boneDirectionLineEntries: { line: THREE.Line; positions: THREE.BufferAttribute }[] = [];

        let disposed = false;
        let renderRevision = 0;
        let placementPreviewRevision = 0;
        let placementPreviewKey: string | null = null;
        type RenderedInstructionEntry = {
            signature: string;
            object: THREE.Object3D;
            controller: DeviceController | null;
        };
        const renderedInstructionEntries = new Map<string, RenderedInstructionEntry>();
        const colliderByEntityId = new Map<string, THREE.Mesh>();
        const chunkGridByKey = new Map<string, THREE.GridHelper>();
        let highlightedEntityIds = new Set<string>();
        let cachedEntityLookupsScene: SceneData | null = null;
        let cachedEntityLookups: { entityIdByKey: Map<string, string>; modelIdByEntityId: Map<string, string> } | null = null;
        let cachedDeleteCascadeScene: SceneData | null = null;
        let cachedDeleteCascadeContext: FloatingSupportContext | null = null;
        let cachedDeleteCascadeFloatingBefore: Set<string> | null = null;
        let cachedDeleteCascadeFloatingAfterByRemoved = new Map<string, Set<string>>();
        let deferredDisposeTimer: number | null = null;
        const deferredObjectDisposals: THREE.Object3D[] = [];
        const deferredControllerDisposals: Array<DeviceController | null> = [];

        const disposeDeviceController = (controller: DeviceController | null | undefined) => {
            if (!controller) return;
            try {
                controller.dispose();
            } catch (error) {
                console.warn("failed to dispose device controller", error);
            }
        };

        const processDeferredDisposals = () => {
            deferredDisposeTimer = null;
            const batchSize = 1;
            for (let index = 0; index < batchSize; index += 1) {
                const object = deferredObjectDisposals.shift();
                const controller = deferredControllerDisposals.shift();
                if (!object && !controller) break;
                if (object) {
                    disposeObjectTree(object);
                }
                disposeDeviceController(controller);
            }
            if (deferredObjectDisposals.length > 0 || deferredControllerDisposals.length > 0) {
                deferredDisposeTimer = window.setTimeout(processDeferredDisposals, 0);
            }
        };

        const queueDeferredDisposal = (object: THREE.Object3D, controller: DeviceController | null) => {
            deferredObjectDisposals.push(object);
            deferredControllerDisposals.push(controller);
            if (deferredDisposeTimer != null) return;
            deferredDisposeTimer = window.setTimeout(processDeferredDisposals, 0);
        };

        const flushDeferredDisposals = () => {
            if (deferredDisposeTimer != null) {
                clearTimeout(deferredDisposeTimer);
                deferredDisposeTimer = null;
            }
            while (deferredObjectDisposals.length > 0 || deferredControllerDisposals.length > 0) {
                const object = deferredObjectDisposals.shift();
                const controller = deferredControllerDisposals.shift();
                if (object) {
                    disposeObjectTree(object);
                }
                disposeDeviceController(controller);
            }
        };

        const removeRenderedInstruction = (instructionId: string) => {
            const entry = renderedInstructionEntries.get(instructionId);
            if (!entry) return;
            renderedInstructionEntries.delete(instructionId);
            placementGroup.remove(entry.object);
            queueDeferredDisposal(entry.object, entry.controller);
        };

        const clearRenderedInstructions = () => {
            const instructionIds = [...renderedInstructionEntries.keys()];
            instructionIds.forEach((instructionId) => {
                removeRenderedInstruction(instructionId);
            });
        };

        const removeCollider = (entityId: string) => {
            const collider = colliderByEntityId.get(entityId);
            if (!collider) return;
            colliderByEntityId.delete(entityId);
            collisionGroup.remove(collider);
        };

        const clearColliders = () => {
            const entityIds = [...colliderByEntityId.keys()];
            entityIds.forEach((entityId) => {
                removeCollider(entityId);
            });
        };

        const clearSelectedDeviceOutlinePreview = () => {
            const outlines = [...selectedDeviceOutlineGroup.children];
            outlines.forEach((outline) => {
                selectedDeviceOutlineGroup.remove(outline);
                disposeObjectTree(outline);
            });
            selectedDeviceOutlineGroup.visible = false;
        };

        const withDrawableMaterials = (
            root: THREE.Object3D,
            callback: (material: THREE.Material) => void,
        ) => {
            root.traverse((node) => {
                const isDrawableNode =
                    node instanceof THREE.Mesh ||
                    node instanceof THREE.Line ||
                    node instanceof THREE.Points;
                if (!isDrawableNode) return;
                const materials = Array.isArray(node.material) ? node.material : [node.material];
                materials.forEach((material) => callback(material));
            });
        };

        const restoreSelectedMaterialState = (material: THREE.Material) => {
            const data = material.userData as Record<string, unknown>;
            const state = data[SELECTED_DEVICE_MATERIAL_STATE_KEY] as SelectedDeviceMaterialState | undefined;
            if (!state) return;
            material.transparent = state.transparent;
            material.opacity = state.opacity;
            material.depthWrite = state.depthWrite;
            material.needsUpdate = true;
            delete data[SELECTED_DEVICE_MATERIAL_STATE_KEY];
        };

        const applySelectedMaterialState = (material: THREE.Material) => {
            const data = material.userData as Record<string, unknown>;
            const existingState = data[SELECTED_DEVICE_MATERIAL_STATE_KEY] as SelectedDeviceMaterialState | undefined;
            const baseState = existingState ?? {
                transparent: material.transparent,
                opacity: material.opacity,
                depthWrite: material.depthWrite,
            };
            data[SELECTED_DEVICE_MATERIAL_STATE_KEY] = baseState;
            material.transparent = true;
            material.opacity = Math.min(baseState.opacity, SELECTED_DEVICE_OPACITY);
            material.depthWrite = false;
            material.needsUpdate = true;
        };

        const syncSelectedDeviceVisuals = () => {
            highlightedEntityIds.forEach((entityId) => {
                const object = placementGroup.children.find((child) => child.userData.entityId === entityId);
                if (!object) return;
                withDrawableMaterials(object, (material) => {
                    restoreSelectedMaterialState(material);
                });
            });
            clearSelectedDeviceOutlinePreview();

            if (!editModeRef.current) {
                highlightedEntityIds = new Set<string>();
                return;
            }

            const selectedIds = selectedDeviceIdsRef.current;
            if (selectedIds.size === 0) {
                highlightedEntityIds = new Set<string>();
                return;
            }

            const nextHighlightedEntityIds = new Set<string>();

            placementGroup.children.forEach((object) => {
                const entityId = object.userData.entityId as string | undefined;
                if (!entityId || !entityId.startsWith("device:")) return;
                const deviceId = entityId.slice("device:".length);
                if (!deviceId || !selectedIds.has(deviceId)) return;
                nextHighlightedEntityIds.add(entityId);
                const gridPosition = object.userData.gridPosition as GridPosition | undefined;
                if (!gridPosition) return;

                withDrawableMaterials(object, (material) => {
                    applySelectedMaterialState(material);
                });

                const outlineGeometry = new THREE.EdgesGeometry(colliderGeometry);
                const outlineMaterial = new THREE.LineBasicMaterial({
                    color: "#ffffff",
                    transparent: true,
                    opacity: SELECTED_DEVICE_OUTLINE_OPACITY,
                    depthTest: false,
                });
                const outline = new THREE.LineSegments(outlineGeometry, outlineMaterial);
                outline.renderOrder = 998;
                outline.position.set(
                    gridPosition.x + BLOCK_SIZE / 2,
                    gridPosition.y + BLOCK_SIZE / 2,
                    gridPosition.z + BLOCK_SIZE / 2,
                );
                selectedDeviceOutlineGroup.add(outline);
            });
            highlightedEntityIds = nextHighlightedEntityIds;
            selectedDeviceOutlineGroup.visible = selectedDeviceOutlineGroup.children.length > 0;
        };

        syncSelectedDeviceVisualsRef.current = syncSelectedDeviceVisuals;

        const boneDirectionRingNormal = new THREE.Vector3(0, 0, 1);
        const boneDirectionAxisBasis = new THREE.Vector3(1, 0, 0);
        const boneDirectionAnchorWorld = new THREE.Vector3();
        const boneDirectionAxisWorld = new THREE.Vector3();
        const boneDirectionAimWorld = new THREE.Vector3();
        const boneDirectionRayWorld = new THREE.Vector3();
        const boneDirectionQuaternionWorld = new THREE.Quaternion();
        const boneDirectionLineEnd = new THREE.Vector3();
        const boneDirectionPlaneHit = new THREE.Vector3();
        const boneDirectionCross = new THREE.Vector3();
        const boneDirectionRingQuaternion = new THREE.Quaternion();
        type BoneDirectionPreviewBase = {
            anchorWorld: THREE.Vector3;
            axisWorld: THREE.Vector3;
            startRayDirectionWorld: THREE.Vector3;
        };
        let boneDirectionDragState: {
            deviceIds: string[];
            anchorWorld: THREE.Vector3;
            axisWorld: THREE.Vector3;
            plane: THREE.Plane;
            startVectorWorld: THREE.Vector3;
            startRayDirectionWorld: THREE.Vector3;
            previewBases: BoneDirectionPreviewBase[];
            startBoneDirectionById: Map<string, number>;
            deltaDegrees: number;
        } | null = null;

        const findAimBoneForBoneDirection = (root: THREE.Object3D): THREE.Bone | null => {
            let skeletonBone: THREE.Bone | null = null;
            root.traverse((child) => {
                if (skeletonBone || !(child instanceof THREE.SkinnedMesh)) return;
                const candidate = child.skeleton.bones.find((bone) => !bone.name.toLowerCase().endsWith("_end"));
                if (candidate) {
                    skeletonBone = candidate;
                }
            });
            if (skeletonBone) return skeletonBone;

            let fallback: THREE.Bone | null = null;
            root.traverse((child) => {
                if (!(child instanceof THREE.Bone)) return;
                if (child.name.toLowerCase().endsWith("_end")) return;
                if (!fallback) fallback = child;
            });
            return fallback;
        };

        const getBoneDirectionAimAxisLocal = (bone: THREE.Bone): THREE.Vector3 => {
            const nextBone = bone.children.find((child) =>
                child instanceof THREE.Bone && !child.name.toLowerCase().endsWith("_end"),
            ) as THREE.Bone | undefined;
            if (nextBone) {
                const axis = nextBone.position.clone();
                if (axis.lengthSq() > 1e-8) return axis.normalize();
            }
            const fallbackEnd = bone.children.find((child) => child instanceof THREE.Bone) as THREE.Bone | undefined;
            if (fallbackEnd) {
                const axis = fallbackEnd.position.clone();
                if (axis.lengthSq() > 1e-8) return axis.normalize();
            }
            return new THREE.Vector3(0, 1, 0);
        };

        const ensureBoneDirectionLineCount = (count: number) => {
            while (boneDirectionLineEntries.length < count) {
                const geometry = new THREE.BufferGeometry().setFromPoints([
                    new THREE.Vector3(0, 0, 0),
                    new THREE.Vector3(0, 0, BONE_DIRECTION_LINE_LENGTH),
                ]);
                const positions = geometry.getAttribute("position") as THREE.BufferAttribute;
                const line = new THREE.Line(geometry, boneDirectionLineMaterial);
                line.visible = false;
                line.renderOrder = 1002;
                boneDirectionLineEntries.push({ line, positions });
                boneDirectionLineGroup.add(line);
            }

            while (boneDirectionLineEntries.length > count) {
                const entry = boneDirectionLineEntries.pop();
                if (!entry) break;
                boneDirectionLineGroup.remove(entry.line);
                entry.line.geometry.dispose();
            }
        };

        const hideBoneDirectionLines = () => {
            boneDirectionLineGroup.visible = false;
            boneDirectionLineEntries.forEach((entry) => {
                entry.line.visible = false;
            });
        };

        const setBoneDirectionLine = (index: number, origin: THREE.Vector3, direction: THREE.Vector3): boolean => {
            const entry = boneDirectionLineEntries[index];
            if (!entry) return false;
            if (direction.lengthSq() <= 1e-8) {
                entry.line.visible = false;
                return false;
            }
            boneDirectionLineEnd.copy(direction).normalize().multiplyScalar(BONE_DIRECTION_LINE_LENGTH).add(origin);
            entry.positions.setXYZ(0, origin.x, origin.y, origin.z);
            entry.positions.setXYZ(1, boneDirectionLineEnd.x, boneDirectionLineEnd.y, boneDirectionLineEnd.z);
            entry.positions.needsUpdate = true;
            entry.line.geometry.computeBoundingSphere();
            entry.line.visible = true;
            return true;
        };

        const setBoneDirectionLines = (lines: readonly { origin: THREE.Vector3; direction: THREE.Vector3 }[]) => {
            ensureBoneDirectionLineCount(lines.length);
            let visibleLineCount = 0;
            lines.forEach((line, index) => {
                if (setBoneDirectionLine(index, line.origin, line.direction)) {
                    visibleLineCount += 1;
                }
            });
            boneDirectionLineGroup.visible = visibleLineCount > 0;
        };

        const hideBoneDirectionGizmo = () => {
            boneDirectionGizmoGroup.visible = false;
            hideBoneDirectionLines();
        };

        const getSelectedBoneDirectionDevices = (): SceneDevice[] | null => {
            const currentScene = latestSceneRef.current;
            if (!currentScene) return null;
            const selectedIds = [...selectedDeviceIdsRef.current];
            if (selectedIds.length === 0) return null;
            const selectedDevices: SceneDevice[] = [];
            for (const selectedId of selectedIds) {
                const device = currentScene.devices.find((entry) => entry.id === selectedId);
                if (!device) return null;
                if (!supportsBoneDirectionForModel(device.device_model)) continue;
                selectedDevices.push(device);
            }
            if (selectedDevices.length === 0) return null;
            return selectedDevices;
        };

        const syncBoneDirectionGizmo = () => {
            if (boneDirectionDragState) return;
            if (!editModeRef.current || activeToolRef.current !== "select") {
                hideBoneDirectionGizmo();
                return;
            }

            const selectedBoneDirectionDevices = getSelectedBoneDirectionDevices();
            if (!selectedBoneDirectionDevices || selectedBoneDirectionDevices.length === 0) {
                hideBoneDirectionGizmo();
                return;
            }
            const anchorDevice = selectedBoneDirectionDevices[0];
            if (!anchorDevice) {
                hideBoneDirectionGizmo();
                return;
            }

            const entityId = `device:${anchorDevice.id}`;
            const selectedObject = placementGroup.children.find((node) => node.userData.entityId === entityId);
            if (!selectedObject) {
                hideBoneDirectionGizmo();
                return;
            }

            const aimBone = findAimBoneForBoneDirection(selectedObject);
            if (!aimBone) {
                hideBoneDirectionGizmo();
                return;
            }
            aimBone.getWorldPosition(boneDirectionAnchorWorld);
            aimBone.getWorldQuaternion(boneDirectionQuaternionWorld);
            boneDirectionAxisWorld.copy(boneDirectionAxisBasis).applyQuaternion(boneDirectionQuaternionWorld).normalize();
            if (boneDirectionAxisWorld.lengthSq() <= 1e-8) {
                hideBoneDirectionGizmo();
                return;
            }

            boneDirectionGizmoGroup.visible = true;
            hideBoneDirectionLines();
            boneDirectionRingHitArea.position.copy(boneDirectionAnchorWorld);
            boneDirectionRing.position.copy(boneDirectionAnchorWorld);
            boneDirectionRingQuaternion.setFromUnitVectors(boneDirectionRingNormal, boneDirectionAxisWorld);
            boneDirectionRingHitArea.quaternion.copy(boneDirectionRingQuaternion);
            boneDirectionRing.quaternion.copy(boneDirectionRingQuaternion);
        };
        syncBoneDirectionGizmoRef.current = syncBoneDirectionGizmo;

        const queueUpdateBoneDirectionXBatch = (updatesByDeviceId: Map<string, number>) => {
            if (updatesByDeviceId.size === 0) return;
            saveQueueRef.current = saveQueueRef.current
                .then(async () => {
                    const currentScene = latestSceneRef.current;
                    if (!currentScene) return;

                    let changed = false;
                    const nextDevices = currentScene.devices.map((device) => {
                        const rawNext = updatesByDeviceId.get(device.id);
                        if (rawNext === undefined) return device;
                        const nextValue = normalizeBoneDirectionAngle(rawNext);
                        const previousValue = normalizeBoneDirectionAngle(device.properties.bone_direction_x ?? 0);
                        if (Math.abs(previousValue - nextValue) < 1e-4) return device;
                        changed = true;
                        return {
                            ...device,
                            properties: {
                                ...device.properties,
                                bone_direction_x: nextValue,
                            },
                        };
                    });
                    if (!changed) return;

                    const nextScene: SceneData = {
                        ...currentScene,
                        devices: nextDevices,
                    };
                    latestSceneRef.current = nextScene;
                    void syncSceneRenderRef.current?.();
                    await saveSceneRef.current(nextScene);
                })
                .catch((error) => {
                    console.warn("failed to queue bone direction batch update", error);
                });
        };

        const clearSceneGroups = () => {
            clearRenderedInstructions();
            clearColliders();
            clearSelectedDeviceOutlinePreview();
            highlightedEntityIds = new Set<string>();
        };

        const createChunkGrid = (chunkX: number, chunkZ: number): THREE.GridHelper => {
            const grid = new THREE.GridHelper(
                MAIN_GRID_SIZE,
                MAIN_GRID_SIZE,
                new THREE.Color("#334a6a"),
                new THREE.Color("#26354d"),
            );
            grid.position.set(chunkX * MAIN_GRID_SIZE, 0.001, chunkZ * MAIN_GRID_SIZE);
            setGridOpacity(grid, editModeRef.current ? GRID_OPACITY_EDIT : GRID_OPACITY_VIEW);
            return grid;
        };

        const clearChunkGrids = () => {
            const chunkGroup = chunkGridGroupRef.current;
            if (!chunkGroup) return;
            [...chunkGridByKey.values()].forEach((grid) => {
                chunkGroup.remove(grid);
                grid.geometry.dispose();
                disposeMaterial(grid.material);
            });
            chunkGridByKey.clear();
        };

        const syncChunkGrids = (renderables: SceneRenderable[]) => {
            const chunkGroup = chunkGridGroupRef.current;
            if (!chunkGroup) return;

            const chunkKeys = new Set<string>(["0,0"]);
            renderables.forEach((entity) => {
                chunkKeys.add(toChunkKey(entity.position));
            });

            [...chunkGridByKey.keys()].forEach((key) => {
                if (chunkKeys.has(key)) return;
                const grid = chunkGridByKey.get(key);
                if (!grid) return;
                chunkGroup.remove(grid);
                grid.geometry.dispose();
                disposeMaterial(grid.material);
                chunkGridByKey.delete(key);
            });

            chunkKeys.forEach((key) => {
                if (chunkGridByKey.has(key)) return;
                const parsed = parseChunkKey(key);
                if (!parsed) return;
                const grid = createChunkGrid(parsed.chunkX, parsed.chunkZ);
                chunkGroup.add(grid);
                chunkGridByKey.set(key, grid);
            });
        };

        const clearDeleteHoverPreview = () => {
            if (!hoverPreviewGroupRef.current) return;
            hoverPreviewGroupRef.current.clear();
            hoverPreviewGroupRef.current.visible = false;
        };

        const clearBuildAxisGuidePreview = () => {
            if (!buildAxisGuideGroupRef.current) return;
            buildAxisGuideGroupRef.current.visible = false;
        };

        const updateBuildAxisGuidePreview = (anchor: GridPosition, modelId: string) => {
            const guideGroup = buildAxisGuideGroupRef.current;
            const guideAxes = getGuideAxesForModel(modelId);
            if (!guideGroup || guideAxes.length === 0 || !editModeRef.current) {
                clearBuildAxisGuidePreview();
                return;
            }

            const activeAxis = coerceBuildAxis(modelId, buildAxisRef.current);
            const isAreaModel = isAreaDragModel(modelId);
            const allowedAxisSet = new Set<BuildAxis>(guideAxes);
            (Object.keys(axisGuides) as BuildAxis[]).forEach((axis) => {
                const guide = axisGuides[axis];
                const visible = allowedAxisSet.has(axis);
                guide.positive.visible = visible;
                guide.negative.visible = visible;
                const color = isAreaModel || axis === activeAxis
                    ? axisGuideActiveColors[axis]
                    : axisGuideInactiveColor;
                guide.positive.setColor(color);
                guide.negative.setColor(color);
            });

            guideGroup.position.set(
                anchor.x + BLOCK_SIZE / 2,
                anchor.y + BLOCK_SIZE / 2,
                anchor.z + BLOCK_SIZE / 2,
            );
            guideGroup.visible = true;
        };

        const clearPlacementPreview = () => {
            placementPreviewRevision += 1;
            placementPreviewKey = null;
            const previewGroup = placementPreviewGroupRef.current;
            if (!previewGroup) return;
            const children = [...previewGroup.children];
            children.forEach((child) => {
                previewGroup.remove(child);
                disposeObjectTree(child);
            });
            previewGroup.visible = false;
            clearBuildAxisGuidePreview();
        };
        clearPlacementPreviewRef.current = clearPlacementPreview;

        const applyPlacementPreviewOpacity = (
            root: THREE.Object3D,
            options?: { preserveOpacity?: boolean },
        ) => {
            const preserveOpacity = options?.preserveOpacity === true;
            root.traverse((node) => {
                const isDrawableNode =
                    node instanceof THREE.Mesh ||
                    node instanceof THREE.Line ||
                    node instanceof THREE.Points;
                if (!isDrawableNode) return;
                node.frustumCulled = false;
                const materials = Array.isArray(node.material) ? node.material : [node.material];
                materials.forEach((material) => {
                    const sourceOpacity = Number.isFinite(material.opacity) ? material.opacity : 1;
                    const baseOpacity = sourceOpacity <= 1e-4 ? 1 : sourceOpacity;
                    const previewMaterial = material as THREE.Material & {
                        alphaMap?: THREE.Texture | null;
                        alphaTest?: number;
                        side?: THREE.Side;
                    };
                    if ("alphaMap" in previewMaterial) {
                        previewMaterial.alphaMap = null;
                    }
                    if ("alphaTest" in previewMaterial) {
                        previewMaterial.alphaTest = 0;
                    }
                    const previewOpacity = preserveOpacity ? baseOpacity : Math.min(baseOpacity, PREVIEW_OPACITY);
                    material.transparent = preserveOpacity ? previewOpacity < 1 : true;
                    material.opacity = previewOpacity;
                    material.depthWrite = false;
                    material.depthTest = false;
                    if ("side" in previewMaterial) {
                        previewMaterial.side = THREE.DoubleSide;
                    }
                    material.needsUpdate = true;
                });
            });
        };

        const renderDeleteHoverPreview = (entityIds: Set<string>) => {
            if (!hoverPreviewGroupRef.current) return;
            hoverPreviewGroupRef.current.clear();
            if (entityIds.size === 0) {
                hoverPreviewGroupRef.current.visible = false;
                return;
            }

            const currentScene = latestSceneRef.current;
            if (!currentScene) {
                hoverPreviewGroupRef.current.visible = false;
                return;
            }

            const positionById = new Map(
                extractRenderableSceneItems(currentScene).map((entity) => [entity.id, entity.position]),
            );
            entityIds.forEach((id) => {
                const position = positionById.get(id);
                if (!position) return;
                const outline = new THREE.LineSegments(hoverBoxGeometry, hoverBoxMaterial);
                outline.renderOrder = 999;
                outline.position.set(
                    position.x + BLOCK_SIZE / 2,
                    position.y + BLOCK_SIZE / 2,
                    position.z + BLOCK_SIZE / 2,
                );
                hoverPreviewGroupRef.current?.add(outline);
            });
            hoverPreviewGroupRef.current.visible = hoverPreviewGroupRef.current.children.length > 0;
        };

        const syncSceneRender = async () => {
            if (disposed) return;
            const revision = ++renderRevision;
            const currentScene = latestSceneRef.current;
            if (!currentScene) {
                clearSceneGroups();
                syncChunkGrids([]);
                return;
            }

            const renderables = extractRenderableSceneItems(currentScene);
            syncChunkGrids(renderables);
            const renderInstructions = buildSceneRenderInstructions(renderables);
            const nextInstructionIds = new Set(renderInstructions.map((instruction) => instruction.id));
            [...renderedInstructionEntries.keys()].forEach((instructionId) => {
                if (nextInstructionIds.has(instructionId)) return;
                removeRenderedInstruction(instructionId);
            });

            const nextEntityIds = new Set(renderables.map((entity) => entity.id));
            [...colliderByEntityId.keys()].forEach((entityId) => {
                if (nextEntityIds.has(entityId)) return;
                removeCollider(entityId);
            });

            renderables.forEach((entity) => {
                const collider = colliderByEntityId.get(entity.id);
                if (!collider) {
                    const nextCollider = new THREE.Mesh(colliderGeometry, colliderMaterial);
                    nextCollider.position.set(
                        entity.position.x + BLOCK_SIZE / 2,
                        entity.position.y + BLOCK_SIZE / 2,
                        entity.position.z + BLOCK_SIZE / 2,
                    );
                    nextCollider.userData.gridPosition = { ...entity.position };
                    nextCollider.userData.entityId = entity.id;
                    collisionGroup.add(nextCollider);
                    colliderByEntityId.set(entity.id, nextCollider);
                    return;
                }

                const previousPosition = collider.userData.gridPosition as GridPosition | undefined;
                if (
                    !previousPosition ||
                    previousPosition.x !== entity.position.x ||
                    previousPosition.y !== entity.position.y ||
                    previousPosition.z !== entity.position.z
                ) {
                    collider.position.set(
                        entity.position.x + BLOCK_SIZE / 2,
                        entity.position.y + BLOCK_SIZE / 2,
                        entity.position.z + BLOCK_SIZE / 2,
                    );
                    collider.userData.gridPosition = { ...entity.position };
                }
                collider.userData.entityId = entity.id;
            });

            const stagedInstructionEntries: Array<{
                id: string;
                signature: string;
                object: THREE.Object3D;
                controller: DeviceController | null;
            }> = [];

            for (const instruction of renderInstructions) {
                const nextSignature = buildRenderInstructionSignature(instruction);
                const currentEntry = renderedInstructionEntries.get(instruction.id);
                if (currentEntry && currentEntry.signature === nextSignature) continue;

                const DeviceClass = getDeviceModelById(instruction.modelId);
                if (!DeviceClass) continue;
                try {
                    const object = await DeviceClass.render(instruction.context);
                    object.userData.gridPosition = { ...instruction.context.position };
                    object.userData.entityId = instruction.id;

                    let controllerHandle: DeviceController | null = null;
                    const controllerContext = DeviceClass.createControllerContext(
                        object,
                        instruction.modelId,
                        instruction.id,
                        instruction.context,
                    );
                    try {
                        const controller = DeviceClass.controller(controllerContext);
                        if (controller) {
                            controllerHandle = {
                                dispose: () => {
                                    try {
                                        controller.dispose();
                                    } finally {
                                        controllerContext.channels.dispose();
                                    }
                                },
                            };
                        } else {
                            controllerContext.channels.dispose();
                        }
                    } catch (error) {
                        controllerContext.channels.dispose();
                        console.warn("failed to initialize device controller", instruction.modelId, error);
                    }

                    stagedInstructionEntries.push({
                        id: instruction.id,
                        signature: nextSignature,
                        object,
                        controller: controllerHandle,
                    });
                } catch (error) {
                    console.warn("failed to render scene item", instruction.modelId, error);
                }
            }

            if (disposed || revision !== renderRevision) {
                stagedInstructionEntries.forEach((entry) => {
                    queueDeferredDisposal(entry.object, entry.controller);
                });
                return;
            }

            stagedInstructionEntries.forEach((entry) => {
                removeRenderedInstruction(entry.id);
                placementGroup.add(entry.object);
                renderedInstructionEntries.set(entry.id, {
                    signature: entry.signature,
                    object: entry.object,
                    controller: entry.controller,
                });
            });

            syncSelectedDeviceVisuals();
            syncBoneDirectionGizmo();
        };

        syncSceneRenderRef.current = syncSceneRender;
        void syncSceneRender();

        const queuePlaceSceneItems = (positions: GridPosition[]) => {
            if (positions.length === 0) return;
            const selectedModel = buildingRef.current;
            if (!selectedModel) return;

            saveQueueRef.current = saveQueueRef.current
                .then(async () => {
                    const currentScene = latestSceneRef.current;
                    const activeModel = buildingRef.current;
                    if (!currentScene || !activeModel) return;

                    const occupiedKeys = getOccupiedKeySet(currentScene);
                    const usedKeys = new Set<string>();
                    const accepted: GridPosition[] = [];
                    const isFloorModel = activeModel.id === "FLOOR";

                    positions.forEach((position) => {
                        if (position.y < 0) return;
                        if (isFloorModel && position.y !== 0) return;
                        const key = toGridKey(position);
                        if (occupiedKeys.has(key) || usedKeys.has(key)) return;
                        usedKeys.add(key);
                        accepted.push({ ...position });
                    });
                    if (accepted.length === 0) return;

                    const nextDecorations = [...currentScene.decorations];
                    const nextDevices = [...currentScene.devices];
                    const deviceRotationZ = normalizeRotationAngle(buildRotationZRef.current);
                    const hasDeviceRotation = Math.abs(deviceRotationZ) > 1e-6;
                    const ActiveDeviceClass = getDeviceModelById(activeModel.id);
                    const nextDevicePlugins = ActiveDeviceClass
                        ? ActiveDeviceClass.normalizePluginState(undefined)
                        : {};

                    accepted.forEach((position) => {
                        const id = typeof crypto !== "undefined" && "randomUUID" in crypto
                            ? crypto.randomUUID()
                            : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                        const nextPosition = { x: position.x, y: position.y, z: position.z };
                        if (activeModel.categoryId === "DECORATION") {
                            nextDecorations.push({
                                id,
                                label: activeModel.label,
                                decoration_model: activeModel.id,
                                properties: { position: nextPosition },
                            });
                            return;
                        }

                        nextDevices.push({
                            id,
                            label: activeModel.label,
                            channel: 1,
                            channels_group: DMXGroup.A,
                            device_model: activeModel.id,
                            plugins: { ...nextDevicePlugins },
                            properties: hasDeviceRotation
                                ? { position: nextPosition, rotation: { z: deviceRotationZ } }
                                : { position: nextPosition },
                        });
                    });

                    const nextScene: SceneData = {
                        ...currentScene,
                        decorations: nextDecorations,
                        devices: nextDevices,
                    };

                    latestSceneRef.current = nextScene;
                    void syncSceneRenderRef.current?.();
                    await saveSceneRef.current(nextScene);
                })
                .catch((error) => {
                    console.warn("failed to queue scene item placement", error);
                });
        };

        const queuePlaceSceneItem = (position: GridPosition) => {
            queuePlaceSceneItems([position]);
        };

        const resolveCascadeDeletion = (scene: SceneData, entityIds: Set<string>) => {
            const deleteCascadeCache = getDeleteCascadeCache(scene);
            const cascadeIds = new Set<string>();
            entityIds.forEach((entityId) => {
                collectDeleteCascadeEntityIds(scene, entityId, {
                    context: deleteCascadeCache.context,
                    floatingBefore: deleteCascadeCache.floatingBefore,
                    floatingAfterCache: deleteCascadeCache.floatingAfterByRemoved,
                }).forEach((cascadeId) => {
                    cascadeIds.add(cascadeId);
                });
            });
            const deviceCount = [...cascadeIds].filter((id) => id.startsWith("device:")).length;
            return { cascadeIds, deviceCount };
        };

        const executeDeleteSceneItems = (entityIds: Set<string>, precomputedCascadeIds?: Set<string>) => {
            if (entityIds.size === 0) return;
            saveQueueRef.current = saveQueueRef.current
                .then(async () => {
                    const currentScene = latestSceneRef.current;
                    if (!currentScene) return;

                    const cascadeIds = precomputedCascadeIds ?? resolveCascadeDeletion(currentScene, entityIds).cascadeIds;
                    if (cascadeIds.size === 0) return;
                    const nextDevices = currentScene.devices.filter((device) => !cascadeIds.has(`device:${device.id}`));
                    const nextDecorations = currentScene.decorations.filter((decoration) => !cascadeIds.has(`decoration:${decoration.id}`));
                    const devicesChanged = nextDevices.length !== currentScene.devices.length;
                    const decorationsChanged = nextDecorations.length !== currentScene.decorations.length;
                    if (!devicesChanged && !decorationsChanged) return;

                    const nextScene: SceneData = {
                        ...currentScene,
                        devices: nextDevices,
                        decorations: nextDecorations,
                    };
                    latestSceneRef.current = nextScene;
                    clearDeleteHoverPreview();
                    void syncSceneRenderRef.current?.();
                    await saveSceneRef.current(nextScene);
                })
                .catch((error) => {
                    console.warn("failed to queue scene item deletion", error);
                });
        };

        executeDeleteSceneItemsRef.current = executeDeleteSceneItems;

        const requestDeleteSceneItems = (entityIds: Set<string>) => {
            if (entityIds.size === 0) return;
            const currentScene = latestSceneRef.current;
            if (!currentScene) return;
            const { cascadeIds, deviceCount } = resolveCascadeDeletion(currentScene, entityIds);
            if (cascadeIds.size === 0) return;
            if (deviceCount > 0) {
                setPendingDeleteConfirmation({
                    entityIds: [...entityIds],
                    cascadeIds: [...cascadeIds],
                    deviceCount,
                    totalCount: cascadeIds.size,
                });
                return;
            }
            executeDeleteSceneItems(entityIds, cascadeIds);
        };

        const requestDeleteSceneItem = (entityId: string | undefined) => {
            if (!entityId) return;
            requestDeleteSceneItems(new Set([entityId]));
        };

        const requestDeleteSelectedDevicesFromKeyboard = () => {
            if (!editModeRef.current) return;
            const selectedIds = [...selectedDeviceIdsRef.current];
            if (selectedIds.length === 0) return;
            requestDeleteSceneItems(new Set(selectedIds.map((id) => `device:${id}`)));
        };

        const selectAllDevicesFromKeyboard = () => {
            const currentScene = latestSceneRef.current;
            if (!currentScene || currentScene.devices.length === 0) return;
            deviceSelectionRef.current.setSelection(currentScene.devices);
        };

        const getSelectedSceneDevices = () => {
            const currentScene = latestSceneRef.current;
            if (!currentScene) return [] as SceneDevice[];
            if (selectedDeviceIdsRef.current.size === 0) return [] as SceneDevice[];
            return currentScene.devices.filter((device) => selectedDeviceIdsRef.current.has(device.id));
        };

        const copySelectedDevicesFromKeyboard = () => {
            const selectedSceneDevices = getSelectedSceneDevices();
            if (selectedSceneDevices.length === 0) return false;
            copiedDevicesRef.current = selectedSceneDevices.map((device) => cloneSceneDevice(device));
            return true;
        };

        const trimHistoryStack = (stack: SceneData[]) => {
            if (stack.length <= HISTORY_LIMIT) return;
            stack.splice(0, stack.length - HISTORY_LIMIT);
        };

        const applyHistorySnapshot = (snapshot: SceneData, mode: "undo" | "redo") => {
            const queuedSnapshot = snapshot;
            saveQueueRef.current = saveQueueRef.current
                .then(async () => {
                    const nextScene = queuedSnapshot;
                    skipHistoryPushRef.current = true;
                    historySnapshotRef.current = nextScene;
                    latestSceneRef.current = nextScene;
                    void syncSceneRenderRef.current?.();
                    await saveSceneRef.current(nextScene);
                })
                .catch((error) => {
                    console.warn(`failed to ${mode} scene`, error);
                });
        };

        const undoSceneFromKeyboard = () => {
            if (!editModeRef.current) return;
            const currentScene = historySnapshotRef.current ?? latestSceneRef.current;
            const previousScene = undoStackRef.current.pop();
            if (!currentScene || !previousScene) return;
            redoStackRef.current.push(currentScene);
            trimHistoryStack(redoStackRef.current);
            applyHistorySnapshot(previousScene, "undo");
        };

        const redoSceneFromKeyboard = () => {
            if (!editModeRef.current) return;
            const currentScene = historySnapshotRef.current ?? latestSceneRef.current;
            const nextScene = redoStackRef.current.pop();
            if (!currentScene || !nextScene) return;
            undoStackRef.current.push(currentScene);
            trimHistoryStack(undoStackRef.current);
            applyHistorySnapshot(nextScene, "redo");
        };

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        const pointerClientPosition = new THREE.Vector2();
        const pointerDownPosition = new THREE.Vector2();
        let hasPointerClientPosition = false;
        let dragged = false;
        let pointerPressed = false;
        let dragStart: GridPosition | null = null;
        let dragCurrent: GridPosition | null = null;
        let dragModelId: string | null = null;
        let marqueeSelectionState: {
            startClientX: number;
            startClientY: number;
            currentClientX: number;
            currentClientY: number;
        } | null = null;
        const moveKeys = {
            forward: false,
            backward: false,
            left: false,
            right: false,
            fast: false,
        };
        const forwardVector = new THREE.Vector3();
        const rightVector = new THREE.Vector3();
        const moveVector = new THREE.Vector3();
        const worldUp = new THREE.Vector3(0, 1, 0);
        const frameTimer = new THREE.Timer();
        frameTimer.connect(document);

        const clearDragSelectionState = () => {
            dragStart = null;
            dragCurrent = null;
            dragModelId = null;
            controls.enabled = true;
        };

        const hideMarqueeSelectionBox = () => {
            const box = marqueeSelectionBoxRef.current;
            if (!box) return;
            box.style.display = "none";
            box.style.width = "0px";
            box.style.height = "0px";
        };

        const updateMarqueeSelectionBox = () => {
            if (!marqueeSelectionState) return;
            const box = marqueeSelectionBoxRef.current;
            if (!box) return;
            const containerRect = mount.getBoundingClientRect();
            const left = Math.min(marqueeSelectionState.startClientX, marqueeSelectionState.currentClientX);
            const top = Math.min(marqueeSelectionState.startClientY, marqueeSelectionState.currentClientY);
            const width = Math.abs(marqueeSelectionState.currentClientX - marqueeSelectionState.startClientX);
            const height = Math.abs(marqueeSelectionState.currentClientY - marqueeSelectionState.startClientY);
            box.style.display = "block";
            box.style.left = `${left - containerRect.left}px`;
            box.style.top = `${top - containerRect.top}px`;
            box.style.width = `${width}px`;
            box.style.height = `${height}px`;
        };

        const applyMarqueeSelection = (event: PointerEvent) => {
            if (!marqueeSelectionState) return;
            const currentScene = latestSceneRef.current;
            if (!currentScene) {
                if (!event.ctrlKey && !event.metaKey) {
                    deviceSelectionRef.current.clear();
                }
                return;
            }

            const minClientX = Math.min(marqueeSelectionState.startClientX, marqueeSelectionState.currentClientX);
            const maxClientX = Math.max(marqueeSelectionState.startClientX, marqueeSelectionState.currentClientX);
            const minClientY = Math.min(marqueeSelectionState.startClientY, marqueeSelectionState.currentClientY);
            const maxClientY = Math.max(marqueeSelectionState.startClientY, marqueeSelectionState.currentClientY);
            const rect = renderer.domElement.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;

            const deviceById = new Map(currentScene.devices.map((device) => [device.id, device]));
            const worldCenter = new THREE.Vector3();
            const ndcPosition = new THREE.Vector3();
            const selectedByArea: SceneDevice[] = [];

            placementGroup.children.forEach((node) => {
                const entityId = node.userData.entityId as string | undefined;
                if (!entityId || !entityId.startsWith("device:")) return;
                const deviceId = entityId.slice("device:".length);
                if (!deviceId) return;
                const device = deviceById.get(deviceId);
                if (!device) return;

                const gridPosition = node.userData.gridPosition as GridPosition | undefined;
                if (gridPosition) {
                    worldCenter.set(gridPosition.x + 0.5, gridPosition.y + 0.5, gridPosition.z + 0.5);
                } else {
                    node.getWorldPosition(worldCenter);
                }

                ndcPosition.copy(worldCenter).project(camera);
                if (ndcPosition.z < -1 || ndcPosition.z > 1) return;

                const clientX = rect.left + ((ndcPosition.x + 1) * 0.5 * rect.width);
                const clientY = rect.top + (((-ndcPosition.y) + 1) * 0.5 * rect.height);
                if (clientX < minClientX || clientX > maxClientX || clientY < minClientY || clientY > maxClientY) return;
                selectedByArea.push(device);
            });

            if (event.ctrlKey || event.metaKey) {
                selectedByArea.forEach((device) => {
                    deviceSelectionRef.current.toggle(device);
                });
                return;
            }

            deviceSelectionRef.current.setSelection(selectedByArea);
        };

        const startMarqueeSelection = (event: PointerEvent) => {
            marqueeSelectionState = {
                startClientX: event.clientX,
                startClientY: event.clientY,
                currentClientX: event.clientX,
                currentClientY: event.clientY,
            };
            dragStart = null;
            dragCurrent = null;
            dragModelId = null;
            controls.enabled = false;
            clearPlacementPreview();
            clearDeleteHoverPreview();
            clearBuildAxisGuidePreview();
            updateMarqueeSelectionBox();
        };

        const moveMarqueeSelection = (event: PointerEvent) => {
            if (!marqueeSelectionState) return;
            marqueeSelectionState.currentClientX = event.clientX;
            marqueeSelectionState.currentClientY = event.clientY;
            updateMarqueeSelectionBox();
        };

        const finishMarqueeSelection = (event: PointerEvent) => {
            if (!marqueeSelectionState) return false;
            applyMarqueeSelection(event);
            marqueeSelectionState = null;
            hideMarqueeSelectionBox();
            controls.enabled = true;
            pointerPressed = false;
            clearDragSelectionState();
            return true;
        };

        const cancelMarqueeSelection = () => {
            if (!marqueeSelectionState) return false;
            marqueeSelectionState = null;
            hideMarqueeSelectionBox();
            controls.enabled = true;
            pointerPressed = false;
            clearDragSelectionState();
            return true;
        };

        const isEditableTarget = (target: EventTarget | null) => {
            const node = target as HTMLElement | null;
            if (!node) return false;
            const tag = node.tagName.toLowerCase();
            if (tag === "input" || tag === "textarea" || tag === "select") return true;
            return node.isContentEditable;
        };

        const resolveActiveControlBindings = (code: KeyboardEvent["code"]) =>
            controlsRef.current
                .flatMap((control) => control.bindings ?? [])
                .filter((binding) => binding.code === code);

        const setMoveKeyState = (action: ControlAction, pressed: boolean) => {
            if (action === "move_forward") moveKeys.forward = pressed;
            if (action === "move_backward") moveKeys.backward = pressed;
            if (action === "move_left") moveKeys.left = pressed;
            if (action === "move_right") moveKeys.right = pressed;
            if (action === "move_fast") moveKeys.fast = pressed;
        };

        const toggleBuildAxisFromKey = () => {
            const currentTool = activeToolRef.current;
            if (currentTool !== "delete" && currentTool !== "build") return;

            let selectedModelId = currentTool === "build" ? buildingRef.current?.id : undefined;
            if (currentTool === "delete") {
                selectedModelId = dragModelId ?? undefined;
                if (!selectedModelId && hasPointerClientPosition) {
                    setPointerByClientPosition(pointerClientPosition.x, pointerClientPosition.y);
                    raycaster.setFromCamera(pointer, camera);
                    selectedModelId = resolveDeleteSelectionFromPointer()?.modelId;
                }
            }
            const nextAxis = getNextBuildAxis(selectedModelId, buildAxisRef.current);
            if (!nextAxis) return;
            buildAxisRef.current = nextAxis;
            setBuildAxis(nextAxis);
            clearPlacementPreview();
            if (currentTool === "delete") {
                updateDeleteHover();
            } else {
                void updatePlacementPreview();
            }
        };

        const toggleBuildRotationFromKey = () => {
            if (activeToolRef.current !== "build") return;
            const selectedModel = buildingRef.current;
            if (!selectedModel || selectedModel.categoryId === "DECORATION") return;
            const nextRotationZ = normalizeRotationAngle(buildRotationZRef.current + DEVICE_ROTATION_STEP);
            buildRotationZRef.current = nextRotationZ;
            setBuildRotationZ(nextRotationZ);
            clearPlacementPreview();
            void updatePlacementPreview();
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (isEditableTarget(event.target)) return;
            const code = event.code;
            const primaryModifier = event.ctrlKey || event.metaKey;

            if (primaryModifier && code === "KeyA" && !event.repeat) {
                event.preventDefault();
                selectAllDevicesFromKeyboard();
                return;
            }

            if (primaryModifier && code === "KeyC" && !event.repeat) {
                event.preventDefault();
                copySelectedDevicesFromKeyboard();
                return;
            }

            if (primaryModifier && code === "KeyX" && !event.repeat) {
                event.preventDefault();
                copySelectedDevicesFromKeyboard();
                requestDeleteSelectedDevicesFromKeyboard();
                return;
            }

            if ((primaryModifier && code === "KeyZ") || (!primaryModifier && event.shiftKey && code === "KeyZ")) {
                if (event.repeat) return;
                event.preventDefault();
                if (event.shiftKey) {
                    redoSceneFromKeyboard();
                } else {
                    undoSceneFromKeyboard();
                }
                return;
            }

            if (!primaryModifier && (code === "Delete" || code === "Backspace" || code === "KeyX") && !event.repeat) {
                event.preventDefault();
                requestDeleteSelectedDevicesFromKeyboard();
                return;
            }
            const bindings = resolveActiveControlBindings(code);
            if (bindings.length === 0) return;
            if (bindings.some((binding) =>
                binding.action === "move_forward" ||
                binding.action === "move_backward" ||
                binding.action === "move_left" ||
                binding.action === "move_right",
            )) {
                event.preventDefault();
            }
            bindings.forEach((binding) => {
                if (binding.action === "toggle_axis") {
                    event.preventDefault();
                    toggleBuildAxisFromKey();
                    return;
                }
                if (binding.action === "rotate_device") {
                    event.preventDefault();
                    toggleBuildRotationFromKey();
                    return;
                }
                if (binding.mode === "hold") {
                    setMoveKeyState(binding.action, true);
                }
            });
        };

        const handleKeyUp = (event: KeyboardEvent) => {
            resolveActiveControlBindings(event.code).forEach((binding) => {
                if (binding.mode !== "hold") return;
                if (binding.action === "toggle_axis") return;
                setMoveKeyState(binding.action, false);
            });
        };

        const clearMoveKeys = () => {
            moveKeys.forward = false;
            moveKeys.backward = false;
            moveKeys.left = false;
            moveKeys.right = false;
            moveKeys.fast = false;
        };

        const updateKeyboardMovement = (deltaSeconds: number) => {
            if (
                !moveKeys.forward &&
                !moveKeys.backward &&
                !moveKeys.left &&
                !moveKeys.right
            ) {
                return;
            }

            camera.getWorldDirection(forwardVector);
            forwardVector.y = 0;
            if (forwardVector.lengthSq() > 0) {
                forwardVector.normalize();
            }
            rightVector.crossVectors(forwardVector, worldUp);
            if (rightVector.lengthSq() > 0) {
                rightVector.normalize();
            }

            moveVector.set(0, 0, 0);
            if (moveKeys.forward) moveVector.add(forwardVector);
            if (moveKeys.backward) moveVector.sub(forwardVector);
            if (moveKeys.right) moveVector.add(rightVector);
            if (moveKeys.left) moveVector.sub(rightVector);
            if (moveVector.lengthSq() <= 0) return;

            const speedMultiplier = moveKeys.fast ? 2 : 1;
            moveVector.normalize().multiplyScalar(KEYBOARD_MOVE_SPEED * speedMultiplier * deltaSeconds);
            camera.position.add(moveVector);
            controls.target.add(moveVector);
        };

        const setPointerByClientPosition = (clientX: number, clientY: number) => {
            const rect = renderer.domElement.getBoundingClientRect();
            pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
            pointerClientPosition.set(clientX, clientY);
            hasPointerClientPosition = true;
        };

        const setPointer = (event: PointerEvent) => {
            setPointerByClientPosition(event.clientX, event.clientY);
        };

        const updateBoneDirectionDragFromPointer = () => {
            const dragState = boneDirectionDragState;
            if (!dragState) return false;
            const hit = raycaster.ray.intersectPlane(dragState.plane, boneDirectionPlaneHit);
            if (!hit) return false;

            boneDirectionAimWorld.copy(boneDirectionPlaneHit).sub(dragState.anchorWorld);
            const axisProjection = boneDirectionAimWorld.dot(dragState.axisWorld);
            boneDirectionAimWorld.addScaledVector(dragState.axisWorld, -axisProjection);
            if (boneDirectionAimWorld.lengthSq() <= 1e-8) return false;
            boneDirectionAimWorld.normalize();

            boneDirectionCross.crossVectors(dragState.startVectorWorld, boneDirectionAimWorld);
            const signedRadians = Math.atan2(
                dragState.axisWorld.dot(boneDirectionCross),
                dragState.startVectorWorld.dot(boneDirectionAimWorld),
            );
            dragState.deltaDegrees = THREE.MathUtils.radToDeg(signedRadians);
            ensureBoneDirectionLineCount(dragState.previewBases.length);
            let visibleLineCount = 0;
            dragState.previewBases.forEach((base, index) => {
                boneDirectionRayWorld
                    .copy(base.startRayDirectionWorld)
                    .applyAxisAngle(base.axisWorld, signedRadians)
                    .normalize();
                if (setBoneDirectionLine(index, base.anchorWorld, boneDirectionRayWorld)) {
                    visibleLineCount += 1;
                }
            });
            boneDirectionLineGroup.visible = visibleLineCount > 0;
            return true;
        };

        const tryStartBoneDirectionDrag = () => {
            if (!editModeRef.current || activeToolRef.current !== "select") return false;
            const selectedBoneDirectionDevices = getSelectedBoneDirectionDevices();
            if (!selectedBoneDirectionDevices || selectedBoneDirectionDevices.length === 0) return false;
            const anchorDevice = selectedBoneDirectionDevices[0];
            if (!anchorDevice) return false;
            const selectedIds = selectedBoneDirectionDevices.map((device) => device.id);

            const ringHit = raycaster.intersectObject(boneDirectionRingHitArea, false)[0];
            if (!ringHit) return false;

            const selectedObject = placementGroup.children.find((node) => node.userData.entityId === `device:${anchorDevice.id}`);
            if (!selectedObject) return false;
            const aimBone = findAimBoneForBoneDirection(selectedObject);
            if (!aimBone) return false;

            aimBone.getWorldPosition(boneDirectionAnchorWorld);
            aimBone.getWorldQuaternion(boneDirectionQuaternionWorld);
            boneDirectionAxisWorld.copy(boneDirectionAxisBasis).applyQuaternion(boneDirectionQuaternionWorld).normalize();
            if (boneDirectionAxisWorld.lengthSq() <= 1e-8) return false;

            const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(boneDirectionAxisWorld, boneDirectionAnchorWorld);
            const planeHit = raycaster.ray.intersectPlane(dragPlane, boneDirectionPlaneHit);
            if (!planeHit) return false;

            boneDirectionAimWorld.copy(boneDirectionPlaneHit).sub(boneDirectionAnchorWorld);
            const axisProjection = boneDirectionAimWorld.dot(boneDirectionAxisWorld);
            boneDirectionAimWorld.addScaledVector(boneDirectionAxisWorld, -axisProjection);
            if (boneDirectionAimWorld.lengthSq() <= 1e-8) return false;
            boneDirectionAimWorld.normalize();

            boneDirectionRayWorld
                .copy(getBoneDirectionAimAxisLocal(aimBone))
                .applyQuaternion(boneDirectionQuaternionWorld);
            if (boneDirectionRayWorld.lengthSq() <= 1e-8) return false;
            boneDirectionRayWorld.normalize();

            const previewBases: BoneDirectionPreviewBase[] = [{
                anchorWorld: boneDirectionAnchorWorld.clone(),
                axisWorld: boneDirectionAxisWorld.clone(),
                startRayDirectionWorld: boneDirectionRayWorld.clone(),
            }];
            for (const device of selectedBoneDirectionDevices) {
                if (device.id === anchorDevice.id) continue;
                const object = placementGroup.children.find((node) => node.userData.entityId === `device:${device.id}`);
                if (!object) return false;
                const deviceAimBone = findAimBoneForBoneDirection(object);
                if (!deviceAimBone) return false;

                const deviceAnchorWorld = new THREE.Vector3();
                const deviceQuaternionWorld = new THREE.Quaternion();
                const deviceAxisWorld = new THREE.Vector3();
                const deviceRayDirectionWorld = new THREE.Vector3();
                deviceAimBone.getWorldPosition(deviceAnchorWorld);
                deviceAimBone.getWorldQuaternion(deviceQuaternionWorld);
                deviceAxisWorld.copy(boneDirectionAxisBasis).applyQuaternion(deviceQuaternionWorld).normalize();
                if (deviceAxisWorld.lengthSq() <= 1e-8) return false;

                deviceRayDirectionWorld
                    .copy(getBoneDirectionAimAxisLocal(deviceAimBone))
                    .applyQuaternion(deviceQuaternionWorld);
                if (deviceRayDirectionWorld.lengthSq() <= 1e-8) return false;
                deviceRayDirectionWorld.normalize();
                previewBases.push({
                    anchorWorld: deviceAnchorWorld,
                    axisWorld: deviceAxisWorld,
                    startRayDirectionWorld: deviceRayDirectionWorld,
                });
            }

            boneDirectionDragState = {
                deviceIds: selectedIds,
                anchorWorld: boneDirectionAnchorWorld.clone(),
                axisWorld: boneDirectionAxisWorld.clone(),
                plane: dragPlane,
                startVectorWorld: boneDirectionAimWorld.clone(),
                startRayDirectionWorld: boneDirectionRayWorld.clone(),
                previewBases,
                startBoneDirectionById: new Map(
                    selectedBoneDirectionDevices.map((device) => [
                        device.id,
                        normalizeBoneDirectionAngle(device.properties.bone_direction_x ?? 0),
                    ]),
                ),
                deltaDegrees: 0,
            };

            boneDirectionGizmoGroup.visible = true;
            boneDirectionRingHitArea.position.copy(boneDirectionAnchorWorld);
            boneDirectionRing.position.copy(boneDirectionAnchorWorld);
            boneDirectionRingQuaternion.setFromUnitVectors(boneDirectionRingNormal, boneDirectionAxisWorld);
            boneDirectionRingHitArea.quaternion.copy(boneDirectionRingQuaternion);
            boneDirectionRing.quaternion.copy(boneDirectionRingQuaternion);
            setBoneDirectionLines(previewBases.map((base) => ({
                origin: base.anchorWorld,
                direction: base.startRayDirectionWorld,
            })));
            controls.enabled = false;
            return true;
        };

        const finishBoneDirectionDrag = (commit: boolean) => {
            const dragState = boneDirectionDragState;
            if (!dragState) return;
            if (commit) {
                const updatesByDeviceId = new Map<string, number>();
                dragState.deviceIds.forEach((deviceId) => {
                    const startValue = dragState.startBoneDirectionById.get(deviceId);
                    if (startValue === undefined) return;
                    updatesByDeviceId.set(deviceId, normalizeBoneDirectionAngle(startValue + dragState.deltaDegrees));
                });
                queueUpdateBoneDirectionXBatch(updatesByDeviceId);
            }
            boneDirectionDragState = null;
            hideBoneDirectionLines();
            controls.enabled = true;
            syncBoneDirectionGizmo();
        };

        const resolvePlacementTargetFromPointer = (): GridPosition | null => {
            const blockHits = raycaster.intersectObjects(collisionGroup.children, false);
            if (blockHits.length > 0) {
                const hit = blockHits[0];
                const mesh = hit.object as THREE.Mesh;
                const gridPosition = mesh.userData.gridPosition as GridPosition | undefined;
                if (gridPosition && hit.face) {
                    const normal = hit.face.normal.clone().transformDirection(mesh.matrixWorld);
                    const offset = new THREE.Vector3(
                        Math.round(normal.x),
                        Math.round(normal.y),
                        Math.round(normal.z),
                    );
                    return {
                        x: gridPosition.x + offset.x,
                        y: gridPosition.y + offset.y,
                        z: gridPosition.z + offset.z,
                    };
                }
            }

            const planeHit = raycaster.intersectObject(placementPlane, false)[0];
            if (!planeHit) return null;
            return {
                x: snapToGrid(planeHit.point.x),
                y: 0,
                z: snapToGrid(planeHit.point.z),
            };
        };

        const resolveFloorPlacementTargetFromPointer = (): GridPosition | null => {
            const planeHit = raycaster.intersectObject(placementPlane, false)[0];
            if (!planeHit) return null;
            return {
                x: snapToGrid(planeHit.point.x),
                y: 0,
                z: snapToGrid(planeHit.point.z),
            };
        };

        const resolvePlacementTargetForModel = (modelId: string | null | undefined): GridPosition | null => {
            if (modelId === "FLOOR") return resolveFloorPlacementTargetFromPointer();
            return resolvePlacementTargetFromPointer();
        };

        const resolveDeleteTargetForModel = (modelId: string | null | undefined): GridPosition | null => {
            if (modelId === "FLOOR") return resolveFloorPlacementTargetFromPointer();
            const blockHits = raycaster.intersectObjects(collisionGroup.children, false);
            const hit = blockHits[0];
            const mesh = hit?.object as THREE.Mesh | undefined;
            const gridPosition = mesh?.userData.gridPosition as GridPosition | undefined;
            if (gridPosition) {
                return { ...gridPosition };
            }
            return resolvePlacementTargetForModel(modelId);
        };

        let placementPreviewRenderQueued = false;
        let queuedPlacementPreviewEvent: PointerEvent | undefined;
        let placementPreviewRenderInProgress = false;

        const renderPlacementPreview = async (event?: PointerEvent) => {
            if (!editModeRef.current || activeToolRef.current !== "build") {
                clearPlacementPreview();
                return;
            }

            if (event) {
                setPointer(event);
            } else if (hasPointerClientPosition) {
                setPointerByClientPosition(pointerClientPosition.x, pointerClientPosition.y);
            } else {
                clearPlacementPreview();
                return;
            }
            raycaster.setFromCamera(pointer, camera);

            const selectedModel = buildingRef.current;
            const currentScene = latestSceneRef.current;
            if (!selectedModel || !currentScene) {
                clearPlacementPreview();
                return;
            }
            const isFloorModel = selectedModel.id === "FLOOR";
            const isDragSelectionModel = supportsDragSelectionForModel(selectedModel.id);
            const activeAxis = coerceBuildAxis(selectedModel.id, buildAxisRef.current);
            const target = resolvePlacementTargetForModel(selectedModel.id);
            if (!target) {
                clearPlacementPreview();
                return;
            }

            const guideAnchor = pointerPressed && dragStart ? dragStart : target;
            if (isDragSelectionModel) {
                updateBuildAxisGuidePreview(guideAnchor, selectedModel.id);
            } else {
                clearBuildAxisGuidePreview();
            }

            const isDraggingThisModel = pointerPressed && dragStart !== null && dragModelId === selectedModel.id;
            const rawPreviewPositions = isDragSelectionModel && isDraggingThisModel && dragStart
                ? buildDragSelectionPositions(dragStart, target, selectedModel.id, activeAxis)
                : [target];
            const occupiedKeys = getOccupiedKeySet(currentScene);
            const usedKeys = new Set<string>();
            const previewPositions = rawPreviewPositions.filter((position) => {
                if (position.y < 0) return false;
                if (isFloorModel && position.y !== 0) return false;
                const key = toGridKey(position);
                if (occupiedKeys.has(key) || usedKeys.has(key)) return false;
                usedKeys.add(key);
                return true;
            });
            if (previewPositions.length === 0) {
                clearPlacementPreview();
                return;
            }

            const previewRotationZ = selectedModel.categoryId === "DECORATION"
                ? 0
                : normalizeRotationAngle(buildRotationZRef.current);
            const previewAxisKey = supportsAxisLockedDrag(selectedModel.id) ? `:${activeAxis}` : "";
            const previewRotationKey = selectedModel.categoryId === "DECORATION" ? "" : `:rot${previewRotationZ.toFixed(4)}`;
            const previewKey = `${selectedModel.id}${previewAxisKey}${previewRotationKey}:${previewPositions.map((position) => toGridKey(position)).join("|")}`;
            if (placementPreviewKey === previewKey && placementPreviewGroup.children.length > 0) return;

            const DeviceClass = getDeviceModelById(selectedModel.id);
            if (!DeviceClass) {
                clearPlacementPreview();
                return;
            }

            const revision = ++placementPreviewRevision;
            placementPreviewKey = previewKey;
            let previewObjects: THREE.Object3D[];
            const occupiedKeysForMount = getOccupiedKeySet(currentScene);
            try {
                previewObjects = await Promise.all(
                    previewPositions.map(async (position) => {
                        const mountNormal = resolveMountNormalFromOccupiedSet(position, occupiedKeysForMount);
                        const renderContext: DeviceRenderContext = {
                            position: { ...position },
                            rotation: selectedModel.categoryId === "DECORATION" ? undefined : { z: previewRotationZ },
                            mountNormal: { ...mountNormal },
                        };
                        try {
                            return await DeviceClass.render(renderContext);
                        } catch (error) {
                            const fallbackContext: DeviceRenderContext = {
                                position: { ...position },
                                rotation: selectedModel.categoryId === "DECORATION" ? undefined : { z: previewRotationZ },
                            };
                            return await DeviceClass.render(fallbackContext);
                        }
                    }),
                );
            } catch (error) {
                if (revision === placementPreviewRevision) {
                    clearPlacementPreview();
                }
                console.warn("failed to render placement preview", selectedModel.id, error);
                return;
            }
            if (disposed || revision !== placementPreviewRevision) {
                previewObjects.forEach((object) => disposeObjectTree(object));
                return;
            }

            const preserveOpacity = preservePlacementPreviewOpacityForModel(selectedModel.id);
            previewObjects.forEach((object) => applyPlacementPreviewOpacity(object, { preserveOpacity }));
            const staleChildren = [...placementPreviewGroup.children];
            staleChildren.forEach((child) => {
                placementPreviewGroup.remove(child);
                disposeObjectTree(child);
            });
            previewObjects.forEach((object) => placementPreviewGroup.add(object));
            placementPreviewGroup.visible = true;
        };

        const updatePlacementPreview = async (event?: PointerEvent) => {
            if (event) {
                queuedPlacementPreviewEvent = event;
            } else {
                placementPreviewRenderQueued = true;
            }
            if (placementPreviewRenderInProgress) return;

            placementPreviewRenderInProgress = true;
            try {
                while (true) {
                    const nextEvent = queuedPlacementPreviewEvent;
                    const shouldRender = nextEvent !== undefined || placementPreviewRenderQueued;
                    queuedPlacementPreviewEvent = undefined;
                    placementPreviewRenderQueued = false;
                    if (!shouldRender) break;

                    await renderPlacementPreview(nextEvent);
                    if (!queuedPlacementPreviewEvent && !placementPreviewRenderQueued) break;
                }
            } finally {
                placementPreviewRenderInProgress = false;
            }
        };

        const buildEntityLookups = (scene: SceneData) => {
            const renderables = extractRenderableSceneItems(scene);
            const entityIdByKey = new Map<string, string>();
            const modelIdByEntityId = new Map<string, string>();
            renderables.forEach((item) => {
                entityIdByKey.set(toGridKey(item.position), item.id);
                modelIdByEntityId.set(item.id, item.modelId);
            });
            return { entityIdByKey, modelIdByEntityId };
        };

        const getEntityLookups = (scene: SceneData) => {
            if (cachedEntityLookupsScene !== scene || !cachedEntityLookups) {
                cachedEntityLookupsScene = scene;
                cachedEntityLookups = buildEntityLookups(scene);
            }
            return cachedEntityLookups;
        };

        const getDeleteCascadeCache = (scene: SceneData) => {
            if (cachedDeleteCascadeScene !== scene || !cachedDeleteCascadeContext || !cachedDeleteCascadeFloatingBefore) {
                cachedDeleteCascadeScene = scene;
                cachedDeleteCascadeContext = createFloatingSupportContext(scene);
                cachedDeleteCascadeFloatingBefore = collectFloatingEntityIds(
                    scene,
                    undefined,
                    cachedDeleteCascadeContext,
                );
                cachedDeleteCascadeFloatingAfterByRemoved = new Map<string, Set<string>>();
            }
            return {
                context: cachedDeleteCascadeContext,
                floatingBefore: cachedDeleteCascadeFloatingBefore,
                floatingAfterByRemoved: cachedDeleteCascadeFloatingAfterByRemoved,
            };
        };

        const collectRootEntityIdsByPositions = (scene: SceneData, positions: GridPosition[]): Set<string> => {
            const { entityIdByKey } = getEntityLookups(scene);
            const entityIds = new Set<string>();
            positions.forEach((position) => {
                const entityId = entityIdByKey.get(toGridKey(position));
                if (entityId) {
                    entityIds.add(entityId);
                }
            });
            return entityIds;
        };

        const collectCascadeEntityIds = (scene: SceneData, rootEntityIds: Set<string>): Set<string> => {
            const deleteCascadeCache = getDeleteCascadeCache(scene);
            const cascadeIds = new Set<string>();
            rootEntityIds.forEach((rootId) => {
                collectDeleteCascadeEntityIds(scene, rootId, {
                    context: deleteCascadeCache.context,
                    floatingBefore: deleteCascadeCache.floatingBefore,
                    floatingAfterCache: deleteCascadeCache.floatingAfterByRemoved,
                }).forEach((cascadeId) => {
                    cascadeIds.add(cascadeId);
                });
            });
            return cascadeIds;
        };

        const resolveDeleteSelectionFromPointer = (): { entityId: string; modelId: string; position: GridPosition } | null => {
            const blockHits = raycaster.intersectObjects(collisionGroup.children, false);
            const hit = blockHits[0];
            const mesh = hit?.object as THREE.Mesh | undefined;
            const entityId = mesh?.userData.entityId as string | undefined;
            const gridPosition = mesh?.userData.gridPosition as GridPosition | undefined;
            const currentScene = latestSceneRef.current;
            if (!entityId || !gridPosition || !currentScene) return null;
            const { modelIdByEntityId } = getEntityLookups(currentScene);
            const modelId = modelIdByEntityId.get(entityId);
            if (!modelId) return null;
            return {
                entityId,
                modelId,
                position: { ...gridPosition },
            };
        };

        const resolveDeviceSelectionFromPointer = (): SceneDevice | null => {
            const selection = resolveDeleteSelectionFromPointer();
            if (!selection || !selection.entityId.startsWith("device:")) {
                return null;
            }
            const deviceId = selection.entityId.slice("device:".length);
            if (!deviceId) return null;
            const currentScene = latestSceneRef.current;
            if (!currentScene) return null;
            return currentScene.devices.find((device) => device.id === deviceId) ?? null;
        };

        const applyDeviceSelectionFromPointer = (appendToSelection: boolean, toggleSelection: boolean) => {
            const selectedDevice = resolveDeviceSelectionFromPointer();
            if (selectedDevice) {
                if (toggleSelection) {
                    deviceSelectionRef.current.toggle(selectedDevice);
                } else if (appendToSelection) {
                    deviceSelectionRef.current.add(selectedDevice);
                } else {
                    deviceSelectionRef.current.setSelection([selectedDevice]);
                }
                return;
            }
            if (!appendToSelection && !toggleSelection) {
                deviceSelectionRef.current.clear();
            }
        };

        const updateDeleteHover = (event?: PointerEvent) => {
            if (!editModeRef.current || activeToolRef.current !== "delete") {
                clearDeleteHoverPreview();
                clearBuildAxisGuidePreview();
                return;
            }

            if (event) {
                setPointer(event);
            } else if (hasPointerClientPosition) {
                setPointerByClientPosition(pointerClientPosition.x, pointerClientPosition.y);
            } else {
                clearDeleteHoverPreview();
                clearBuildAxisGuidePreview();
                return;
            }

            raycaster.setFromCamera(pointer, camera);
            const currentScene = latestSceneRef.current;
            if (!currentScene) {
                clearDeleteHoverPreview();
                clearBuildAxisGuidePreview();
                return;
            }

            if (pointerPressed && dragStart && dragModelId && supportsDragSelectionForModel(dragModelId)) {
                const activeAxis = coerceBuildAxis(dragModelId, buildAxisRef.current);
                const end = resolveDeleteTargetForModel(dragModelId) ?? dragCurrent ?? dragStart;
                const dragPositions = buildDragSelectionPositions(dragStart, end, dragModelId, activeAxis);
                const rootEntityIds = collectRootEntityIdsByPositions(currentScene, dragPositions);
                if (rootEntityIds.size === 0) {
                    clearDeleteHoverPreview();
                    return;
                }
                renderDeleteHoverPreview(collectCascadeEntityIds(currentScene, rootEntityIds));
                updateBuildAxisGuidePreview(dragStart, dragModelId);
                return;
            }

            const selection = resolveDeleteSelectionFromPointer();
            if (!selection) {
                clearDeleteHoverPreview();
                clearBuildAxisGuidePreview();
                return;
            }

            const deleteCascadeCache = getDeleteCascadeCache(currentScene);
            renderDeleteHoverPreview(collectDeleteCascadeEntityIds(currentScene, selection.entityId, {
                context: deleteCascadeCache.context,
                floatingBefore: deleteCascadeCache.floatingBefore,
                floatingAfterCache: deleteCascadeCache.floatingAfterByRemoved,
            }));
            if (supportsDragSelectionForModel(selection.modelId)) {
                updateBuildAxisGuidePreview(selection.position, selection.modelId);
                return;
            }
            clearBuildAxisGuidePreview();
        };

        const handlePointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            suppressPlacementRef.current = false;
            pointerDownPosition.set(event.clientX, event.clientY);
            dragged = false;
            pointerPressed = true;
            setPointer(event);
            raycaster.setFromCamera(pointer, camera);

            if (event.shiftKey) {
                startMarqueeSelection(event);
                return;
            }

            if (!editModeRef.current) {
                clearDragSelectionState();
                return;
            }

            const activeTool = activeToolRef.current;
            if (activeTool === "pan") {
                pointerPressed = false;
                clearDragSelectionState();
                clearPlacementPreview();
                clearDeleteHoverPreview();
                return;
            }

            if (tryStartBoneDirectionDrag()) {
                dragStart = null;
                dragCurrent = null;
                dragModelId = null;
                clearPlacementPreview();
                clearDeleteHoverPreview();
                return;
            }

            if (activeTool === "delete") {
                const selection = resolveDeleteSelectionFromPointer();
                if (!selection || !supportsDragSelectionForModel(selection.modelId)) {
                    clearDragSelectionState();
                    updateDeleteHover(event);
                    return;
                }
                dragStart = { ...selection.position };
                dragCurrent = { ...selection.position };
                dragModelId = selection.modelId;
                controls.enabled = false;
                updateDeleteHover(event);
                return;
            }

            if (activeTool !== "build") {
                clearDragSelectionState();
                return;
            }

            const selectedModelId = buildingRef.current?.id;
            if (!supportsDragSelectionForModel(selectedModelId)) {
                clearDragSelectionState();
                return;
            }

            const start = resolvePlacementTargetForModel(selectedModelId);
            if (!start) {
                clearDragSelectionState();
                return;
            }
            dragStart = { ...start };
            dragCurrent = { ...start };
            dragModelId = selectedModelId ?? null;
            controls.enabled = false;
            void updatePlacementPreview();
        };

        const handlePointerMove = (event: PointerEvent) => {
            if (!dragged) {
                const dx = Math.abs(event.clientX - pointerDownPosition.x);
                const dy = Math.abs(event.clientY - pointerDownPosition.y);
                if (dx + dy > 4) dragged = true;
            }

            if (marqueeSelectionState) {
                moveMarqueeSelection(event);
                return;
            }

            const activeTool = activeToolRef.current;
            if (activeTool === "pan") {
                clearPlacementPreview();
                clearDeleteHoverPreview();
                clearBuildAxisGuidePreview();
                return;
            }

            if (boneDirectionDragState) {
                setPointer(event);
                raycaster.setFromCamera(pointer, camera);
                updateBoneDirectionDragFromPointer();
                clearPlacementPreview();
                clearDeleteHoverPreview();
                return;
            }

            if (pointerPressed && dragStart && dragModelId) {
                const canContinueDragSelection = activeTool === "delete" || (
                    activeTool === "build" && buildingRef.current?.id === dragModelId
                );
                if (canContinueDragSelection) {
                    setPointer(event);
                    raycaster.setFromCamera(pointer, camera);
                    const current = activeTool === "delete"
                        ? resolveDeleteTargetForModel(dragModelId)
                        : activeTool === "build"
                            ? resolvePlacementTargetForModel(dragModelId)
                            : null;
                    if (current) {
                        if (isAreaDragModel(dragModelId)) {
                            dragCurrent = { ...current };
                        } else {
                            const activeAxis = coerceBuildAxis(dragModelId, buildAxisRef.current);
                            dragCurrent = applyAxisConstraint(dragStart, current, activeAxis);
                        }
                    }
                }
            }

            if (activeTool === "build") {
                void updatePlacementPreview(event);
            } else {
                clearPlacementPreview();
            }
            if (activeTool === "delete") {
                updateDeleteHover(event);
            } else {
                clearDeleteHoverPreview();
                clearBuildAxisGuidePreview();
            }
        };

        const handlePointerUp = (event: PointerEvent) => {
            if (event.button !== 0) return;
            if (suppressPlacementRef.current) {
                suppressPlacementRef.current = false;
                pointerPressed = false;
                clearDragSelectionState();
                return;
            }

            if (finishMarqueeSelection(event)) {
                return;
            }

            setPointer(event);
            raycaster.setFromCamera(pointer, camera);
            if (boneDirectionDragState) {
                updateBoneDirectionDragFromPointer();
                finishBoneDirectionDrag(true);
                pointerPressed = false;
                dragStart = null;
                dragCurrent = null;
                dragModelId = null;
                return;
            }
            const toggleSelection = event.ctrlKey || event.metaKey;
            const appendSelection = event.shiftKey;

            if (!editModeRef.current) {
                if (!dragged) {
                    applyDeviceSelectionFromPointer(appendSelection, toggleSelection);
                }
                pointerPressed = false;
                clearDragSelectionState();
                return;
            }

            const activeTool = activeToolRef.current;
            if (activeTool === "pan") {
                pointerPressed = false;
                clearDragSelectionState();
                clearPlacementPreview();
                clearDeleteHoverPreview();
                clearBuildAxisGuidePreview();
                return;
            }

            if (activeTool === "delete") {
                const currentScene = latestSceneRef.current;
                if (pointerPressed && dragStart && dragModelId && supportsDragSelectionForModel(dragModelId) && currentScene) {
                    const activeAxis = coerceBuildAxis(dragModelId, buildAxisRef.current);
                    const end = resolveDeleteTargetForModel(dragModelId) ?? dragCurrent ?? dragStart;
                    const dragPositions = buildDragSelectionPositions(dragStart, end, dragModelId, activeAxis);
                    const rootEntityIds = collectRootEntityIdsByPositions(currentScene, dragPositions);
                    requestDeleteSceneItems(rootEntityIds);
                    clearDeleteHoverPreview();
                    pointerPressed = false;
                    clearDragSelectionState();
                    return;
                }

                if (dragged) {
                    pointerPressed = false;
                    clearDragSelectionState();
                    return;
                }

                const selection = resolveDeleteSelectionFromPointer();
                requestDeleteSceneItem(selection?.entityId);
                clearDeleteHoverPreview();
                pointerPressed = false;
                clearDragSelectionState();
                return;
            }

            if (activeTool !== "build") {
                if (!dragged) {
                    applyDeviceSelectionFromPointer(appendSelection, toggleSelection);
                }
                pointerPressed = false;
                clearDragSelectionState();
                clearPlacementPreview();
                return;
            }

            const selectedModel = buildingRef.current;
            const isDragSelectionMode = supportsDragSelectionForModel(selectedModel?.id) &&
                dragStart !== null &&
                dragModelId === selectedModel?.id;
            if (isDragSelectionMode) {
                const start = dragStart;
                if (!start) {
                    pointerPressed = false;
                    clearDragSelectionState();
                    return;
                }
                const activeAxis = coerceBuildAxis(selectedModel?.id, buildAxisRef.current);
                const end = resolvePlacementTargetForModel(selectedModel?.id) ?? dragCurrent ?? start;
                queuePlaceSceneItems(buildDragSelectionPositions(start, end, selectedModel?.id, activeAxis));
                clearPlacementPreview();
                pointerPressed = false;
                clearDragSelectionState();
                return;
            }

            if (dragged) {
                pointerPressed = false;
                clearDragSelectionState();
                return;
            }

            if (!selectedModel) {
                applyDeviceSelectionFromPointer(appendSelection, toggleSelection);
                pointerPressed = false;
                clearDragSelectionState();
                return;
            }

            const target = resolvePlacementTargetForModel(selectedModel?.id);
            if (!target) {
                pointerPressed = false;
                clearDragSelectionState();
                return;
            }
            queuePlaceSceneItem(target);
            clearPlacementPreview();
            pointerPressed = false;
            clearDragSelectionState();
        };

        const handlePointerLeave = () => {
            if (cancelMarqueeSelection()) {
                clearPlacementPreview();
                clearDeleteHoverPreview();
                clearBuildAxisGuidePreview();
                return;
            }
            if (boneDirectionDragState) {
                finishBoneDirectionDrag(false);
            }
            pointerPressed = false;
            clearDragSelectionState();
            clearPlacementPreview();
            clearDeleteHoverPreview();
        };

        renderer.domElement.addEventListener("pointerdown", handlePointerDown);
        renderer.domElement.addEventListener("pointermove", handlePointerMove);
        renderer.domElement.addEventListener("pointerup", handlePointerUp);
        renderer.domElement.addEventListener("pointerleave", handlePointerLeave);
        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        window.addEventListener("blur", clearMoveKeys);

        const resize = () => {
            const width = Math.max(mount.clientWidth, 1);
            const height = Math.max(mount.clientHeight, 1);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            renderer.setSize(width, height, false);
        };

        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(mount);
        resize();

        const inverseCameraQuaternion = new THREE.Quaternion();
        const axisVector = new THREE.Vector3();
        const gizmoAxes: Record<GizmoPivotKey, THREE.Vector3> = {
            posX: new THREE.Vector3(1, 0, 0),
            negX: new THREE.Vector3(-1, 0, 0),
            posY: new THREE.Vector3(0, 1, 0),
            negY: new THREE.Vector3(0, -1, 0),
            posZ: new THREE.Vector3(0, 0, 1),
            negZ: new THREE.Vector3(0, 0, -1),
        };
        const pivotDirection = new THREE.Vector3();

        focusCameraByPivotRef.current = (pivot) => {
            const direction = gizmoAxes[pivot];
            const distance = Math.max(camera.position.distanceTo(controls.target), controls.minDistance);

            if (pivot === "posY") {
                camera.up.set(0, 0, -1);
            } else if (pivot === "negY") {
                camera.up.set(0, 0, 1);
            } else {
                camera.up.set(0, 1, 0);
            }

            pivotDirection.copy(direction).multiplyScalar(distance);
            camera.position.copy(controls.target).add(pivotDirection);
            camera.lookAt(controls.target);
            controls.update();
        };

        const updateGizmo = () => {
            const center = gizmo.clientWidth / 2;
            const radius = center * 0.62;
            inverseCameraQuaternion.copy(camera.quaternion).invert();

            Object.entries(gizmoAxes).forEach(([key, baseAxis]) => {
                const node = gizmoNodesRef.current[key as Exclude<GizmoNodeKey, "origin">];
                if (!node) return;

                axisVector.copy(baseAxis).applyQuaternion(inverseCameraQuaternion);
                const x = center + axisVector.x * radius;
                const y = center - axisVector.y * radius;
                const depth = -axisVector.z;
                const scale = 0.72 + ((depth + 1) / 2) * 0.43;
                const alpha = 0.45 + ((depth + 1) / 2) * 0.55;

                node.style.left = `${x}px`;
                node.style.top = `${y}px`;
                node.style.opacity = `${alpha}`;
                node.style.zIndex = `${Math.round((depth + 1) * 100)}`;
                node.style.transform = `translate(-50%, -50%) scale(${scale})`;
            });
        };

        let rafId = 0;
        const render = (timestamp?: number) => {
            frameTimer.update(timestamp);
            const delta = Math.min(frameTimer.getDelta(), 0.1);
            updateKeyboardMovement(delta);
            controls.update();
            renderer.render(scene, camera);
            updateGizmo();
            rafId = window.requestAnimationFrame(render);
        };
        render();

        return () => {
            disposed = true;
            syncSceneRenderRef.current = null;
            syncSelectedDeviceVisualsRef.current = null;
            window.cancelAnimationFrame(rafId);
            resizeObserver.disconnect();
            worldGridRef.current = null;
            chunkGridGroupRef.current = null;
            axisGroupRef.current = null;
            buildAxisGuideGroupRef.current = null;
            focusCameraByPivotRef.current = null;

            renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
            renderer.domElement.removeEventListener("pointermove", handlePointerMove);
            renderer.domElement.removeEventListener("pointerup", handlePointerUp);
            renderer.domElement.removeEventListener("pointerleave", handlePointerLeave);
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
            window.removeEventListener("blur", clearMoveKeys);

            controls.dispose();
            frameTimer.dispose();

            axisXGeometry.dispose();
            axisZGeometry.dispose();
            axisXMaterial.dispose();
            axisZMaterial.dispose();

            clearSceneGroups();
            clearChunkGrids();
            clearPlacementPreview();
            hideBoneDirectionGizmo();
            clearDragSelectionState();
            scene.remove(placementGroup);
            scene.remove(selectedDeviceOutlineGroup);
            scene.remove(collisionGroup);
            scene.remove(chunkGridGroup);
            scene.remove(placementPreviewGroup);
            scene.remove(boneDirectionGizmoGroup);
            scene.remove(hoverPreviewGroup);
            scene.remove(buildAxisGuideGroup);
            disposeObjectTree(buildAxisGuideGroup);
            boneDirectionRingHitGeometry.dispose();
            boneDirectionRingHitMaterial.dispose();
            boneDirectionRingGeometry.dispose();
            boneDirectionRingMaterial.dispose();
            boneDirectionLineEntries.forEach((entry) => {
                entry.line.geometry.dispose();
            });
            boneDirectionLineMaterial.dispose();
            colliderGeometry.dispose();
            disposeMaterial(colliderMaterial);
            hoverBoxGeometry.dispose();
            disposeMaterial(hoverBoxMaterial);
            hoverPreviewGroupRef.current = null;
            placementPreviewGroupRef.current = null;
            clearPlacementPreviewRef.current = null;
            syncBoneDirectionGizmoRef.current = null;

            placementPlane.geometry.dispose();
            disposeMaterial(placementPlane.material);

            worldGrid.geometry.dispose();
            disposeMaterial(worldGrid.material);

            applyEditorLightsRef.current = null;
            executeDeleteSceneItemsRef.current = () => { };

            flushDeferredDisposals();
            renderer.dispose();
            mount.removeChild(renderer.domElement);
        };
    }, []);

    useEffect(() => {
        editModeRef.current = editMode;
        if (!editMode && hoverPreviewGroupRef.current) {
            hoverPreviewGroupRef.current.clear();
            hoverPreviewGroupRef.current.visible = false;
        }
        if (!editMode) {
            clearPlacementPreviewRef.current?.();
        }
        if (worldGridRef.current) {
            setGridOpacity(worldGridRef.current, editMode ? GRID_OPACITY_EDIT : GRID_OPACITY_VIEW);
        }
        const chunkGroup = chunkGridGroupRef.current;
        if (chunkGroup) {
            chunkGroup.children.forEach((child) => {
                if (!(child instanceof THREE.GridHelper)) return;
                setGridOpacity(child, editMode ? GRID_OPACITY_EDIT : GRID_OPACITY_VIEW);
            });
        }
        if (axisGroupRef.current) {
            axisGroupRef.current.visible = editMode;
        }
        if (!editMode && buildAxisGuideGroupRef.current) {
            buildAxisGuideGroupRef.current.visible = false;
        }
        syncSelectedDeviceVisualsRef.current?.();
        syncBoneDirectionGizmoRef.current?.();
    }, [editMode]);

    const handleGizmoPivotClick = (pivot: GizmoPivotKey) => {
        focusCameraByPivotRef.current?.(pivot);
    };

    const handleGizmoPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        suppressPlacementRef.current = true;
    };

    const handleDeleteConfirmationClose = () => {
        setPendingDeleteConfirmation(null);
    };

    const handleDeleteConfirmationConfirm = () => {
        const pending = pendingDeleteConfirmation;
        if (!pending) return;
        setPendingDeleteConfirmation(null);
        executeDeleteSceneItemsRef.current(
            new Set(pending.entityIds),
            new Set(pending.cascadeIds),
        );
    };

    return (
        <div
            className="relative size-full overflow-hidden"
            style={{
                backgroundColor: "#070d16",
                backgroundImage:
                    "linear-gradient(45deg, rgba(9, 14, 24, 0.96) 25%, transparent 25%), linear-gradient(-45deg, rgba(9, 14, 24, 0.96) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(9, 14, 24, 0.96) 75%), linear-gradient(-45deg, transparent 75%, rgba(9, 14, 24, 0.96) 75%)",
                backgroundSize: "40px 40px",
                backgroundPosition: "0 0, 0 20px, 20px -20px, -20px 0",
            }}
        >
            <div className="flex absolute flex-col h-full left-2 py-2">
                <div className="flex flex-1">
                    {editMode ? <Palette device={building} setDevice={setBuilding} activeTool={activeTool} setActiveTool={setActiveTool} /> : <></>}
                </div>
                <div className="flex flex-col gap-1">
                    {controls.map((control) => (
                        <div key={control.id} className="flex items-center gap-2 text-[11px] text-[#d1def4]">
                            <div className="flex min-w-[62px] items-center justify-center rounded border border-[#40597a] bg-[#15263d] px-2 py-1 text-[10px] font-bold tracking-[0.08em] text-[#d9e4f5]">
                                {control.key}
                            </div>
                            <span className="text-[11px]">{control.label}</span>
                        </div>
                    ))}
                </div>
            </div>
            <div ref={mountRef} className="size-full" />
            <div className="pointer-events-none absolute inset-0">
                <div
                    ref={marqueeSelectionBoxRef}
                    className="absolute hidden border border-emerald-300/85 bg-emerald-400/15"
                />
            </div>
            <div ref={gizmoRef} className="pointer-events-none absolute right-2 bottom-2 size-20">
                <div
                    ref={(node) => { gizmoNodesRef.current.origin = node; }}
                    className="absolute h-4 w-4 rounded-full border border-[#162842] bg-[#2f63f3]"
                    style={{
                        left: "50%",
                        top: "50%",
                        transform: "translate(-50%, -50%)",
                        boxShadow: "0 0 8px rgba(47, 99, 243, 0.4)",
                    }}
                />
                <div
                    ref={(node) => { gizmoNodesRef.current.posX = node; }}
                    className="pointer-events-auto absolute flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border border-[#470d16] bg-[#9f1f2d] text-[9px] font-bold text-black"
                    onPointerDown={handleGizmoPointerDown}
                    onClick={() => handleGizmoPivotClick("posX")}
                >
                    X
                </div>
                <div
                    ref={(node) => { gizmoNodesRef.current.negX = node; }}
                    className="pointer-events-auto absolute h-4 w-4 cursor-pointer rounded-full border border-[#470d16] bg-[#9f1f2d]"
                    onPointerDown={handleGizmoPointerDown}
                    onClick={() => handleGizmoPivotClick("negX")}
                />
                <div
                    ref={(node) => { gizmoNodesRef.current.posY = node; }}
                    className="pointer-events-auto absolute flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border border-[#104e2b] bg-[#21a84f] text-[9px] font-bold text-black"
                    onPointerDown={handleGizmoPointerDown}
                    onClick={() => handleGizmoPivotClick("posY")}
                >
                    Y
                </div>
                <div
                    ref={(node) => { gizmoNodesRef.current.negY = node; }}
                    className="pointer-events-auto absolute h-4 w-4 cursor-pointer rounded-full border border-[#104e2b] bg-[#21a84f]"
                    onPointerDown={handleGizmoPointerDown}
                    onClick={() => handleGizmoPivotClick("negY")}
                />
                <div
                    ref={(node) => { gizmoNodesRef.current.posZ = node; }}
                    className="pointer-events-auto absolute flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border border-[#0c235f] bg-[#2454d6] text-[9px] font-bold text-black"
                    onPointerDown={handleGizmoPointerDown}
                    onClick={() => handleGizmoPivotClick("posZ")}
                >
                    Z
                </div>
                <div
                    ref={(node) => { gizmoNodesRef.current.negZ = node; }}
                    className="pointer-events-auto absolute h-4 w-4 cursor-pointer rounded-full border border-[#0c235f] bg-[#2454d6]"
                    onPointerDown={handleGizmoPointerDown}
                    onClick={() => handleGizmoPivotClick("negZ")}
                />
            </div>
            <InputWindow
                open={pendingDeleteConfirmation != null}
                title={t("workspace.delete.confirm_title", "Confirm deletion")}
                onClose={handleDeleteConfirmationClose}
                onConfirm={handleDeleteConfirmationConfirm}
            >
                <div className="text-center">
                    {pendingDeleteConfirmation
                        ? t(
                            "workspace.delete.confirm_non_decoration",
                            `This action will delete ${pendingDeleteConfirmation.deviceCount} device(s) and ${pendingDeleteConfirmation.totalCount} item(s) in total. Continue?`,
                        )
                        : ""}
                </div>
            </InputWindow>
        </div>
    );
}
