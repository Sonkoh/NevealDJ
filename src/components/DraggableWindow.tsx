import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { useI18n } from "@/i18n";
import { createPortal } from "react-dom";

type Position = {
    x: number;
    y: number;
};

type DragState = {
    pointerId: number;
    offsetX: number;
    offsetY: number;
};

export type DraggableWindowProps = {
    open: boolean;
    onClose: () => void;
    title: ReactNode;
    children: ReactNode;
    width?: number;
    height?: number;
    margin?: number;
    initialPosition?: Partial<Position>;
    className?: string;
    headerClassName?: string;
    contentClassName?: string;
    closeAriaLabel?: string;
    zIndex?: number;
    closeOnEscape?: boolean;
    showCloseButton?: boolean;
    headerActions?: ReactNode;
};

const DEFAULT_WIDTH = 440;
const DEFAULT_HEIGHT = 320;
const DEFAULT_MARGIN = 8;
const DEFAULT_TOP = 52;
const DEFAULT_Z_INDEX = 50;
let zIndexCounter = DEFAULT_Z_INDEX;

function classNames(...values: Array<string | undefined | false>) {
    return values.filter(Boolean).join(" ");
}

function clampPosition(
    position: Position,
    width: number,
    height: number,
    margin: number,
    viewportWidth: number,
    viewportHeight: number,
): Position {
    const maxX = Math.max(margin, viewportWidth - width - margin);
    const maxY = Math.max(margin, viewportHeight - height - margin);
    return {
        x: Math.min(Math.max(position.x, margin), maxX),
        y: Math.min(Math.max(position.y, margin), maxY),
    };
}

function getInitialPosition(
    width: number,
    height: number,
    margin: number,
    initialPosition?: Partial<Position>,
): Position {
    if (typeof window === "undefined") {
        return {
            x: initialPosition?.x ?? 24,
            y: initialPosition?.y ?? DEFAULT_TOP,
        };
    }

    return clampPosition(
        {
            x: initialPosition?.x ?? Math.round((window.innerWidth - width) / 2),
            y: initialPosition?.y ?? DEFAULT_TOP,
        },
        width,
        height,
        margin,
        window.innerWidth,
        window.innerHeight,
    );
}

export default function DraggableWindow({
    open,
    onClose,
    title,
    children,
    width = DEFAULT_WIDTH,
    height = DEFAULT_HEIGHT,
    margin = DEFAULT_MARGIN,
    initialPosition,
    className,
    headerClassName,
    contentClassName,
    closeAriaLabel,
    zIndex,
    closeOnEscape = true,
    showCloseButton = true,
    headerActions,
}: DraggableWindowProps) {
    const { t } = useI18n();
    const resolvedCloseAriaLabel = closeAriaLabel ?? t("window.close");
    const panelRef = useRef<HTMLDivElement | null>(null);
    const [stackIndex, setStackIndex] = useState<number>(() => {
        zIndexCounter += 1;
        return zIndexCounter;
    });
    const [position, setPosition] = useState<Position>(() =>
        getInitialPosition(width, height, margin, initialPosition),
    );
    const [dragState, setDragState] = useState<DragState | null>(null);

    const stopDragging = useCallback(() => {
        setDragState(null);
    }, []);

    const handleHeaderPointerDown = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            if (event.button !== 0) return;
            const panelRect = panelRef.current?.getBoundingClientRect();
            if (!panelRect) return;
            event.preventDefault();
            if (zIndex == null) {
                zIndexCounter += 1;
                setStackIndex(zIndexCounter);
            }
            event.currentTarget.setPointerCapture(event.pointerId);
            setDragState({
                pointerId: event.pointerId,
                offsetX: event.clientX - panelRect.left,
                offsetY: event.clientY - panelRect.top,
            });
        },
        [],
    );

    const handleHeaderPointerMove = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            if (!dragState || dragState.pointerId !== event.pointerId) return;
            event.preventDefault();
            setPosition(
                clampPosition(
                    {
                        x: event.clientX - dragState.offsetX,
                        y: event.clientY - dragState.offsetY,
                    },
                    width,
                    height,
                    margin,
                    window.innerWidth,
                    window.innerHeight,
                ),
            );
        },
        [dragState, width, height, margin],
    );

    const handleHeaderPointerUp = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            if (!dragState || dragState.pointerId !== event.pointerId) return;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
            }
            stopDragging();
        },
        [dragState, stopDragging],
    );

    const handleHeaderPointerCancel = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
            }
            stopDragging();
        },
        [stopDragging],
    );

    useEffect(() => {
        if (!open) {
            stopDragging();
            return;
        }

        const handleResize = () => {
            setPosition((current) =>
                clampPosition(
                    current,
                    width,
                    height,
                    margin,
                    window.innerWidth,
                    window.innerHeight,
                ),
            );
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (closeOnEscape && event.key === "Escape") onClose();
        };

        window.addEventListener("resize", handleResize);
        window.addEventListener("keydown", handleKeyDown);
        handleResize();

        return () => {
            window.removeEventListener("resize", handleResize);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [open, onClose, stopDragging, width, height, margin, closeOnEscape]);

    if (!open) return null;


    const content = (
        <div className="pointer-events-none fixed inset-0" style={{ zIndex: zIndex ?? stackIndex }}>
            <div
                ref={panelRef}
                data-tauri-drag-region="false"
                className={classNames(
                    "pointer-events-auto absolute bg-module shadow-2xl rounded-md overflow-hidden flex flex-col",
                    className,
                )}
                style={{
                    width: `${width}px`,
                    height: `${height}px`,
                    transform: `translate3d(${Math.round(position.x)}px, ${Math.round(position.y)}px, 0px)`,
                }}
            >
                <main className="p-px h-full flex flex-col">
                    <div
                        data-tauri-drag-region="false"
                        className={classNames(
                            "flex items-center justify-between bg-[#020409] text-gray-300 touch-none",
                            headerClassName,
                        )}
                        onPointerDown={handleHeaderPointerDown}
                        onPointerMove={handleHeaderPointerMove}
                        onPointerUp={handleHeaderPointerUp}
                        onPointerCancel={handleHeaderPointerCancel}
                    >
                        <div className="px-1.5 h-6 text-xs font-semibold flex items-center">{title}</div>
                        <div className="flex items-center gap-1 ml-2">
                            {headerActions}
                            {showCloseButton ? (
                                <button
                                    type="button"
                                    data-tauri-drag-region="false"
                                    onPointerDown={(event) => event.stopPropagation()}
                                    onClick={onClose}
                                    className="border-0 size-[25px] flex items-center justify-center bg-transparent text-gray-400 hover:bg-[#E81123] hover:border-red-800"
                                    aria-label={resolvedCloseAriaLabel}
                                >
                                    <span className="material-symbols-outlined text-[1.2em]!">close</span>
                                </button>
                            ) : null}
                        </div>
                    </div>
                    <div className={classNames("flex-1 text-sm text-gray-300 overflow-auto", contentClassName)}>
                        {children}
                    </div>
                </main>
            </div>
        </div>
    );

    if (typeof document === "undefined") return content;
    return createPortal(content, document.body);
}
