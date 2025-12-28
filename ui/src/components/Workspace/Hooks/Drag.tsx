import { useCallback, useEffect, useRef } from "react";
import { useLightingContext } from "../../../contexts/LightingContext";
import { mapClientToContent } from "./Cursor";
import { MAX_POS, MIN_POS } from "../constants";
import { handlePaletteDragStart } from "../PaletteBar";

type DragState = {
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    pointerId: number;
};

type DeviceDragState = {
    ids: string[];
    origins: Record<string, { x: number; y: number }>;
    startX: number;
    startY: number;
    pointerId: number;
};

const IGNORE_DRAG_SELECTOR = "button, input, textarea, select, [data-drag-ignore]";
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function Drag() {
    const {
        stageRef,
        pan,
        zoom,
        setPan,
        devices,
        setDevices,
        setSelectedDeviceIds,
        setActiveDeviceId,
        selectedDeviceIds,
        configScenePath,
        selectedScene,
    } = useLightingContext();
    const panRef = useRef(pan);
    const zoomRef = useRef(zoom);
    const devicesRef = useRef(devices);
    const selectedIdsRef = useRef<string[]>(selectedDeviceIds);
    const scenePathRef = useRef<string | null>(null);
    const dragRef = useRef<DragState | null>(null);
    const deviceDragRef = useRef<DeviceDragState | null>(null);
    const cursorRef = useRef<string | null>(null);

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
            configScenePath ?? (selectedScene && selectedScene !== "none" ? selectedScene : null);
    }, [configScenePath, selectedScene]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;

        const handlePointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest?.(IGNORE_DRAG_SELECTOR)) return;
            const deviceEl = target?.closest?.("[data-device-id]") as HTMLElement | null;
            if (deviceEl) {
                const deviceId = deviceEl.getAttribute("data-device-id");
                if (!deviceId) return;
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
                const mapped = mapClientToContent(
                    stage,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped) return;
                const ids = nextSelected.length ? nextSelected : [String(deviceId)];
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
                deviceDragRef.current = {
                    ids,
                    origins,
                    startX: mapped.x,
                    startY: mapped.y,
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
    }, [setActiveDeviceId, setDraggingCursor, setSelectedDeviceIds, stageRef]);

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const deviceDrag = deviceDragRef.current;
            if (deviceDrag) {
                const stage = stageRef.current;
                if (!stage) return;
                const mapped = mapClientToContent(
                    stage,
                    event.clientX,
                    event.clientY,
                    panRef.current,
                    zoomRef.current,
                );
                if (!mapped || mapped.width <= 0 || mapped.height <= 0) return;
                const dxPct = ((mapped.x - deviceDrag.startX) / mapped.width) * 100;
                const dyPct = ((mapped.y - deviceDrag.startY) / mapped.height) * 100;
                const idSet = new Set(deviceDrag.ids);
                setDevices((prev) =>
                    prev.map((device: any) => {
                        const id = String(device.id);
                        if (!idSet.has(id)) return device;
                        const origin = deviceDrag.origins[id];
                        if (!origin) return device;
                        const nextPos = {
                            x: clamp(origin.x + dxPct, MIN_POS, MAX_POS),
                            y: clamp(origin.y + dyPct, MIN_POS, MAX_POS),
                        };
                        if (device && typeof device.render === "function") {
                            device.position = nextPos;
                            return device;
                        }
                        return { ...device, position: nextPos };
                    }),
                );
                return;
            }
            const drag = dragRef.current;
            if (!drag) return;
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            setPan({ x: drag.originX + dx, y: drag.originY + dy });
        };

        const finishDrag = (event: PointerEvent) => {
            const deviceDrag = deviceDragRef.current;
            if (deviceDrag) {
                if (event.pointerId !== deviceDrag.pointerId) return;
                deviceDragRef.current = null;
                resetDraggingCursor();
                const stage = stageRef.current;
                if (stage) {
                    try {
                        stage.releasePointerCapture(event.pointerId);
                    } catch (err) {
                        // ignore release errors
                    }
                }
                const path = scenePathRef.current ?? undefined;
                if (path) {
                    deviceDrag.ids.forEach((id) => {
                        const device = devicesRef.current.find((d: any) => String(d.id) === String(id));
                        if (!device) return;
                        try {
                            const pos =
                                device.position && typeof device.position === "object"
                                    ? device.position
                                    : { x: device.x ?? 0, y: device.y ?? 0 };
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
                }
                return;
            }
            const drag = dragRef.current;
            if (!drag) return;
            if (event.pointerId !== drag.pointerId) return;
            dragRef.current = null;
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
    }, [resetDraggingCursor, setDevices, setPan, stageRef]);

    useEffect(() => resetDraggingCursor, [resetDraggingCursor]);

    return null;
}

export default Drag;
