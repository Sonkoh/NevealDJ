import { useEffect, useRef, useState } from "react";
import type { LightingDevice, TrussLayout } from "../types/lighting";

type StageKind = "moving-head" | "wash" | "strobe" | "laser" | "truss";

type StageItem = {
    id: string;
    kind: StageKind;
    label: string;
    x: number; // percentage of the stage width (0-100)
    y: number; // percentage of the stage height (0-100)
    width?: number; // only used for trusses (percentage of stage width)
    height?: number; // px, optional for trusses
    rotation?: number;
    color?: string;
    deviceId?: string | number;
};

type PaletteItem = {
    id: string;
    kind: StageKind;
    label: string;
    color: string;
    createsDevice?: boolean;
};

type Props = {
    scenePath?: string | null;
    onCreateDevice?: () => Promise<LightingDevice | null>;
    onFocusDevice?: (deviceId: string | number) => void;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const nextId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const TRUSS_HEIGHT = 26;
const DEFAULT_ROTATION = 0;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2;
const ZOOM_STEP = 0.1;
const MIN_POS = -400;
const MAX_POS = 400;

const PALETTE: PaletteItem[] = [
    { id: "moving-head", kind: "moving-head", label: "Moving Head", color: "#6dd3ff", createsDevice: true },
    { id: "wash", kind: "wash", label: "Wash", color: "#f6d34f", createsDevice: true },
    { id: "strobe", kind: "strobe", label: "Strobe", color: "#ff8ad9", createsDevice: true },
    { id: "laser", kind: "laser", label: "Laser", color: "#7cfab7", createsDevice: true },
    { id: "truss", kind: "truss", label: "Truss", color: "#cbd5e1" },
];

const DEFAULT_LAYOUT: StageItem[] = [
    { id: "truss-main", kind: "truss", label: "Truss", x: 50, y: 16, width: 86, height: TRUSS_HEIGHT, color: "#94a3b8", rotation: DEFAULT_ROTATION },
];

function Workspace({ scenePath, onCreateDevice, onFocusDevice }: Props) {
    const stageRef = useRef<HTMLDivElement>(null);
    const itemRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const [items, setItems] = useState<StageItem[]>(DEFAULT_LAYOUT);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [zoom, setZoom] = useState<number>(1);
    const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [dragging, setDragging] = useState<{
        id: string;
        startX: number;
        startY: number;
        originX: number;
        originY: number;
    } | null>(null);
    const [rotationDrag, setRotationDrag] = useState<{
        id: string;
        startAngle: number; // radians
        initialRotation: number; // degrees
        center: { x: number; y: number };
    } | null>(null);
    const [resizing, setResizing] = useState<{
        id: string;
        startX: number;
        startWidth: number;
        centerX: number;
        centerY: number;
        edge: "left" | "right";
    } | null>(null);
    const [panDrag, setPanDrag] = useState<{
        startX: number;
        startY: number;
        panX: number;
        panY: number;
    } | null>(null);
    const [copiedTruss, setCopiedTruss] = useState<Omit<StageItem, "id"> | null>(null);

    useEffect(() => {
        let mounted = true;
        const load = async () => {
            if (!scenePath) {
                setItems(DEFAULT_LAYOUT.map((item) => ({ ...item })));
                setSelectedId(null);
                setZoom(1);
                setPan({ x: 0, y: 0 });
                return;
            }
            try {
                const scene = await (window as any).nevealdj?.readLightingScene?.(scenePath);
                if (!mounted) return;
                const trusses: TrussLayout[] = Array.isArray(scene?.trusses) ? scene.trusses : [];
                if (trusses.length) {
                    setItems(
                        trusses.map((t) => ({
                            id: String(t.id),
                            kind: "truss",
                            label: t.label ?? "Truss",
                            x: t.x,
                            y: t.y,
                            width: t.width,
                            height: TRUSS_HEIGHT,
                            color: t.color ?? "#94a3b8",
                            rotation: t.rotation ?? DEFAULT_ROTATION,
                        })),
                    );
                } else {
                    setItems(DEFAULT_LAYOUT.map((item) => ({ ...item })));
                }
                setSelectedId(null);
                setZoom(1);
                setPan({ x: 0, y: 0 });
            } catch (err) {
                console.warn("[Workspace] failed to load trusses from scene", err);
            }
        };
        load();
        return () => {
            mounted = false;
        };
    }, [scenePath]);

    useEffect(() => {
        if (!dragging) return;
        const handleMove = (event: PointerEvent) => {
            const stage = stageRef.current?.getBoundingClientRect();
            if (!stage) return;
            const contentStartX = dragging.startX;
            const contentStartY = dragging.startY;
            const current = mapClientToContent(event.clientX, event.clientY);
            if (!current) return;
            const deltaXPercent = ((current.x - contentStartX) / stage.width) * 100;
            const deltaYPercent = ((current.y - contentStartY) / stage.height) * 100;
            setItems((prev) =>
                prev.map((item) =>
                    item.id === dragging.id
                        ? {
                              ...item,
                              x: clamp(dragging.originX + deltaXPercent, MIN_POS, MAX_POS),
                              y: clamp(dragging.originY + deltaYPercent, MIN_POS, MAX_POS),
                          }
                        : item,
                ),
            );
        };
        const stop = () => setDragging(null);
        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", stop);
        return () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", stop);
        };
    }, [dragging]);

    useEffect(() => {
        if (!rotationDrag) return;
        const handleMove = (event: PointerEvent) => {
            const { center, startAngle, initialRotation, id } = rotationDrag;
            const current = mapClientToContent(event.clientX, event.clientY);
            if (!current) return;
            const angle = Math.atan2(current.y - center.y, current.x - center.x);
            const deltaDeg = ((angle - startAngle) * 180) / Math.PI;
            const rawRotation = ((initialRotation + deltaDeg) % 360 + 360) % 360;
            const snapped = Math.round(rawRotation / 5) * 5;
            const nextRotation = ((snapped % 360) + 360) % 360;
            updateItem(id, (item) => ({ ...item, rotation: nextRotation }));
        };
        const stop = () => setRotationDrag(null);
        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", stop);
        return () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", stop);
        };
    }, [rotationDrag]);

    useEffect(() => {
        if (!scenePath) return;
        const trusses: TrussLayout[] = items
            .filter((i) => i.kind === "truss")
            .map((t) => ({
                id: String(t.id),
                label: t.label,
                x: t.x,
                y: t.y,
                width: t.width ?? 72,
                rotation: t.rotation ?? 0,
                color: t.color,
            }));
        const timer = setTimeout(() => {
            try {
                (window as any).nevealdj?.setLightingTrusses?.({ path: scenePath, trusses });
            } catch (err) {
                console.warn("[Workspace] failed to persist trusses", err);
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [items, scenePath]);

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
            const currentPercentX = (current.x / stage.width) * 100;
            const currentPercentY = (current.y / stage.height) * 100;
            const centerX = resizing.centerX;
            const centerY = resizing.centerY;
            const dx = currentPercentX - centerX;
            const dy = currentPercentY - centerY;
            const item = items.find((i) => i.id === resizing.id);
            const rotationDeg = (item?.rotation ?? 0) * (Math.PI / 180);
            const cos = Math.cos(rotationDeg);
            const sin = Math.sin(rotationDeg);
            const proj = dx * cos + dy * sin; // distance along local X axis
            const halfWidth = resizing.edge === "right" ? Math.max(proj, 5) : Math.max(-proj, 5);
            const nextWidth = clamp(halfWidth * 2, 10, 400);
            updateItem(resizing.id, (i) => ({ ...i, width: nextWidth, x: centerX }));
        };
        const stop = () => setResizing(null);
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

    const getItemCenterPx = (item: StageItem) => {
        const stage = stageRef.current?.getBoundingClientRect();
        if (!stage) return null;
        const x = (item.x / 100) * stage.width;
        const y = (item.y / 100) * stage.height;
        return { x, y };
    };

    const spawnFromPalette = async (paletteItem: PaletteItem, point?: { x: number; y: number }) => {
        const location =
            point ??
            getRelativePoint(
                stageRef.current?.getBoundingClientRect()?.left ?? 0 + (stageRef.current?.clientWidth ?? 0) / 2,
                stageRef.current?.getBoundingClientRect()?.top ?? 0 + (stageRef.current?.clientHeight ?? 0) / 2,
            ) ?? { x: 50, y: 32 };

        const newItem: StageItem = {
            id: nextId(),
            kind: paletteItem.kind,
            label: paletteItem.label,
            x: location.x,
            y: location.y,
            width: paletteItem.kind === "truss" ? 72 : undefined,
            height: paletteItem.kind === "truss" ? TRUSS_HEIGHT : undefined,
            color: paletteItem.color,
            rotation: paletteItem.kind === "truss" ? DEFAULT_ROTATION : undefined,
        };

        if (paletteItem.createsDevice && onCreateDevice) {
            try {
                const created = await onCreateDevice();
                if (created) {
                    newItem.deviceId = created.id;
                    newItem.label = created.name || paletteItem.label;
                }
            } catch (err) {
                console.warn("[Workspace] failed to create device from spawn", err);
            }
        }

        setItems((prev) => [...prev, newItem]);
        setSelectedId(newItem.id);
        if (newItem.deviceId && onFocusDevice) {
            onFocusDevice(newItem.deviceId);
        }
    };

    const handleZoomWheel: React.WheelEventHandler<HTMLDivElement> = (event) => {
        if (!event.ctrlKey && Math.abs(event.deltaY) < 4) return;
        const rect = stageRef.current?.getBoundingClientRect();
        if (!rect) return;
        event.preventDefault();
        const pointerX = event.clientX - rect.left;
        const pointerY = event.clientY - rect.top;
        const next = clamp(zoom + (event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP), MIN_ZOOM, MAX_ZOOM);
        // Keep pointer anchored: adjust pan so that content under cursor stays in place.
        const worldX = (pointerX - pan.x) / zoom;
        const worldY = (pointerY - pan.y) / zoom;
        const nextPanX = pointerX - worldX * next;
        const nextPanY = pointerY - worldY * next;
        setPan({ x: nextPanX, y: nextPanY });
        setZoom(next);
    };

    const handleStagePanStart = (event: React.PointerEvent<HTMLDivElement>) => {
        const isPanButton = event.button === 1 || event.button === 2 || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey;
        if (!isPanButton) return;
        event.preventDefault();
        setPanDrag({
            startX: event.clientX,
            startY: event.clientY,
            panX: pan.x,
            panY: pan.y,
        });
    };

    useEffect(() => {
        const handleCopyPaste = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
                return;
            }
            const isCopy = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "c";
            const isPaste = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "v";
            const isDelete =
                !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey && (event.key === "Delete" || event.key === "Backspace");
            if (!isCopy && !isPaste && !isDelete) return;

            if (isCopy) {
                const selected = items.find((i) => i.id === selectedId && i.kind === "truss");
                if (selected) {
                    const { id, ...rest } = selected;
                    setCopiedTruss(rest);
                }
                return;
            }

            if (isDelete) {
                const toDelete = items.find((i) => i.id === selectedId && i.kind === "truss");
                if (toDelete) {
                    event.preventDefault();
                    setItems((prev) => prev.filter((i) => i.id !== toDelete.id));
                    setSelectedId(null);
                }
                return;
            }

            if (isPaste && copiedTruss) {
                event.preventDefault();
                const offset = 5;
                const baseX = copiedTruss.x ?? 50;
                const baseY = copiedTruss.y ?? 20;
        const fallbackCenter = getCenterContentPoint();
                const newX = clamp(
                    ((fallbackCenter?.x ?? 0) / (fallbackCenter?.width ?? 1)) * 100 || baseX,
                    MIN_POS,
                    MAX_POS,
                ) + offset;
                const newY = clamp(
                    ((fallbackCenter?.y ?? 0) / (fallbackCenter?.height ?? 1)) * 100 || baseY,
                    MIN_POS,
                    MAX_POS,
                ) + offset;
                const nextItem: StageItem = {
                    ...copiedTruss,
                    id: nextId(),
                    x: newX,
                    y: newY,
                };
                setItems((prev) => [...prev, nextItem]);
                setSelectedId(nextItem.id);
            }
        };
        window.addEventListener("keydown", handleCopyPaste);
        return () => window.removeEventListener("keydown", handleCopyPaste);
    }, [items, selectedId, copiedTruss]);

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
            const centerX = rect.width / 2;
            const centerY = rect.height / 2;
            setPan({ x: 0, y: 0 });
            setZoom(1);
        }
    };

    const handleDrop: React.DragEventHandler<HTMLDivElement> = async (event) => {
        event.preventDefault();
        const kind =
            event.dataTransfer.getData("application/x-stage-palette") ||
            event.dataTransfer.getData("text/plain");
        const paletteItem = PALETTE.find((p) => p.kind === kind);
        if (!paletteItem) return;

        const point = getRelativePoint(event.clientX, event.clientY);
        if (!point) return;

        spawnFromPalette(paletteItem, point);
    };

    const handlePaletteDragStart = (paletteItem: PaletteItem) => (event: React.DragEvent<HTMLButtonElement>) => {
        // Set multiple MIME types so all browsers allow the drag (Safari needs text/plain).
        event.dataTransfer.setData("application/x-stage-palette", paletteItem.kind);
        event.dataTransfer.setData("text/plain", paletteItem.kind);
        event.dataTransfer.effectAllowed = "copy";
    };

    const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>, item: StageItem) => {
        event.stopPropagation();
        const mapped = mapClientToContent(event.clientX, event.clientY);
        const stage = stageRef.current?.getBoundingClientRect();
        if (!mapped || !stage) return;
        setSelectedId(item.id);
        setDragging({
            id: item.id,
            startX: mapped.x,
            startY: mapped.y,
            originX: item.x,
            originY: item.y,
        });
        if (item.deviceId && onFocusDevice) {
            onFocusDevice(item.deviceId);
        }
    };

    const clearLayout = () => {
        setItems(DEFAULT_LAYOUT);
        setSelectedId(null);
    };

    const updateItem = (id: string, updater: (item: StageItem) => StageItem) => {
        setItems((prev) => prev.map((item) => (item.id === id ? updater(item) : item)));
    };

    const renderFixture = (item: StageItem) => {
        const beamColor = item.color || "#6dd3ff";
        return (
            <div
                key={item.id}
                className={`absolute cursor-grab active:cursor-grabbing transition-transform duration-75 ${
                    selectedId === item.id ? "drop-shadow-[0_0_12px_rgba(255,255,255,0.3)]" : ""
                }`}
                style={{
                    left: `${item.x}%`,
                    top: `${item.y}%`,
                    transform: "translate(-50%, -50%)",
                }}
                onPointerDown={(event) => handleStagePointerDown(event, item)}
            >
                <div className="relative flex flex-col items-center gap-1 select-none">
                    <div
                        className="absolute -z-10"
                        style={{
                            width: 120,
                            height: 220,
                            background: `radial-gradient(ellipse at top, ${beamColor}44 0%, ${beamColor}22 40%, transparent 70%)`,
                            filter: "blur(2px)",
                            transform: "translate(-50%, -4%)",
                            left: "50%",
                            top: "32%",
                        }}
                    />
                    <div
                        className="relative h-12 w-12 rounded-full border border-white/20 flex items-center justify-center shadow-lg"
                        style={{
                            background: `linear-gradient(140deg, ${beamColor} 0%, ${beamColor}55 55%, #0b0f17 100%)`,
                        }}
                    >
                        <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 h-2 w-10 rounded-sm bg-slate-800 border border-slate-700" />
                    </div>
                    <div className="flex items-center gap-1 px-2 py-1 rounded bg-black/70 border border-white/5 text-[10px] uppercase tracking-wide text-gray-200">
                        <span>{item.label}</span>
                        {item.deviceId ?
                            <span className="px-1 py-[1px] rounded bg-white/10 text-[9px] text-gray-300">
                                #{String(item.deviceId)}
                            </span>
                        : null}
                    </div>
                </div>
            </div>
        );
    };

    const renderLaser = (item: StageItem) => {
        const beamColor = item.color || "#7cfab7";
        return (
            <div
                key={item.id}
                className="absolute cursor-grab active:cursor-grabbing"
                style={{
                    left: `${item.x}%`,
                    top: `${item.y}%`,
                    transform: "translate(-50%, -50%)",
                }}
                onPointerDown={(event) => handleStagePointerDown(event, item)}
            >
                <div className="relative flex flex-col items-center gap-1">
                    <div
                        className="absolute -z-10"
                        style={{
                            width: 2,
                            height: 220,
                            background: `linear-gradient(180deg, ${beamColor} 0%, ${beamColor}11 80%, transparent 100%)`,
                            transform: "translate(-50%, 10%)",
                            left: "50%",
                            top: "40%",
                            boxShadow: `0 0 24px ${beamColor}44`,
                        }}
                    />
                    <div className="h-10 w-10 rounded-md bg-neutral-900 border border-emerald-300/30 shadow-[0_0_12px_rgba(124,250,183,0.4)] flex items-center justify-center">
                        <div className="h-6 w-6 rounded-sm bg-emerald-300/40 border border-emerald-200/50" />
                    </div>
                    <div className="flex items-center gap-1 px-2 py-1 rounded bg-black/70 border border-white/5 text-[10px] uppercase tracking-wide text-gray-200">
                        <span>{item.label}</span>
                        {item.deviceId ?
                            <span className="px-1 py-[1px] rounded bg-white/10 text-[9px] text-gray-300">
                                #{String(item.deviceId)}
                            </span>
                        : null}
                    </div>
                </div>
            </div>
        );
    };

    const startRotation = (item: StageItem, clientX: number, clientY: number) => {
        const center = getItemCenterPx(item);
        if (!center) return;
        const mapped = mapClientToContent(clientX, clientY);
        if (!mapped) return;
        const startAngle = Math.atan2(mapped.y - center.y, mapped.x - center.x);
        setRotationDrag({
            id: item.id,
            startAngle,
            initialRotation: item.rotation ?? 0,
            center,
        });
    };

    const startResize = (item: StageItem, clientX: number, clientY: number | undefined, edge: "left" | "right") => {
        const mapped = mapClientToContent(clientX, clientY ?? 0);
        if (!mapped) return;
        const startWidth = item.width ?? 72;
        setResizing({
            id: item.id,
            startX: mapped.x,
            startWidth,
            centerX: item.x,
            centerY: item.y,
            edge,
        });
    };

    const renderTruss = (item: StageItem) => {
        const rotation = item.rotation ?? 0;
        return (
            <div
                key={item.id}
                className="absolute"
                ref={(el) => {
                    itemRefs.current[item.id] = el;
                }}
                style={{
                    left: `${item.x}%`,
                    top: `${item.y}%`,
                    transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
                    width: `${item.width ?? 72}%`,
                    height: item.height ?? TRUSS_HEIGHT,
                }}
                onPointerDown={(event) => handleStagePointerDown(event, item)}
            >
                <div className="relative h-full w-full rounded shadow-[0_8px_18px_rgba(0,0,0,0.55)] overflow-hidden border border-slate-500/80">
                    <div
                        className="absolute inset-0"
                        style={{
                            background:
                                "linear-gradient(180deg, rgba(15,23,42,0.7) 0%, rgba(10,17,28,0.85) 100%)",
                        }}
                    />
                    <div
                        className="absolute inset-0 opacity-90"
                        style={{
                            backgroundImage: "url('./truss.png')",
                            backgroundRepeat: "repeat-x",
                            backgroundPosition: "center",
                            backgroundSize: "auto 100%",
                        }}
                    />
                    <div className="absolute inset-0 flex items-center justify-between px-3 text-[10px] uppercase tracking-widest text-gray-100/90 pointer-events-none">
                        <span>{item.label}</span>
                        <span>Rig</span>
                    </div>
                    {selectedId === item.id ?
                        <>
                            <div className="absolute inset-0 pointer-events-none">
                                <div className="absolute inset-1 border border-amber-300/40 rounded" />
                            </div>
                            <button
                                className="absolute top-1/2 -left-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                                style={{ pointerEvents: "auto" }}
                                onPointerDown={(e) => {
                                    e.stopPropagation();
                                    startResize(item, e.clientX, e.clientY, "left");
                                }}
                                title="Arrastra para cambiar largo (lado izquierdo)"
                            />
                            <button
                                className="absolute top-1/2 -right-2 -translate-y-1/2 h-4 w-4 rounded-full bg-amber-400 border border-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.7)] cursor-ew-resize"
                                style={{ pointerEvents: "auto" }}
                                onPointerDown={(e) => {
                                    e.stopPropagation();
                                    startResize(item, e.clientX, e.clientY, "right");
                                }}
                                title="Arrastra para cambiar largo (lado derecho)"
                            />
                        </>
                    : null}
                </div>
            </div>
        );
    };

    const renderItem = (item: StageItem) => {
        if (item.kind === "truss") return renderTruss(item);
        if (item.kind === "laser") return renderLaser(item);
        return renderFixture(item);
    };

    const renderTrussGizmo = (item: StageItem) => {
        const center = getItemCenterPx(item);
        const rect = stageRef.current?.getBoundingClientRect();
        if (!center || !rect) return null;
        const radius = 60 * zoom;
        const size = radius * 2;
        const handleAngle = ((item.rotation ?? 0) * Math.PI) / 180;
        const handleX = radius + Math.cos(handleAngle) * radius;
        const handleY = radius + Math.sin(handleAngle) * radius;
        const onPointerDown = (event: React.PointerEvent) => {
            event.stopPropagation();
            startRotation(item, event.clientX, event.clientY);
        };
        const screenX = pan.x + center.x * zoom;
        const screenY = pan.y + center.y * zoom;
        return (
            <div
                style={{
                    position: "absolute",
                    left: screenX - radius,
                    top: screenY - radius,
                    width: size,
                    height: size,
                    pointerEvents: "none",
                }}
            >
                <div
                    className="absolute inset-0 rounded-full border border-white/30 bg-white/5 backdrop-blur-[1px]"
                    style={{ boxShadow: "0 0 12px rgba(0,0,0,0.45)" }}
                    onPointerDown={onPointerDown}
                    onPointerMove={(e) => e.preventDefault()}
                    role="presentation"
                    aria-hidden="true"
                />
                <div
                    className="absolute inset-2 rounded-full border border-blue-400/60"
                    style={{ pointerEvents: "none" }}
                />
                <div
                    className="absolute inset-2 rounded-full border border-green-400/60 rotate-[35deg]"
                    style={{ pointerEvents: "none" }}
                />
                <div
                    className="absolute inset-2 rounded-full border border-red-400/60 -rotate-[35deg]"
                    style={{ pointerEvents: "none" }}
                />
                <button
                    className="absolute -translate-x-1/2 -translate-y-1/2 h-4 w-4 rounded-full bg-blue-400 shadow-[0_0_10px_rgba(59,130,246,0.6)] border border-white/70 cursor-grab active:cursor-grabbing"
                    style={{
                        left: handleX,
                        top: handleY,
                        pointerEvents: "auto",
                    }}
                    onPointerDown={onPointerDown}
                    title="Arrastra para rotar"
                />
            </div>
        );
    };

    return (
        <div className="h-full flex flex-col gap-2">
            <div className="flex items-center gap-2 px-3 py-2 bg-neutral-900 border border-neutral-800 rounded">
                <div className="text-xs uppercase text-gray-400">Palette</div>
                <div className="flex gap-2 overflow-x-auto scrollbar-hide">
                    {PALETTE.map((item) => (
                        <button
                            key={item.id}
                            draggable
                            onDragStart={handlePaletteDragStart(item)}
                            onClick={() => spawnFromPalette(item)}
                            className="flex items-center gap-2 px-3 py-2 rounded border border-neutral-700 bg-neutral-800 hover:bg-neutral-700/80 text-xs text-gray-200 cursor-grab active:cursor-grabbing"
                            title={item.createsDevice ? "Arrastra o haz click para crear un fixture en la escena" : "Arrastra o haz click para colocar estructura"}
                        >
                            <span
                                className="inline-block h-3 w-3 rounded-full"
                                style={{ backgroundColor: item.color }}
                            />
                            {item.label}
                            {item.createsDevice ? <span className="text-[10px] text-amber-300">DMX</span> : null}
                        </button>
                    ))}
                </div>
                <div className="ml-auto flex items-center gap-2 text-[11px] text-gray-400">
                    <span className="hidden md:inline">Tip: arrastra un elemento y suéltalo sobre el escenario.</span>
                    <button
                        onClick={clearLayout}
                        className="px-2 py-1 rounded border border-neutral-700 bg-neutral-800 hover:bg-neutral-700 text-gray-200"
                    >
                        Reiniciar
                    </button>
                </div>
            </div>
            <div
                ref={stageRef}
                onDrop={handleDrop}
                onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                }}
                onWheel={handleZoomWheel}
                onClick={() => setSelectedId(null)}
                onPointerDown={handleStagePanStart}
                className="relative flex-1 min-h-[380px] overflow-hidden border border-neutral-800 rounded bg-gradient-to-b from-slate-900 via-slate-950 to-black"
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
                    {items.map(renderItem)}
                    {items.length === 0 ?
                        <div className="absolute inset-0 flex items-center justify-center text-gray-500 text-sm">
                            Arrastra luces o trusses desde la paleta para armar tu escenario.
                        </div>
                    : null}
                </div>
                {(() => {
                    const selected = items.find((i) => i.id === selectedId && i.kind === "truss");
                    return selected ? renderTrussGizmo(selected) : null;
                })()}
                <div className="absolute left-3 bottom-3 flex flex-col gap-2 bg-neutral-900/90 border border-neutral-800 rounded shadow-lg p-2">
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            zoomIn();
                        }}
                        className="h-8 w-8 rounded border border-neutral-700 text-gray-100 bg-neutral-800 hover:border-amber-400"
                        title="Zoom in"
                    >
                        +
                    </button>
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            zoomOut();
                        }}
                        className="h-8 w-8 rounded border border-neutral-700 text-gray-100 bg-neutral-800 hover:border-amber-400"
                        title="Zoom out"
                    >
                        –
                    </button>
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            zoomReset();
                        }}
                        className="h-8 w-8 rounded border border-neutral-700 text-gray-100 bg-neutral-800 hover:border-amber-400 text-xs"
                        title="Reset zoom"
                    >
                        1x
                    </button>
                </div>
            </div>
        </div>
    );
}

export default Workspace;
