import { useLighting } from "@/lighting/Context";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Palette } from "./Palette";
import { DeviceModelEntry } from "../devices/DeviceModelWindow";
import { DMXGroup } from "@/lighting/Channels";
import { getDeviceModelById } from "@/lighting/devices/List";
import type { SceneData, SceneDecoration, SceneDevice } from "@/lighting/scenes/SceneSystem";
import type { DeviceRenderContext } from "@/lighting/devices/DeviceModel";

type GridPosition = {
    x: number;
    y: number;
    z: number;
};

const BLOCK_SIZE = 1;
const PREVIEW_OPACITY = 0.35;
const KEYBOARD_MOVE_SPEED = 12;
const MAIN_GRID_SIZE = 16;
const MAIN_GRID_HALF_SIZE = MAIN_GRID_SIZE / 2;
const WORLD_GRID_SIZE = 192;
const WORLD_GRID_DIVISIONS = 12;
const GRID_OPACITY_EDIT = 1;
const GRID_OPACITY_VIEW = 0.2;
type GizmoNodeKey = "origin" | "posX" | "negX" | "posY" | "negY" | "posZ" | "negZ";
type GizmoPivotKey = Exclude<GizmoNodeKey, "origin">;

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
};

type SceneRenderInstruction = {
    id: string;
    modelId: string;
    context: DeviceRenderContext;
};

function normalizeGridPosition(position: { x: number; y: number; z?: number }): GridPosition {
    return {
        x: Math.trunc(position.x),
        y: Math.trunc(position.y),
        z: Math.trunc(position.z ?? 0),
    };
}

function extractRenderableSceneItems(scene: SceneData): SceneRenderable[] {
    const toRenderableFromDevice = (device: SceneDevice): SceneRenderable => ({
        id: `device:${device.id}`,
        modelId: device.device_model,
        position: normalizeGridPosition(device.properties.position),
    });
    const toRenderableFromDecoration = (decoration: SceneDecoration): SceneRenderable => ({
        id: `decoration:${decoration.id}`,
        modelId: decoration.decoration_model,
        position: normalizeGridPosition(decoration.properties.position),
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

function buildFloorAreaPositions(start: GridPosition, end: GridPosition): GridPosition[] {
    const minX = Math.min(start.x, end.x);
    const maxX = Math.max(start.x, end.x);
    const minZ = Math.min(start.z, end.z);
    const maxZ = Math.max(start.z, end.z);
    const positions: GridPosition[] = [];
    for (let x = minX; x <= maxX; x += 1) {
        for (let z = minZ; z <= maxZ; z += 1) {
            positions.push({ x, y: 0, z });
        }
    }
    return positions;
}

const SUPPORT_DIRECTIONS: readonly GridPosition[] = [
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: -1, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 0, y: 0, z: -1 },
];

function collectFloatingEntityIds(scene: SceneData, removedEntityId?: string): Set<string> {
    const entities = extractRenderableSceneItems(scene).filter((entity) => entity.id !== removedEntityId);
    if (entities.length === 0) return new Set<string>();

    const entityById = new Map(entities.map((entity) => [entity.id, entity]));
    const entityIdByKey = new Map(entities.map((entity) => [toGridKey(entity.position), entity.id]));
    const supportedIds = new Set<string>();
    const queue: SceneRenderable[] = [];

    entities.forEach((entity) => {
        // Any connected component that reaches ground (y <= 0) is considered supported.
        if (entity.position.y > 0) return;
        supportedIds.add(entity.id);
        queue.push(entity);
    });

    let queueIndex = 0;
    while (queueIndex < queue.length) {
        const current = queue[queueIndex++];
        for (const direction of SUPPORT_DIRECTIONS) {
            const neighborId = entityIdByKey.get(toGridKey({
                x: current.position.x + direction.x,
                y: current.position.y + direction.y,
                z: current.position.z + direction.z,
            }));
            if (!neighborId || supportedIds.has(neighborId)) continue;
            const neighbor = entityById.get(neighborId);
            if (!neighbor) continue;
            supportedIds.add(neighborId);
            queue.push(neighbor);
        }
    }

    const floatingIds = new Set<string>();
    entities.forEach((entity) => {
        if (supportedIds.has(entity.id)) return;
        floatingIds.add(entity.id);
    });

    return floatingIds;
}

function collectDeleteCascadeEntityIds(scene: SceneData, rootEntityId: string): Set<string> {
    const cascadeIds = new Set<string>([rootEntityId]);
    const floatingBefore = collectFloatingEntityIds(scene);
    const floatingAfter = collectFloatingEntityIds(scene, rootEntityId);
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
        instructions.push({
            id: item.id,
            modelId: item.modelId,
            context: { position: { ...item.position } },
        });
    });

    return instructions;
}

