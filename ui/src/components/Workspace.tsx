import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { Layout } from "../types/lighting";
import {
    DEFAULT_ROTATION,
    DEFAULT_TRUSS_WIDTH_PX,
    GUIDE_TOLERANCE_PX,
    MAX_POS,
    MAX_ZOOM,
    MIN_POS,
    MIN_ZOOM,
    MOVE_STEP_PX,
    PALETTE,
    RESIZE_STEP_PX,
    TRUSS_HEIGHT,
    ZOOM_STEP,
} from "./Workspace/constants";
import { clamp, nextId, pxToPercent } from "./Workspace/helpers";
import { computeAlignmentGuides, getTrussBounds } from "./Workspace/guides";
import type { ClipboardItem, PaletteItem, Props, WorkspaceHandle } from "../types/lighting";
import ContextMenu from "./Workspace/ContextMenu";
import ZoomControls from "./Workspace/ZoomControls";
import Device from "./Workspace/Devices/Device";

const DEFAULT_LAYOUT: Device[] = [
    // {
    //     id: "truss-main",
    //     kind: "TRUSS",
    //     label: "Truss",
    //     x: 50,
    //     y: 16,
    //     width: undefined,
    //     height: TRUSS_HEIGHT,
    //     rotation: DEFAULT_ROTATION,
    // },
];

