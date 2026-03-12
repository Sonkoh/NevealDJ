import Fader from "@/components/Fader";
import { NavSelect } from "@/components/NavSelect";
import { useI18n } from "@/i18n";
import { DMXGroup, DMX_GROUP_VALUES } from "@/lighting/Channels";
import { ChannelController, ChannelSubscription } from "@/lighting/channels/ChannelSystem";
import { useSelectedDevices } from "@/lighting/Context";
import { getDeviceModelById } from "@/lighting/devices/List";
import type { ChannelType } from "@/lighting/devices/Channel";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChannelValue } from "@/lighting/components/ChannelValue";

enum Mode {
    DMX = "lighting.channels.mode.dmx",
    Channels = "lighting.channels.mode.channels",
}

type ChannelProps = {
    title: string;
    suscriptions: string[];
};

function Channel({ title, suscriptions }: ChannelProps) {
    const controller = ChannelController.getInstance();
    const subscriptionKey = useMemo(() => suscriptions.join("|"), [suscriptions]);
    const subscription = useMemo(
        () => new ChannelSubscription(controller, suscriptions),
        [controller, subscriptionKey],
    );
    const [value, setValue] = useState<number | null>(() => subscription.getValue());
    const showHandle = value != null;
    const displayValue = value ?? 0;
    const highlight = false;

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
                className={`p-1 cursor-grab active:cursor-grabbing bg-module shrink-0 ${highlight ? "bg-red-500/10" : ""}`}
            // onClick={() => {
            //     if (recording) onToggle?.(channel, value);
            // }}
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
                        }}
                        progressive
                        showHandle={showHandle}
                    />
                </div>
            </div>
        </main>
    );
}

const ROW_SPLIT_MIN_HEIGHT = 400;
const CHANNEL_WIDTH = 66;
const CHANNEL_GAP = 1;
const COLUMN_PITCH = CHANNEL_WIDTH + CHANNEL_GAP;
const MIN_CHANNEL_INDEX = 1;
const MAX_CHANNEL_INDEX = 512;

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
};

function VirtualChannelGrid<T>({ items, renderItem, itemKey, allowTwoRows = true }: VirtualChannelGridProps<T>) {
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const rows = useContainerRows(scrollRef);
    const effectiveRows = allowTwoRows ? rows : 1;
    const count = items.length;
    const columns = Math.ceil(count / effectiveRows);

    const columnVirtualizer = useVirtualizer({
        count: columns,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => COLUMN_PITCH,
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
                            style={{ transform: `translateX(${column.start}px)`, width: COLUMN_PITCH }}
                        >
                            <main
                                className={`grid h-full gap-px ${effectiveRows === 2 ? "grid-rows-2" : "grid-rows-1"}`}
                                style={{ width: CHANNEL_WIDTH }}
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
        const merged = new Map<string, { type: ChannelType; ids: Set<string> }>();
        selectedDevices.forEach((device) => {
            const DeviceClass = getDeviceModelById(device.device_model);
            if (!DeviceClass || DeviceClass.CHANNELS.length === 0) return;

            const baseChannelRaw = Number.isFinite(device.channel) ? Math.trunc(Number(device.channel)) : MIN_CHANNEL_INDEX;
            const baseChannel = Math.max(MIN_CHANNEL_INDEX, Math.min(MAX_CHANNEL_INDEX, baseChannelRaw));
            const group = device.channels_group ?? DMXGroup.A;

            DeviceClass.CHANNELS.forEach((channelType, index) => {
                if (channelType.id === "CH_NONE") return;
                const absoluteChannel = baseChannel + index;
                if (absoluteChannel < MIN_CHANNEL_INDEX || absoluteChannel > MAX_CHANNEL_INDEX) return;
                const channelId = `${group}${absoluteChannel.toString().padStart(3, "0")}`;

                const mergedEntry = merged.get(channelType.id);
                if (!mergedEntry) {
                    merged.set(channelType.id, {
                        type: channelType,
                        ids: new Set([channelId]),
                    });
                    return;
                }
                mergedEntry.ids.add(channelId);
            });
        });

        return Array.from(merged.entries()).map(([key, entry]) => ({
            key,
            title: t(entry.type.name, entry.type.id),
            subscriptions: Array.from(entry.ids).sort((a, b) => a.localeCompare(b)),
        }));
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
            renderItem={(item) => <Channel title={item.title} suscriptions={item.subscriptions} />}
        />
    );
}

function DMXView({ group }: { group: DMXGroup }) {
    const items = Array.from({ length: 512 }, (_, index) => {
        const id = `${group}${(index+1).toString().padStart(3, "0").slice(-3)}`;
        return { id, label: `CH_${id}` };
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
                </div>
            </div>
            <div className="flex-1 module-1 [container-type:size] h-full">
                {mode === Mode.Channels ? <ChannelsView /> : null}
                {mode === Mode.DMX ? <DMXView group={dmxGroup} /> : null}
            </div>
        </main>
    );
}
