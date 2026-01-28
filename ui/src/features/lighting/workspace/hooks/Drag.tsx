import { useCallback, useEffect, useRef } from "react";
import { useLightingContext } from "../../context/LightingContext";
import { useWorkspaceViewContext } from "../../context/WorkspaceViewContext";
import { useI18n } from "../../../../i18n";
import { mapClientToContent } from "./Cursor";
import {
    DEFAULT_TRUSS_WIDTH_PX,
    GUIDE_TOLERANCE_PX,
    MAX_POS,
    MIN_POS,
    MOVE_STEP_PX,
    PAR_LED_BEAM_HEIGHT_DEFAULT,
    PAR_LED_BEAM_HEIGHT_MAX,
    PAR_LED_BEAM_HEIGHT_MIN,
    RESIZE_STEP_PX,
    TRUSS_HEIGHT,
} from "../constants";

type DragState = {
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    pointerId: number;
};

type DeviceDragState = {
    ids: string[];
    idSet: Set<string>;
    origins: Record<string, { x: number; y: number }>;
    anchorId: string;
    anchorOrigin: { x: number; y: number };
    startX: number;
    startY: number;
    pointerId: number;
    lastPositions?: Record<string, { x: number; y: number }>;
    elements?: Map<string, HTMLElement>;
    sizeById?: Map<string, { widthPx: number; heightPx: number }>;
    stageRect?: DOMRect;
    persisted?: boolean;
};

type ResizeState = {
    id: string;
    anchorPxX: number;
    anchorPxY: number;
    axisCos: number;
    axisSin: number;
    startSizePx: number;
    startProjPx: number;
    edge: "left" | "right" | "top" | "bottom";
    sizeKey: "width" | "height";
    pointerId: number;
    lastSizePx?: number;
    lastCenterX?: number;
    lastCenterY?: number;
};

type RotationState = {
    id: string;
    centerX: number;
    centerY: number;
    startAngle: number;
    initialRotation: number;
    stepDeg: number;
    pointerId: number;
    lastRotation?: number;
};

type BeamState = {
    id: string;
    startX: number;
    startY: number;
    axisX: number;
    axisY: number;
    startHeight: number;
    pointerId: number;
    lastHeight?: number;
};

type GuidePending = {
    stage: HTMLElement;
    positions: Record<string, { x: number; y: number }>;
    movingIds: Set<string>;
    sizeById?: Map<string, { widthPx: number; heightPx: number }>;
};

const IGNORE_DRAG_SELECTOR = "button, input, textarea, select, [data-drag-ignore]";
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const mapClientToContentWithRect = (
    rect: DOMRect,
    clientX: number,
    clientY: number,
    pan = { x: 0, y: 0 },
    zoom = 1,
) => {
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const x = (px - pan.x) / zoom;
    const y = (py - pan.y) / zoom;
    return { x, y, width: rect.width, height: rect.height };
};
const collectDeviceElements = (stage: HTMLElement) => {
    const map = new Map<string, HTMLElement>();
    stage.querySelectorAll("[data-device-id]").forEach((el) => {
        const node = el as HTMLElement;
        const id = node.getAttribute("data-device-id");
        if (id) map.set(id, node);
    });
    return map;
};
const buildSizeCache = (devices: any[], elementMap: Map<string, HTMLElement>, zoom = 1) => {
    const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
    const sizeById = new Map<string, { widthPx: number; heightPx: number }>();
    devices.forEach((device: any) => {
        const id = String(device?.id ?? "");
        if (!id) return;
        let widthPx = 0;
        let heightPx = 0;
        const el = elementMap.get(id);
        if (el) {
            const rect = el.getBoundingClientRect();
            widthPx = rect.width / scale;
            heightPx = rect.height / scale;
        }
        if (!widthPx && Number.isFinite(Number(device?.width))) {
            widthPx = Number(device.width);
        }
        if (!heightPx && isDecorationDevice(device)) {
            const widthFallback =
                widthPx || (Number.isFinite(Number(device?.width)) ? Number(device.width) : DEFAULT_TRUSS_WIDTH_PX);
            heightPx = getDecorationHeight(device, widthFallback);
        }
        sizeById.set(id, { widthPx, heightPx });
    });
    return sizeById;
};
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
const isTrussDevice = (device: any) => getDecorationTypeId(device) === "TRUSS";
const getDeviceTypeId = (device: any) => {
    const raw = device?.ID ?? device?.device_type ?? device?.deviceType ?? device?.type ?? device?.kind;
    return raw == null ? "" : String(raw).toUpperCase();
};
const isResizableDevice = (device: any) => {
    if (typeof device?.resizable === "boolean") return device.resizable;
    const type = getDeviceTypeId(device);
    return type === "TRUSS" || type === "STAGE" || type === "SCENARY";
};
const isRotatableDevice = (device: any) => {
    if (typeof device?.rotable === "boolean") return device.rotable;
    const type = getDeviceTypeId(device);
    return type === "TRUSS" || type === "PAR_LED" || type === "BEAM";
};
const EMPTY_GUIDES = { x: [], y: [], diagonals: [] };

const getDeviceBounds = (
    stage: HTMLElement,
    device: any,
    overridePosition?: { x: number; y: number },
    sizeById?: Map<string, { widthPx: number; heightPx: number }>,
) => {
    const pos =
        overridePosition ??
        (device?.position && typeof device.position === "object"
            ? device.position
            : { x: device?.x ?? 0, y: device?.y ?? 0 });
    const centerX = Number(pos?.x ?? 0);
    const centerY = Number(pos?.y ?? 0);
    let widthPx = 0;
    let heightPx = 0;
    const id = String(device?.id ?? "");
    if (sizeById && id) {
        const cached = sizeById.get(id);
        if (cached) {
            widthPx = cached.widthPx;
            heightPx = cached.heightPx;
        }
    } else if (id) {
        const el = stage.querySelector(`[data-device-id="${id}"]`) as HTMLElement | null;
        if (el) {
            const rect = el.getBoundingClientRect();
            widthPx = rect.width;
            heightPx = rect.height;
        }
    }
    if (!widthPx && Number.isFinite(Number(device?.width))) {
        widthPx = Number(device.width);
    }
    if (!heightPx && isDecorationDevice(device)) {
        const widthFallback =
            widthPx || (Number.isFinite(Number(device?.width)) ? Number(device.width) : DEFAULT_TRUSS_WIDTH_PX);
        heightPx = getDecorationHeight(device, widthFallback);
    }
    const left = centerX - widthPx / 2;
    const right = centerX + widthPx / 2;
    const top = centerY - heightPx / 2;
    const bottom = centerY + heightPx / 2;
    return {
        centerX,
        centerY,
        left,
        right,
        top,
        bottom,
        centerPxX: centerX,
        centerPxY: centerY,
    };
};

