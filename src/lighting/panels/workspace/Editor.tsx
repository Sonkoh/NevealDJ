import { useLighting } from "@/lighting/Context";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Palette } from "./Palette";
import { DeviceModelEntry } from "../devices/DeviceModelWindow";

type GridPosition = {
    x: number;
    y: number;
    z: number;
};

const BLOCK_SIZE = 1;
const MAIN_GRID_SIZE = 16;
const WORLD_GRID_SIZE = 192;
const WORLD_GRID_DIVISIONS = 12;
const GRID_OPACITY_EDIT = 1;
const GRID_OPACITY_VIEW = 0.2;
type GizmoNodeKey = "origin" | "posX" | "negX" | "posY" | "negY" | "posZ" | "negZ";
type GizmoPivotKey = Exclude<GizmoNodeKey, "origin">;

const toGridKey = ({ x, y, z }: GridPosition) => `${x},${y},${z}`;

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
    const { editMode } = useLighting();
    const [building, setBuilding] = useState<DeviceModelEntry|null>(null);
    const buildingRef = useRef<DeviceModelEntry | null>(building);
    const editModeRef = useRef(editMode);
    const mountRef = useRef<HTMLDivElement | null>(null);
    const gizmoRef = useRef<HTMLDivElement | null>(null);
    const worldGridRef = useRef<THREE.GridHelper | null>(null);
    const mainGridRef = useRef<THREE.GridHelper | null>(null);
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
    }, [building]);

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

        const mainGrid = new THREE.GridHelper(
            MAIN_GRID_SIZE,
            MAIN_GRID_SIZE,
            new THREE.Color("#334a6a"),
            new THREE.Color("#26354d"),
        );
        mainGrid.position.y = 0.001;
        setGridOpacity(mainGrid, editMode ? GRID_OPACITY_EDIT : GRID_OPACITY_VIEW);
        mainGridRef.current = mainGrid;
        scene.add(mainGrid);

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

        const blockGroup = new THREE.Group();
        scene.add(blockGroup);

        const blockGeometry = new THREE.BoxGeometry(BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
        const blockMaterial = new THREE.MeshStandardMaterial({
            color: "#95cfff",
            roughness: 0.35,
            metalness: 0.05,
        });
        const edgeGeometry = new THREE.EdgesGeometry(blockGeometry);
        const edgeMaterial = new THREE.LineBasicMaterial({
            color: "#0b1526",
            transparent: true,
            opacity: 0.95,
        });

        const occupied = new Set<string>();

        const addBlock = (position: GridPosition) => {
            
            if (position.y < 0 || buildingRef.current == null) return;

            const key = toGridKey(position);
            if (occupied.has(key)) return;

            const cube = new THREE.Mesh(blockGeometry, blockMaterial);
            cube.position.set(
                position.x * BLOCK_SIZE + BLOCK_SIZE / 2,
                position.y * BLOCK_SIZE + BLOCK_SIZE / 2,
                position.z * BLOCK_SIZE + BLOCK_SIZE / 2,
            );
            cube.userData.gridPosition = { ...position };

            const edges = new THREE.LineSegments(edgeGeometry, edgeMaterial);
            cube.add(edges);

            blockGroup.add(cube);
            occupied.add(key);
        };

        const raycaster = new THREE.Raycaster();
        const pointer = new THREE.Vector2();
        const pointerDownPosition = new THREE.Vector2();
        let dragged = false;

        const setPointer = (event: PointerEvent) => {
            const rect = renderer.domElement.getBoundingClientRect();
            pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        };

        const handlePointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            suppressPlacementRef.current = false;
            pointerDownPosition.set(event.clientX, event.clientY);
            dragged = false;
        };

        const handlePointerMove = (event: PointerEvent) => {
            if (dragged) return;
            const dx = Math.abs(event.clientX - pointerDownPosition.x);
            const dy = Math.abs(event.clientY - pointerDownPosition.y);
            if (dx + dy > 4) dragged = true;
        };

        const handlePointerUp = (event: PointerEvent) => {
            if (event.button !== 0 || dragged) return;
            if (suppressPlacementRef.current) {
                suppressPlacementRef.current = false;
                return;
            }
            if (!editModeRef.current) return;

            setPointer(event);
            raycaster.setFromCamera(pointer, camera);

            const blockHits = raycaster.intersectObjects(blockGroup.children, false);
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

                    addBlock({
                        x: gridPosition.x + offset.x,
                        y: gridPosition.y + offset.y,
                        z: gridPosition.z + offset.z,
                    });
                    return;
                }
            }

            const planeHit = raycaster.intersectObject(placementPlane, false)[0];
            if (!planeHit) return;

            addBlock({
                x: snapToGrid(planeHit.point.x),
                y: 0,
                z: snapToGrid(planeHit.point.z),
            });
        };

        renderer.domElement.addEventListener("pointerdown", handlePointerDown);
        renderer.domElement.addEventListener("pointermove", handlePointerMove);
        renderer.domElement.addEventListener("pointerup", handlePointerUp);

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
            controls.update();
            renderer.render(scene, camera);
            updateGizmo();
            rafId = window.requestAnimationFrame(render);
        };
        render();

        return () => {
            window.cancelAnimationFrame(rafId);
            resizeObserver.disconnect();
            worldGridRef.current = null;
            mainGridRef.current = null;
            axisGroupRef.current = null;
            focusCameraByPivotRef.current = null;

            renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
            renderer.domElement.removeEventListener("pointermove", handlePointerMove);
            renderer.domElement.removeEventListener("pointerup", handlePointerUp);

            controls.dispose();

            axisXGeometry.dispose();
            axisZGeometry.dispose();
            axisXMaterial.dispose();
            axisZMaterial.dispose();

            blockGeometry.dispose();
            blockMaterial.dispose();
            edgeGeometry.dispose();
            edgeMaterial.dispose();

            placementPlane.geometry.dispose();
            disposeMaterial(placementPlane.material);

            worldGrid.geometry.dispose();
            disposeMaterial(worldGrid.material);
            mainGrid.geometry.dispose();
            disposeMaterial(mainGrid.material);

            renderer.dispose();
            mount.removeChild(renderer.domElement);
        };
    }, []);

    useEffect(() => {
        editModeRef.current = editMode;
        if (worldGridRef.current) {
            setGridOpacity(worldGridRef.current, editMode ? GRID_OPACITY_EDIT : GRID_OPACITY_VIEW);
        }
        if (mainGridRef.current) {
            setGridOpacity(mainGridRef.current, editMode ? GRID_OPACITY_EDIT : GRID_OPACITY_VIEW);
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
            {editMode ? <Palette device={building} setDevice={setBuilding}/> : <></>}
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
