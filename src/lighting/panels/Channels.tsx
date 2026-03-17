import Fader from "@/components/Fader";
import { NavSelect } from "@/components/NavSelect";
import { useI18n } from "@/i18n";
import { DMXGroup, DMX_GROUP_VALUES } from "@/lighting/Channels";
import { ChannelController, ChannelSubscription } from "@/lighting/channels/ChannelSystem";
import { useLighting, useSelectedDevices } from "@/lighting/Context";
import { getDeviceModelById } from "@/lighting/devices/List";
import { Channels as DeviceChannels, type ChannelType } from "@/lighting/devices/Channel";
import type { SceneDevice } from "@/lighting/scenes/SceneSystem";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChannelValue } from "@/lighting/components/ChannelValue";
import { SketchPicker, type ColorResult } from "react-color";

enum Mode {
    DMX = "lighting.channels.mode.dmx",
    Channels = "lighting.channels.mode.channels",
}

type ChannelProps = {
    title: string;
    suscriptions: string[];
    recordTargets?: ChannelRecordTarget[];
};

type ColorChannelProps = {
    title: string;
    redSuscriptions: string[];
    greenSuscriptions: string[];
    blueSuscriptions: string[];
    colorSuscriptions: string[];
    redRecordTargets: ChannelRecordTarget[];
    greenRecordTargets: ChannelRecordTarget[];
    blueRecordTargets: ChannelRecordTarget[];
    colorRecordTargets: ChannelRecordTarget[];
};

type RGBColor = {
    r: number;
    g: number;
    b: number;
};

const BEAM_COLOR_OPEN_THRESHOLD = 0.04;
const COLOR_SATURATION_GRAY_THRESHOLD = 0.02;

function clampByte(value: number): number {
    return Math.max(0, Math.min(255, Math.round(value)));
}

function rgbToHsl(color: RGBColor): { h: number; s: number; l: number } {
    const r = Math.max(0, Math.min(1, color.r / 255));
    const g = Math.max(0, Math.min(1, color.g / 255));
    const b = Math.max(0, Math.min(1, color.b / 255));
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    const l = (max + min) / 2;

    if (delta <= 1e-6) {
        return { h: 0, s: 0, l };
    }

    const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
    let h = 0;
    if (max === r) {
        h = ((g - b) / delta + (g < b ? 6 : 0)) / 6;
    } else if (max === g) {
        h = ((b - r) / delta + 2) / 6;
    } else {
        h = ((r - g) / delta + 4) / 6;
    }
    return { h, s, l };
}

function hueToRgb(p: number, q: number, t: number): number {
    let value = t;
    if (value < 0) value += 1;
    if (value > 1) value -= 1;
    if (value < 1 / 6) return p + (q - p) * 6 * value;
    if (value < 1 / 2) return q;
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
    return p;
}

function hslToRgb(h: number, s: number, l: number): RGBColor {
    const hue = ((h % 1) + 1) % 1;
    const sat = Math.max(0, Math.min(1, s));
    const light = Math.max(0, Math.min(1, l));

    if (sat <= 1e-6) {
        const value = clampByte(light * 255);
        return { r: value, g: value, b: value };
    }

    const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
    const p = 2 * light - q;

    return {
        r: clampByte(hueToRgb(p, q, hue + 1 / 3) * 255),
        g: clampByte(hueToRgb(p, q, hue) * 255),
        b: clampByte(hueToRgb(p, q, hue - 1 / 3) * 255),
    };
}

function rgbToBeamColorValue(color: RGBColor): number {
    const { h, s } = rgbToHsl(color);
    if (s <= COLOR_SATURATION_GRAY_THRESHOLD) return 0;
    const normalized = BEAM_COLOR_OPEN_THRESHOLD + (h * (1 - BEAM_COLOR_OPEN_THRESHOLD));
    return clampByte(normalized * 255);
}

function beamColorValueToRgb(value: number): RGBColor {
    const normalized = Math.max(0, Math.min(255, value)) / 255;
    if (normalized <= BEAM_COLOR_OPEN_THRESHOLD) {
        return { r: 255, g: 255, b: 255 };
    }
    const hue = (normalized - BEAM_COLOR_OPEN_THRESHOLD) / (1 - BEAM_COLOR_OPEN_THRESHOLD);
    return hslToRgb(hue, 1, 0.5);
}

