
import { memo, useCallback, useEffect, useState, type RefObject } from 'react';
import { useI18n } from '../../../../i18n';

type Pan = { x: number; y: number };

// Reduce sensibilidad: paso de zoom más pequeño y umbral mayor.
const ZOOM_STEP = 0.04;
// Ajusta estos valores según prefieras el límite de zoom mínimo/máximo
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.0;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

type ZoomControlsProps = {
    locked: boolean;
    lightsDimmed: boolean;
    onToggleLock: () => void;
    onToggleLights: () => void;
    onZoomIn: () => void;
    onZoomOut: () => void;
    onZoomReset: () => void;
};

export const ZoomControls = memo(function ZoomControls({
    locked,
    lightsDimmed,
    onToggleLock,
    onToggleLights,
    onZoomIn,
    onZoomOut,
    onZoomReset,
}: ZoomControlsProps) {
    const { t } = useI18n();
    return (
        <div className="absolute right-3 bottom-3 flex flex-col gap-1">
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onToggleLights();
                }}
                className={`h-7 w-7 rounded border border-gray-700 text-gray-100 bg-gray-800 hover:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer text-sm ${lightsDimmed ? "text-amber-300" : ""}`}
                title={
                    lightsDimmed
                        ? t("lighting.workspace.lightsOn", "Show devices")
                        : t("lighting.workspace.lightsDim", "Dim devices")
                }
            >
                <i className={`pi pi-lightbulb text-[.8em]`}></i>
            </button>
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onToggleLock();
                }}
                className="h-7 w-7 rounded border border-gray-700 text-gray-100 bg-gray-800 hover:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer text-sm"
                title={locked ? t("lighting.locked", "Locked") : t("lighting.unlocked", "Unlocked")}
                aria-pressed={locked}
            >
                <i className={`pi ${locked ? "pi-lock" : "pi-lock-open"} text-[.8em]`}></i>
            </button>
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onZoomIn();
                }}
                className="h-7 w-7 rounded border border-gray-700 text-gray-100 bg-gray-800 hover:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer text-sm"
                title={t("lighting.zoom.in")}
            >
                +
            </button>
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onZoomOut();
                }}
                className="h-7 w-7 rounded border border-gray-700 text-gray-100 bg-gray-800 hover:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer text-sm"
                title={t("lighting.zoom.out")}
            >
                –
            </button>
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onZoomReset();
                }}
                className="h-7 w-7 rounded border border-gray-700 text-gray-100 bg-gray-800 hover:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] text-[10px] flex items-center justify-center cursor-pointer"
                title={t("lighting.zoom.reset")}
            >
                1x
            </button>
        </div>
    );
});

export function useZoom(stageRef: RefObject<HTMLElement>) {
    const [zoom, setZoom] = useState<number>(1);
    const [pan, setPanState] = useState<Pan>({ x: 0, y: 0 });
    const [interactionLocked, setInteractionLocked] = useState<boolean>(false);
    const [lightsDimmed, setLightsDimmed] = useState<boolean>(false);

    const toggleInteractionLock = useCallback(() => {
        setInteractionLocked((prev) => !prev);
    }, []);

    const toggleLightsDim = useCallback(() => {
        setLightsDimmed((prev) => !prev);
    }, []);

    const setPan = useCallback((next: Pan) => {
        setPanState(next);
    }, []);

    const setOriginCenter = useCallback(() => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (rect) setPan({ x: 0, y: 0 });
    }, [setPan, stageRef]);

    const zoomIn = useCallback(() => {
        setOriginCenter();
        setZoom((z) => clamp(z + ZOOM_STEP, MIN_ZOOM, MAX_ZOOM));
    }, [setOriginCenter]);
    const zoomOut = useCallback(() => {
        setOriginCenter();
        setZoom((z) => clamp(z - ZOOM_STEP, MIN_ZOOM, MAX_ZOOM));
    }, [setOriginCenter]);
    const zoomReset = useCallback(() => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (rect) {
            setPan({ x: 0, y: 0 });
            setZoom(1);
        }
    }, [setPan, stageRef]);

    const zoomAtPoint = (clientX: number, clientY: number, deltaY: number, ctrlKey: boolean) => {
        // Ignore small wheel events unless ctrlKey is pressed; increased threshold reduces sensitivity
        if (!ctrlKey && Math.abs(deltaY) < 12) return;
        const rect = stageRef.current?.getBoundingClientRect();
        if (!rect) return;
        const pointerX = clientX - rect.left;
        const pointerY = clientY - rect.top;
        const next = clamp(zoom + (deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP), MIN_ZOOM, MAX_ZOOM);
        const worldX = (pointerX - pan.x) / zoom;
        const worldY = (pointerY - pan.y) / zoom;
        const nextPanX = pointerX - worldX * next;
        const nextPanY = pointerY - worldY * next;
        setPan({ x: nextPanX, y: nextPanY });
        setZoom(next);
    };

    useEffect(() => {
        // Attach a global wheel listener and only handle events that occur over the stage element.
        const onWheel = (event: WheelEvent) => {
            const el = stageRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const x = event.clientX;
            const y = event.clientY;
            if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return;
            zoomAtPoint(event.clientX, event.clientY, event.deltaY, event.ctrlKey);
            event.preventDefault();
        };
        window.addEventListener('wheel', onWheel, { passive: false });
        return () => window.removeEventListener('wheel', onWheel);
        // we intentionally avoid including stageRef.current in deps
    }, [zoom, pan, stageRef]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        stage.setAttribute("data-interaction-locked", interactionLocked ? "true" : "false");
        return () => {
            stage.removeAttribute("data-interaction-locked");
        };
    }, [interactionLocked, stageRef]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        stage.setAttribute("data-lights-dimmed", lightsDimmed ? "true" : "false");
        return () => {
            stage.removeAttribute("data-lights-dimmed");
        };
    }, [lightsDimmed, stageRef]);

    return {
        zoom,
        pan,
        setZoom,
        setPan,
        zoomAtPoint,
        zoomIn,
        zoomOut,
        zoomReset,
        interactionLocked,
        setInteractionLocked,
        toggleInteractionLock,
        lightsDimmed,
        setLightsDimmed,
        toggleLightsDim,
    };
}
