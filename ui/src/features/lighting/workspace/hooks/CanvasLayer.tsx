import { useCallback, useEffect, useRef } from "react";
import type Device from "../devices/Device";
import { useWorkspaceViewContext } from "../../context/WorkspaceViewContext";
import {
    getDmxValue,
    subscribeDmxUniverse,
} from "../../context/dmxStore";
import { clamp } from "../helpers";
import {
    DEFAULT_TRUSS_WIDTH_PX,
    PAR_LED_BEAM_HEIGHT_DEFAULT,
    PAR_LED_BEAM_HEIGHT_MAX,
    PAR_LED_BEAM_HEIGHT_MIN,
} from "../constants";

type Position = { x: number; y: number };

type CanvasDevices = {
    stage: Device[];
    truss: Device[];
    parLed: Device[];
    idType: Map<string, "STAGE" | "TRUSS" | "PAR_LED">;
};

type SizeOverride = { width?: number; height?: number };
type DragOverrideEvent = CustomEvent<{
    positions?: Record<string, Position> | null;
    sizes?: Record<string, SizeOverride> | null;
    rotations?: Record<string, number> | null;
    beamHeights?: Record<string, number> | null;
}>;

const TRUSS_RENDER_HEIGHT = 24;
const LENS_SIZE = 48;
const LENS_RADIUS = LENS_SIZE / 2;
const BEAM_WIDTH = 48;
const BEAM_TOP_OFFSET_PX = LENS_SIZE * 0.32 + 10;
const COLOR_GRAY_800 = "#1f2937";
const COLOR_GRAY_700 = "#374151";

const getDeviceTypeId = (device: any) => {
    const raw = device?.ID ?? device?.device_type ?? device?.deviceType ?? device?.type ?? device?.kind;
    return raw == null ? "" : String(raw).toUpperCase();
};

const getDevicePosition = (device: any): Position => {
    if (device?.position && typeof device.position === "object") {
        return {
            x: Number(device.position.x ?? 0) || 0,
            y: Number(device.position.y ?? 0) || 0,
        };
    }
    return { x: Number(device?.x ?? 0) || 0, y: Number(device?.y ?? 0) || 0 };
};

const isParLed = (device: any) => getDeviceTypeId(device) === "PAR_LED";
const isStage = (device: any) => getDeviceTypeId(device) === "STAGE";
const isTruss = (device: any) => getDeviceTypeId(device) === "TRUSS";

const getDecorationWidth = (device: any) => {
    const width = Number(device?.width);
    return Number.isFinite(width) ? width : DEFAULT_TRUSS_WIDTH_PX;
};

const getStageHeight = (device: any, width: number) => {
    const height = Number(device?.height);
    if (Number.isFinite(height)) return height;
    return Math.max(40, Math.round(width * 0.3));
};

const buildCanvasDeviceLists = (devices: Device[]): CanvasDevices => {
    const stage: Device[] = [];
    const truss: Device[] = [];
    const parLed: Device[] = [];
    const idType = new Map<string, "STAGE" | "TRUSS" | "PAR_LED">();
    devices.forEach((device) => {
        if (!device || device.enabled === false) return;
        if (isStage(device)) {
            stage.push(device);
            idType.set(String(device.id), "STAGE");
            return;
        }
        if (isTruss(device)) {
            truss.push(device);
            idType.set(String(device.id), "TRUSS");
            return;
        }
        if (isParLed(device)) {
            parLed.push(device);
            idType.set(String(device.id), "PAR_LED");
        }
    });
    return { stage, truss, parLed, idType };
};

const toRadians = (deg: number) => (deg * Math.PI) / 180;