type ChannelRecordTarget = {
    device: SceneDevice;
    channel: ChannelType;
};

function getRecordingKey(deviceId: string, channelId: string): string {
    return `${deviceId}:${channelId}`;
}

type ChannelGridItem =
    | {
        kind: "fader";
        key: string;
        title: string;
        subscriptions: string[];
        recordTargets: ChannelRecordTarget[];
    }
    | {
        kind: "color";
        key: "COLOR";
        title: string;
        redSubscriptions: string[];
        greenSubscriptions: string[];
        blueSubscriptions: string[];
        colorSubscriptions: string[];
        redRecordTargets: ChannelRecordTarget[];
        greenRecordTargets: ChannelRecordTarget[];
        blueRecordTargets: ChannelRecordTarget[];
        colorRecordTargets: ChannelRecordTarget[];
    };

function Channel({ title, suscriptions, recordTargets = [] }: ChannelProps) {
    const controller = ChannelController.getInstance();
    const { recording, setRecording } = useLighting();
    const subscriptionKey = useMemo(() => suscriptions.join("|"), [suscriptions]);
    const subscription = useMemo(
        () => new ChannelSubscription(controller, suscriptions),
        [controller, subscriptionKey],
    );
    const [value, setValue] = useState<number | null>(() => subscription.getValue());
    const showHandle = value != null;
    const displayValue = value ?? 0;
    const recordingKeys = useMemo(() => {
        if (!Array.isArray(recording)) return new Set<string>();
        return new Set(
            recording.map((entry) => getRecordingKey(entry.device.id, entry.channel.id)),
        );
    }, [recording]);
    const highlight = recordTargets.some((target) =>
        recordingKeys.has(getRecordingKey(target.device.id, target.channel.id)),
    );

    const targetKeys = useMemo(
        () => new Set(recordTargets.map((target) => getRecordingKey(target.device.id, target.channel.id))),
        [recordTargets],
    );

    const toggleRecord = useCallback(() => {
        setRecording((current) => {
            if (!Array.isArray(current) || recordTargets.length === 0) return current;
            const hasRecordedTarget = current.some((entry) =>
                targetKeys.has(getRecordingKey(entry.device.id, entry.channel.id)),
            );

            if (hasRecordedTarget) {
                return current.filter(
                    (entry) => !targetKeys.has(getRecordingKey(entry.device.id, entry.channel.id)),
                );
            }

            const nextValue = value ?? 0;
            return [
                ...current,
                ...recordTargets.map((target) => ({
                    device: target.device,
                    channel: target.channel,
                    value: nextValue,
                })),
            ];
        });
    }, [recordTargets, setRecording, targetKeys, value]);

    const recordValue = useCallback((next: number) => {
        if (recordTargets.length === 0) return;
        setRecording((current) => {
            if (!Array.isArray(current)) return current;
            const nextRecords = [...current];
            let changed = false;

            for (const target of recordTargets) {
                const key = getRecordingKey(target.device.id, target.channel.id);
                const existingIndex = nextRecords.findIndex(
                    (entry) => getRecordingKey(entry.device.id, entry.channel.id) === key,
                );
                if (existingIndex >= 0) {
                    if (nextRecords[existingIndex].value === next) continue;
                    nextRecords[existingIndex] = { ...nextRecords[existingIndex], value: next };
                    changed = true;
                    continue;
                }

                nextRecords.push({
                    device: target.device,
                    channel: target.channel,
                    value: next,
                });
                changed = true;
            }

            return changed ? nextRecords : current;
        });
    }, [recordTargets, setRecording]);

    useEffect(() => {
        subscription.ensureLoaded();
        setValue(subscription.getValue());
        return subscription.subscribe(() => {
            setValue(subscription.getValue());
        });
    }, [subscription]);
    return (
        <main className="h-full min-h-0 w-[66px] flex flex-col">
            <div
                className={`p-1 cursor-pointer active:cursor-grabbing bg-module shrink-0 ${highlight ? "bg-red-500/10" : ""}`}
                onClick={toggleRecord}
            >
                <p className={`text-sm text-center font-bold text-[.8em] ${highlight ? "text-red-400" : "text-gray-400"}`}>{title}</p>
            </div>
            <div className="flex-1 min-h-0">
                <div className="module-1 h-full p-2 px-4 flex justify-center flex-col items-center">
                    <ChannelValue value={value} />
                    <Fader
                        value={displayValue}
                        height={"100%"}
                        ticks={25}
                        min={0}
                        max={255}
                        onChange={(next) => {
                            void subscription.setValue(next);
                            recordValue(next);
                        }}
                        progressive
                        showHandle={showHandle}
                    />
                </div>
            </div>
        </main>
    );
}

