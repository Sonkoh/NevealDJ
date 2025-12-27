import { useEffect, useRef } from "react";
import { useZoomContext } from "../../../contexts/ZoomContext";

type DragState = {
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    pointerId: number;
};

const IGNORE_DRAG_SELECTOR = "button, input, textarea, select, [data-drag-ignore]";

function Drag() {
    const { stageRef, pan, setPan } = useZoomContext();
    const panRef = useRef(pan);
    const dragRef = useRef<DragState | null>(null);

    useEffect(() => {
        panRef.current = pan;
    }, [pan]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;

        const handlePointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest?.(IGNORE_DRAG_SELECTOR)) return;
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
    }, [stageRef]);

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag) return;
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            setPan({ x: drag.originX + dx, y: drag.originY + dy });
        };

        const finishDrag = (event: PointerEvent) => {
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
    }, [setPan, stageRef]);

    return null;
}

export default Drag;