const Workspace = forwardRef<WorkspaceHandle, Props>(function Workspace({ selectedScene, scenePath, onCreateDevice, onFocusDevice }, ref) {
    const stageRef = useRef<HTMLDivElement>(null);
    const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const [items, setItems] = useState<Device[]>(DEFAULT_LAYOUT);
    const latestItemsRef = useRef<Device[]>(DEFAULT_LAYOUT);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [zoom, setZoom] = useState<number>(1);
    const [trusses, setTrusses] = useState<Device[]>(DEFAULT_LAYOUT);

    const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [dragging, setDragging] = useState<{
        ids: string[];
        startX: number;
        startY: number;
        origins: Record<string, { x: number; y: number }>;
    } | null>(null);
    const [rotationDrag, setRotationDrag] = useState<{
        id: string;
        startAngle: number; // radians
        initialRotation: number; // degrees
        center: { x: number; y: number };
    } | null>(null);
    const [resizing, setResizing] = useState<{
        id: string;
        anchorX: number; // percent
        anchorY: number; // percent
        anchorPxX: number;
        anchorPxY: number;
        axisCos: number;
        axisSin: number;
        startWidthPx: number;
        startProjPx: number;
        edge: "left" | "right";
    } | null>(null);
    const [panDrag, setPanDrag] = useState<{
        startX: number;
        startY: number;
        panX: number;
        panY: number;
    } | null>(null);
    const [clipboard, setClipboard] = useState<ClipboardItem[] | null>(null);
    const [selectionBox, setSelectionBox] = useState<{
        startX: number;
        startY: number;
        endX: number;
        endY: number;
    } | null>(null);
    const [contextMenu, setContextMenu] = useState<{
        x: number;
        y: number;
        selection: string[];
        point?: { x: number; y: number } | null;
    } | null>(null);
    const [alignmentGuides, setAlignmentGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
    const historyRef = useRef<Device[][]>([]);
    const isRestoringRef = useRef<boolean>(false);
    const rightClickState = useRef<{ id: string; startX: number; startY: number } | null>(null);
    const lastStageWidthRef = useRef<number | null>(null);
    const pendingWidthApplyRef = useRef<boolean>(false);

    const setItemPosition = (item: Device, x: number, y: number) => {
        item.position = { x, y };
        return item;
    };

    const pushHistory = (prev: Device[]) => {
        const snapshot = prev.map((i) => ({ ...i }));
        historyRef.current = [...historyRef.current.slice(-49), snapshot];
    };

    // const getStageWidth = () => stageRef.current?.getBoundingClientRect().width ?? null;

    // const widthPercentFromPx = (px: number) => {
    //     const stageWidth = getStageWidth();
    //     if (!stageWidth || stageWidth <= 0) {
    //         pendingWidthApplyRef.current = true;
    //         return null;
    //     }
    //     pendingWidthApplyRef.current = false;
    //     return clamp(pxToPercent(px, stageWidth), 2, 400);
    // };

    // const setTrussesWidthPx = (px: number) => {
    //     const attempt = () => {
    //         const stageWidth = getStageWidth();
    //         if (!stageWidth || stageWidth <= 0) return false;
    //         const widthPercent = widthPercentFromPx(px);
    //         if (widthPercent === null) return false;
    //         applyItems(
    //             (prev) =>
    //                 prev.map((item) =>
    //                     item.ID === "TRUSS" ? { ...item, width: widthPercent, height: TRUSS_HEIGHT } : item,
    //                 ),
    //             { pushHistory: false },
    //         );
    //         return true;
    //     };
    //     if (!attempt()) {
    //         requestAnimationFrame(() => {
    //             attempt();
    //         });
    //     }
    // };

    // useEffect(() => {
    //     let mounted = true;
    //     const load = async () => {
    //         if (!scenePath) {
    //             applyItems(() => DEFAULT_LAYOUT.map((item) => ({ ...item })), { pushHistory: false });
    //             setSelectedIds([]);
    //             setZoom(1);
    //             setPan({ x: 0, y: 0 });
    //             setTrussesWidthPx(DEFAULT_TRUSS_WIDTH_PX);
    //             return;
    //         }
    //         try {
    //             const scene = await (window as any).nevealdj?.readLightingScene?.(scenePath);
    //             if (!mounted) return;
    //             const trusses: Layout[] = Array.isArray(scene?.trusses) ? scene.trusses : [];
    //             if (trusses.length) {
    //                 applyItems(
    //                     () =>
    //                         trusses.map((t) => ({
    //                             id: String(t.id),
    //                             kind: "TRUSS",
    //                             label: t.name ?? "Truss",
    //                             x: t.x,
    //                             y: t.y,
    //                             width: t.width,
    //                             height: TRUSS_HEIGHT,
    //                             rotation: t.rotation ?? DEFAULT_ROTATION,
    //                         })),
    //                     { pushHistory: false },
    //                 );
    //             } else {
    //                 applyItems(() => DEFAULT_LAYOUT.map((item) => ({ ...item })), { pushHistory: false });
    //                 setTrussesWidthPx(DEFAULT_TRUSS_WIDTH_PX);
    //             }
    //             setSelectedIds([]);
    //             setZoom(1);
    //             setPan({ x: 0, y: 0 });
    //         } catch (err) {
    //             console.warn("[Workspace] failed to load trusses from scene", err);
    //         }
    //     };
    //     load();
    //     return () => {
    //         mounted = false;
    //     };
    // }, [scenePath]);

    useEffect(() => {
        latestItemsRef.current = items;
    }, [items]);

    useEffect(() => {
        if (!dragging) return;
        const handleMove = (event: PointerEvent) => {
            const stage = stageRef.current?.getBoundingClientRect();
            if (!stage) return;
            const contentStartX = dragging.startX;
            const contentStartY = dragging.startY;
            const current = mapClientToContent(event.clientX, event.clientY);
            if (!current) return;
            const stepX = stage.width > 0 ? (MOVE_STEP_PX / stage.width) * 100 : 0;
            const stepY = stage.height > 0 ? (MOVE_STEP_PX / stage.height) * 100 : 0;
            applyItems((prev) => {
                const others = prev.filter((p) => !dragging.ids.includes(p.id) && p.ID === "TRUSS");
                const next: Device[] = [];
                const movingBounds: Array<ReturnType<typeof getTrussBounds>> = [];
                prev.forEach((item) => {
                    if (!dragging.ids.includes(item.id)) {
                        next.push(item);
                        return;
                    }
                    const origin = dragging.origins[item.id];
                    if (!origin) {
                        next.push(item);
                        return;
                    }
                    const dx = ((current.x - contentStartX) / stage.width) * 100;
                    const dy = ((current.y - contentStartY) / stage.height) * 100;
                    const rawX = origin.x + dx;
                    const rawY = origin.y + dy;
                    const snappedX = stepX > 0 ? Math.round(rawX / stepX) * stepX : rawX;
                    const snappedY = stepY > 0 ? Math.round(rawY / stepY) * stepY : rawY;
                    const clampedX = clamp(snappedX, MIN_POS, MAX_POS);
                    const clampedY = clamp(snappedY, MIN_POS, MAX_POS);
                    const updated = setItemPosition(item, clampedX, clampedY);
                    next.push(updated);
                    if (item.ID === "TRUSS") {
                        movingBounds.push(getTrussBounds(updated as any, stage));
                    }
                });
                if (movingBounds.length) {
                    const otherBounds = others.map((o) => getTrussBounds(o as any, stage));
                    setAlignmentGuides(computeAlignmentGuides(movingBounds, otherBounds, stage, GUIDE_TOLERANCE_PX));
                } else {
                    setAlignmentGuides({ x: [], y: [] });
                }
                return next;
            });
        };
        const stop = () => {
            // Persist positions for moved devices
            try {
                const movedIds = dragging.ids;
                for (const id of movedIds) {
                    const dev = latestItemsRef.current.find((d) => d.id === id);
                    if (!dev) continue;
                    try {
                        (window as any).nevealdj?.setLightingDeviceMeta?.({
                            path: scenePath ?? undefined,
                            deviceId: String(dev.id),
                            x: dev.position?.x ?? 0,
                            y: dev.position?.y ?? 0,
                        });
                        const position =
                            dev.position && typeof dev.position === "object"
                                ? { x: dev.position.x, y: dev.position.y }
                                : { x: 0, y: 0 };
                        window.dispatchEvent(
                            new CustomEvent("dmx-device-updated", {
                                detail: {
                                    deviceId: String(dev.id),
                                    position,
                                },
                            }),
                        );
                    } catch (e) {
                        // ignore persistence errors for now
                    }
                }
            } catch (e) {}
            setDragging(null);
            setAlignmentGuides({ x: [], y: [] });
        };
        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", stop);
        return () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", stop);
        };
    }, [dragging]);

    // useEffect(() => {
    //     if (!rotationDrag) return;
    //     const handleMove = (event: PointerEvent) => {
    //         const { center, startAngle, initialRotation, id } = rotationDrag;
    //         const current = mapClientToContent(event.clientX, event.clientY);
    //         if (!current) return;
    //         const angle = Math.atan2(current.y - center.y, current.x - center.x);
    //         const deltaDeg = ((angle - startAngle) * 180) / Math.PI;
    //         const rawRotation = ((initialRotation + deltaDeg) % 360 + 360) % 360;
    //         const snapped = Math.round(rawRotation / 5) * 5;
    //         const nextRotation = ((snapped % 360) + 360) % 360;
    //         updateItem(id, (item) => ({ ...item, rotation: nextRotation }));
    //     };
    //     const stop = () => setRotationDrag(null);
    //     window.addEventListener("pointermove", handleMove);
    //     window.addEventListener("pointerup", stop);
    //     return () => {
    //         window.removeEventListener("pointermove", handleMove);
    //         window.removeEventListener("pointerup", stop);
    //     };
    // }, [rotationDrag]);

    // useEffect(() => {
    //     if (!scenePath) return;
    //     const trusses: Layout[] = items
    //         .filter((i) => i.ID === "TRUSS")
    //         .map((t) => ({
    //             id: String(t.id),
    //             label: t.name,
    //             x: t.x,
    //             y: t.y,
    //             width: t.width ?? 72,
    //             rotation: t.rotation ?? 0
    //         }));
    //     const timer = setTimeout(() => {
    //         try {
    //             (window as any).nevealdj?.setLightingTrusses?.({ path: scenePath, trusses });
    //         } catch (err) {
    //             console.warn("[Workspace] failed to persist trusses", err);
    //         }
    //     }, 300);
    //     return () => clearTimeout(timer);
    // }, [items, scenePath]);

    useEffect(() => {
        if (!panDrag) return;
        const handleMove = (event: PointerEvent) => {
            setPan({
                x: panDrag.panX + (event.clientX - panDrag.startX),
                y: panDrag.panY + (event.clientY - panDrag.startY),
            });
        };
        const stop = () => setPanDrag(null);
        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", stop);
        return () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", stop);
        };
    }, [panDrag]);

    useEffect(() => {
        if (!resizing) return;
        const handleMove = (event: PointerEvent) => {
            const stage = stageRef.current?.getBoundingClientRect();
            if (!stage) return;
            const current = mapClientToContent(event.clientX, event.clientY);
            if (!current) return;
            const anchorPxX = resizing.anchorPxX;
            const anchorPxY = resizing.anchorPxY;
            const vx = current.x - anchorPxX;
            const vy = current.y - anchorPxY;
            const proj = vx * resizing.axisCos + vy * resizing.axisSin; // distancia desde el ancla hasta el puntero en el eje local X
            const delta = proj - resizing.startProjPx;
            const signedDelta = resizing.edge === "right" ? delta : -delta;
            const rawWidthPx = Math.max(2, resizing.startWidthPx + signedDelta);
            const snappedWidthPx = Math.max(
                RESIZE_STEP_PX,
                Math.round(rawWidthPx / RESIZE_STEP_PX) * RESIZE_STEP_PX,
            );
            const widthPercent = clamp((snappedWidthPx / stage.width) * 100, 2, 400);
            const direction = resizing.edge === "left" ? -1 : 1;
            const halfPx = snappedWidthPx / 2;
            const newCenterPxX = anchorPxX + resizing.axisCos * halfPx * direction;
            const newCenterPxY = anchorPxY + resizing.axisSin * halfPx * direction;
            const newCenterX = clamp((newCenterPxX / stage.width) * 100, MIN_POS, MAX_POS);
            const newCenterY = clamp((newCenterPxY / stage.height) * 100, MIN_POS, MAX_POS);
            const updated = { width: widthPercent, position: { x: newCenterX, y: newCenterY } };
            updateItem(resizing.id, (i) => ({ ...i, ...updated }));
            const movingBounds = [getTrussBounds({ ...items.find((i) => i.id === resizing.id)!, ...updated }, stage)];
            const otherBounds = items
                .filter((i) => i.ID === "TRUSS" && i.id !== resizing.id)
                .map((o) => getTrussBounds(o, stage));
            setAlignmentGuides(computeAlignmentGuides(movingBounds, otherBounds, stage, GUIDE_TOLERANCE_PX));
        };
        const stop = () => {
            setResizing(null);
            setAlignmentGuides({ x: [], y: [] });
        };
        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", stop);
        return () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", stop);
        };
    }, [resizing, items]);

    const mapClientToContent = (clientX: number, clientY: number) => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (!rect) return null;
        const px = clientX - rect.left;
        const py = clientY - rect.top;
        const x = (px - pan.x) / zoom;
        const y = (py - pan.y) / zoom;
        return { x, y, width: rect.width, height: rect.height };
    };

    const getRelativePoint = (clientX: number, clientY: number) => {
        const mapped = mapClientToContent(clientX, clientY);
        if (!mapped) return null;
        const x = clamp((mapped.x / mapped.width) * 100, MIN_POS, MAX_POS);
        const y = clamp((mapped.y / mapped.height) * 100, MIN_POS, MAX_POS);
        return { x, y };
    };

    const getCenterContentPoint = () => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (!rect) return null;
        const centerClient = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        return mapClientToContent(centerClient.x, centerClient.y);
    };

    const getItemCenterPx = (item: Device) => {
        const stage = stageRef.current?.getBoundingClientRect();
        if (!stage) return null;
        const x = ((item.position?.x ?? 0) / 100) * stage.width;
        const y = ((item.position?.y ?? 0) / 100) * stage.height;
        return { x, y };
    };

    // const spawnFromPalette = async (paletteItem: PaletteItem, point?: { x: number; y: number }) => {
    //     const location =
    //         point ??
    //         getRelativePoint(
    //             stageRef.current?.getBoundingClientRect()?.left ?? 0 + (stageRef.current?.clientWidth ?? 0) / 2,
    //             stageRef.current?.getBoundingClientRect()?.top ?? 0 + (stageRef.current?.clientHeight ?? 0) / 2,
    //         ) ?? { x: 50, y: 32 };
    //     const widthPercent =
    //         paletteItem.ID === "TRUSS"
    //             ? widthPercentFromPx(DEFAULT_TRUSS_WIDTH_PX) ?? undefined
    //             : undefined;

    //     const newItem: Device = {
    //         id: nextId(),
    //         kind: paletteItem.ID,
    //         label: paletteItem.name,
    //         x: location.x,
    //         y: location.y,
    //         width: paletteItem.ID === "TRUSS" ? widthPercent : undefined,
    //         height: paletteItem.ID === "TRUSS" ? TRUSS_HEIGHT : undefined,
    //         rotation: paletteItem.ID === "TRUSS" ? DEFAULT_ROTATION : undefined,
    //     };
    //     // elimmine createsDevice, usar != "TRUSS"
    //     if (paletteItem.createsDevice && onCreateDevice) {
    //         try {
    //             const created = await onCreateDevice(paletteItem.ID);
    //             if (created) {
    //                 newItem.deviceId = created.id;
    //                 newItem.name = created.name || paletteItem.name;
    //             }
    //         } catch (err) {
    //             console.warn("[Workspace] failed to create device from spawn", err);
    //         }
    //     }

    //     applyItems((prev) => [...prev, newItem]);
    //     setSelectedIds([newItem.id]);
    //     if (newItem.deviceId && onFocusDevice) {
    //         onFocusDevice(newItem.deviceId);
    //     }
    // };

    const handleStagePanStart = (event: React.PointerEvent<HTMLDivElement>) => {
        const isPanButton = event.button === 0 && !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey;
        if (!isPanButton) return;
        event.preventDefault();
        setPanDrag({
            startX: event.clientX,
            startY: event.clientY,
            panX: pan.x,
            panY: pan.y,
        });
    };


    // Mantén el ancho de los trusses en px: ajusta el porcentaje al cambiar el ancho real del stage.
    useEffect(() => {
        const el = stageRef.current;
        if (!el) return;
        const handleWidthChange = (width: number) => {
            if (!width || width <= 0) return;
            const prev = lastStageWidthRef.current;
            lastStageWidthRef.current = width;
            if (!prev || prev === width) return;
            applyItems(
                (prevItems) =>
                    prevItems.map((item) => {
                        if (item.ID !== "TRUSS" || typeof item.width !== "number") return item;
                        const widthPx = (item.width / 100) * prev;
                        const nextPercent = clamp((widthPx / width) * 100, 2, 400);
                        return { ...item, width: nextPercent };
                    }),
                { pushHistory: false },
            );
        };
        const observer = new ResizeObserver((entries) => {
            const w = entries[0]?.contentRect?.width || 0;
            handleWidthChange(w);
        });
        observer.observe(el);
        const initialWidth = el.getBoundingClientRect().width;
        if (initialWidth) handleWidthChange(initialWidth);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const closeMenu = () => setContextMenu(null);
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setContextMenu(null);
            }
        };
        window.addEventListener("click", closeMenu);
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("click", closeMenu);
            window.removeEventListener("keydown", onKeyDown);
        };
    }, []);

    const toPercentPoint = (mapped: { x: number; y: number; width: number; height: number } | null) => {
        if (!mapped) return null;
        return {
            x: clamp((mapped.x / mapped.width) * 100, MIN_POS, MAX_POS),
            y: clamp((mapped.y / mapped.height) * 100, MIN_POS, MAX_POS),
        };
    };

    const ensureSelectionForContext = (id?: string) => {
        if (id && selectedIds.includes(id)) return selectedIds;
        if (id) {
            setSelectedIds([id]);
            return [id];
        }
        return selectedIds;
    };

    const openContextMenuAt = (clientX: number, clientY: number, id?: string) => {
        const selection = ensureSelectionForContext(id);
        const rect = stageRef.current?.getBoundingClientRect();
        setContextMenu({
            x: rect ? clientX - rect.left : clientX,
            y: rect ? clientY - rect.top : clientY,
            selection,
            point: toPercentPoint(mapClientToContent(clientX, clientY)),
        });
    };

    const copySelection = (ids: string[]) => {
        if (!ids.length) return;
        const set = new Set(ids);
        const payload = items
            .filter((i) => set.has(i.id))
            .map((i) => {
                const { id, x: _x, y: _y, ...rest } = i as any;
                return { ...rest };
            });
        if (payload.length) {
            setClipboard(payload);
        }
        setContextMenu(null);
    };

    const cloneItems = (source: ClipboardItem[], anchor?: { x: number; y: number } | null) => {
        const offset = 4;
        return source.map((item, index) => {
            const baseX = anchor?.x ?? item.position?.x ?? 50;
            const baseY = anchor?.y ?? item.position?.y ?? 20;
            const { x: _x, y: _y, ...rest } = item as any;
            return {
                ...rest,
                id: nextId(),
                position: {
                    x: clamp(baseX + offset * index, MIN_POS, MAX_POS),
                    y: clamp(baseY + offset * index, MIN_POS, MAX_POS),
                },
            };
        });
    };

    const deleteSelection = (ids: string[]) => {
        if (!ids.length) return;
        const set = new Set(ids);
        applyItems((prev) => prev.filter((i) => !set.has(i.id)));
        setSelectedIds([]);
        setContextMenu(null);
    };

    const finalizeNewItems = (created: Device[]) => {
        if (!created.length) return;
        const ids = created.map((i) => i.id);
        setSelectedIds(ids);
        requestAnimationFrame(() => {
            if (created[0]?.id && onFocusDevice) {
                onFocusDevice(created[0].id);
            }
        });
    };

    const duplicateSelection = (ids: string[], anchor?: { x: number; y: number } | null) => {
        if (!ids.length) return;
        const set = new Set(ids);
        const source = items
            .filter((i) => set.has(i.id))
            .map((i) => {
                const { id, ...rest } = i;
                return rest;
            });
        if (!source.length) return;
        const clones = cloneItems(source, anchor);
        applyItems((prev) => [...prev, ...clones]);
        finalizeNewItems(clones);
        setContextMenu(null);
    };

    const pasteClipboard = (anchor?: { x: number; y: number } | null) => {
        if (!clipboard?.length) return;
        const clones = cloneItems(clipboard, anchor);
        applyItems((prev) => [...prev, ...clones]);
        finalizeNewItems(clones);
        setContextMenu(null);
    };

    // useEffect(() => {
    //     const handleCopyPaste = (event: KeyboardEvent) => {
    //         const target = event.target as HTMLElement | null;
    //         if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
    //             return;
    //         }
    //         const isCopy = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "c";
    //         const isPaste = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v";
    //         const isUndo = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z";
    //         const isDelete =
    //             !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && (event.key === "Delete" || event.key === "Backspace");
    //         if (!isCopy && !isPaste && !isDelete && !isUndo) return;

    //         if (isUndo) {
    //             const last = historyRef.current.pop();
    //             if (last) {
    //                 event.preventDefault();
    //                 isRestoringRef.current = true;
    //                 setItems(last);
    //                 setSelectedIds([]);
    //             }
    //             return;
    //         }

    //         if (isCopy) {
    //             event.preventDefault();
    //             copySelection(selectedIds);
    //             return;
    //         }

    //         if (isDelete) {
    //             if (selectedIds.length) {
    //                 event.preventDefault();
    //                 deleteSelection(selectedIds);
    //             }
    //             return;
    //         }

    //         if (isPaste && clipboard?.length) {
    //             event.preventDefault();
    //             const fallbackCenter = getCenterContentPoint();
    //             const anchor = toPercentPoint(fallbackCenter);
    //             pasteClipboard(anchor || undefined);
    //         }
    //     };
    //     window.addEventListener("keydown", handleCopyPaste);
    //     return () => window.removeEventListener("keydown", handleCopyPaste);
    // }, [items, selectedIds, clipboard]);



    

    const handleStageSelectionStart = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 2) return;
        if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
        const target = event.target as HTMLElement | null;
        if (target?.closest?.("[data-truss-id]")) return;
        rightClickState.current = { id: "", startX: event.clientX, startY: event.clientY };
        const point = getRelativePoint(event.clientX, event.clientY);
        if (!point) return;
        event.preventDefault();
        setSelectedIds([]);
        setSelectionBox({
            startX: point.x,
            startY: point.y,
            endX: point.x,
            endY: point.y,
        });
        const move = (e: PointerEvent) => {
            const p = getRelativePoint(e.clientX, e.clientY);
            if (!p) return;
            setSelectionBox((prev) => prev ? { ...prev, endX: p.x, endY: p.y } : prev);
        };
        const up = () => {
            setSelectionBox((box) => {
                if (!box) return null;
                const minX = Math.min(box.startX, box.endX);
                const maxX = Math.max(box.startX, box.endX);
                const minY = Math.min(box.startY, box.endY);
                const maxY = Math.max(box.startY, box.endY);
                const ids = items
                    .filter((i) => i.ID === "TRUSS" && i.x >= minX && i.x <= maxX && i.y >= minY && i.y <= maxY)
                    .map((i) => i.id);
                setSelectedIds(ids);
                return null;
            });
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    };

    const handleStagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 2) return;
        const state = rightClickState.current;
        rightClickState.current = null;
        if (!state) return;
        const dx = Math.abs(event.clientX - state.startX);
        const dy = Math.abs(event.clientY - state.startY);
        const moved = Math.max(dx, dy) > 2;
        if (moved) return;
        openContextMenuAt(event.clientX, event.clientY, state.id || undefined);
    };

    const clearLayout = () => {
        applyItems(() => DEFAULT_LAYOUT);
        setSelectedIds([]);
    };

    // const renderFixture = (item: Device) => {
    //     return (
    //         <div
    //             key={item.id}
    //             className={`absolute cursor-grab active:cursor-grabbing transition-transform duration-75 ${selectedIds.includes(item.id) ? "drop-shadow-[0_0_12px_rgba(255,255,255,0.3)]" : ""
    //                 }`}
    //             style={{
    //                 left: `${item.position?.x ?? 0}%`,
    //                 top: `${item.position?.y ?? 0}%`,
    //                 transform: "translate(-50%, -50%)",
    //             }}
    //             onPointerDown={(event) => handleStagePointerDown(event, item)}
    //         >
    //             <div className="relative flex flex-col items-center gap-1 select-none">
    //                 <div
    //                     className="absolute -z-10"
    //                     style={{
    //                         width: 120,
    //                         height: 220,
    //                         background: `radial-gradient(ellipse at top, ${"#000"}44 0%, ${"#000"}22 40%, transparent 70%)`,
    //                         filter: "blur(2px)",
    //                         transform: "translate(-50%, -4%)",
    //                         left: "50%",
    //                         top: "32%",
    //                     }}
    //                 />
    //                 <div
    //                     className="relative h-12 w-12 rounded-full border border-white/20 flex items-center justify-center shadow-lg"
    //                     style={{
    //                         background: `linear-gradient(140deg, ${"#000"} 0%, ${"#000"}55 55%, #0b0f17 100%)`,
    //                     }}
    //                 >
    //                     <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 h-2 w-10 rounded-sm bg-slate-800 border border-slate-700" />
    //                 </div>
    //                 <div className="flex items-center gap-1 px-2 py-1 rounded bg-black/70 border border-white/5 text-[10px] uppercase tracking-wide text-gray-200">
    //                     <span>{item.name}</span>
    //                     {item.deviceId ?
    //                         <span className="px-1 py-[1px] rounded bg-white/10 text-[9px] text-gray-300">
    //                             #{String(item.deviceId)}
    //                         </span>
    //                         : null}
    //                 </div>
    //             </div>
    //         </div>
    //     );
    // };

    // const renderParLed = (item: Device) => {
    //     return (
    //         <div
    //             key={item.id}
    //             className={`absolute cursor-grab active:cursor-grabbing transition-transform duration-75 ${selectedIds.includes(item.id) ? "drop-shadow-[0_0_12px_rgba(255,255,255,0.3)]" : ""
    //                 }`}
    //             style={{
    //                 left: `${item.position?.x ?? 0}%`,
    //                 top: `${item.position?.y ?? 0}%`,
    //                 transform: "translate(-50%, -50%)",
    //             }}
    //             onPointerDown={(event) => handleStagePointerDown(event, item)}
    //         >
    //             <div className="relative flex flex-col items-center gap-1 select-none">
    //                 {/* <div
    //                     className="absolute -z-10"
    //                     style={{
    //                         width: 120,
    //                         height: 220,
    //                         background: `radial-gradient(ellipse at top, ${beamColor}44 0%, ${beamColor}22 40%, transparent 70%)`,
    //                         filter: "blur(2px)",
    //                         transform: "translate(-50%, -4%)",
    //                         left: "50%",
    //                         top: "32%",
    //                     }}
    //                 /> */}
    //                 <div
    //                     className="relative size-16 rounded-full border border-gray-800 flex items-center justify-center shadow-lg bg-gray-800"
    //                     style={{
    //                         backgroundImage: "url('./icons/par_led.svg')",
    //                         backgroundSize: "cover"
    //                     }}
    //                 >
    //                 </div>
    //                 <div className={`${selectedIds.includes(item.id) ? "opacity-100" : "opacity-40"} flex items-center gap-1 px-2 py-1 rounded bg-black/70 border border-white/5 text-[10px] uppercase tracking-wide text-gray-200`}>
    //                     <span>{item.name}</span>
    //                 </div>
    //             </div>
    //         </div>
    //     );
    // };

    // const renderLaser = (item: Device) => {
    //     const beamColor = item.color || "#7cfab7";
    //     return (
    //         <div
    //             key={item.id}
    //             className="absolute cursor-grab active:cursor-grabbing"
    //             style={{
    //                 left: `${item.position?.x ?? 0}%`,
    //                 top: `${item.position?.y ?? 0}%`,
    //                 transform: "translate(-50%, -50%)",
    //             }}
    //             onPointerDown={(event) => handleStagePointerDown(event, item)}
    //         >
    //             <div className="relative flex flex-col items-center gap-1">
    //                 <div
    //                     className="absolute -z-10"
    //                     style={{
    //                         width: 2,
    //                         height: 220,
    //                         background: `linear-gradient(180deg, ${beamColor} 0%, ${beamColor}11 80%, transparent 100%)`,
    //                         transform: "translate(-50%, 10%)",
    //                         left: "50%",
    //                         top: "40%",
    //                         boxShadow: `0 0 24px ${beamColor}44`,
    //                     }}
    //                 />
    //                 <div className="h-10 w-10 rounded-md bg-neutral-900 border border-emerald-300/30 shadow-[0_0_12px_rgba(124,250,183,0.4)] flex items-center justify-center">
    //                     <div className="h-6 w-6 rounded-sm bg-emerald-300/40 border border-emerald-200/50" />
    //                 </div>
    //                 <div className="flex items-center gap-1 px-2 py-1 rounded bg-black/70 border border-white/5 text-[10px] uppercase tracking-wide text-gray-200">
    //                     <span>{item.name}</span>
    //                     {item.deviceId ?
    //                         <span className="px-1 py-[1px] rounded bg-white/10 text-[9px] text-gray-300">
    //                             #{String(item.deviceId)}
    //                         </span>
    //                     : null}
    //                 </div>
    //             </div>
    //         </div>
    //     );
    // };

    // const startRotation = (item: Device, clientX: number, clientY: number) => {
    //     const center = getItemCenterPx(item);
    //     if (!center) return;
    //     const mapped = mapClientToContent(clientX, clientY);
    //     if (!mapped) return;
    //     const startAngle = Math.atan2(mapped.y - center.y, mapped.x - center.x);
    //     setRotationDrag({
    //         id: item.id,
    //         startAngle,
    //         initialRotation: item.rotation ?? 0,
    //         center,
    //     });
    // };

    // const startResize = (item: Device, clientX: number, clientY: number | undefined, edge: "left" | "right") => {
    //     const mapped = mapClientToContent(clientX, clientY ?? 0);
    //     const stage = stageRef.current?.getBoundingClientRect();
    //     if (!mapped || !stage) return;
    //     const widthPercent = item.width ?? widthPercentFromPx(DEFAULT_TRUSS_WIDTH_PX) ?? 0;
    //     const widthPx = (widthPercent / 100) * stage.width;
    //     const halfPx = widthPx / 2;
    //     const rotationRad = (item.rotation ?? 0) * (Math.PI / 180);
    //     const axisCos = Math.cos(rotationRad);
    //     const axisSin = Math.sin(rotationRad);
    //     const anchorPxX = edge === "left" ? ((item.position?.x ?? 0) / 100) * stage.width + axisCos * halfPx : ((item.position?.x ?? 0) / 100) * stage.width - axisCos * halfPx;
    //     const anchorPxY = edge === "left" ? ((item.position?.y ?? 0) / 100) * stage.height + axisSin * halfPx : ((item.position?.y ?? 0) / 100) * stage.height - axisSin * halfPx;
    //     const vx0 = mapped.x - anchorPxX;
    //     const vy0 = mapped.y - anchorPxY;
    //     const startProjPx = vx0 * axisCos + vy0 * axisSin;
    //     const anchorX = (anchorPxX / stage.width) * 100;
    //     const anchorY = (anchorPxY / stage.height) * 100;
    //     setResizing({
    //         id: item.id,
    //         anchorX,
    //         anchorY,
    //         anchorPxX,
    //         anchorPxY,
    //         axisCos,
    //         axisSin,
    //         startWidthPx: widthPx,
    //         startProjPx,
    //         edge,
    //     });
    // };

    // const renderTrussGizmo = (item: Device) => {
    //     const center = getItemCenterPx(item);
    //     const rect = stageRef.current?.getBoundingClientRect();
    //     if (!center || !rect) return null;
    //     const radius = 60 * zoom;
    //     const size = radius * 2;
    //     const handleAngle = ((item.rotation ?? 0) * Math.PI) / 180;
    //     const handleX = radius + Math.cos(handleAngle) * radius;
    //     const handleY = radius + Math.sin(handleAngle) * radius;
    //     const onPointerDown = (event: React.PointerEvent) => {
    //         event.stopPropagation();
    //         startRotation(item, event.clientX, event.clientY);
    //     };
    //     const screenX = pan.x + center.x * zoom;
    //     const screenY = pan.y + center.y * zoom;
    //     return (
    //         <div
    //             style={{
    //                 position: "absolute",
    //                 left: screenX - radius,
    //                 top: screenY - radius,
    //                 width: size,
    //                 height: size,
    //                 pointerEvents: "none",
    //             }}
    //         >
    //             <div
    //                 className="absolute inset-0 rounded-full border border-white/30 bg-white/5 backdrop-blur-[1px]"
    //                 style={{ boxShadow: "0 0 12px rgba(0,0,0,0.45)" }}
    //                 onPointerDown={onPointerDown}
    //                 onPointerMove={(e) => e.preventDefault()}
    //                 role="presentation"
    //                 aria-hidden="true"
    //             />
    //             <div
    //                 className="absolute inset-2 rounded-full border border-blue-400/60"
    //                 style={{ pointerEvents: "none" }}
    //             />
    //             <div
    //                 className="absolute inset-2 rounded-full border border-green-400/60 rotate-[35deg]"
    //                 style={{ pointerEvents: "none" }}
    //             />
    //             <div
    //                 className="absolute inset-2 rounded-full border border-red-400/60 -rotate-[35deg]"
    //                 style={{ pointerEvents: "none" }}
    //             />
    //             <button
    //                 className="absolute -translate-x-1/2 -translate-y-1/2 h-4 w-4 rounded-full bg-blue-400 shadow-[0_0_10px_rgba(59,130,246,0.6)] border border-white/70 cursor-grab active:cursor-grabbing"
    //                 style={{
    //                     left: handleX,
    //                     top: handleY,
    //                     pointerEvents: "auto",
    //                 }}
    //                 onPointerDown={onPointerDown}
    //                 title="Arrastra para rotar"
    //             />
    //         </div>
    //     );
    // };

    const hasSelection = Boolean(contextMenu?.selection?.length);
    const hasClipboard = Boolean(clipboard?.length);

    

















    // Functions

    // DRAG

    const handlePaletteDragStart = (device: typeof Device) => (event: React.DragEvent<HTMLButtonElement>) => {
        // Set multiple MIME types so all browsers allow the drag (Safari needs text/plain).
        event.dataTransfer.setData("application/x-stage-palette", device.ID);
        event.dataTransfer.setData("text/plain", device.ID);
        event.dataTransfer.effectAllowed = "copy";
    };

    const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>, item: Device) => {
        event.stopPropagation();
        if (event.button === 2) {
            return;
        }
        const mapped = mapClientToContent(event.clientX, event.clientY);
        const stage = stageRef.current?.getBoundingClientRect();
        if (!mapped || !stage) return;
        const ids = selectedIds.includes(item.id) ? selectedIds : [item.id];
        setSelectedIds(ids);
        const origins: Record<string, { x: number; y: number }> = {};
        items.forEach((it) => {
            if (ids.includes(it.id)) {
                origins[it.id] = { x: it.position?.x ?? 0, y: it.position?.y ?? 0 };
            }
        });
        setDragging({
            startX: mapped.x,
            startY: mapped.y,
            origins,
            ids,
        });
        setContextMenu(null);
        if (item.id && onFocusDevice) {
            onFocusDevice(item.id);
        }
    };

    // END DRAG

    // ZOOM

    const setOriginCenter = () => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (rect) setPan({ x: 0, y: 0 });
    };

    const zoomIn = () => {
        setOriginCenter();
        setZoom((z) => clamp(z + ZOOM_STEP, MIN_ZOOM, MAX_ZOOM));
    };
    const zoomOut = () => {
        setOriginCenter();
        setZoom((z) => clamp(z - ZOOM_STEP, MIN_ZOOM, MAX_ZOOM));
    };
    const zoomReset = () => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (rect) {
            setPan({ x: 0, y: 0 });
            setZoom(1);
        }
    };

    const zoomAtPoint = (clientX: number, clientY: number, deltaY: number, ctrlKey: boolean) => {
        if (!ctrlKey && Math.abs(deltaY) < 4) return;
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
        const el = stageRef.current;
        if (!el) return;
        const onWheel = (event: WheelEvent) => {
            zoomAtPoint(event.clientX, event.clientY, event.deltaY, event.ctrlKey);
            event.preventDefault();
        };
        el.addEventListener("wheel", onWheel, { passive: false });
        return () => el.removeEventListener("wheel", onWheel);
    }, [zoom, pan]);

    // END ZOOM

    // Drag

    useImperativeHandle(
        ref,
        () => ({
            handlePaletteDragStart,
            clearLayout,
        }),
        [handlePaletteDragStart, clearLayout],
    );

    const applyItems = (producer: (prev: Device[]) => Device[], opts?: { pushHistory?: boolean }) => {
        const push = opts?.pushHistory !== false;
        setItems((prev) => {
            const next = producer(prev);
            if (push && !isRestoringRef.current) {
                pushHistory(prev);
            }
            if (isRestoringRef.current) {
                isRestoringRef.current = false;
            }
            return next;
        });
    };

    const updateItem = (id: string, updater: (item: Device) => Partial<Device>) => {
        applyItems((prev) =>
            prev.map((item) => {
                if (item.id !== id) return item;
                const updates = updater(item);
                if (updates) {
                    Object.assign(item as any, updates);
                    if ("position" in updates) {
                        const nextPos = (updates as any).position;
                        if (nextPos && typeof nextPos === "object") {
                            const base = item.position ?? { x: 0, y: 0 };
                            item.position = {
                                x: nextPos.x ?? base.x,
                                y: nextPos.y ?? base.y,
                            };
                        }
                    }
                }
                return item;
            }),
        );
    };


    // Events

    const handleDrop: React.DragEventHandler<HTMLDivElement> = async (event) => {
        event.preventDefault();
        const device_id: string | null | undefined =
            event.dataTransfer.getData("application/x-stage-palette") ||
            event.dataTransfer.getData("text/plain");
        const item = PALETTE.find((p) => p.ID === device_id);
        const point = getRelativePoint(event.clientX, event.clientY);
        if (!item || !point) return;
        try {
            const response = await item.create(scenePath || selectedScene, point);
            const node = response?.node;
            const device = response?.device;
            if (node) onCreateDevice(node);
            if (device) {
                applyItems((prev) => [...prev, device]);
                setSelectedIds([device.id]);
                onFocusDevice(device.id);
                // Persist the spawned device position to the scene so reload keeps it
                try {
                    (window as any).nevealdj?.setLightingDeviceMeta?.({
                        path: scenePath ?? undefined,
                        deviceId: String(device.id),
                        x: point.x,
                        y: point.y,
                    });
                } catch (e) {
                    // ignore persistence errors
                }
            }
        } catch (err) {
            console.warn("[Workspace] failed to create palette device", err);
        }
    };

    return (
        <div className="h-full min-w-0 flex flex-col gap-2 select-none">
            <div
                ref={stageRef}
                onDrop={handleDrop}
                onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                }}
                onClick={(event) => {
                    const target = event.target as HTMLElement | null;
                    if (!target?.closest?.("[data-truss-id]")) {
                        setSelectedIds([]);
                    }
                }}
                onPointerDown={(e) => {
                    handleStagePanStart(e);
                    handleStageSelectionStart(e);
                }}
                onPointerUp={handleStagePointerUp}
                onContextMenu={(e) => e.preventDefault()}
                className="relative flex-1 h-full overflow-hidden border border-neutral-800 rounded bg-gradient-to-b from-slate-900 via-slate-950 to-black"
            >
                <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(109,211,255,0.16),transparent_40%),radial-gradient(circle_at_70%_15%,rgba(246,211,79,0.12),transparent_45%),radial-gradient(circle_at_50%_50%,rgba(255,138,217,0.1),transparent_50%)]" />
                    <div className="absolute inset-0 opacity-25 bg-[linear-gradient(to_right,rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-[size:120px_120px]" />
                    <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black via-black/80 to-transparent" />
                </div>
                <div
                    className="absolute inset-0 origin-top-left"
                    style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: "0 0" }}
                >
                    {alignmentGuides.x.map((x) => (
                        <div
                            key={`guide-x-${x}`}
                            className="absolute top-[-200%] bottom-[-200%] border-l border-amber-400/60 pointer-events-none"
                            style={{ left: `${x}%` }}
                        />
                    ))}
                    {alignmentGuides.y.map((y) => (
                        <div
                            key={`guide-y-${y}`}
                            className="absolute left-[-200%] right-[-200%] border-t border-amber-400/60 pointer-events-none"
                            style={{ top: `${y}%` }}
                        />
                    ))}
                    {trusses.map((device: Device) => {
                        const renderFn = (device as any)?.render;
                        if (typeof renderFn !== "function") return null;
                        return renderFn.call(device, selectedIds.includes(device.id), handleStagePointerDown);
                    })}
                    {items.map((device: Device) => {
                        const renderFn = (device as any)?.render;
                        if (typeof renderFn !== "function") return null;
                        return renderFn.call(device, selectedIds.includes(device.id), handleStagePointerDown);
                    })}
                    {items.length === 0 && trusses.length === 0 ?
                        <div className="absolute inset-0 flex items-center justify-center text-gray-500 text-sm">
                            Arrastra luces o trusses desde la paleta para armar tu escenario.
                        </div>
                        : null}
                    {selectionBox ?
                        (() => {
                            const minX = Math.min(selectionBox.startX, selectionBox.endX);
                            const maxX = Math.max(selectionBox.startX, selectionBox.endX);
                            const minY = Math.min(selectionBox.startY, selectionBox.endY);
                            const maxY = Math.max(selectionBox.startY, selectionBox.endY);
                            return (
                                <div
                                    className="absolute border border-cyan-300/70 bg-cyan-300/10 rounded-sm"
                                    style={{
                                        left: `${minX}%`,
                                        top: `${minY}%`,
                                        width: `${maxX - minX}%`,
                                        height: `${maxY - minY}%`,
                                        pointerEvents: "none",
                                    }}
                                />
                            );
                        })()
                        : null}
                </div>
                {(() => {
                    const selected = items.find((i) => i.id === selectedIds[0] && i.ID === "TRUSS");
                    return selected ? renderTrussGizmo(selected) : null;
                })()}
                <ContextMenu
                    contextMenu={contextMenu}
                    hasSelection={hasSelection}
                    hasClipboard={hasClipboard}
                    onCopy={() => contextMenu && copySelection(contextMenu.selection)}
                    onPaste={() => contextMenu && pasteClipboard(contextMenu.point || undefined)}
                    onDuplicate={() => contextMenu && duplicateSelection(contextMenu.selection, contextMenu.point || undefined)}
                    onDelete={() => contextMenu && deleteSelection(contextMenu.selection)}
                />
                <ZoomControls onZoomIn={zoomIn} onZoomOut={zoomOut} onReset={zoomReset} />
            </div>
        </div>
    );
});

export default Workspace;