function ColorChannel({
    title,
    redSuscriptions,
    greenSuscriptions,
    blueSuscriptions,
    colorSuscriptions,
    redRecordTargets,
    greenRecordTargets,
    blueRecordTargets,
    colorRecordTargets,
}: ColorChannelProps) {
    const controller = ChannelController.getInstance();
    const { recording, setRecording } = useLighting();
    const redSubscriptionKey = useMemo(() => redSuscriptions.join("|"), [redSuscriptions]);
    const greenSubscriptionKey = useMemo(() => greenSuscriptions.join("|"), [greenSuscriptions]);
    const blueSubscriptionKey = useMemo(() => blueSuscriptions.join("|"), [blueSuscriptions]);
    const colorSubscriptionKey = useMemo(() => colorSuscriptions.join("|"), [colorSuscriptions]);
    const redSubscription = useMemo(
        () => new ChannelSubscription(controller, redSuscriptions),
        [controller, redSubscriptionKey],
    );
    const greenSubscription = useMemo(
        () => new ChannelSubscription(controller, greenSuscriptions),
        [controller, greenSubscriptionKey],
    );
    const blueSubscription = useMemo(
        () => new ChannelSubscription(controller, blueSuscriptions),
        [controller, blueSubscriptionKey],
    );
    const colorSubscription = useMemo(
        () => new ChannelSubscription(controller, colorSuscriptions),
        [controller, colorSubscriptionKey],
    );

    const isDraggingRef = useRef(false);
    const dragReleaseTimerRef = useRef<number | null>(null);
    const pendingColorRef = useRef<RGBColor | null>(null);
    const pendingFrameRef = useRef<number | null>(null);

    const readCurrentColor = useCallback((fallback?: RGBColor): RGBColor => {
        const hasRgbSubscriptions = redSuscriptions.length > 0 && greenSuscriptions.length > 0 && blueSuscriptions.length > 0;
        if (hasRgbSubscriptions) {
            return {
                r: redSubscription.getValue() ?? fallback?.r ?? 0,
                g: greenSubscription.getValue() ?? fallback?.g ?? 0,
                b: blueSubscription.getValue() ?? fallback?.b ?? 0,
            };
        }

        const wheelValue = colorSubscription.getValue();
        if (wheelValue == null) {
            return fallback ?? { r: 0, g: 0, b: 0 };
        }
        return beamColorValueToRgb(wheelValue);
    }, [
        blueSubscription,
        blueSuscriptions.length,
        colorSubscription,
        greenSubscription,
        greenSuscriptions.length,
        redSubscription,
        redSuscriptions.length,
    ]);

    const [color, setColor] = useState<RGBColor>(() => readCurrentColor());
    const recordingKeys = useMemo(() => {
        if (!Array.isArray(recording)) return new Set<string>();
        return new Set(
            recording.map((entry) => getRecordingKey(entry.device.id, entry.channel.id)),
        );
    }, [recording]);
    const redTargetKeys = useMemo(
        () => new Set(redRecordTargets.map((target) => getRecordingKey(target.device.id, target.channel.id))),
        [redRecordTargets],
    );
    const greenTargetKeys = useMemo(
        () => new Set(greenRecordTargets.map((target) => getRecordingKey(target.device.id, target.channel.id))),
        [greenRecordTargets],
    );
    const blueTargetKeys = useMemo(
        () => new Set(blueRecordTargets.map((target) => getRecordingKey(target.device.id, target.channel.id))),
        [blueRecordTargets],
    );
    const colorTargetKeys = useMemo(
        () => new Set(colorRecordTargets.map((target) => getRecordingKey(target.device.id, target.channel.id))),
        [colorRecordTargets],
    );
    const allTargetKeys = useMemo(
        () => new Set([...redTargetKeys, ...greenTargetKeys, ...blueTargetKeys, ...colorTargetKeys]),
        [redTargetKeys, greenTargetKeys, blueTargetKeys, colorTargetKeys],
    );
    const highlight = useMemo(() => {
        for (const key of allTargetKeys) {
            if (recordingKeys.has(key)) return true;
        }
        return false;
    }, [allTargetKeys, recordingKeys]);

    const toggleRecord = useCallback(() => {
        setRecording((current) => {
            if (!Array.isArray(current) || allTargetKeys.size === 0) return current;
            const hasRecordedTarget = current.some((entry) =>
                allTargetKeys.has(getRecordingKey(entry.device.id, entry.channel.id)),
            );

            if (hasRecordedTarget) {
                return current.filter(
                    (entry) => !allTargetKeys.has(getRecordingKey(entry.device.id, entry.channel.id)),
                );
            }

            return [
                ...current,
                ...redRecordTargets.map((target) => ({
                    device: target.device,
                    channel: target.channel,
                    value: color.r,
                })),
                ...greenRecordTargets.map((target) => ({
                    device: target.device,
                    channel: target.channel,
                    value: color.g,
                })),
                ...blueRecordTargets.map((target) => ({
                    device: target.device,
                    channel: target.channel,
                    value: color.b,
                })),
                ...colorRecordTargets.map((target) => ({
                    device: target.device,
                    channel: target.channel,
                    value: rgbToBeamColorValue(color),
                })),
            ];
        });
    }, [allTargetKeys, blueRecordTargets, color, colorRecordTargets, greenRecordTargets, redRecordTargets, setRecording]);

    const recordColor = useCallback((nextColor: RGBColor) => {
        if (allTargetKeys.size === 0) return;
        setRecording((current) => {
            if (!Array.isArray(current)) return current;
            const nextRecords = [...current];
            let changed = false;

            const upsertTargets = (targets: ChannelRecordTarget[], nextValue: number) => {
                for (const target of targets) {
                    const key = getRecordingKey(target.device.id, target.channel.id);
                    const existingIndex = nextRecords.findIndex(
                        (entry) => getRecordingKey(entry.device.id, entry.channel.id) === key,
                    );
                    if (existingIndex >= 0) {
                        if (nextRecords[existingIndex].value === nextValue) continue;
                        nextRecords[existingIndex] = { ...nextRecords[existingIndex], value: nextValue };
                        changed = true;
                        continue;
                    }
                    nextRecords.push({
                        device: target.device,
                        channel: target.channel,
                        value: nextValue,
                    });
                    changed = true;
                }
            };

            upsertTargets(redRecordTargets, nextColor.r);
            upsertTargets(greenRecordTargets, nextColor.g);
            upsertTargets(blueRecordTargets, nextColor.b);
            upsertTargets(colorRecordTargets, rgbToBeamColorValue(nextColor));

            return changed ? nextRecords : current;
        });
    }, [allTargetKeys, blueRecordTargets, colorRecordTargets, greenRecordTargets, redRecordTargets, setRecording]);

    const flushPendingColor = useCallback(() => {
        pendingFrameRef.current = null;
        const pending = pendingColorRef.current;
        if (!pending) return;
        pendingColorRef.current = null;

        const updates = [
            ...redSuscriptions.map((id) => ({ id, value: pending.r })),
            ...greenSuscriptions.map((id) => ({ id, value: pending.g })),
            ...blueSuscriptions.map((id) => ({ id, value: pending.b })),
            ...colorSuscriptions.map((id) => ({ id, value: rgbToBeamColorValue(pending) })),
        ];
        if (updates.length === 0) return;
        void controller.setValues(updates);
    }, [controller, redSuscriptions, greenSuscriptions, blueSuscriptions, colorSuscriptions]);

    const queuePendingColor = useCallback((next: RGBColor, immediate = false) => {
        pendingColorRef.current = next;

        if (immediate) {
            if (pendingFrameRef.current != null) {
                cancelAnimationFrame(pendingFrameRef.current);
                pendingFrameRef.current = null;
            }
            flushPendingColor();
            return;
        }

        if (pendingFrameRef.current != null) return;
        pendingFrameRef.current = requestAnimationFrame(() => {
            flushPendingColor();
        });
    }, [flushPendingColor]);

    const clampRgbColor = useCallback((next: ColorResult): RGBColor => ({
        r: Math.max(0, Math.min(255, Math.round(next.rgb.r))),
        g: Math.max(0, Math.min(255, Math.round(next.rgb.g))),
        b: Math.max(0, Math.min(255, Math.round(next.rgb.b))),
    }), []);

    const armDragRelease = useCallback(() => {
        isDraggingRef.current = true;
        if (dragReleaseTimerRef.current != null) {
            clearTimeout(dragReleaseTimerRef.current);
        }
        dragReleaseTimerRef.current = window.setTimeout(() => {
            isDraggingRef.current = false;
            dragReleaseTimerRef.current = null;
        }, 180);
    }, []);

    const releaseDrag = useCallback(() => {
        isDraggingRef.current = false;
        if (dragReleaseTimerRef.current != null) {
            clearTimeout(dragReleaseTimerRef.current);
            dragReleaseTimerRef.current = null;
        }
    }, []);

    useEffect(() => {
        redSubscription.ensureLoaded();
        greenSubscription.ensureLoaded();
        blueSubscription.ensureLoaded();
        colorSubscription.ensureLoaded();

        const refreshColor = () => {
            if (isDraggingRef.current) return;
            setColor((previous) => readCurrentColor(previous));
        };
        refreshColor();
        const unsubscribeRed = redSubscription.subscribe(refreshColor);
        const unsubscribeGreen = greenSubscription.subscribe(refreshColor);
        const unsubscribeBlue = blueSubscription.subscribe(refreshColor);
        const unsubscribeColor = colorSubscription.subscribe(refreshColor);
        return () => {
            unsubscribeRed();
            unsubscribeGreen();
            unsubscribeBlue();
            unsubscribeColor();
        };
    }, [redSubscription, greenSubscription, blueSubscription, colorSubscription, readCurrentColor]);

    useEffect(() => {
        return () => {
            releaseDrag();
            if (pendingFrameRef.current != null) {
                cancelAnimationFrame(pendingFrameRef.current);
                pendingFrameRef.current = null;
            }
        };
    }, [releaseDrag]);

    const applyColor = useCallback((next: ColorResult) => {
        const nextColor = clampRgbColor(next);
        armDragRelease();
        setColor(nextColor);
        queuePendingColor(nextColor);
        recordColor(nextColor);
    }, [clampRgbColor, armDragRelease, queuePendingColor, recordColor]);

    const applyColorComplete = useCallback((next: ColorResult) => {
        const nextColor = clampRgbColor(next);
        setColor(nextColor);
        queuePendingColor(nextColor, true);
        releaseDrag();
        recordColor(nextColor);
    }, [clampRgbColor, queuePendingColor, recordColor, releaseDrag]);

    return (
        <main className="h-full min-h-0 flex flex-col" style={{ width: COLOR_CHANNEL_WIDTH }}>
            <div
                className={`p-1 bg-module shrink-0 cursor-pointer ${highlight ? "bg-red-500/10" : ""}`}
                onClick={toggleRecord}
            >
                <p className={`text-sm text-center font-bold text-[.8em] ${highlight ? "text-red-400" : "text-gray-400"}`}>{title}</p>
            </div>
            <div className="flex-1 min-h-0">
                <div className="module-1 h-full p-2 flex flex-col gap-2">
                    <div className="flex-1 min-h-0 overflow-hidden flex items-stretch justify-center">
                        <SketchPicker
                            disableAlpha
                            color={{ r: color.r, g: color.g, b: color.b }}
                            onChange={applyColor}
                            onChangeComplete={applyColorComplete}
                            presetColors={SHOW_KEY_COLORS}
                            styles={SHOW_COLOR_PICKER_STYLES as any}
                            width={`${COLOR_CHANNEL_WIDTH - 16}px`}
                            className="lighting-color-picker p-0!"
                        />
                    </div>
                </div>
            </div>
        </main>
    );
}

