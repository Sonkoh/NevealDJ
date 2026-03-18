import { useCallback, useEffect, useMemo, useRef } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { CLIP_POINT_HIT_RADIUS } from "./constants";
import type { AutomationClip } from "./types";
import { clamp, normalizeClipPoints } from "./utils";

export type AutomationClipCanvasProps = {
    clip: AutomationClip;
    width: number;
    height: number;
    selected: boolean;
    onAddPoint: (position: number, amount: number) => void;
    onRemovePoint: (pointId: string) => void;
    onMovePoint: (pointId: string, position: number, amount: number) => void;
};

export function AutomationClipCanvas({
    clip,
    width,
    height,
    selected,
    onAddPoint,
    onRemovePoint,
    onMovePoint,
}: AutomationClipCanvasProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const dragPointRef = useRef<{ pointerId: number; pointId: string } | null>(null);

    const points = useMemo(() => normalizeClipPoints(clip.points), [clip.points]);
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    const pointRadius = 3.75;
    const pointHitRadius = CLIP_POINT_HIT_RADIUS * 1.5;

    const getLocalCoordinates = useCallback((clientX: number, clientY: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        return {
            x: clamp(clientX - rect.left, 0, Math.max(0, rect.width)),
            y: clamp(clientY - rect.top, 0, Math.max(0, rect.height)),
        };
    }, []);

    const findPointIdAtLocalPosition = useCallback((x: number, y: number): string | null => {
        for (let index = points.length - 1; index >= 0; index -= 1) {
            const point = points[index];
            const px = point.position * safeWidth;
            const py = (1 - point.amount) * safeHeight;
            const dx = px - x;
            const dy = py - y;
            if ((dx * dx) + (dy * dy) <= (pointHitRadius * pointHitRadius)) {
                return point.id;
            }
        }
        return null;
    }, [pointHitRadius, points, safeHeight, safeWidth]);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = window.devicePixelRatio || 1;
        const renderWidth = Math.max(1, Math.floor(safeWidth * dpr));
        const renderHeight = Math.max(1, Math.floor(safeHeight * dpr));

        if (canvas.width !== renderWidth || canvas.height !== renderHeight) {
            canvas.width = renderWidth;
            canvas.height = renderHeight;
        }
        canvas.style.width = `${safeWidth}px`;
        canvas.style.height = `${safeHeight}px`;

        const context = canvas.getContext("2d");
        if (!context) return;
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.clearRect(0, 0, safeWidth, safeHeight);

        context.strokeStyle = selected ? "rgba(239, 68, 68, 0.95)" : "rgba(248, 250, 252, 0.95)";
        context.lineWidth = selected ? 1.5 : 1;
        context.strokeRect(0.5, 0.5, Math.max(0, safeWidth - 1), Math.max(0, safeHeight - 1));

        context.strokeStyle = "rgba(248, 250, 252, 0.28)";
        context.lineWidth = 1;
        context.beginPath();
        points.forEach((point, index) => {
            const x = point.position * safeWidth;
            const y = (1 - point.amount) * safeHeight;
            if (index === 0) {
                context.moveTo(x, y);
            } else {
                context.lineTo(x, y);
            }
        });
        context.stroke();

        points.forEach((point) => {
            const x = point.position * safeWidth;
            const y = (1 - point.amount) * safeHeight;
            context.fillStyle = "rgba(248, 250, 252, 0.95)";
            context.beginPath();
            context.arc(x, y, pointRadius, 0, Math.PI * 2);
            context.fill();
        });
    }, [pointRadius, points, safeHeight, safeWidth, selected]);

    const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
        if (event.button !== 0) return;
        const local = getLocalCoordinates(event.clientX, event.clientY);
        if (!local) return;
        const pointId = findPointIdAtLocalPosition(local.x, local.y);
        if (!pointId) return;

        event.preventDefault();
        event.stopPropagation();
        dragPointRef.current = { pointerId: event.pointerId, pointId };
        event.currentTarget.setPointerCapture(event.pointerId);
    }, [findPointIdAtLocalPosition, getLocalCoordinates]);

    const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
        const drag = dragPointRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const local = getLocalCoordinates(event.clientX, event.clientY);
        if (!local) return;

        event.preventDefault();
        event.stopPropagation();
        const nextPosition = clamp(local.x / safeWidth, 0, 1);
        const nextAmount = clamp(1 - (local.y / safeHeight), 0, 1);
        onMovePoint(drag.pointId, nextPosition, nextAmount);
    }, [getLocalCoordinates, onMovePoint, safeHeight, safeWidth]);

    const stopPointDrag = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
        const drag = dragPointRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        dragPointRef.current = null;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
    }, []);

    const handleDoubleClick = useCallback((event: ReactMouseEvent<HTMLCanvasElement>) => {
        event.preventDefault();
        event.stopPropagation();
        const local = getLocalCoordinates(event.clientX, event.clientY);
        if (!local) return;
        const hitPointId = findPointIdAtLocalPosition(local.x, local.y);
        if (hitPointId) return;

        const nextPosition = clamp(local.x / safeWidth, 0, 1);
        const nextAmount = clamp(1 - (local.y / safeHeight), 0, 1);
        onAddPoint(nextPosition, nextAmount);
    }, [findPointIdAtLocalPosition, getLocalCoordinates, onAddPoint, safeHeight, safeWidth]);

    const handleContextMenu = useCallback((event: ReactMouseEvent<HTMLCanvasElement>) => {
        event.preventDefault();
        event.stopPropagation();
        const local = getLocalCoordinates(event.clientX, event.clientY);
        if (!local) return;
        const hitPointId = findPointIdAtLocalPosition(local.x, local.y);
        if (!hitPointId) return;
        onRemovePoint(hitPointId);
    }, [findPointIdAtLocalPosition, getLocalCoordinates, onRemovePoint]);

    return (
        <canvas
            ref={canvasRef}
            className="absolute inset-0 z-40 block"
            data-keyframe="true"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={stopPointDrag}
            onPointerCancel={stopPointDrag}
            onDoubleClick={handleDoubleClick}
            onContextMenu={handleContextMenu}
            onClick={(event) => event.stopPropagation()}
        />
    );
}