const roundRectPath = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
) => {
    const r = Math.max(0, Math.min(radius, Math.min(width, height) / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + width - r, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + r);
    ctx.lineTo(x + width, y + height - r);
    ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    ctx.lineTo(x + r, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
};

const withShadow = (
    ctx: CanvasRenderingContext2D,
    shadow: { color: string; blur: number; offsetX: number; offsetY: number },
    draw: () => void,
) => {
    ctx.save();
    ctx.shadowColor = shadow.color;
    ctx.shadowBlur = shadow.blur;
    ctx.shadowOffsetX = shadow.offsetX;
    ctx.shadowOffsetY = shadow.offsetY;
    draw();
    ctx.restore();
};

const getChannelIndex = (device: any, name: string) => {
    const channels = Array.isArray(device?.channels) ? device.channels : [];
    const entry = channels.find((c: any) => c?.name === name);
    const key = entry?.key;
    if (key === undefined || key === null) return null;
    const assigned = Number(device?.assigned_channel ?? device?.assignedChannel ?? 0);
    const offset = Number(key);
    if (!Number.isFinite(offset)) return null;
    return offset + (Number.isFinite(assigned) ? assigned : 0);
};

const getChannelValue = (device: any, name: string, fallback: number) => {
    const index = getChannelIndex(device, name);
    if (index === null) return fallback;
    return getDmxValue(index);
};

const buildBeamColors = (device: any) => {
    const dimmer = getChannelValue(device, "CH_DIMMER", 255);
    const red = getChannelValue(device, "CH_RED", 0);
    const green = getChannelValue(device, "CH_GREEN", 0);
    const blue = getChannelValue(device, "CH_BLUE", 0);
    const white = getChannelValue(device, "CH_WHITE", 0);
    const ambar = getChannelValue(device, "CH_AMBAR", 0);
    const uv = getChannelValue(device, "CH_UV", 0);
    const strobe = getChannelValue(device, "CH_STROBE", 0);
    const dimmerScale = clamp(dimmer, 0, 255) / 255;

    const rgbMax = Math.max(red, green, blue);
    const rgbAlpha = dimmerScale * (rgbMax / 255);
    const rgbColor = {
        r: red,
        g: green,
        b: blue,
        a: rgbAlpha,
    };

    const redMix = Math.min(255, red + white + ambar);
    const greenMix = Math.min(255, green + white + ambar);
    const blueMix = Math.min(255, blue + white + uv);
    const mixMax = Math.max(redMix, greenMix, blueMix);
    const lensAlpha = dimmerScale * (mixMax / 255);
    const lensColor = { r: redMix, g: greenMix, b: blueMix, a: lensAlpha };

    const whiteAlpha = dimmerScale * (white / 255);
    const ambarAlpha = dimmerScale * (ambar / 255);
    const uvAlpha = dimmerScale * (uv / 255);

    return {
        lensColor,
        beams: [
            { key: "rgb", color: rgbColor },
            { key: "white", color: { r: 255, g: 255, b: 255, a: whiteAlpha } },
            { key: "ambar", color: { r: 255, g: 180, b: 80, a: ambarAlpha } },
            { key: "uv", color: { r: 170, g: 80, b: 255, a: uvAlpha } },
        ],
        strobe,
    };
};

const beamVisible = (strobeValue: number, timestampMs: number) => {
    if (strobeValue <= 0) return true;
    const pct = clamp(strobeValue, 0, 255) / 255;
    const duration = 0.05 + (1 - pct) * 1.2;
    const t = (timestampMs / 1000) % duration;
    return t / duration < 0.5;
};

const colorToRgba = (color: { r: number; g: number; b: number; a: number }, alphaScale = 1) => {
    const alpha = clamp(color.a * alphaScale, 0, 1);
    return `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${alpha})`;
};

const drawBeamLayer = (
    ctx: CanvasRenderingContext2D,
    beamHeight: number,
    color: { r: number; g: number; b: number; a: number },
) => {
    if (color.a <= 0) return;
    ctx.save();
    ctx.translate(0, BEAM_TOP_OFFSET_PX - LENS_RADIUS);
    ctx.scale(BEAM_WIDTH / 2, beamHeight);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    const rgba = colorToRgba(color, 0.4);
    gradient.addColorStop(0, rgba);
    gradient.addColorStop(0.4, rgba);
    gradient.addColorStop(0.7, "rgba(0,0,0,0)");
    gradient.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.rect(-1, 0, 2, 1);
    ctx.fill();
    ctx.restore();
};

const drawTruss = (
    ctx: CanvasRenderingContext2D,
    device: Device,
    position: Position,
    selected: boolean,
    trussImage: HTMLImageElement | null,
    widthOverride?: number,
    rotationOverride?: number,
    bodyAlpha: number = 1,
    shadowOnly: boolean = false,
) => {
    const width = Number.isFinite(widthOverride) ? widthOverride : getDecorationWidth(device);
    const height = TRUSS_RENDER_HEIGHT;
    const rotation =
        Number.isFinite(rotationOverride)
            ? rotationOverride
            : Number.isFinite(Number(device.rotation))
                ? Number(device.rotation)
                : 0;
    const x = position.x;
    const y = position.y;
    const halfW = width / 2;
    const halfH = height / 2;

    ctx.save();
    ctx.globalAlpha = bodyAlpha;
    ctx.translate(x, y);
    ctx.rotate(toRadians(rotation));

    const shadow = selected
        ? { color: "rgba(255,255,255,0.3)", blur: 12, offsetX: 0, offsetY: 0 }
        : { color: "rgba(0,0,0,0.6)", blur: 18, offsetX: 0, offsetY: 8 };
    withShadow(ctx, shadow, () => {
        ctx.fillStyle = shadowOnly ? "rgba(0,0,0,0.18)" : "rgba(0,0,0,0.01)";
        roundRectPath(ctx, -halfW, -halfH, width, height, 4);
        ctx.fill();
    });
    if (shadowOnly) {
        ctx.restore();
        return;
    }

    roundRectPath(ctx, -halfW, -halfH, width, height, 4);
    ctx.clip();
    ctx.fillStyle = "#0e1116";
    ctx.fillRect(-halfW, -halfH, width, height);
    ctx.save();
    ctx.globalAlpha = 0.8;
    if (trussImage && trussImage.complete) {
        const scale = height / trussImage.height;
        const imgWidth = trussImage.width * scale;
        let drawX = -halfW;
        while (drawX < halfW) {
            ctx.drawImage(trussImage, drawX, -halfH, imgWidth, height);
            drawX += imgWidth;
        }
    }
    ctx.restore();

    ctx.fillStyle = "#58647b";
    ctx.fillRect(-halfW, -halfH, width, 5);
    ctx.fillRect(-halfW, halfH - 5, width, 5);
    ctx.restore();
};

const drawStage = (
    ctx: CanvasRenderingContext2D,
    device: Device,
    position: Position,
    widthOverride?: number,
    heightOverride?: number,
    rotationOverride?: number,
    bodyAlpha: number = 1,
    shadowOnly: boolean = false,
) => {
    const width = Number.isFinite(widthOverride) ? widthOverride : getDecorationWidth(device);
    const height = Number.isFinite(heightOverride) ? heightOverride : getStageHeight(device, width);
    const rotation =
        Number.isFinite(rotationOverride)
            ? rotationOverride
            : Number.isFinite(Number(device.rotation))
                ? Number(device.rotation)
                : 0;
    const offset = Math.min(height, Math.floor(width / 2));
    const x = position.x;
    const y = position.y;
    const x0 = -width / 2;
    const y0 = -height / 2;

    ctx.save();
    ctx.globalAlpha = bodyAlpha;
    ctx.translate(x, y);
    ctx.rotate(toRadians(rotation));
    ctx.beginPath();
    ctx.moveTo(x0 + offset, y0);
    ctx.lineTo(x0 + width - offset, y0);
    ctx.lineTo(x0 + width, y0 + height);
    ctx.lineTo(x0, y0 + height);
    ctx.closePath();
    if (shadowOnly) {
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.7)";
        ctx.shadowBlur = 20;
        ctx.shadowOffsetY = 10;
        ctx.fillStyle = "rgba(0,0,0,0.18)";
        ctx.fill();
        ctx.restore();
        ctx.restore();
        return;
    }
    const gradient = ctx.createLinearGradient(0, y0, 0, y0 + height);
    gradient.addColorStop(0, "#3a4048");
    gradient.addColorStop(1, "#23272e");
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = "#58647b";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
};

const drawParLed = (
    ctx: CanvasRenderingContext2D,
    device: Device,
    position: Position,
    selected: boolean,
    hovered: boolean,
    parLedIcon: HTMLImageElement | null,
    timestampMs: number,
    rotationOverride?: number,
    beamHeightOverride?: number,
    bodyAlpha: number = 1,
) => {
    const rotation =
        Number.isFinite(rotationOverride)
            ? rotationOverride
            : Number.isFinite(Number(device.rotation))
                ? Number(device.rotation)
                : 0;
    const beamHeightRaw = Number.isFinite(beamHeightOverride)
        ? Number(beamHeightOverride)
        : Number(device.beam_height);
    const beamHeight = clamp(
        Number.isFinite(beamHeightRaw) ? beamHeightRaw : PAR_LED_BEAM_HEIGHT_DEFAULT,
        PAR_LED_BEAM_HEIGHT_MIN,
        PAR_LED_BEAM_HEIGHT_MAX,
    );
    const { lensColor, beams, strobe } = buildBeamColors(device);
    const strobeOn = beamVisible(strobe, timestampMs);
    const housingColor = hovered ? COLOR_GRAY_700 : COLOR_GRAY_800;

    ctx.save();
    ctx.translate(position.x, position.y);
    ctx.rotate(toRadians(rotation));

    if (strobeOn) {
        ctx.save();
        ctx.globalCompositeOperation = "screen";
        beams.forEach((beam) => drawBeamLayer(ctx, beamHeight, beam.color));
        ctx.restore();
    }

    const shadow = selected
        ? { color: "rgba(255,255,255,0.3)", blur: 12, offsetX: 0, offsetY: 0 }
        : { color: "rgba(0,0,0,0.45)", blur: 16, offsetX: 0, offsetY: 6 };
    ctx.save();
    ctx.globalAlpha = bodyAlpha;
    withShadow(ctx, shadow, () => {
        ctx.fillStyle = housingColor;
        ctx.beginPath();
        ctx.arc(0, 0, LENS_RADIUS, 0, Math.PI * 2);
        ctx.fill();
    });
    ctx.restore();

    ctx.save();
    ctx.fillStyle = colorToRgba(lensColor);
    ctx.beginPath();
    ctx.arc(0, 0, LENS_RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = bodyAlpha;
    ctx.strokeStyle = COLOR_GRAY_800;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, LENS_RADIUS - 0.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (parLedIcon && parLedIcon.complete) {
        ctx.save();
        ctx.globalAlpha = bodyAlpha;
        ctx.drawImage(parLedIcon, -LENS_RADIUS, -LENS_RADIUS, LENS_SIZE, LENS_SIZE);
        ctx.restore();
    }

    ctx.restore();
};

function CanvasLayer({ devices, selectedIdSet }: { devices: Device[]; selectedIdSet: Set<string> }) {
    const { stageRef, zoom, pan, lightsDimmed } = useWorkspaceViewContext();
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const devicesRef = useRef<CanvasDevices>(buildCanvasDeviceLists([]));
    const selectedRef = useRef<Set<string>>(selectedIdSet);
    const dragOverridesRef = useRef<Record<string, Position> | null>(null);
    const sizeOverridesRef = useRef<Record<string, SizeOverride> | null>(null);
    const rotationOverridesRef = useRef<Record<string, number> | null>(null);
    const beamOverridesRef = useRef<Record<string, number> | null>(null);
    const hoveredIdRef = useRef<string | null>(null);
    const panRef = useRef(pan);
    const zoomRef = useRef(zoom);
    const lightsDimmedRef = useRef(lightsDimmed);
    const rafRef = useRef<number | null>(null);
    const assetsRef = useRef<{ parLedIcon: HTMLImageElement | null; truss: HTMLImageElement | null }>({
        parLedIcon: null,
        truss: null,
    });
    const viewportRef = useRef<{ width: number; height: number; scale: number }>({
        width: 0,
        height: 0,
        scale: 1,
    });
    const animatingRef = useRef(false);

    const scheduleDraw = useCallback(() => {
        if (rafRef.current !== null) return;
        rafRef.current = requestAnimationFrame((timestamp) => {
            rafRef.current = null;
            const canvas = canvasRef.current;
            if (!canvas) return;
            const ctx = canvas.getContext("2d");
            if (!ctx) return;
            const { width, height, scale } = viewportRef.current;
            if (!width || !height) return;
            const currentPan = panRef.current;
            const currentZoom = zoomRef.current;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.setTransform(
                scale * currentZoom,
                0,
                0,
                scale * currentZoom,
                currentPan.x * scale,
                currentPan.y * scale,
            );

            const { stage, truss, parLed } = devicesRef.current;
            const selected = selectedRef.current;
            const overrides = dragOverridesRef.current;
            const sizeOverrides = sizeOverridesRef.current;
            const rotationOverrides = rotationOverridesRef.current;
            const beamOverrides = beamOverridesRef.current;
            const hoveredId = hoveredIdRef.current;
            const parLedIcon = assetsRef.current.parLedIcon;
            const trussImage = assetsRef.current.truss;
            animatingRef.current = false;

            const dimmed = lightsDimmedRef.current;
            const deviceBodyAlpha = 1;
            const decorationBodyAlpha = dimmed ? 0.2 : 1;

            stage.forEach((device) => {
                const id = String(device.id);
                const position = overrides?.[id] ?? getDevicePosition(device);
                const size = sizeOverrides?.[id];
                const widthOverride = size?.width;
                const heightOverride = size?.height;
                const rotationOverride = rotationOverrides?.[id];
                drawStage(
                    ctx,
                    device,
                    position,
                    widthOverride,
                    heightOverride,
                    rotationOverride,
                    decorationBodyAlpha,
                    false,
                );
            });

            truss.forEach((device) => {
                const id = String(device.id);
                const position = overrides?.[id] ?? getDevicePosition(device);
                const size = sizeOverrides?.[id];
                const widthOverride = size?.width;
                const rotationOverride = rotationOverrides?.[id];
                drawTruss(
                    ctx,
                    device,
                    position,
                    selected.has(id),
                    trussImage,
                    widthOverride,
                    rotationOverride,
                    decorationBodyAlpha,
                    false,
                );
            });

            parLed.forEach((device) => {
                const id = String(device.id);
                const position = overrides?.[id] ?? getDevicePosition(device);
                const selectedLed = selected.has(id);
                const hovered = hoveredId === id;
                const rotationOverride = rotationOverrides?.[id];
                const beamOverride = beamOverrides?.[id];
                drawParLed(
                    ctx,
                    device,
                    position,
                    selectedLed,
                    hovered,
                    parLedIcon,
                    timestamp,
                    rotationOverride,
                    beamOverride,
                    deviceBodyAlpha,
                );
                const strobeValue = getChannelValue(device, "CH_STROBE", 0);
                if (strobeValue > 0) {
                    animatingRef.current = true;
                }
            });

            if (animatingRef.current) {
                scheduleDraw();
            }
        });
    }, []);

    useEffect(() => {
        devicesRef.current = buildCanvasDeviceLists(devices);
        scheduleDraw();
    }, [devices, scheduleDraw]);

    useEffect(() => {
        lightsDimmedRef.current = lightsDimmed;
        scheduleDraw();
    }, [lightsDimmed, scheduleDraw]);

    useEffect(() => {
        selectedRef.current = selectedIdSet;
        scheduleDraw();
    }, [selectedIdSet, scheduleDraw]);

    useEffect(() => {
        panRef.current = pan;
        zoomRef.current = zoom;
    }, [pan, zoom]);

    useEffect(() => {
        scheduleDraw();
    }, [pan.x, pan.y, zoom, scheduleDraw]);

    useEffect(() => {
        const canvas = canvasRef.current;
        const stage = stageRef.current;
        if (!canvas || !stage) return;
        const resize = () => {
            const rect = stage.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
            const scale = dpr;
            const width = Math.max(1, rect.width);
            const height = Math.max(1, rect.height);
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
            canvas.width = Math.round(width * scale);
            canvas.height = Math.round(height * scale);
            viewportRef.current = { width, height, scale };
            scheduleDraw();
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(stage);
        return () => observer.disconnect();
    }, [scheduleDraw, stageRef]);

    useEffect(() => {
        const handleDrag = (event: Event) => {
            const detail = (event as DragOverrideEvent).detail;
            if (detail) {
                if ("positions" in detail) {
                    if (!detail.positions || Object.keys(detail.positions).length === 0) {
                        dragOverridesRef.current = null;
                    } else {
                        dragOverridesRef.current = detail.positions ?? null;
                    }
                }
                if ("sizes" in detail) {
                    if (!detail.sizes || Object.keys(detail.sizes).length === 0) {
                        sizeOverridesRef.current = null;
                    } else {
                        sizeOverridesRef.current = detail.sizes ?? null;
                    }
                }
                if ("rotations" in detail) {
                    if (!detail.rotations || Object.keys(detail.rotations).length === 0) {
                        rotationOverridesRef.current = null;
                    } else {
                        rotationOverridesRef.current = detail.rotations ?? null;
                    }
                }
                if ("beamHeights" in detail) {
                    if (!detail.beamHeights || Object.keys(detail.beamHeights).length === 0) {
                        beamOverridesRef.current = null;
                    } else {
                        beamOverridesRef.current = detail.beamHeights ?? null;
                    }
                }
            }
            scheduleDraw();
        };
        window.addEventListener("lighting:workspace-drag", handleDrag as EventListener);
        return () => window.removeEventListener("lighting:workspace-drag", handleDrag as EventListener);
    }, [scheduleDraw]);

    useEffect(() => {
        const unsubscribe = subscribeDmxUniverse(() => {
            scheduleDraw();
        });
        return () => unsubscribe();
    }, [scheduleDraw]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const handleMove = (event: PointerEvent) => {
            const target = event.target as HTMLElement | null;
            const deviceEl = target?.closest?.("[data-device-id]") as HTMLElement | null;
            const id = deviceEl?.getAttribute("data-device-id") ?? null;
            const type = id ? devicesRef.current.idType.get(String(id)) : undefined;
            const nextId = type === "PAR_LED" ? String(id) : null;
            if (hoveredIdRef.current !== nextId) {
                hoveredIdRef.current = nextId;
                scheduleDraw();
            }
        };
        const handleLeave = () => {
            if (hoveredIdRef.current) {
                hoveredIdRef.current = null;
                scheduleDraw();
            }
        };
        stage.addEventListener("pointermove", handleMove);
        stage.addEventListener("pointerleave", handleLeave);
        return () => {
            stage.removeEventListener("pointermove", handleMove);
            stage.removeEventListener("pointerleave", handleLeave);
        };
    }, [scheduleDraw, stageRef]);

    useEffect(() => {
        const parLedIcon = new Image();
        parLedIcon.src = "./icons/par_led.svg";
        parLedIcon.onload = () => {
            assetsRef.current.parLedIcon = parLedIcon;
            scheduleDraw();
        };
        const trussImg = new Image();
        trussImg.src = "./truss-in.png";
        trussImg.onload = () => {
            assetsRef.current.truss = trussImg;
            scheduleDraw();
        };
    }, [scheduleDraw]);

    return (
        <canvas
            ref={canvasRef}
            className="absolute inset-0 pointer-events-none"
            aria-hidden="true"
        />
    );
}

export default CanvasLayer;