const ROW_SPLIT_MIN_HEIGHT = 400;
const CHANNEL_WIDTH = 66;
const CHANNEL_GAP = 1;
const MIN_CHANNEL_INDEX = 1;
const MAX_CHANNEL_INDEX = 512;
const COLOR_CHANNEL_WIDTH = (CHANNEL_WIDTH * 3) + (CHANNEL_GAP * 2);
const SHOW_KEY_COLORS = [
    "#ff0033",
    "#ff4f00",
    "#ff9a00",
    "#ffd400",
    "#7dff00",
    "#00ff5e",
    "#00ffd0",
    "#00a6ff",
    "#0055ff",
    "#5f00ff",
    "#c400ff",
    "#ff00a8",
    "#000",
    "#fff"
];
const SHOW_COLOR_PICKER_STYLES = {
    default: {
        picker: {
            background: "transparent",
            borderRadius: "0px",
            boxShadow: "none",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
            color: "#99a1af",
        },
        saturation: {
            borderRadius: "0px",
            flex: "1 1 auto",
            minHeight: 0,
            height: "auto",
            paddingBottom: "0",
        },
        Saturation: {
            radius: "0px",
            shadow: "inset 0 0 0 1px #99a1af",
        },
        controls: { marginTop: "8px", flexShrink: 0, color: "#99a1af" },
        sliders: { padding: "4px 0", flex: "1" },
        color: { display: "none" },
        activeColor: { display: "none" },
        hue: { borderRadius: "0px", marginTop: "8px" },
        Hue: {
            radius: "0px",
            shadow: "inset 0 0 0 1px #99a1af",
        },
        alpha: { display: "none" },
        Alpha: { display: "none" },
    },
} as const;