const getTrussSnapPosition = (
    position: { x: number; y: number },
    trusses: any[],
    thresholdPx: number,
) => {
    let best: { x: number; y: number; distance: number } | null = null;
    trusses.forEach((truss) => {
        if (!truss) return;
        const centerX = Number(truss?.position?.x ?? truss?.x ?? 0);
        const centerY = Number(truss?.position?.y ?? truss?.y ?? 0);
        const width = Number.isFinite(Number(truss?.width)) ? Number(truss.width) : DEFAULT_TRUSS_WIDTH_PX;
        const rotation = Number.isFinite(Number(truss?.rotation)) ? Number(truss.rotation) : 0;
        const angle = (rotation * Math.PI) / 180;
        const ux = Math.cos(angle);
        const uy = Math.sin(angle);
        const px = -Math.sin(angle);
        const py = Math.cos(angle);
        const dx = position.x - centerX;
        const dy = position.y - centerY;
        const along = dx * ux + dy * uy;
        const perp = dx * px + dy * py;
        if (Math.abs(along) > width / 2 + thresholdPx) return;
        const distance = Math.abs(perp);
        if (distance > thresholdPx) return;
        const snappedX = centerX + ux * along;
        const snappedY = centerY + uy * along;
        if (!best || distance < best.distance) {
            best = { x: snappedX, y: snappedY, distance };
        }
    });
    return best ? { x: best.x, y: best.y } : null;
};

const computeGuides = (
    stage: HTMLElement,
    devices: any[],
    movingPositions: Record<string, { x: number; y: number }>,
    movingIds: Set<string>,
    sizeById?: Map<string, { widthPx: number; heightPx: number }>,
) => {
    const tolX = GUIDE_TOLERANCE_PX;
    const tolY = GUIDE_TOLERANCE_PX;
    const xGuides: number[] = [];
    const yGuides: number[] = [];
    const diagonals: Array<{ x: number; y: number; angle: number }> = [];
    const addIfClose = (list: number[], value: number, tol: number) => {
        const exists = list.some((v) => Math.abs(v - value) <= tol / 2);
        if (!exists) list.push(value);
    };
    const addDiagonal = (x: number, y: number, angle: number) => {
        const exists = diagonals.some((line) => {
            if (line.angle !== angle) return false;
            const dx = x - line.x;
            const dy = y - line.y;
            return Math.hypot(dx, dy) <= GUIDE_TOLERANCE_PX;
        });
        if (!exists) diagonals.push({ x, y, angle });
    };

    const toPoints = (bounds: ReturnType<typeof getDeviceBounds>) => {
        return [
            { x: bounds.centerX, y: bounds.centerY, xPx: bounds.centerPxX, yPx: bounds.centerPxY },
            { x: bounds.left, y: bounds.top, xPx: bounds.left, yPx: bounds.top },
            { x: bounds.right, y: bounds.top, xPx: bounds.right, yPx: bounds.top },
            { x: bounds.left, y: bounds.bottom, xPx: bounds.left, yPx: bounds.bottom },
            { x: bounds.right, y: bounds.bottom, xPx: bounds.right, yPx: bounds.bottom },
        ];
    };
    const movingBounds = devices
        .filter((device: any) => movingIds.has(String(device.id)))
        .map((device: any) => {
            const bounds = getDeviceBounds(
                stage,
                device,
                movingPositions[String(device.id)],
                sizeById,
            );
            return { ...bounds, points: toPoints(bounds) };
        });
    const otherBounds = devices
        .filter((device: any) => !movingIds.has(String(device.id)))
        .map((device: any) => {
            const bounds = getDeviceBounds(stage, device, undefined, sizeById);
            return { ...bounds, points: toPoints(bounds) };
        });

    for (const mv of movingBounds) {
        for (const ob of otherBounds) {
            if (Math.abs(mv.left - ob.left) <= tolX) addIfClose(xGuides, ob.left, tolX);
            if (Math.abs(mv.left - ob.right) <= tolX) addIfClose(xGuides, ob.right, tolX);
            if (Math.abs(mv.right - ob.left) <= tolX) addIfClose(xGuides, ob.left, tolX);
            if (Math.abs(mv.right - ob.right) <= tolX) addIfClose(xGuides, ob.right, tolX);
            if (Math.abs(mv.centerX - ob.centerX) <= tolX) addIfClose(xGuides, ob.centerX, tolX);

            if (Math.abs(mv.top - ob.top) <= tolY) addIfClose(yGuides, ob.top, tolY);
            if (Math.abs(mv.top - ob.bottom) <= tolY) addIfClose(yGuides, ob.bottom, tolY);
            if (Math.abs(mv.bottom - ob.top) <= tolY) addIfClose(yGuides, ob.top, tolY);
            if (Math.abs(mv.bottom - ob.bottom) <= tolY) addIfClose(yGuides, ob.bottom, tolY);
            if (Math.abs(mv.centerY - ob.centerY) <= tolY) addIfClose(yGuides, ob.centerY, tolY);

            for (const mp of mv.points) {
                for (const op of ob.points) {
                    const dx = mp.xPx - op.xPx;
                    const dy = mp.yPx - op.yPx;
                    if (Math.abs(dx - dy) <= GUIDE_TOLERANCE_PX) addDiagonal(op.x, op.y, 45);
                    if (Math.abs(dx + dy) <= GUIDE_TOLERANCE_PX) addDiagonal(op.x, op.y, -45);
                }
            }
        }
    }

    return { x: xGuides, y: yGuides, diagonals };
};

const applyDevicePositionStyles = (
    stage: HTMLElement,
    positions: Record<string, { x: number; y: number }>,
    elementById?: Map<string, HTMLElement>,
) => {
    for (const [id, pos] of Object.entries(positions)) {
        if (!id) continue;
        const el =
            elementById?.get(id) ??
            (stage.querySelector(`[data-device-id="${id}"]`) as HTMLElement | null);
        if (!el) continue;
        el.style.left = `${pos.x}px`;
        el.style.top = `${pos.y}px`;
    }
    if (typeof window !== "undefined") {
        window.dispatchEvent(
            new CustomEvent("lighting:workspace-drag", {
                detail: { positions },
            }),
        );
    }
};

const applyDeviceResizePreview = (
    stage: HTMLElement,
    id: string,
    position: { x: number; y: number },
    size?: { width?: number; height?: number },
) => {
    if (!id) return;
    const el = stage.querySelector(`[data-device-id="${id}"]`) as HTMLElement | null;
    if (el) {
        if (Number.isFinite(position.x)) el.style.left = `${position.x}px`;
        if (Number.isFinite(position.y)) el.style.top = `${position.y}px`;
        if (size && Number.isFinite(Number(size.width))) {
            el.style.width = `${Number(size.width)}px`;
        }
        if (size && Number.isFinite(Number(size.height))) {
            el.style.height = `${Number(size.height)}px`;
        }
    }
    if (typeof window !== "undefined") {
        const sizes = size ? { [id]: size } : null;
        window.dispatchEvent(
            new CustomEvent("lighting:workspace-drag", {
                detail: { positions: { [id]: position }, sizes },
            }),
        );
    }
};

