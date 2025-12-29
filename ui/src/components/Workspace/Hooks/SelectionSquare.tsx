import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useLightingContext } from "../../../contexts/LightingContext";
import { mapClientToContent } from "./Cursor";

type SelectionBox = {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
};

const getDevicePosition = (device: any) => {
    const pos =
        device?.position && typeof device.position === "object"
            ? device.position
            : { x: device?.x, y: device?.y };
    const x = Number(pos?.x);
    const y = Number(pos?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
};

export default function SelectionSquare() {
    const { stageRef, pan, zoom, devices, setSelectedDeviceIds, setActiveDeviceId } = useLightingContext();
    const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
    const panRef = useRef(pan);
    const zoomRef = useRef(zoom);
    const devicesRef = useRef(devices);
    const selectionRef = useRef<SelectionBox | null>(null);
    const suppressContextMenuRef = useRef(false);

    useEffect(() => {
        panRef.current = pan;
    }, [pan]);

    useEffect(() => {
        zoomRef.current = zoom;
    }, [zoom]);

    useEffect(() => {
        devicesRef.current = devices;
    }, [devices]);

    const getPoint = useCallback((clientX: number, clientY: number) => {
        const stage = stageRef.current;
        if (!stage) return null;
        const mapped = mapClientToContent(stage, clientX, clientY, panRef.current, zoomRef.current);
        if (!mapped || mapped.width <= 0 || mapped.height <= 0) return null;
        const x = (mapped.x / mapped.width) * 100;
        const y = (mapped.y / mapped.height) * 100;
        return { x, y };
    }, [stageRef]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;

        const handlePointerDown = (event: PointerEvent) => {
            if (event.button !== 2) return;
            if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
            const target = event.target as HTMLElement | null;
            const deviceEl = target?.closest?.("[data-device-id]") as HTMLElement | null;
            if (deviceEl && deviceEl.dataset.deviceKind !== "truss") return;
            const point = getPoint(event.clientX, event.clientY);
            if (!point) return;
            event.preventDefault();
            try {
                stage.focus();
            } catch (err) {
                // ignore focus errors
            }
            suppressContextMenuRef.current = true;
            setSelectedDeviceIds([]);
            setActiveDeviceId(null);
            const box = {
                startX: point.x,
                startY: point.y,
                endX: point.x,
                endY: point.y,
            };
            selectionRef.current = box;
            setSelectionBox(box);

            const handleMove = (moveEvent: PointerEvent) => {
                const next = getPoint(moveEvent.clientX, moveEvent.clientY);
                if (!next) return;
                setSelectionBox((prev) => {
                    if (!prev) return prev;
                    const updated = { ...prev, endX: next.x, endY: next.y };
                    selectionRef.current = updated;
                    return updated;
                });
            };

            const handleUp = () => {
                const current = selectionRef.current;
                selectionRef.current = null;
                setSelectionBox(null);
                if (current) {
                    const minX = Math.min(current.startX, current.endX);
                    const maxX = Math.max(current.startX, current.endX);
                    const minY = Math.min(current.startY, current.endY);
                    const maxY = Math.max(current.startY, current.endY);
                    const ids = devicesRef.current
                        .map((device: any) => ({ id: String(device.id), pos: getDevicePosition(device) }))
                        .filter((item) => item.pos && item.pos.x >= minX && item.pos.x <= maxX && item.pos.y >= minY && item.pos.y <= maxY)
                        .map((item) => item.id);
                    setSelectedDeviceIds(ids);
                    setActiveDeviceId(ids[0] ?? null);
                }
                window.removeEventListener("pointermove", handleMove);
                window.removeEventListener("pointerup", handleUp);
                setTimeout(() => {
                    suppressContextMenuRef.current = false;
                }, 0);
            };

            window.addEventListener("pointermove", handleMove);
            window.addEventListener("pointerup", handleUp);
        };

        const handleContextMenu = (event: MouseEvent) => {
            if (!suppressContextMenuRef.current) return;
            event.preventDefault();
        };

        stage.addEventListener("pointerdown", handlePointerDown);
        stage.addEventListener("contextmenu", handleContextMenu);
        return () => {
            stage.removeEventListener("pointerdown", handlePointerDown);
            stage.removeEventListener("contextmenu", handleContextMenu);
        };
    }, [getPoint, setActiveDeviceId, setSelectedDeviceIds, stageRef]);

    if (!selectionBox) return null;

    const minX = Math.min(selectionBox.startX, selectionBox.endX);
    const maxX = Math.max(selectionBox.startX, selectionBox.endX);
    const minY = Math.min(selectionBox.startY, selectionBox.endY);
    const maxY = Math.max(selectionBox.startY, selectionBox.endY);

    const style: CSSProperties = {
        position: "absolute",
        inset: 0,
        transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        transformOrigin: "0 0",
        pointerEvents: "none",
    };

    return (
        <div style={style}>
            <div
                className="absolute border border-cyan-300/70 bg-cyan-300/10 rounded-sm"
                style={{
                    left: `${minX}%`,
                    top: `${minY}%`,
                    width: `${maxX - minX}%`,
                    height: `${maxY - minY}%`,
                }}
            />
        </div>
    );
}