function useContainerRows(ref: React.RefObject<HTMLElement>, minHeight = ROW_SPLIT_MIN_HEIGHT) {
    const [rows, setRows] = useState(1);

    useEffect(() => {
        const element = ref.current;
        if (!element) return;

        const update = () => {
            const next = element.clientHeight >= minHeight ? 2 : 1;
            setRows((prev) => (prev === next ? prev : next));
        };

        update();
        const observer = new ResizeObserver(update);
        observer.observe(element);
        return () => observer.disconnect();
    }, [minHeight]);

    return rows;
}

type VirtualChannelGridProps<T> = {
    items: T[];
    renderItem: (item: T, index: number) => ReactNode;
    itemKey?: (item: T, index: number) => string | number;
    allowTwoRows?: boolean;
    getItemWidth?: (item: T, index: number) => number;
};

function VirtualChannelGrid<T>({
    items,
    renderItem,
    itemKey,
    allowTwoRows = true,
    getItemWidth,
}: VirtualChannelGridProps<T>) {
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const rows = useContainerRows(scrollRef);
    const effectiveRows = allowTwoRows ? rows : 1;
    const count = items.length;
    const columns = Math.ceil(count / effectiveRows);
    const resolveItemWidth = (item: T | undefined, index: number) => {
        if (!item) return CHANNEL_WIDTH;
        if (!getItemWidth) return CHANNEL_WIDTH;
        return Math.max(CHANNEL_WIDTH, getItemWidth(item, index));
    };
    const resolveColumnWidth = (columnIndex: number) => {
        const startIndex = columnIndex * effectiveRows;
        const endIndex = Math.min(startIndex + effectiveRows, count);
        let columnWidth = CHANNEL_WIDTH;
        for (let itemIndex = startIndex; itemIndex < endIndex; itemIndex += 1) {
            columnWidth = Math.max(columnWidth, resolveItemWidth(items[itemIndex], itemIndex));
        }
        return columnWidth;
    };

    const columnVirtualizer = useVirtualizer({
        count: columns,
        getScrollElement: () => scrollRef.current,
        estimateSize: (index) => resolveColumnWidth(index) + CHANNEL_GAP,
        horizontal: true,
        overscan: 6,
    });

    const virtualColumns = columnVirtualizer.getVirtualItems();
    const totalSize = columnVirtualizer.getTotalSize();

    return (
        <div ref={scrollRef} className="h-full w-full overflow-x-auto overflow-y-hidden">
            <main className="relative h-full" style={{ width: totalSize }}>
                {virtualColumns.map((column) => {
                    const startIndex = column.index * effectiveRows;
                    const endIndex = Math.min(startIndex + effectiveRows, count);
                    const columnWidth = resolveColumnWidth(column.index);
                    const columnItems = [] as ReactNode[];
                    for (let index = startIndex; index < endIndex; index += 1) {
                        const item = items[index];
                        if (item === undefined) continue;
                        const key = itemKey ? itemKey(item, index) : index;
                        columnItems.push(
                            <main key={key} className="h-full min-h-0">
                                {renderItem(item, index)}
                            </main>,
                        );
                    }

                    return (
                        <div
                            key={column.key}
                            data-index={column.index}
                            ref={columnVirtualizer.measureElement}
                            className="absolute top-0 h-full inline-flex pr-px"
                            style={{ transform: `translateX(${column.start}px)`, width: columnWidth + CHANNEL_GAP }}
                        >
                            <main
                                className={`grid h-full gap-px ${effectiveRows === 2 ? "grid-rows-2" : "grid-rows-1"}`}
                                style={{ width: columnWidth }}
                            >
                                {columnItems}
                            </main>
                        </div>
                    );
                })}
            </main>
        </div>
    );
}