function disposeObjectTree(root: THREE.Object3D) {
    root.traverse((node) => {
        const isDisposableNode =
            node instanceof THREE.Mesh ||
            node instanceof THREE.Line ||
            node instanceof THREE.Points;
        if (!isDisposableNode) return;
        if (node.geometry) node.geometry.dispose();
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

export function Editor() {
    const { editMode, sceneData, saveScene } = useLighting();
    const [building, setBuilding] = useState<DeviceModelEntry|null>(null);
    const [deleteMode, setDeleteMode] = useState(false);
    const buildingRef = useRef<DeviceModelEntry | null>(building);
    const deleteModeRef = useRef(deleteMode);
    const latestSceneRef = useRef<SceneData | null>(sceneData);
    const saveSceneRef = useRef(saveScene);
    const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
    const syncSceneRenderRef = useRef<(() => Promise<void>) | null>(null);
    const editModeRef = useRef(editMode);
    const hoverPreviewGroupRef = useRef<THREE.Group | null>(null);
    const placementPreviewGroupRef = useRef<THREE.Group | null>(null);
    const clearPlacementPreviewRef = useRef<(() => void) | null>(null);
    const mountRef = useRef<HTMLDivElement | null>(null);
    const gizmoRef = useRef<HTMLDivElement | null>(null);
    const worldGridRef = useRef<THREE.GridHelper | null>(null);
    const chunkGridGroupRef = useRef<THREE.Group | null>(null);
    const axisGroupRef = useRef<THREE.Group | null>(null);
    const focusCameraByPivotRef = useRef<((pivot: GizmoPivotKey) => void) | null>(null);
    const suppressPlacementRef = useRef(false);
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
        clearPlacementPreviewRef.current?.();
    }, [building]);

    useEffect(() => {
        deleteModeRef.current = deleteMode;
        if (!deleteMode && hoverPreviewGroupRef.current) {
            hoverPreviewGroupRef.current.clear();
            hoverPreviewGroupRef.current.visible = false;
        }
        clearPlacementPreviewRef.current?.();
    }, [deleteMode]);

    useEffect(() => {
        latestSceneRef.current = sceneData;
        void syncSceneRenderRef.current?.();
    }, [sceneData]);

    useEffect(() => {
        saveSceneRef.current = saveScene;
    }, [saveScene]);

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

        const ambient = new THREE.AmbientLight("#9cbbe1", 0.5);
        scene.add(ambient);

        const keyLight = new THREE.DirectionalLight("#ffffff", 1);
        keyLight.position.set(15, 20, 8);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight("#4f7eff", 0.25);
        fillLight.position.set(-10, 8, -14);
        scene.add(fillLight);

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

        let disposed = false;
        let renderRevision = 0;
        let placementPreviewRevision = 0;
        let placementPreviewKey: string | null = null;

        const clearSceneGroups = () => {
            const renderedObjects = [...placementGroup.children];
            renderedObjects.forEach((child) => {
                placementGroup.remove(child);
                disposeObjectTree(child);
            });
            const colliders = [...collisionGroup.children];
            colliders.forEach((collider) => {
                collisionGroup.remove(collider);
            });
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
            const grids = [...chunkGroup.children];
            grids.forEach((child) => {
                chunkGroup.remove(child);
                if (child instanceof THREE.GridHelper) {
                    child.geometry.dispose();
                    disposeMaterial(child.material);
                    return;
                }
                disposeObjectTree(child);
            });
        };

        const syncChunkGrids = (renderables: SceneRenderable[]) => {
            clearChunkGrids();
            const chunkGroup = chunkGridGroupRef.current;
            if (!chunkGroup) return;

            const chunkKeys = new Set<string>(["0,0"]);
            renderables.forEach((entity) => {
                chunkKeys.add(toChunkKey(entity.position));
            });

            chunkKeys.forEach((key) => {
                const parsed = parseChunkKey(key);
                if (!parsed) return;
                chunkGroup.add(createChunkGrid(parsed.chunkX, parsed.chunkZ));
            });
        };

        const clearDeleteHoverPreview = () => {
            if (!hoverPreviewGroupRef.current) return;
            hoverPreviewGroupRef.current.clear();
            hoverPreviewGroupRef.current.visible = false;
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
        };
        clearPlacementPreviewRef.current = clearPlacementPreview;

        const applyPlacementPreviewOpacity = (root: THREE.Object3D) => {
            root.traverse((node) => {
                const isDrawableNode =
                    node instanceof THREE.Mesh ||
                    node instanceof THREE.Line ||
                    node instanceof THREE.Points;
                if (!isDrawableNode) return;
                const materials = Array.isArray(node.material) ? node.material : [node.material];
                materials.forEach((material) => {
                    material.transparent = true;
                    material.opacity = Math.min(material.opacity, PREVIEW_OPACITY);
                    material.depthWrite = false;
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
            const nextObjects: THREE.Object3D[] = [];
            const nextColliders: THREE.Mesh[] = [];

            for (const entity of renderables) {
                const collider = new THREE.Mesh(colliderGeometry, colliderMaterial);
                collider.position.set(
                    entity.position.x + BLOCK_SIZE / 2,
                    entity.position.y + BLOCK_SIZE / 2,
                    entity.position.z + BLOCK_SIZE / 2,
                );
                collider.userData.gridPosition = { ...entity.position };
                collider.userData.entityId = entity.id;
                nextColliders.push(collider);
            }

            for (const instruction of renderInstructions) {
                const DeviceClass = getDeviceModelById(instruction.modelId);
                if (!DeviceClass) continue;
                try {
                    const object = await DeviceClass.render(instruction.context);
                    object.userData.gridPosition = { ...instruction.context.position };
                    object.userData.entityId = instruction.id;
                    nextObjects.push(object);
                } catch (error) {
                    console.warn("failed to render scene item", instruction.modelId, error);
                }
            }

            if (disposed || revision !== renderRevision) {
                nextObjects.forEach((object) => disposeObjectTree(object));
                nextColliders.length = 0;
                return;
            }

            clearSceneGroups();
            nextObjects.forEach((object) => placementGroup.add(object));
            nextColliders.forEach((collider) => collisionGroup.add(collider));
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

                    const occupiedKeys = buildOccupiedKeySet(currentScene);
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
                            channel: 0,
                            channels_group: DMXGroup.A,
                            device_model: activeModel.id,
                            properties: { position: nextPosition },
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

        const queueDeleteSceneItem = (entityId: string | undefined) => {
            if (!entityId) return;
            saveQueueRef.current = saveQueueRef.current
                .then(async () => {
                    const currentScene = latestSceneRef.current;
                    if (!currentScene) return;

                    const cascadeIds = collectDeleteCascadeEntityIds(currentScene, entityId);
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

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        const pointerDownPosition = new THREE.Vector2();
        let dragged = false;
        let pointerPressed = false;
        let floorAreaStart: GridPosition | null = null;
        let floorAreaCurrent: GridPosition | null = null;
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
        const frameClock = new THREE.Clock();

        const clearFloorAreaDrag = () => {
            floorAreaStart = null;
            floorAreaCurrent = null;
            controls.enabled = true;
        };

        const isEditableTarget = (target: EventTarget | null) => {
            const node = target as HTMLElement | null;
            if (!node) return false;
            const tag = node.tagName.toLowerCase();
            if (tag === "input" || tag === "textarea" || tag === "select") return true;
            return node.isContentEditable;
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (isEditableTarget(event.target)) return;
            const code = event.code;
            if (code === "KeyW" || code === "KeyA" || code === "KeyS" || code === "KeyD") {
                event.preventDefault();
            }
            if (code === "KeyW") moveKeys.forward = true;
            if (code === "KeyS") moveKeys.backward = true;
            if (code === "KeyA") moveKeys.left = true;
            if (code === "KeyD") moveKeys.right = true;
            if (code === "ShiftLeft" || code === "ShiftRight") moveKeys.fast = true;
        };

        const handleKeyUp = (event: KeyboardEvent) => {
            const code = event.code;
            if (code === "KeyW") moveKeys.forward = false;
            if (code === "KeyS") moveKeys.backward = false;
            if (code === "KeyA") moveKeys.left = false;
            if (code === "KeyD") moveKeys.right = false;
            if (code === "ShiftLeft" || code === "ShiftRight") moveKeys.fast = false;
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

        const setPointer = (event: PointerEvent) => {
            const rect = renderer.domElement.getBoundingClientRect();
            pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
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

        const updatePlacementPreview = async (event: PointerEvent) => {
            if (!editModeRef.current || deleteModeRef.current) {
                clearPlacementPreview();
                return;
            }
            const selectedModel = buildingRef.current;
            const currentScene = latestSceneRef.current;
            if (!selectedModel || !currentScene) {
                clearPlacementPreview();
                return;
            }
            const isFloorModel = selectedModel.id === "FLOOR";

            setPointer(event);
            raycaster.setFromCamera(pointer, camera);
            const target = isFloorModel
                ? resolveFloorPlacementTargetFromPointer()
                : resolvePlacementTargetFromPointer();
            if (!target) {
                clearPlacementPreview();
                return;
            }

            const rawPreviewPositions = isFloorModel && pointerPressed && floorAreaStart
                ? buildFloorAreaPositions(floorAreaStart, target)
                : [target];
            const occupiedKeys = buildOccupiedKeySet(currentScene);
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

            const previewKey = `${selectedModel.id}:${previewPositions.map((position) => toGridKey(position)).join("|")}`;
            if (placementPreviewKey === previewKey && placementPreviewGroup.children.length > 0) return;

            const DeviceClass = getDeviceModelById(selectedModel.id);
            if (!DeviceClass) {
                clearPlacementPreview();
                return;
            }

            const revision = ++placementPreviewRevision;
            placementPreviewKey = previewKey;
            let previewObjects: THREE.Object3D[];
            try {
                previewObjects = await Promise.all(
                    previewPositions.map((position) => DeviceClass.render({ position: { ...position } })),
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

            previewObjects.forEach((object) => applyPlacementPreviewOpacity(object));
            const staleChildren = [...placementPreviewGroup.children];
            staleChildren.forEach((child) => {
                placementPreviewGroup.remove(child);
                disposeObjectTree(child);
            });
            previewObjects.forEach((object) => placementPreviewGroup.add(object));
            placementPreviewGroup.visible = true;
        };

        const updateDeleteHover = (event: PointerEvent) => {
            if (!editModeRef.current || !deleteModeRef.current) {
                clearDeleteHoverPreview();
                return;
            }

            setPointer(event);
            raycaster.setFromCamera(pointer, camera);
            const blockHits = raycaster.intersectObjects(collisionGroup.children, false);
            const hit = blockHits[0];
            const mesh = hit?.object as THREE.Mesh | undefined;
            const entityId = mesh?.userData.entityId as string | undefined;
            const currentScene = latestSceneRef.current;
            if (!entityId || !currentScene) {
                clearDeleteHoverPreview();
                return;
            }

            renderDeleteHoverPreview(collectDeleteCascadeEntityIds(currentScene, entityId));
        };

        const handlePointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            suppressPlacementRef.current = false;
            pointerDownPosition.set(event.clientX, event.clientY);
            dragged = false;
            pointerPressed = true;

            if (!editModeRef.current || deleteModeRef.current || buildingRef.current?.id !== "FLOOR") {
                clearFloorAreaDrag();
                return;
            }

            setPointer(event);
            raycaster.setFromCamera(pointer, camera);
            const start = resolveFloorPlacementTargetFromPointer();
            if (!start) {
                clearFloorAreaDrag();
                return;
            }
            floorAreaStart = { ...start };
            floorAreaCurrent = { ...start };
            controls.enabled = false;
        };

        const handlePointerMove = (event: PointerEvent) => {
            if (!dragged) {
                const dx = Math.abs(event.clientX - pointerDownPosition.x);
                const dy = Math.abs(event.clientY - pointerDownPosition.y);
                if (dx + dy > 4) dragged = true;
            }

            if (pointerPressed && floorAreaStart && buildingRef.current?.id === "FLOOR" && !deleteModeRef.current) {
                setPointer(event);
                raycaster.setFromCamera(pointer, camera);
                const current = resolveFloorPlacementTargetFromPointer();
                if (current) {
                    floorAreaCurrent = { ...current };
                }
            }

            void updatePlacementPreview(event);
            updateDeleteHover(event);
        };

        const handlePointerUp = (event: PointerEvent) => {
            if (event.button !== 0) return;
            if (suppressPlacementRef.current) {
                suppressPlacementRef.current = false;
                pointerPressed = false;
                clearFloorAreaDrag();
                return;
            }
            if (!editModeRef.current) {
                pointerPressed = false;
                clearFloorAreaDrag();
                return;
            }

            setPointer(event);
            raycaster.setFromCamera(pointer, camera);

            const blockHits = raycaster.intersectObjects(collisionGroup.children, false);
            if (deleteModeRef.current) {
                if (dragged) {
                    pointerPressed = false;
                    clearFloorAreaDrag();
                    return;
                }
                const hit = blockHits[0];
                const mesh = hit?.object as THREE.Mesh | undefined;
                const entityId = mesh?.userData.entityId as string | undefined;
                queueDeleteSceneItem(entityId);
                clearDeleteHoverPreview();
                pointerPressed = false;
                clearFloorAreaDrag();
                return;
            }

            const selectedModel = buildingRef.current;
            const isFloorAreaMode = selectedModel?.id === "FLOOR" && floorAreaStart !== null;
            if (isFloorAreaMode) {
                const start = floorAreaStart;
                if (!start) {
                    pointerPressed = false;
                    clearFloorAreaDrag();
                    return;
                }
                const end = resolveFloorPlacementTargetFromPointer() ?? floorAreaCurrent ?? start;
                queuePlaceSceneItems(buildFloorAreaPositions(start, end));
                clearPlacementPreview();
                pointerPressed = false;
                clearFloorAreaDrag();
                return;
            }

            if (dragged) {
                pointerPressed = false;
                clearFloorAreaDrag();
                return;
            }

            const target = resolvePlacementTargetFromPointer();
            if (!target) {
                pointerPressed = false;
                clearFloorAreaDrag();
                return;
            }
            queuePlaceSceneItem(target);
            clearPlacementPreview();
            pointerPressed = false;
            clearFloorAreaDrag();
        };

        const handlePointerLeave = () => {
            pointerPressed = false;
            clearFloorAreaDrag();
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
        const render = () => {
            const delta = Math.min(frameClock.getDelta(), 0.1);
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
            window.cancelAnimationFrame(rafId);
            resizeObserver.disconnect();
            worldGridRef.current = null;
            chunkGridGroupRef.current = null;
            axisGroupRef.current = null;
            focusCameraByPivotRef.current = null;

            renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
            renderer.domElement.removeEventListener("pointermove", handlePointerMove);
            renderer.domElement.removeEventListener("pointerup", handlePointerUp);
            renderer.domElement.removeEventListener("pointerleave", handlePointerLeave);
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
            window.removeEventListener("blur", clearMoveKeys);

            controls.dispose();

            axisXGeometry.dispose();
            axisZGeometry.dispose();
            axisXMaterial.dispose();
            axisZMaterial.dispose();

            clearSceneGroups();
            clearChunkGrids();
            clearPlacementPreview();
            scene.remove(placementGroup);
            scene.remove(collisionGroup);
            scene.remove(chunkGridGroup);
            scene.remove(placementPreviewGroup);
            scene.remove(hoverPreviewGroup);
            colliderGeometry.dispose();
            disposeMaterial(colliderMaterial);
            hoverBoxGeometry.dispose();
            disposeMaterial(hoverBoxMaterial);
            hoverPreviewGroupRef.current = null;
            placementPreviewGroupRef.current = null;
            clearPlacementPreviewRef.current = null;

            placementPlane.geometry.dispose();
            disposeMaterial(placementPlane.material);

            worldGrid.geometry.dispose();
            disposeMaterial(worldGrid.material);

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
    }, [editMode]);

    const handleGizmoPivotClick = (pivot: GizmoPivotKey) => {
        focusCameraByPivotRef.current?.(pivot);
    };

    const handleGizmoPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        suppressPlacementRef.current = true;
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
            {editMode ? <Palette device={building} setDevice={setBuilding} deleteMode={deleteMode} setDeleteMode={setDeleteMode} /> : <></>}
            <div ref={mountRef} className="size-full" />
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
        </div>
    );
}
