/* @refresh skip */
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import Background from "./hooks/Background";
import Content from "./hooks/Content";
import CanvasLayer from "./hooks/CanvasLayer";
import Drag from "./hooks/Drag";
import { useLightingContext } from "../context/LightingContext";
import { useWorkspaceViewContext } from "../context/WorkspaceViewContext";
import { ZoomControls } from "./hooks/Zoom";
import { PALETTE, TRUSS_HEIGHT } from "./constants";
import * as Cursor from "./hooks/Cursor";
import SelectionSquare from "./hooks/SelectionSquare";
import Guides from "./hooks/Guides";
import { useI18n } from "../../../i18n";
import Stage from "./devices/Stage";
import { notifyError } from "../../../shared/utils/notifications";

const LEGACY_TRUSS_WIDTH_PCT = 40;

const getDecorationTypeId = (device: any) => {
    const raw = device?.ID ?? device?.device_type ?? device?.deviceType ?? device?.type ?? device?.kind;
    const id = raw == null ? "" : String(raw).toUpperCase();
    return id || "TRUSS";
};

const getDecorationHeight = (device: any, widthPx: number) => {
    const height = Number(device?.height);
    if (Number.isFinite(height)) return height;
    const type = getDecorationTypeId(device);
    if (type === "STAGE") {
        return Math.max(40, Math.round(widthPx * 0.3));
    }
    return TRUSS_HEIGHT;
};

const isDecorationDevice = (device: any) => {
    if (!device) return false;
    if (device.device === false) return true;
    const type = getDecorationTypeId(device);
    return type === "TRUSS" || type === "STAGE";
};