function ChannelsView() {
    const { t } = useI18n();
    const selectedDevices = useSelectedDevices();

    const items = useMemo(() => {
        const merged = new Map<string, { type: ChannelType; ids: Set<string>; devices: Map<string, SceneDevice> }>();
        selectedDevices.forEach((device) => {
            const DeviceClass = getDeviceModelById(device.device_model);
            if (!DeviceClass || DeviceClass.CHANNELS.length === 0) return;

            const baseChannelRaw = Number.isFinite(device.channel) ? Math.trunc(Number(device.channel)) : MIN_CHANNEL_INDEX;
            const baseChannel = Math.max(MIN_CHANNEL_INDEX, Math.min(MAX_CHANNEL_INDEX, baseChannelRaw));
            const group = device.channels_group ?? DMXGroup.A;

            DeviceClass.CHANNELS.forEach((channelType, index) => {
                if (channelType.id === "NONE") return;
                const absoluteChannel = baseChannel + index;
                if (absoluteChannel < MIN_CHANNEL_INDEX || absoluteChannel > MAX_CHANNEL_INDEX) return;
                const channelId = `${group}${absoluteChannel.toString().padStart(3, "0")}`;

                const mergedEntry = merged.get(channelType.id);
                if (!mergedEntry) {
                    merged.set(channelType.id, {
                        type: channelType,
                        ids: new Set([channelId]),
                        devices: new Map([[device.id, device]]),
                    });
                    return;
                }
                mergedEntry.ids.add(channelId);
                mergedEntry.devices.set(device.id, device);
            });
        });

        const mergedRed = merged.get(DeviceChannels.Red.id);
        const mergedGreen = merged.get(DeviceChannels.Green.id);
        const mergedBlue = merged.get(DeviceChannels.Blue.id);
        const mergedColor = merged.get(DeviceChannels.Color.id);
        const channelItems: ChannelGridItem[] = [];

        const hasRgbColorSet = Boolean(mergedRed && mergedGreen && mergedBlue);
        if (hasRgbColorSet || mergedColor) {
            if (hasRgbColorSet) {
                merged.delete(DeviceChannels.Red.id);
                merged.delete(DeviceChannels.Green.id);
                merged.delete(DeviceChannels.Blue.id);
            }
            if (mergedColor) {
                merged.delete(DeviceChannels.Color.id);
            }
            channelItems.push({
                kind: "color",
                key: "COLOR",
                title: "COLOR",
                redSubscriptions: Array.from(mergedRed?.ids ?? []).sort((a, b) => a.localeCompare(b)),
                greenSubscriptions: Array.from(mergedGreen?.ids ?? []).sort((a, b) => a.localeCompare(b)),
                blueSubscriptions: Array.from(mergedBlue?.ids ?? []).sort((a, b) => a.localeCompare(b)),
                colorSubscriptions: Array.from(mergedColor?.ids ?? []).sort((a, b) => a.localeCompare(b)),
                redRecordTargets: Array.from(mergedRed?.devices.values() ?? []).map((device) => ({
                    device,
                    channel: mergedRed?.type ?? DeviceChannels.Red,
                })),
                greenRecordTargets: Array.from(mergedGreen?.devices.values() ?? []).map((device) => ({
                    device,
                    channel: mergedGreen?.type ?? DeviceChannels.Green,
                })),
                blueRecordTargets: Array.from(mergedBlue?.devices.values() ?? []).map((device) => ({
                    device,
                    channel: mergedBlue?.type ?? DeviceChannels.Blue,
                })),
                colorRecordTargets: Array.from(mergedColor?.devices.values() ?? []).map((device) => ({
                    device,
                    channel: mergedColor?.type ?? DeviceChannels.Color,
                })),
            });
        }

        merged.forEach((entry, key) => {
            channelItems.push({
                kind: "fader",
                key,
                title: t(entry.type.name, entry.type.id),
                subscriptions: Array.from(entry.ids).sort((a, b) => a.localeCompare(b)),
                recordTargets: Array.from(entry.devices.values()).map((device) => ({
                    device,
                    channel: entry.type,
                })),
            });
        });

        return channelItems;
    }, [selectedDevices, t]);

    if (items.length === 0) {
        return (
            <div className="h-full w-full flex items-center justify-center text-xs text-gray-500">
                {t("lighting.channels.no_selected_device_channels", "Select one or more devices to view channel controls")}
            </div>
        );
    }

    return (
        <VirtualChannelGrid
            items={items}
            itemKey={(item) => item.key}
            allowTwoRows={false}
            getItemWidth={(item) => item.kind === "color" ? COLOR_CHANNEL_WIDTH : CHANNEL_WIDTH}
            renderItem={(item) => item.kind === "color"
                ? (
                    <ColorChannel
                        title={item.title}
                        redSuscriptions={item.redSubscriptions}
                        greenSuscriptions={item.greenSubscriptions}
                        blueSuscriptions={item.blueSubscriptions}
                        colorSuscriptions={item.colorSubscriptions}
                        redRecordTargets={item.redRecordTargets}
                        greenRecordTargets={item.greenRecordTargets}
                        blueRecordTargets={item.blueRecordTargets}
                        colorRecordTargets={item.colorRecordTargets}
                    />
                )
                : <Channel title={item.title} suscriptions={item.subscriptions} recordTargets={item.recordTargets} />}
        />
    );
}