const applyDeviceRotationPreview = (id: string, rotation: number) => {
    if (!id) return;
    if (typeof window !== "undefined") {
        window.dispatchEvent(
            new CustomEvent("lighting:workspace-drag", {
                detail: { rotations: { [id]: rotation } },
            }),
        );
    }
};

const applyDeviceBeamPreview = (id: string, beamHeight: number) => {
    if (!id) return;
    if (typeof window !== "undefined") {
        window.dispatchEvent(
            new CustomEvent("lighting:workspace-drag", {
                detail: { beamHeights: { [id]: beamHeight } },
            }),
        );
    }
};
const toDecorationLayout = (device: any, fallbackLabel: string) => {
    const pos =
        device?.position && typeof device.position === "object"
            ? device.position
            : { x: device?.x ?? 0, y: device?.y ?? 0 };
    const width = Number(device?.width);
    const rotation = Number(device?.rotation);
    const heightRaw = Number(device?.height);
    const type = getDecorationTypeId(device);
    const computedHeight =
        Number.isFinite(heightRaw)
            ? heightRaw
            : type === "STAGE"
                ? Math.max(40, Math.round((Number.isFinite(width) ? width : DEFAULT_TRUSS_WIDTH_PX) * 0.3))
                : undefined;
    return {
        id: String(device?.id ?? ""),
        label: device?.label ?? device?.name ?? fallbackLabel,
        type,
        x: Number.isFinite(pos?.x) ? pos.x : 0,
        y: Number.isFinite(pos?.y) ? pos.y : 0,
        width: Number.isFinite(width) ? width : DEFAULT_TRUSS_WIDTH_PX,
        height: computedHeight,
        rotation: Number.isFinite(rotation) ? rotation : 0,
        color: device?.color ?? undefined,
    };
};