function Workspace() {
    const { t } = useI18n();
    const {
        devices,
        setDevices,
        setSelectedDeviceIds,
        setActiveDeviceId,
        selectedDeviceIds,
        selectedScene,
        configScenePath,
        sceneLayoutUnit,
        setSceneLayoutUnit,
        sceneLoadedPath,
        deviceTypes,
    } = useLightingContext();
    const {
        stageRef,
        zoom,
        pan,
        zoomIn,
        zoomOut,
        zoomReset,
        interactionLocked,
        lightsDimmed,
        toggleLightsDim,
        toggleInteractionLock,
    } = useWorkspaceViewContext();
    const migratedSceneRef = useRef<string | null>(null);
    const seededSceneRef = useRef<string | null>(null);
    const [dragPreview, setDragPreview] = useState<{
        deviceId: string;
        deviceTypeId: string;
        x: number;
        y: number;
        active: boolean;
    }>({
        deviceId: "",
        deviceTypeId: "",
        x: 0,
        y: 0,
        active: false,
    });
    const selectedIdSet = useMemo(
        () => new Set(selectedDeviceIds.map((id) => String(id))),
        [selectedDeviceIds],
    );
    const previewDevice = useMemo(() => {
        if (!dragPreview.active) return null;
        if (dragPreview.deviceTypeId) {
            const entry = deviceTypes.find((item) => item.id === dragPreview.deviceTypeId);
            if (entry?.device) return entry.device;
        }
        if (dragPreview.deviceId) {
            return PALETTE.find((item) => item.ID === dragPreview.deviceId) ?? null;
        }
        return null;
    }, [deviceTypes, dragPreview.active, dragPreview.deviceId, dragPreview.deviceTypeId]);
    const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        const target = event.target as HTMLElement | null;
        if (!target) return;
        if (
            target.closest("[data-device-id]") ||
            target.closest("[data-rotate-handle]") ||
            target.closest("[data-resize-edge]") ||
            target.closest("[data-beam-handle]") ||
            target.closest("button, input, textarea, select, [data-drag-ignore]")
        ) {
            return;
        }
        if (selectedDeviceIds.length) {
            setSelectedDeviceIds([]);
            setActiveDeviceId(null);
        }
        window.dispatchEvent(new CustomEvent("nevealdj:lighting:clear-timeline-selection"));
        try {
            stageRef.current?.focus();
        } catch (err) {
            // ignore focus errors
        }
    };

    const handleStagePointerDownCapture = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        const target = event.target as HTMLElement | null;
        if (!target) return;
        try {
            stageRef.current?.focus();
        } catch (err) {
            // ignore focus errors
        }
        if (
            target.closest("[data-device-id]") ||
            target.closest("[data-rotate-handle]") ||
            target.closest("[data-resize-edge]") ||
            target.closest("[data-beam-handle]") ||
            target.closest("button, input, textarea, select, [data-drag-ignore]")
        ) {
            return;
        }
        if (selectedDeviceIds.length) {
            setSelectedDeviceIds([]);
            setActiveDeviceId(null);
        }
        window.dispatchEvent(new CustomEvent("nevealdj:lighting:clear-timeline-selection"));
    };

    useEffect(() => {
        const scenePath =
            configScenePath ?? (selectedScene && selectedScene !== "none" ? selectedScene : null);
        if (!scenePath || sceneLoadedPath !== scenePath) return;
        if (seededSceneRef.current === scenePath) return;
        if (devices.length > 0) {
            seededSceneRef.current = scenePath;
            return;
        }
        const stage = stageRef.current;
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return;
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const mapped = Cursor.mapClientToContent(stage, centerX, centerY, pan, zoom);
        if (!mapped) return;

        (async () => {
            try {
                const api = (window as any).nevealdj;
                if (!api?.readLightingScene) return;
                const scene = await api.readLightingScene(scenePath);
                const decorationCount = Array.isArray(scene?.decorations)
                    ? scene.decorations.length
                    : Array.isArray(scene?.trusses)
                        ? scene.trusses.length
                        : 0;
                const deviceCount = Array.isArray(scene?.devices) ? scene.devices.length : 0;
                if (decorationCount || deviceCount) {
                    seededSceneRef.current = scenePath;
                    return;
                }
                seededSceneRef.current = scenePath;
        await Stage.create(scenePath, { x: mapped.x, y: mapped.y + 100 });
            } catch (err) {
                console.warn("[Workspace] failed to seed stage", err);
                seededSceneRef.current = null;
            }
        })();
    }, [configScenePath, devices.length, pan, sceneLoadedPath, selectedScene, stageRef, zoom]);

    useEffect(() => {
        const scenePath =
            configScenePath ?? (selectedScene && selectedScene !== "none" ? selectedScene : null);
        if (!scenePath) {
            migratedSceneRef.current = null;
            return;
        }
        if (sceneLoadedPath !== scenePath) {
            return;
        }
        const normalizedUnit =
            typeof sceneLayoutUnit === "string" ? sceneLayoutUnit.trim().toLowerCase() : "";
        if (normalizedUnit === "px") {
            migratedSceneRef.current = scenePath;
            return;
        }
        if (migratedSceneRef.current === scenePath) return;
        const stage = stageRef.current;
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return;

        const scaleX = rect.width / 100;
        const scaleY = rect.height / 100;
        const api = (window as any).nevealdj;
        const tasks: Promise<unknown>[] = [];

        const nextDevices = devices.map((device) => {
            const pos =
                device?.position && typeof device.position === "object"
                    ? device.position
                    : { x: device?.x ?? 0, y: device?.y ?? 0 };
            const rawX = Number(pos?.x ?? 0);
            const rawY = Number(pos?.y ?? 0);
            const nextPos = {
                x: (Number.isFinite(rawX) ? rawX : 0) * scaleX,
                y: (Number.isFinite(rawY) ? rawY : 0) * scaleY,
            };
            const isDecoration = isDecorationDevice(device);
            const decorationType = getDecorationTypeId(device);
            let nextWidth = device?.width;
            if (isDecoration && decorationType === "TRUSS") {
                const widthPercent = Number.isFinite(Number(device?.width))
                    ? Number(device.width)
                    : LEGACY_TRUSS_WIDTH_PCT;
                nextWidth = (widthPercent / 100) * rect.width;
            }
            if (device && typeof device.render === "function") {
                device.position = nextPos;
                if (isDecoration && decorationType === "TRUSS") {
                    device.width = nextWidth;
                }
                return device;
            }
            return {
                ...device,
                position: nextPos,
                x: nextPos.x,
                y: nextPos.y,
                width: isDecoration && decorationType === "TRUSS" ? nextWidth : device?.width,
            };
        });

        migratedSceneRef.current = scenePath;
        setSceneLayoutUnit("px");
        setDevices(nextDevices);

        if (api?.setLightingDeviceMeta) {
            nextDevices.forEach((device) => {
                if (!device || isDecorationDevice(device)) return;
                const id = String(device.id ?? "");
                if (!id) return;
                const pos =
                    device?.position && typeof device.position === "object"
                        ? device.position
                        : { x: device?.x ?? 0, y: device?.y ?? 0 };
                tasks.push(
                    api.setLightingDeviceMeta({
                        path: scenePath,
                        deviceId: id,
                        x: pos.x ?? 0,
                        y: pos.y ?? 0,
                    }),
                );
            });
        }

        if (api?.setLightingTrusses) {
            const trussLabel = t("lighting.deviceLabel.truss");
            const trusses = nextDevices
                .filter((device) => isDecorationDevice(device))
                .map((device) => {
                    const width = Number.isFinite(Number(device?.width))
                        ? Number(device.width)
                        : (LEGACY_TRUSS_WIDTH_PCT / 100) * rect.width;
                    const type = getDecorationTypeId(device);
                    const height =
                        type === "STAGE"
                            ? getDecorationHeight(device, width)
                            : undefined;
                    return {
                        id: String(device?.id ?? ""),
                        label: device?.label ?? device?.name ?? trussLabel,
                        type,
                        x: device?.position?.x ?? device?.x ?? 0,
                        y: device?.position?.y ?? device?.y ?? 0,
                        width,
                        height,
                        rotation: Number.isFinite(Number(device?.rotation)) ? Number(device.rotation) : 0,
                        color: device?.color ?? undefined,
                    };
                })
                .filter((truss) => truss.id);
            tasks.push(api.setLightingTrusses({ path: scenePath, trusses }));
        }

        if (api?.setLightingSceneLayoutUnit) {
            tasks.push(api.setLightingSceneLayoutUnit({ path: scenePath, unit: "px" }));
        }

        if (tasks.length) {
            Promise.allSettled(tasks).catch(() => undefined);
        }
    }, [
        configScenePath,
        devices,
        sceneLayoutUnit,
        selectedScene,
        sceneLoadedPath,
        setDevices,
        setSceneLayoutUnit,
        stageRef,
        t,
    ]);

    const createPaletteDevice = async (
        deviceId: string,
        deviceTypeId: string,
        clientX: number,
        clientY: number,
    ) => {
        if (!deviceId && !deviceTypeId) {
            notifyError(t("lighting.error.dragDataMissing", "Missing drag data."), "lighting");
            return;
        }
        const deviceTypeEntry =
            deviceTypeId && deviceTypes.length
                ? deviceTypes.find((entry) => entry.id === deviceTypeId)
                : undefined;
        const device = deviceTypeEntry?.device ?? PALETTE.find((p) => p.ID === deviceId);
        const target = stageRef.current;
        const point = target ? Cursor.getRelativePoint(target, clientX, clientY, pan, zoom) : null;
        const scene = configScenePath ?? (selectedScene && selectedScene !== "none" ? selectedScene : null);
        if (!scene) {
            notifyError(t("lighting.error.sceneMissing", "No lighting scene selected."), "lighting");
            return;
        }
        if (!device) {
            notifyError(t("lighting.error.deviceMissing", "Unknown device type."), "lighting");
            return;
        }
        if (!point) {
            notifyError(t("lighting.error.dropPosition", "Invalid drop position."), "lighting");
            return;
        }
        try {
            const created = await device.create(scene, point, deviceTypeEntry?.id);
            devices.forEach(dv => {
                dv.selected = dv.id == created.device.id;
            })
        } catch (err) {
            console.warn("[Workspace] failed to create palette device", err);
        }
        (window as any).__nevealdjPaletteDrag = null;
        setDragPreview((prev) => ({ ...prev, active: false }));
    };

    const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        const dragFallback = (window as any).__nevealdjPaletteDrag || {};
        const deviceId =
            event.dataTransfer.getData("application/x-stage-palette") ||
            event.dataTransfer.getData("text/plain") ||
            event.dataTransfer.getData("text") ||
            dragFallback.deviceId ||
            "";
        const deviceTypeId =
            event.dataTransfer.getData("application/x-stage-device-type-id") ||
            dragFallback.deviceTypeId ||
            "";
        await createPaletteDevice(deviceId, deviceTypeId, event.clientX, event.clientY);
    };

    const handlePalettePointerUp = async (event: React.PointerEvent<HTMLDivElement>) => {
        const dragFallback = (window as any).__nevealdjPaletteDrag || {};
        if (!dragFallback?.deviceId && !dragFallback?.deviceTypeId) return;
        await createPaletteDevice(
            dragFallback.deviceId ?? "",
            dragFallback.deviceTypeId ?? "",
            event.clientX,
            event.clientY,
        );
    };

    useEffect(() => {
        const handleStart = (event: Event) => {
            const detail = (event as CustomEvent)?.detail || {};
            setDragPreview({
                deviceId: String(detail.deviceId ?? ""),
                deviceTypeId: String(detail.deviceTypeId ?? ""),
                x: 0,
                y: 0,
                active: true,
            });
        };
        const handleEnd = () => {
            setDragPreview((prev) => ({ ...prev, active: false }));
        };
        const handleMove = (event: PointerEvent) => {
            setDragPreview((prev) => {
                if (!prev.active) return prev;
                return { ...prev, x: event.clientX, y: event.clientY };
            });
        };
        window.addEventListener("lighting:palette-drag-start", handleStart as EventListener);
        window.addEventListener("lighting:palette-drag-end", handleEnd as EventListener);
        window.addEventListener("pointermove", handleMove);
        return () => {
            window.removeEventListener("lighting:palette-drag-start", handleStart as EventListener);
            window.removeEventListener("lighting:palette-drag-end", handleEnd as EventListener);
            window.removeEventListener("pointermove", handleMove);
        };
    }, []);

    return (
        <div
            ref={stageRef as any}
            className="h-full relative module-1 overflow-hidden focus:outline-none"
            tabIndex={0}
            onPointerDownCapture={handleStagePointerDownCapture}
            onPointerDown={handleStagePointerDown}
            onPointerUp={handlePalettePointerUp}
            onDragEnter={(event) => {
                event.preventDefault();
            }}
            onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
            }}
            onDrop={handleDrop}
        >
            <Background />
            <div
                className={`absolute inset-0 pointer-events-none transition-opacity duration-150 ${lightsDimmed ? "opacity-80 bg-black" : "opacity-0"}`}
            />
            <CanvasLayer devices={devices} selectedIdSet={selectedIdSet} />
            <Content devices={devices} lightsDimmed={lightsDimmed} />
            <ZoomControls
                locked={interactionLocked}
                lightsDimmed={lightsDimmed}
                onToggleLights={toggleLightsDim}
                onToggleLock={toggleInteractionLock}
                onZoomIn={zoomIn}
                onZoomOut={zoomOut}
                onZoomReset={zoomReset}
            />
            <Drag />
            <SelectionSquare />
            <Guides />
            {dragPreview.active && previewDevice ? (
                <div
                    className="fixed z-[9999] pointer-events-none"
                    style={{
                        left: dragPreview.x,
                        top: dragPreview.y,
                        transform: "translate(-50%, -50%)",
                        opacity: 0.8,
                    }}
                >
                    <div className="size-10 border border-gray-700 text-gray-100 bg-gray-800 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center">
                        {previewDevice.icon}
                    </div>
                </div>
            ) : null}
        </div>
    );
}

export default Workspace;