function DMXView({ group }: { group: DMXGroup }) {
    const items = Array.from({ length: 512 }, (_, index) => {
        const id = `${group}${(index + 1).toString().padStart(3, "0").slice(-3)}`;
        return { id, label: `${id}` };
    });
    return (
        <VirtualChannelGrid
            items={items}
            itemKey={(item) => item.id}
            renderItem={(item) => <Channel title={item.label} suscriptions={[item.id]} />}
        />
    );
}

export function ChannelsPanel() {
    const { t } = useI18n();
    const [mode, setMode] = useState<Mode>(Mode.Channels);
    const [dmxGroup, setDmxGroup] = useState<DMXGroup>(DMXGroup.A);
    const { recording, setRecording } = useLighting();
    const isRecording = Array.isArray(recording);
    const handleChangeGroup = (value: string): void => {
        if (DMX_GROUP_VALUES.includes(value as DMXGroup)) {
            setDmxGroup(value as DMXGroup);
        }
    };

    return (
        <main className="gap-px flex flex-col h-full">
            <div className="module-1 h-6 flex justify-between">
                <main className="flex h-full gap-0">
                    {Object.values(Mode).map((tab) => {
                        const active = tab === mode;
                        return (
                            <button
                                key={tab}
                                type="button"
                                onClick={() => setMode(tab)}
                                className={`bg-module px-3 text-[11px] font-semibold flex items-center h-full border-0 border-t-2 cursor-pointer ${active ? "text-emerald-200 border-emerald-400" : "text-gray-500 hover:text-gray-300 border-transparent"}`}
                            >
                                {t(tab)}
                            </button>
                        );
                    })}
                </main>
                <div>
                    {mode == Mode.DMX ? <NavSelect
                        label={"DMX Group"}
                        onValueChange={handleChangeGroup}
                        value={dmxGroup as string}
                        data-tauri-drag-region="false"
                        items={DMX_GROUP_VALUES.map((group, i) => ({ value: group, content: `DMX ${group} (${i + 1})`, selected: dmxGroup == group }))}
                    /> : null}
                    {mode == Mode.Channels ?
                        <button
                            type="button"
                            onClick={() => { setRecording(recording ? false : []) }}
                            className={`module border-0 border-t-2 h-full items-center px-3 cursor-pointer flex gap-1.5 ${isRecording
                                ? "border-red-400 text-red-200"
                                : "border-transparent text-gray-500 hover:text-gray-300"
                                }`}
                            title={isRecording ? t("lighting.cues.recording") : t("lighting.cues.record")}
                        >
                            <span className={`material-symbols-outlined filled text-red-400 text-sm!`}>
                                {isRecording ? "stop" : "circle"}
                            </span>
                            <span className="text-[.8em] relative top-0.5 font-bold">
                                {isRecording ? t("lighting.cues.recording") : t("lighting.cues.record")}
                            </span>
                        </button>
                        : null}
                </div>
            </div>
            <div className="flex-1 module-1 [container-type:size] h-full">
                {mode === Mode.Channels ? <ChannelsView /> : null}
                {mode === Mode.DMX ? <DMXView group={dmxGroup} /> : null}
            </div>
        </main>
    );
}