function Drag() {
    const { t } = useI18n();
    const {
        devices,
        setDevices,
        setSelectedDeviceIds,
        setAlignmentGuides,
        setActiveDeviceId,
        selectedDeviceIds,
        configScenePath,
        selectedScene,
        sceneLoadedPath,
    } = useLightingContext();
    const { stageRef, pan, zoom, setPan, interactionLocked } = useWorkspaceViewContext();
    const trussLabel = t("lighting.deviceLabel.truss");
    const panRef = useRef(pan);
    const zoomRef = useRef(zoom);
    const devicesRef = useRef(devices);
    const selectedIdsRef = useRef<string[]>(selectedDeviceIds);
    const scenePathRef = useRef<string | null>(null);
    const dragRef = useRef<DragState | null>(null);
    const deviceDragRef = useRef<DeviceDragState | null>(null);
    const resizeRef = useRef<ResizeState | null>(null);
    const rotationRef = useRef<RotationState | null>(null);
    const beamRef = useRef<BeamState | null>(null);
    const cursorRef = useRef<string | null>(null);
    const guideRafRef = useRef<number | null>(null);
    const guidePendingRef = useRef<GuidePending | null>(null);
    const panRafRef = useRef<number | null>(null);
    const panPendingRef = useRef<{ x: number; y: number } | null>(null);

    const setDraggingCursor = useCallback(() => {
        const body = document.body;
        if (!body) return;
        if (cursorRef.current === null) {
            cursorRef.current = body.style.cursor;
        }
        body.style.cursor = "grabbing";
    }, []);

    const resetDraggingCursor = useCallback(() => {
        const body = document.body;
        if (!body) return;
        if (cursorRef.current !== null) {
            body.style.cursor = cursorRef.current;
            cursorRef.current = null;
        }
    }, []);

    const scheduleGuides = useCallback(
        (
            stage: HTMLElement,
            positions: Record<string, { x: number; y: number }>,
            movingIds: Set<string>,
            sizeById?: Map<string, { widthPx: number; heightPx: number }>,
        ) => {
            guidePendingRef.current = { stage, positions, movingIds, sizeById };
            if (guideRafRef.current !== null || typeof requestAnimationFrame === "undefined") {
                return;
            }
            guideRafRef.current = requestAnimationFrame(() => {
                guideRafRef.current = null;
                const pending = guidePendingRef.current;
                if (!pending) return;
                const guides = computeGuides(
                    pending.stage,
                    devicesRef.current,
                    pending.positions,
                    pending.movingIds,
                    pending.sizeById,
                );
                if (guides.x.length || guides.y.length || guides.diagonals.length) {
                    setAlignmentGuides(guides);
                } else {
                    setAlignmentGuides(EMPTY_GUIDES);
                }
            });
        },
        [setAlignmentGuides],
    );

    useEffect(() => {
        panRef.current = pan;
    }, [pan]);

    useEffect(() => {
        zoomRef.current = zoom;
    }, [zoom]);

    useEffect(() => {
        devicesRef.current = devices;
    }, [devices]);

    useEffect(() => {
        selectedIdsRef.current = selectedDeviceIds;
    }, [selectedDeviceIds]);

    useEffect(() => {
        scenePathRef.current =
            configScenePath ??
            (selectedScene && selectedScene !== "none" ? selectedScene : null) ??
            sceneLoadedPath ??
            null;
    }, [configScenePath, selectedScene, sceneLoadedPath]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;

        const handlePointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            const target = event.target as HTMLElement | null;
            const rotateHandle = target?.closest?.("[data-rotate-handle]") as HTMLElement | null;
            if (rotateHandle) {
                const deviceEl = rotateHandle.closest("[data-device-id]") as HTMLElement | null;
                const deviceId = deviceEl?.getAttribute("data-device-id");
                if (!deviceId) return;
                const device = devicesRef.current.find((d: any) => String(d.id) === String(deviceId));
                if (!device || !isRotatableDevice(device)) return;
                const isShift = event.shiftKey;
                const currentSelected = selectedIdsRef.current;
                const alreadySelected = currentSelected.includes(String(deviceId));
                let nextSelected = currentSelected;
                if (isShift) {
                    if (!alreadySelected) {
                        nextSelected = [...currentSelected, String(deviceId)];
                    }
                } else if (!alreadySelected) {
                    nextSelected = [String(deviceId)];
                }
                try {
                    stage.focus();
                } catch (err) {
                    // ignore focus errors
                }
                if (interactionLocked) {
                    if (nextSelected !== currentSelected) {
                        setSelectedDeviceIds(nextSelected);
                    }
                    setActiveDeviceId(String(deviceId));
                    event.preventDefault();
                    return;
                }
                const mapped = mapClientToContent(
                    stage,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped) return;
                const pos =
                    device?.position && typeof device.position === "object"
                        ? device.position
                        : { x: device?.x ?? 0, y: device?.y ?? 0 };
                const centerX = Number(pos?.x ?? 0);
                const centerY = Number(pos?.y ?? 0);
                const startAngle = Math.atan2(mapped.y - centerY, mapped.x - centerX);
                const initialRotation = Number.isFinite(Number(device.rotation)) ? Number(device.rotation) : 0;
                const stepRaw = Number(device.rotation_step);
                const stepDeg = Number.isFinite(stepRaw) && stepRaw > 0 ? stepRaw : 5;
                rotationRef.current = {
                    id: String(deviceId),
                    centerX,
                    centerY,
                    startAngle,
                    initialRotation,
                    stepDeg,
                    pointerId: event.pointerId,
                };
                setDraggingCursor();
                if (nextSelected !== currentSelected) {
                    setSelectedDeviceIds(nextSelected);
                }
                setActiveDeviceId(String(deviceId));
                event.preventDefault();
                try {
                    stage.setPointerCapture(event.pointerId);
                } catch (err) {
                    // ignore capture errors
                }
                return;
            }
            const beamHandle = target?.closest?.("[data-beam-handle]") as HTMLElement | null;
            if (beamHandle) {
                const deviceEl = beamHandle.closest("[data-device-id]") as HTMLElement | null;
                const deviceId = deviceEl?.getAttribute("data-device-id");
                if (!deviceId) return;
                const device = devicesRef.current.find((d: any) => String(d.id) === String(deviceId));
                if (!device) return;
                const isShift = event.shiftKey;
                const currentSelected = selectedIdsRef.current;
                const alreadySelected = currentSelected.includes(String(deviceId));
                let nextSelected = currentSelected;
                if (isShift) {
                    if (!alreadySelected) {
                        nextSelected = [...currentSelected, String(deviceId)];
                    }
                } else if (!alreadySelected) {
                    nextSelected = [String(deviceId)];
                }
                try {
                    stage.focus();
                } catch (err) {
                    // ignore focus errors
                }
                if (interactionLocked) {
                    if (nextSelected !== currentSelected) {
                        setSelectedDeviceIds(nextSelected);
                    }
                    setActiveDeviceId(String(deviceId));
                    event.preventDefault();
                    return;
                }
                const mapped = mapClientToContent(
                    stage,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped) return;
                const rotationRad = (Number(device.rotation) || 0) * (Math.PI / 180);
                const axisX = Math.sin(rotationRad);
                const axisY = -Math.cos(rotationRad);
                const heightRaw = Number(device.beam_height);
                const startHeight = clamp(
                    Number.isFinite(heightRaw) ? heightRaw : PAR_LED_BEAM_HEIGHT_DEFAULT,
                    PAR_LED_BEAM_HEIGHT_MIN,
                    PAR_LED_BEAM_HEIGHT_MAX,
                );
                beamRef.current = {
                    id: String(deviceId),
                    startX: mapped.x,
                    startY: mapped.y,
                    axisX,
                    axisY,
                    startHeight,
                    pointerId: event.pointerId,
                };
                setDraggingCursor();
                if (nextSelected !== currentSelected) {
                    setSelectedDeviceIds(nextSelected);
                }
                setActiveDeviceId(String(deviceId));
                event.preventDefault();
                try {
                    stage.setPointerCapture(event.pointerId);
                } catch (err) {
                    // ignore capture errors
                }
                return;
            }
            const resizeHandle = target?.closest?.("[data-resize-edge]") as HTMLElement | null;
            if (resizeHandle) {
                const edge = resizeHandle.getAttribute("data-resize-edge");
                if (edge !== "left" && edge !== "right" && edge !== "top" && edge !== "bottom") return;
                const deviceEl = resizeHandle.closest("[data-device-id]") as HTMLElement | null;
                const deviceId = deviceEl?.getAttribute("data-device-id");
                if (!deviceId) return;
                const device = devicesRef.current.find((d: any) => String(d.id) === String(deviceId));
                if (!device || !isResizableDevice(device)) return;
                const isShift = event.shiftKey;
                const currentSelected = selectedIdsRef.current;
                const alreadySelected = currentSelected.includes(String(deviceId));
                let nextSelected = currentSelected;
                if (isShift) {
                    if (!alreadySelected) {
                        nextSelected = [...currentSelected, String(deviceId)];
                    }
                } else if (!alreadySelected) {
                    nextSelected = [String(deviceId)];
                }
                try {
                    stage.focus();
                } catch (err) {
                    // ignore focus errors
                }
                if (interactionLocked) {
                    if (nextSelected !== currentSelected) {
                        setSelectedDeviceIds(nextSelected);
                    }
                    setActiveDeviceId(String(deviceId));
                    event.preventDefault();
                    return;
                }
                const mapped = mapClientToContent(
                    stage,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped) return;
                const rotationRad = (Number(device.rotation) || 0) * (Math.PI / 180);
                const sizeKey = edge === "left" || edge === "right" ? "width" : "height";
                const axisCos = sizeKey === "width" ? Math.cos(rotationRad) : -Math.sin(rotationRad);
                const axisSin = sizeKey === "width" ? Math.sin(rotationRad) : Math.cos(rotationRad);
                const pos =
                    device?.position && typeof device.position === "object"
                        ? device.position
                        : { x: device?.x ?? 0, y: device?.y ?? 0 };
                const centerPxX = Number(pos?.x ?? 0);
                const centerPxY = Number(pos?.y ?? 0);
                const widthPx = Number.isFinite(Number(device.width))
                    ? Number(device.width)
                    : DEFAULT_TRUSS_WIDTH_PX;
                const heightPx = getDecorationHeight(device, widthPx);
                const startSizePx = sizeKey === "width" ? widthPx : heightPx;
                const halfPx = startSizePx / 2;
                const anchorSign = edge === "left" || edge === "top" ? 1 : -1;
                const anchorPxX = centerPxX + axisCos * halfPx * anchorSign;
                const anchorPxY = centerPxY + axisSin * halfPx * anchorSign;
                const vx0 = mapped.x - anchorPxX;
                const vy0 = mapped.y - anchorPxY;
                const startProjPx = vx0 * axisCos + vy0 * axisSin;
                resizeRef.current = {
                    id: String(deviceId),
                    anchorPxX,
                    anchorPxY,
                    axisCos,
                    axisSin,
                    startSizePx,
                    startProjPx,
                    edge,
                    sizeKey,
                    pointerId: event.pointerId,
                };
                if (nextSelected !== currentSelected) {
                    setSelectedDeviceIds(nextSelected);
                }
                setActiveDeviceId(String(deviceId));
                event.preventDefault();
                try {
                    stage.setPointerCapture(event.pointerId);
                } catch (err) {
                    // ignore capture errors
                }
                return;
            }
            if (target?.closest?.(IGNORE_DRAG_SELECTOR)) return;
            try {
                stage.focus();
            } catch (err) {
                // ignore focus errors
            }
            const deviceEl = target?.closest?.("[data-device-id]") as HTMLElement | null;
            if (deviceEl) {
                const deviceId = deviceEl.getAttribute("data-device-id");
                if (!deviceId) return;
                const device = devicesRef.current.find((d: any) => String(d.id) === String(deviceId));
                if (interactionLocked && device && isDecorationDevice(device)) {
                    event.preventDefault();
                    return;
                }
                const isShift = event.shiftKey;
                const currentSelected = selectedIdsRef.current;
                const alreadySelected = currentSelected.includes(String(deviceId));
                let nextSelected = currentSelected;
                if (isShift) {
                    if (!alreadySelected) {
                        nextSelected = [...currentSelected, String(deviceId)];
                    }
                } else if (!alreadySelected) {
                    nextSelected = [String(deviceId)];
                }
                if (interactionLocked) {
                    if (nextSelected !== currentSelected) {
                        setSelectedDeviceIds(nextSelected);
                    }
                    setActiveDeviceId(String(deviceId));
                    event.preventDefault();
                    return;
                }
                const stageRect = stage.getBoundingClientRect();
                const mapped = mapClientToContentWithRect(
                    stageRect,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped) return;
                const ids = nextSelected.length ? nextSelected : [String(deviceId)];
                const idSet = new Set(ids);
                const origins: Record<string, { x: number; y: number }> = {};
                devicesRef.current.forEach((d: any) => {
                    const id = String(d.id);
                    if (!ids.includes(id)) return;
                    const origin =
                        d.position && typeof d.position === "object"
                            ? d.position
                            : { x: d.x ?? 0, y: d.y ?? 0 };
                    origins[id] = { x: origin.x ?? 0, y: origin.y ?? 0 };
                });
                const elementMap = collectDeviceElements(stage);
                const elements = new Map<string, HTMLElement>();
                ids.forEach((id) => {
                    const el = elementMap.get(id);
                    if (el) elements.set(id, el);
                });
                const sizeById = buildSizeCache(devicesRef.current, elementMap, zoomRef.current);
                const anchorId = String(deviceId);
                const anchorOrigin = origins[anchorId] ?? { x: 0, y: 0 };
                deviceDragRef.current = {
                    ids,
                    idSet,
                    origins,
                    anchorId,
                    anchorOrigin,
                    startX: mapped.x,
                    startY: mapped.y,
                    pointerId: event.pointerId,
                    elements,
                    sizeById,
                    stageRect,
                };
                setDraggingCursor();
                if (nextSelected !== currentSelected) {
                    setSelectedDeviceIds(nextSelected);
                }
                setActiveDeviceId(String(deviceId));
                event.preventDefault();
                try {
                    stage.setPointerCapture(event.pointerId);
                } catch (err) {
                    // ignore capture errors
                }
                return;
            }
            if (selectedIdsRef.current.length) {
                setSelectedDeviceIds([]);
                setActiveDeviceId(null);
            }
            event.preventDefault();
            dragRef.current = {
                startX: event.clientX,
                startY: event.clientY,
                originX: panRef.current.x,
                originY: panRef.current.y,
                pointerId: event.pointerId,
            };
            try {
                stage.setPointerCapture(event.pointerId);
            } catch (err) {
                // ignore capture errors
            }
        };

        stage.addEventListener("pointerdown", handlePointerDown);
        return () => {
            stage.removeEventListener("pointerdown", handlePointerDown);
        };
    }, [interactionLocked, setActiveDeviceId, setDraggingCursor, setSelectedDeviceIds, stageRef]);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            const key = event.key;
            if (key !== "Delete" && key !== "Backspace") return;
            if (event.repeat) return;
            const target = event.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT" ||
                    target.isContentEditable)
            ) {
                return;
            }
            const stage = stageRef.current;
            if (!stage || document.activeElement !== stage) return;
            const ids = selectedIdsRef.current;
            if (!ids.length) return;
            const path = scenePathRef.current;
            if (!path) return;
            event.preventDefault();
            const uniqueIds = Array.from(new Set(ids));
            const list = devicesRef.current;
            const targets = uniqueIds
                .map((id) => list.find((device: any) => String(device.id) === String(id)))
                .filter(Boolean) as any[];
            if (!targets.length) return;
            const trussTargets = targets.filter((device) => isDecorationDevice(device));
            const deviceTargets = targets.filter((device) => !isDecorationDevice(device));
            const tasks: Promise<unknown>[] = [];
            if (trussTargets.length) {
                const removeIds = new Set(trussTargets.map((t) => String(t.id)));
                const api = (window as any).nevealdj;
                if (api?.readLightingScene && api?.setLightingTrusses) {
                    tasks.push(
                        (async () => {
                            const sceneData = await api.readLightingScene(path);
                            const decorations = Array.isArray(sceneData?.decorations)
                                ? sceneData.decorations
                                : Array.isArray(sceneData?.trusses)
                                    ? sceneData.trusses
                                    : [];
                            const next = decorations.filter((entry: any) => !removeIds.has(String(entry?.id)));
                            await api.setLightingTrusses({ path, trusses: next });
                            trussTargets.forEach((truss) => {
                                window.dispatchEvent(
                                    new CustomEvent("dmx-device-removed", {
                                        detail: { deviceId: String(truss.id) },
                                    }),
                                );
                            });
                        })(),
                    );
                }
            }
            deviceTargets.forEach((device) => {
                if (typeof device?.delete === "function") {
                    tasks.push(device.delete(path));
                }
            });
            if (tasks.length) {
                void Promise.allSettled(tasks);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [stageRef]);

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const rotation = rotationRef.current;
            if (rotation) {
                if (event.pointerId !== rotation.pointerId) return;
                const stage = stageRef.current;
                if (!stage) return;
                const mapped = mapClientToContent(
                    stage,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped) return;
                const angle = Math.atan2(mapped.y - rotation.centerY, mapped.x - rotation.centerX);
                const deltaDeg = ((angle - rotation.startAngle) * 180) / Math.PI;
                const rawRotation = ((rotation.initialRotation + deltaDeg) % 360 + 360) % 360;
                const snapped =
                    rotation.stepDeg > 0
                        ? Math.round(rawRotation / rotation.stepDeg) * rotation.stepDeg
                        : rawRotation;
                const nextRotation = ((snapped % 360) + 360) % 360;
                rotation.lastRotation = nextRotation;
                setDevices((prev) =>
                    prev.map((device: any) => {
                        if (String(device.id) !== String(rotation.id)) return device;
                        if (device && typeof device.render === "function") {
                            device.rotation = nextRotation;
                            return device;
                        }
                        return { ...device, rotation: nextRotation };
                    }),
                );
                applyDeviceRotationPreview(String(rotation.id), nextRotation);
                return;
            }
            const beam = beamRef.current;
            if (beam) {
                if (event.pointerId !== beam.pointerId) return;
                const stage = stageRef.current;
                if (!stage) return;
                const mapped = mapClientToContent(
                    stage,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped) return;
                const dx = mapped.x - beam.startX;
                const dy = mapped.y - beam.startY;
                const delta = dx * beam.axisX + dy * beam.axisY;
                const nextHeight = clamp(
                    Math.round(beam.startHeight + delta),
                    PAR_LED_BEAM_HEIGHT_MIN,
                    PAR_LED_BEAM_HEIGHT_MAX,
                );
                beam.lastHeight = nextHeight;
                setDevices((prev) =>
                    prev.map((device: any) => {
                        if (String(device.id) !== String(beam.id)) return device;
                        if (device && typeof device.render === "function") {
                            device.beam_height = nextHeight;
                            return device;
                        }
                        return { ...device, beam_height: nextHeight };
                    }),
                );
                applyDeviceBeamPreview(String(beam.id), nextHeight);
                return;
            }
            const resize = resizeRef.current;
            if (resize) {
                if (event.pointerId !== resize.pointerId) return;
                const stage = stageRef.current;
                if (!stage) return;
                const mapped = mapClientToContent(
                    stage,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped) return;
                const vx = mapped.x - resize.anchorPxX;
                const vy = mapped.y - resize.anchorPxY;
                const proj = vx * resize.axisCos + vy * resize.axisSin;
                const delta = proj - resize.startProjPx;
                const signedDelta = resize.edge === "right" || resize.edge === "bottom" ? delta : -delta;
                const rawSizePx = Math.max(2, resize.startSizePx + signedDelta);
                const snappedSizePx = Math.max(
                    RESIZE_STEP_PX,
                    Math.round(rawSizePx / RESIZE_STEP_PX) * RESIZE_STEP_PX,
                );
                const direction = resize.edge === "left" || resize.edge === "top" ? -1 : 1;
                const halfPx = snappedSizePx / 2;
                const newCenterPxX = resize.anchorPxX + resize.axisCos * halfPx * direction;
                const newCenterPxY = resize.anchorPxY + resize.axisSin * halfPx * direction;
                const newCenterX = clamp(newCenterPxX, MIN_POS, MAX_POS);
                const newCenterY = clamp(newCenterPxY, MIN_POS, MAX_POS);
                resize.lastSizePx = snappedSizePx;
                resize.lastCenterX = newCenterX;
                resize.lastCenterY = newCenterY;
                if (stage) {
                    const device = devicesRef.current.find(
                        (d: any) => String(d.id) === String(resize.id),
                    );
                    if (device) {
                        const nextPos = { x: newCenterX, y: newCenterY };
                        const widthBase = Number.isFinite(Number(device.width))
                            ? Number(device.width)
                            : DEFAULT_TRUSS_WIDTH_PX;
                        const nextWidth =
                            resize.sizeKey === "width" ? snappedSizePx : widthBase;
                        const type = getDecorationTypeId(device);
                        const nextHeight =
                            resize.sizeKey === "height"
                                ? snappedSizePx
                                : type === "STAGE"
                                    ? getDecorationHeight(device, nextWidth)
                                    : undefined;
                        applyDeviceResizePreview(stage, String(resize.id), nextPos, {
                            width: nextWidth,
                            height: nextHeight,
                        });
                    }
                }
                setDevices((prev) =>
                    prev.map((device: any) => {
                        if (String(device.id) !== String(resize.id)) return device;
                        const nextPos = { x: newCenterX, y: newCenterY };
                        if (device && typeof device.render === "function") {
                            device.position = nextPos;
                            if (resize.sizeKey === "width") {
                                device.width = snappedSizePx;
                            } else {
                                device.height = snappedSizePx;
                            }
                            return device;
                        }
                        return resize.sizeKey === "width"
                            ? { ...device, position: nextPos, width: snappedSizePx }
                            : { ...device, position: nextPos, height: snappedSizePx };
                    }),
                );
                return;
            }
            const deviceDrag = deviceDragRef.current;
            if (deviceDrag) {
                const stage = stageRef.current;
                if (!stage) return;
                const stageRect = deviceDrag.stageRect ?? stage.getBoundingClientRect();
                deviceDrag.stageRect = stageRect;
                const mapped = mapClientToContentWithRect(
                    stageRect,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped) return;
                const dxPx = mapped.x - deviceDrag.startX;
                const dyPx = mapped.y - deviceDrag.startY;
                const step = MOVE_STEP_PX;
                const anchor = deviceDrag.anchorOrigin;
                const anchorRawX = anchor.x + dxPx;
                const anchorRawY = anchor.y + dyPx;
                const snappedAnchorX = step > 0 ? Math.round(anchorRawX / step) * step : anchorRawX;
                const snappedAnchorY = step > 0 ? Math.round(anchorRawY / step) * step : anchorRawY;
                const deltaX = snappedAnchorX - anchor.x;
                const deltaY = snappedAnchorY - anchor.y;
                const nextPositions: Record<string, { x: number; y: number }> = {};
                for (const id of deviceDrag.ids) {
                    const origin = deviceDrag.origins[id];
                    if (!origin) continue;
                    const rawX = origin.x + deltaX;
                    const rawY = origin.y + deltaY;
                    nextPositions[id] = {
                        x: clamp(rawX, MIN_POS, MAX_POS),
                        y: clamp(rawY, MIN_POS, MAX_POS),
                    };
                }
                const anchorDevice = devicesRef.current.find(
                    (device: any) => String(device?.id ?? "") === String(deviceDrag.anchorId),
                );
                if (anchorDevice && !isDecorationDevice(anchorDevice)) {
                    const trusses = devicesRef.current.filter((device: any) => isTrussDevice(device));
                    if (trusses.length) {
                        const anchorPos = nextPositions[deviceDrag.anchorId];
                        if (anchorPos) {
                            const snapped = getTrussSnapPosition(anchorPos, trusses, TRUSS_HEIGHT * 0.75);
                            if (snapped) {
                                const snapDx = snapped.x - anchorPos.x;
                                const snapDy = snapped.y - anchorPos.y;
                                deviceDrag.ids.forEach((id) => {
                                    const pos = nextPositions[id];
                                    if (!pos) return;
                                    nextPositions[id] = {
                                        x: clamp(pos.x + snapDx, MIN_POS, MAX_POS),
                                        y: clamp(pos.y + snapDy, MIN_POS, MAX_POS),
                                    };
                                });
                            }
                        }
                    }
                }
                deviceDrag.lastPositions = nextPositions;
                applyDevicePositionStyles(stage, nextPositions, deviceDrag.elements);
                if (Object.keys(nextPositions).length) {
                    const idSet = deviceDrag.idSet ?? new Set(deviceDrag.ids);
                    deviceDrag.idSet = idSet;
                    scheduleGuides(stage, nextPositions, idSet, deviceDrag.sizeById);
                } else {
                    setAlignmentGuides(EMPTY_GUIDES);
                }
                return;
            }
            const drag = dragRef.current;
            if (!drag) return;
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            const nextPan = { x: drag.originX + dx, y: drag.originY + dy };
            panPendingRef.current = nextPan;
            if (typeof requestAnimationFrame === "undefined") {
                setPan(nextPan);
                return;
            }
            if (panRafRef.current === null) {
                panRafRef.current = requestAnimationFrame(() => {
                    panRafRef.current = null;
                    const pending = panPendingRef.current;
                    if (pending) {
                        setPan(pending);
                    }
                });
            }
        };

        const finishDrag = (event: PointerEvent) => {
            const rotation = rotationRef.current;
            if (rotation) {
                if (event.pointerId !== rotation.pointerId) return;
                rotationRef.current = null;
                resetDraggingCursor();
                setAlignmentGuides(EMPTY_GUIDES);
                const stage = stageRef.current;
                if (stage) {
                    try {
                        stage.releasePointerCapture(event.pointerId);
                    } catch (err) {
                        // ignore release errors
                    }
                }
                const finalRotation =
                    Number.isFinite(Number(rotation.lastRotation))
                        ? Number(rotation.lastRotation)
                        : Number.isFinite(Number(rotation.initialRotation))
                            ? Number(rotation.initialRotation)
                            : 0;
                setDevices((prev) =>
                    prev.map((device: any) => {
                        if (String(device.id) !== String(rotation.id)) return device;
                        if (device && typeof device.render === "function") {
                            device.rotation = finalRotation;
                            return device;
                        }
                        return { ...device, rotation: finalRotation };
                    }),
                );
                devicesRef.current.forEach((device: any) => {
                    if (String(device?.id ?? "") !== String(rotation.id)) return;
                    device.rotation = finalRotation;
                });
                window.dispatchEvent(
                    new CustomEvent("lighting:workspace-drag", {
                        detail: { rotations: null },
                    }),
                );
                const path = scenePathRef.current ?? undefined;
                if (path) {
                    const rotatedDevice = devicesRef.current.find(
                        (device: any) => String(device.id) === String(rotation.id),
                    );
                    if (rotatedDevice && !isDecorationDevice(rotatedDevice)) {
                        if (Number.isFinite(finalRotation)) {
                            try {
                                const api = (window as any).nevealdj;
                                const result = api?.setLightingDeviceMeta?.({
                                    path,
                                    deviceId: String(rotatedDevice.id),
                                    rotation: finalRotation,
                                });
                                result?.catch?.((err: any) =>
                                    console.warn("[Drag] failed to persist device rotation", err),
                                );
                            } catch (err) {
                                console.warn("[Drag] failed to persist device rotation", err);
                            }
                        }
                    } else {
                        const trusses = devicesRef.current
                            .filter((device: any) => isDecorationDevice(device))
                            .map((device: any) => toDecorationLayout(device, trussLabel))
                            .filter((truss: any) => truss.id);
                        try {
                            const api = (window as any).nevealdj;
                            const result = api?.setLightingTrusses?.({ path, trusses });
                            result?.catch?.((err: any) =>
                                console.warn("[Drag] failed to persist trusses", err),
                            );
                        } catch (err) {
                            console.warn("[Drag] failed to persist trusses", err);
                        }
                    }
                }
                return;
            }
            const beam = beamRef.current;
            if (beam) {
                if (event.pointerId !== beam.pointerId) return;
                beamRef.current = null;
                resetDraggingCursor();
                setAlignmentGuides(EMPTY_GUIDES);
                const stage = stageRef.current;
                if (stage) {
                    try {
                        stage.releasePointerCapture(event.pointerId);
                    } catch (err) {
                        // ignore release errors
                    }
                }
                window.dispatchEvent(
                    new CustomEvent("lighting:workspace-drag", {
                        detail: { beamHeights: null },
                    }),
                );
                const finalHeight =
                    Number.isFinite(Number(beam.lastHeight))
                        ? Number(beam.lastHeight)
                        : Number.isFinite(Number(beam.startHeight))
                            ? Number(beam.startHeight)
                            : PAR_LED_BEAM_HEIGHT_DEFAULT;
                setDevices((prev) =>
                    prev.map((device: any) => {
                        if (String(device.id) !== String(beam.id)) return device;
                        if (device && typeof device.render === "function") {
                            device.beam_height = finalHeight;
                            return device;
                        }
                        return { ...device, beam_height: finalHeight };
                    }),
                );
                devicesRef.current.forEach((device: any) => {
                    if (String(device?.id ?? "") !== String(beam.id)) return;
                    device.beam_height = finalHeight;
                });
                const path = scenePathRef.current ?? undefined;
                if (path) {
                    const beamDevice = devicesRef.current.find(
                        (device: any) => String(device.id) === String(beam.id),
                    );
                    if (beamDevice && !isDecorationDevice(beamDevice)) {
                        if (Number.isFinite(finalHeight)) {
                            try {
                                const api = (window as any).nevealdj;
                                const result = api?.setLightingDeviceMeta?.({
                                    path,
                                    deviceId: String(beamDevice.id),
                                    beamHeight: finalHeight,
                                });
                                result?.catch?.((err: any) =>
                                    console.warn("[Drag] failed to persist beam height", err),
                                );
                            } catch (err) {
                                console.warn("[Drag] failed to persist beam height", err);
                            }
                        }
                    }
                }
                return;
            }
            const resize = resizeRef.current;
            if (resize) {
                if (event.pointerId !== resize.pointerId) return;
                resizeRef.current = null;
                window.dispatchEvent(
                    new CustomEvent("lighting:workspace-drag", {
                        detail: { positions: null, sizes: null },
                    }),
                );
                setAlignmentGuides(EMPTY_GUIDES);
                const stage = stageRef.current;
                if (stage) {
                    try {
                        stage.releasePointerCapture(event.pointerId);
                    } catch (err) {
                        // ignore release errors
                    }
                }
                const direction = resize.edge === "left" || resize.edge === "top" ? -1 : 1;
                const finalSizePx = Number.isFinite(Number(resize.lastSizePx))
                    ? Number(resize.lastSizePx)
                    : resize.startSizePx;
                const halfPx = finalSizePx / 2;
                const finalCenterX = Number.isFinite(Number(resize.lastCenterX))
                    ? Number(resize.lastCenterX)
                    : clamp(resize.anchorPxX + resize.axisCos * halfPx * direction, MIN_POS, MAX_POS);
                const finalCenterY = Number.isFinite(Number(resize.lastCenterY))
                    ? Number(resize.lastCenterY)
                    : clamp(resize.anchorPxY + resize.axisSin * halfPx * direction, MIN_POS, MAX_POS);
                const nextPos = { x: finalCenterX, y: finalCenterY };
                devicesRef.current.forEach((device: any) => {
                    if (String(device?.id ?? "") !== String(resize.id)) return;
                    device.position = nextPos;
                    if (resize.sizeKey === "width") {
                        device.width = finalSizePx;
                    } else {
                        device.height = finalSizePx;
                    }
                });
                setDevices((prev) =>
                    prev.map((device: any) => {
                        if (String(device.id) !== String(resize.id)) return device;
                        if (device && typeof device.render === "function") {
                            device.position = nextPos;
                            if (resize.sizeKey === "width") {
                                device.width = finalSizePx;
                            } else {
                                device.height = finalSizePx;
                            }
                            return device;
                        }
                        return resize.sizeKey === "width"
                            ? { ...device, position: nextPos, width: finalSizePx }
                            : { ...device, position: nextPos, height: finalSizePx };
                    }),
                );
                if (typeof window !== "undefined") {
                    window.dispatchEvent(
                        new CustomEvent("lighting:workspace-drag", {
                            detail: { positions: null, sizes: null },
                        }),
                    );
                }
                const path = scenePathRef.current ?? undefined;
                if (path) {
                    const trusses = devicesRef.current
                        .filter((device: any) => isDecorationDevice(device))
                        .map((device: any) => toDecorationLayout(device, trussLabel))
                        .filter((truss: any) => truss.id);
                    try {
                        const api = (window as any).nevealdj;
                        const result = api?.setLightingTrusses?.({ path, trusses });
                        result?.catch?.((err: any) =>
                            console.warn("[Drag] failed to persist trusses", err),
                        );
                    } catch (err) {
                        console.warn("[Drag] failed to persist trusses", err);
                    }
                }
                return;
            }
            const deviceDrag = deviceDragRef.current;
            if (deviceDrag) {
                if (event.pointerId !== deviceDrag.pointerId) return;
                deviceDragRef.current = null;
                window.dispatchEvent(
                    new CustomEvent("lighting:workspace-drag", {
                        detail: { positions: null },
                    }),
                );
                resetDraggingCursor();
                if (guideRafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
                    cancelAnimationFrame(guideRafRef.current);
                    guideRafRef.current = null;
                }
                guidePendingRef.current = null;
                setAlignmentGuides(EMPTY_GUIDES);
                const stage = stageRef.current;
                if (stage) {
                    try {
                        stage.releasePointerCapture(event.pointerId);
                    } catch (err) {
                        // ignore release errors
                    }
                }
                if (deviceDrag.persisted) return;
                deviceDrag.persisted = true;
                const finalPositions = deviceDrag.lastPositions ?? {};
                if (Object.keys(finalPositions).length) {
                    devicesRef.current.forEach((device: any) => {
                        const id = String(device?.id ?? "");
                        const nextPos = finalPositions[id];
                        if (!nextPos) return;
                        device.position = nextPos;
                    });
                    setDevices((prev) =>
                        prev.map((device: any) => {
                            const id = String(device?.id ?? "");
                            const nextPos = finalPositions[id];
                            if (!nextPos) return device;
                            if (device && typeof device.render === "function") {
                                device.position = nextPos;
                                return device;
                            }
                            return { ...device, position: nextPos };
                        }),
                    );
                }
                const path = scenePathRef.current ?? undefined;
                if (path) {
                    const trussIds = new Set<string>();
                    deviceDrag.ids.forEach((id) => {
                        const device = devicesRef.current.find((d: any) => String(d.id) === String(id));
                        if (!device) return;
                        if (isDecorationDevice(device)) {
                            trussIds.add(String(device.id));
                            return;
                        }
                        try {
                            const pos =
                                finalPositions[id] ??
                                (device.position && typeof device.position === "object"
                                    ? device.position
                                    : { x: device.x ?? 0, y: device.y ?? 0 });
                            const result = (window as any).nevealdj?.setLightingDeviceMeta?.({
                                path,
                                deviceId: String(device.id),
                                x: pos.x ?? 0,
                                y: pos.y ?? 0,
                            });
                            result?.catch?.((err: any) =>
                                console.warn("[Drag] failed to persist device position", err),
                            );
                        } catch (err) {
                            console.warn("[Drag] failed to persist device position", err);
                        }
                    });
                    if (trussIds.size) {
                        const trusses = devicesRef.current
                            .filter((device: any) => isDecorationDevice(device))
                            .map((device: any) => toDecorationLayout(device, trussLabel))
                            .filter((truss: any) => truss.id);
                        try {
                            const api = (window as any).nevealdj;
                            const result = api?.setLightingTrusses?.({ path, trusses });
                            result?.catch?.((err: any) =>
                                console.warn("[Drag] failed to persist trusses", err),
                            );
                        } catch (err) {
                            console.warn("[Drag] failed to persist trusses", err);
                        }
                    }
                }
                return;
            }
            const drag = dragRef.current;
            if (!drag) return;
            if (event.pointerId !== drag.pointerId) return;
            dragRef.current = null;
            if (panRafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(panRafRef.current);
                panRafRef.current = null;
            }
            if (panPendingRef.current) {
                setPan(panPendingRef.current);
                panPendingRef.current = null;
            }
            setAlignmentGuides(EMPTY_GUIDES);
            const stage = stageRef.current;
            if (stage) {
                try {
                    stage.releasePointerCapture(event.pointerId);
                } catch (err) {
                    // ignore release errors
                }
            }
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", finishDrag);
        window.addEventListener("pointercancel", finishDrag);
        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", finishDrag);
            window.removeEventListener("pointercancel", finishDrag);
        };
    }, [
        resetDraggingCursor,
        scheduleGuides,
        setAlignmentGuides,
        setDevices,
        setPan,
        stageRef,
        trussLabel,
    ]);

    useEffect(() => {
        return () => {
            if (guideRafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(guideRafRef.current);
            }
            if (panRafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(panRafRef.current);
            }
        };
    }, []);

    useEffect(() => resetDraggingCursor, [resetDraggingCursor]);

    return null;
}

export default Drag;
