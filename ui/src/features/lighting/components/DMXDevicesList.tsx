import { Tree, type NodeRendererProps, type TreeApi } from "react-arborist";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useLightingContext, type SceneCueEntry } from "../context/LightingContext";
import type { RefObject } from "react";
import { notifyError } from "../../../shared/utils/notifications";
import type Device from "../workspace/devices/Device";
import { DEFAULT_TRUSS_WIDTH_PX, MOVE_STEP_PX } from "../workspace/constants";
import { normalizeSceneDeviceTypes, type DeviceTypeEntry } from "../workspace/devices/deviceTypes";
import { useI18n } from "../../../i18n";

type Props = {
    refreshToken?: number;
    treeRef?: RefObject<TreeApi<Device>>;
    onSceneError?: (message: string) => void;
};

const normalizeTypeId = (val: any): string | undefined => {
    if (val === null || val === undefined) return undefined;
    const str = String(val);
    if (!str) return undefined;
    return str
        .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
        .replace(/[\s-]+/g, "_")
        .toUpperCase();
};

const snapToGrid = (value: number, step = MOVE_STEP_PX) => {
    if (!Number.isFinite(value)) return 0;
    if (!Number.isFinite(step) || step <= 0) return value;
    return Math.round(value / step) * step;
};

const normalizeDevices = (
    input: any[],
    deviceTypes: DeviceTypeEntry[],
    getDefaultName: (index: number) => string,
    parentId = "device",
): Device[] => {
    if (!Array.isArray(input)) return [];
    const typeById = new Map<string, DeviceTypeEntry>();
    deviceTypes.forEach((entry) => {
        if (entry?.id) {
            typeById.set(entry.id, entry);
        }
    });
    return input.map((item, index) => {
        const raw = item ?? {};
        const id = String(item?.id ?? `${parentId}-${index}`);
        const name =
            typeof item?.name === "string" && item.name.trim()
                ? item.name.trim()
                : getDefaultName(index);
        const typeEntryId = raw?.device_type_id ?? raw?.deviceTypeId ?? null;
        const typeEntry = typeEntryId ? typeById.get(String(typeEntryId)) : undefined;
        const device_type = normalizeTypeId(
            typeEntry?.deviceId ?? raw?.device_type ?? raw?.deviceType ?? raw?.type,
        );
        const rawPos =
            raw && typeof raw.position === "object" && raw.position !== null
                ? raw.position
                : { x: raw?.x ?? 50, y: raw?.y ?? 50 };
        const position = {
            x: snapToGrid(Number(rawPos?.x ?? 50)),
            y: snapToGrid(Number(rawPos?.y ?? 50)),
        };
        const positionIndex =
            typeof raw?.position === "number" && Number.isFinite(raw.position) ? raw.position : raw?.positionIndex;
        const { x: _x, y: _y, position: _position, ...rest } = raw;
        const channels =
            typeEntry?.config?.length
                ? typeEntry.config.map((channel, idx) => ({
                    key: idx,
                    name: channel.id,
                }))
                : Array.isArray(item?.channels)
                    ? item.channels
                    : [];
        return {
            ...rest,
            id,
            name,
            device_type,
            deviceType: undefined,
            type: undefined,
            children: null,
            device_type_id: typeEntry?.id ?? raw?.device_type_id ?? raw?.deviceTypeId,
            channels,
            assigned_channel:
                item?.assigned_channel !== undefined ? item.assigned_channel : item?.assignedChannel ?? null,
            position,
            positionIndex,
        };
    });
};

const normalizeDecorations = (input: any[], fallbackLabel: string): any[] => {
    if (!Array.isArray(input)) return [];
    return input.map((item, index) => {
        const raw = item ?? {};
        const id = String(raw?.id ?? `truss-${index}`);
        const rawType =
            raw?.type ?? raw?.device_type ?? raw?.deviceType ?? raw?.kind ?? "TRUSS";
        const decorationType = normalizeTypeId(rawType) ?? "TRUSS";
        const label =
            typeof raw?.label === "string" && raw.label.trim()
                ? raw.label.trim()
                : fallbackLabel;
        const x = snapToGrid(Number.isFinite(raw?.x) ? raw.x : 50);
        const y = snapToGrid(Number.isFinite(raw?.y) ? raw.y : 50);
        const width = Number.isFinite(raw?.width) ? raw.width : DEFAULT_TRUSS_WIDTH_PX;
        const height = Number.isFinite(raw?.height) ? raw.height : undefined;
        const rotation = Number.isFinite(raw?.rotation) ? raw.rotation : 0;
        const color = typeof raw?.color === "string" && raw.color.trim() ? raw.color : undefined;
        return {
            id,
            name: label,
            label,
            device_type: decorationType,
            position: { x, y },
            width,
            height,
            rotation,
            color,
            channels: [],
            assigned_channel: null,
            device: false,
        };
    });
};

const normalizeCues = (input: any[]): SceneCueEntry[] => {
    if (!Array.isArray(input)) return [];
    return input
        .map((raw, idx) => {
            const id = typeof raw?.id === "string" && raw.id.trim() ? raw.id.trim() : `C${idx + 1}`;
            const name = typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim() : id;
            const channels = Array.isArray(raw?.channels)
                ? raw.channels
                    .map((entry: any) => ({
                        id: typeof entry?.id === "string" ? entry.id.trim() : "",
                        value: Number(entry?.value ?? entry?.val ?? entry?.v),
                        deviceIds: Array.isArray(entry?.deviceIds)
                            ? entry.deviceIds.map((id: any) => String(id))
                            : Array.isArray(entry?.device_ids)
                                ? entry.device_ids.map((id: any) => String(id))
                                : undefined,
                    }))
                    .filter((entry: any) => entry.id && Number.isFinite(entry.value))
                : [];
            const dmx = Array.isArray(raw?.dmx)
                ? raw.dmx
                    .map((entry: any) => ({
                        channel: Number(entry?.channel ?? entry?.ch),
                        value: Number(entry?.value ?? entry?.val ?? entry?.v),
                    }))
                    .filter((entry: any) => Number.isFinite(entry.channel) && Number.isFinite(entry.value))
                : [];
            return { id, name, channels, dmx };
        })
        .filter((cue) => cue.id);
};

const isTreeDevice = (device: any) => {
    if (!device) return false;
    if (device.device === false) return false;
    const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
    if (type === "TRUSS") return false;
    return true;
};

const sanitizeChannelDigits = (raw: string) => raw.replace(/\D/g, "").slice(-3);

const formatChannel = (digits: string) => {
    const clean = sanitizeChannelDigits(digits);
    const base = clean === "" ? "0" : clean;
    return base.padStart(3, "0").slice(-3);
};

const getAssignedChannel = (device: any): number | null => {
    if (!device) return null;
    return device.assigned_channel !== undefined ? device.assigned_channel : null;
};

const initialChannelDigits = (value: unknown) => {
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) return "";
    const clamped = Math.min(999, Math.floor(num));
    return sanitizeChannelDigits(clamped.toString());
};

type NodeExtras = {
    channelDigits: string;
    placeholder: string;
};

function Node({ node, style, dragHandle, channelDigits, placeholder }: NodeRendererProps<Device> & NodeExtras) {
    const isSelected = node.isSelected;
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (!inputRef.current) return;
        const displayChannel = (channelDigits || "").padStart(3, "0");
        const nextPos = displayChannel.length;
        inputRef.current.setSelectionRange(nextPos, nextPos);
    }, [channelDigits]);

    const displayChannel = (channelDigits || "").padStart(3, "0");
    return (
        <div
            style={{ ...style, backgroundColor: isSelected ? "var(--color-gray-900)" : undefined, color: node.data.enabled || node.data.id == "root" ? undefined : "var(--color-gray-500)" }}
            ref={dragHandle}
            data-tree-node-id={node.data.id}
            data-selected={isSelected ? "true" : undefined}
            tabIndex={node.data.id === "root" ? -1 : 0}
            className="cursor-pointer"
        >
            {node.data.id === "root" ?
                <b className="px-1">
                    {node.data.name}
                </b>
                :
                <>
                    <span className="inline-flex items-center rounded-sm bg-gray-400/10 px-1 py-0.5 text-xs font-medium text-gray-400 mr-1">
                        <input
                            ref={inputRef}
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]{0,3}"
                            placeholder={placeholder}
                            value={displayChannel}
                            readOnly
                            tabIndex={-1}
                            className="border-0 bg-transparent w-[3.3ch] sevenseg appearance-none outline-none text-[.8em] text-gray-300 text-center pointer-events-none select-none"
                        />
                    </span>
                    {node.data.name}
                </>
            }
        </div>
    );
}


// devices and selectedDeviceIds are managed inside the component (hooks must not run at module scope)

function DMXDevicesList({ refreshToken = 0, treeRef, onSceneError }: Props) {
    const internalTreeRef = treeRef ?? useRef<TreeApi<Device>>(null);
    const { t } = useI18n();
    const {
        devices,
        setDevices,
        setDeviceTypes,
        selectedScene,
        selectedDeviceIds,
        setSelectedDeviceIds,
        setActiveDeviceId,
        setSceneLayoutUnit,
        setSceneLoadedPath,
        setCues,
        setCueSmoothMs,
    } = useLightingContext();
    const containerRef = useRef<HTMLDivElement>(null);
    const [containerHeight, setContainerHeight] = useState<number>(300);
    const [sceneTitle, setSceneTitle] = useState<string>(() => t("lighting.scene.defaultName"));
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [channelsById, setChannelsById] = useState<Record<string, string>>({});
    const [channelInput, setChannelInput] = useState<string>("");
    const channelPlaceholder = t("lighting.placeholder.channel");
    const activeScene = selectedScene && selectedScene !== "none" ? selectedScene : null;
    const treeDevices = useMemo(() => devices.filter(isTreeDevice), [devices]);
    const treeDeviceIds = useMemo(
        () => new Set(treeDevices.map((device) => String(device.id))),
        [treeDevices],
    );
    const selectedTreeIds = useMemo(
        () => selectedDeviceIds.map((id) => String(id)).filter((id) => treeDeviceIds.has(id)),
        [selectedDeviceIds, treeDeviceIds],
    );

    useEffect(() => {
        const tree = internalTreeRef.current;
        if (!tree) return;
        const ids = selectedTreeIds.filter((id) => id && id !== "root");
        const current = Array.from(tree.selectedIds ?? []);
        const isSame =
            ids.length === current.length && ids.every((id) => tree.selectedIds.has(id));
        if (isSame) return;
        if (!ids.length) {
            tree.deselectAll();
            return;
        }
        tree.setSelection({ ids, anchor: ids[0], mostRecent: ids[0] });
    }, [devices, selectedTreeIds]);

    useEffect(() => {
        if (!activeScene) return;
        let raf: number | null = null;
        let retryTimer: ReturnType<typeof setTimeout> | null = null;
        const updateHeight = () => {
            const node = containerRef.current;
            if (!node) return;
            const measure = () => {
                const styles = getComputedStyle(node);
                const padding =
                    (parseFloat(styles.paddingTop) || 0) + (parseFloat(styles.paddingBottom) || 0);
                const height = node.getBoundingClientRect().height || node.clientHeight || 0;
                const next = height - padding;
                setContainerHeight(next > 0 ? next : 0);
                if (next <= 0 && retryTimer === null) {
                    retryTimer = setTimeout(() => {
                        retryTimer = null;
                        updateHeight();
                    }, 50);
                }
            };
            if (typeof requestAnimationFrame !== "undefined") {
                raf = requestAnimationFrame(measure);
            } else {
                measure();
            }
        };
        updateHeight();
        const el = containerRef.current;
        let observer: ResizeObserver | null = null;
        if (typeof ResizeObserver !== "undefined" && el) {
            observer = new ResizeObserver(updateHeight);
            observer.observe(el);
        }
        window.addEventListener("resize", updateHeight);
        return () => {
            observer?.disconnect();
            if (raf !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(raf);
            }
            if (retryTimer) {
                clearTimeout(retryTimer);
            }
            window.removeEventListener("resize", updateHeight);
        };
    }, [activeScene]);

    // palette-created is handled by DevicesScenesProvider; selection handled here via Tree onSelect

    useEffect(() => {
        if (!activeScene) {
            setDevices([]);
            setDeviceTypes([]);
            setCues([]);
            setCueSmoothMs(0);
            setError(null);
            setSceneLayoutUnit(null);
            setSceneLoadedPath(null);
            return;
        }

        let mounted = true;
        setSceneLoadedPath(null);
        (async () => {
            setLoading(true);
            setError(null);
            try {
                const scene = await (window as any).nevealdj?.readLightingScene?.(activeScene);
                if (!mounted) return;
                const rawDeviceTypes = Array.isArray(scene?.device_types)
                    ? scene.device_types
                    : Array.isArray(scene?.deviceTypes)
                        ? scene.deviceTypes
                        : [];
                const normalizedTypes = normalizeSceneDeviceTypes(rawDeviceTypes);
                const deviceNameTemplate = t("lighting.device.defaultName", "Device {index}");
                const getDefaultDeviceName = (index: number) =>
                    deviceNameTemplate.replace("{index}", String(index + 1));
                const list = normalizeDevices(
                    Array.isArray(scene?.devices) ? scene.devices : [],
                    normalizedTypes,
                    getDefaultDeviceName,
                );
                const decorations = normalizeDecorations(
                    Array.isArray(scene?.decorations)
                        ? scene.decorations
                        : Array.isArray(scene?.trusses)
                            ? scene.trusses
                            : [],
                    t("lighting.deviceLabel.truss"),
                );
                const cues = normalizeCues(Array.isArray(scene?.cues) ? scene.cues : []);
                const smoothRaw =
                    scene?.cue_smooth_ms ?? scene?.cueSmoothMs ?? scene?.cueSmooth;
                const smoothMs = Number(smoothRaw);
                const title = typeof scene?.name === "string" && scene.name.trim()
                    ? scene.name.trim()
                    : activeScene.split(/[\\/]/).pop() || t("lighting.scene.defaultName");
                setDevices([...decorations, ...list]);
                setDeviceTypes(normalizedTypes);
                setCues(cues);
                setCueSmoothMs(Number.isFinite(smoothMs) ? Math.max(0, Math.round(smoothMs)) : 0);
                const layoutUnit =
                    typeof scene?.layout_unit === "string"
                        ? scene.layout_unit
                        : typeof scene?.layoutUnit === "string"
                            ? scene.layoutUnit
                            : null;
                setSceneLayoutUnit(layoutUnit);
                setSceneTitle(title);
                setSceneLoadedPath(activeScene);
            } catch (err: any) {
                console.warn("Failed to load devices from scene", err);
                if (!mounted) return;
                const message =
                    typeof err?.message === "string" && err.message.trim()
                        ? err.message.trim()
                        : t("lighting.error.sceneLoadFailed");
                setError(message);
                onSceneError?.(message);
                setDevices([]);
                setDeviceTypes([]);
                setCues([]);
                setCueSmoothMs(0);
                setSceneLayoutUnit(null);
                setSceneLoadedPath(null);
            } finally {
                if (mounted) setLoading(false);
            }
        })();

        return () => {
            mounted = false;
        };
    }, [activeScene, refreshToken, setCueSmoothMs, setCues, t]);

    useEffect(() => {
        setChannelsById((prev) => {
            const next: Record<string, string> = {};
            for (const device of treeDevices) {
                const id = String(device.id);
                const existing = prev[id] ?? initialChannelDigits(getAssignedChannel(device));
                next[id] = formatChannel(existing);
            }
            return next;
        });
    }, [treeDevices]);

    useEffect(() => {
        const handleExternalUpdate = (event: CustomEvent) => {
            const deviceId = String(event?.detail?.deviceId ?? "");
            if (!deviceId) return;
            const { channel } = event.detail || {};
            if (channel === undefined) return;
            const digits = sanitizeChannelDigits(String(channel ?? ""));
            const formatted = formatChannel(digits);
            setChannelsById((prev) => ({ ...prev, [deviceId]: formatted }));
            if (selectedTreeIds.includes(deviceId)) {
                setChannelInput(digits);
            }
        };
        // @ts-ignore CustomEvent typing
        window.addEventListener("dmx-device-updated", handleExternalUpdate as EventListener);
        return () => {
            // @ts-ignore
            window.removeEventListener("dmx-device-updated", handleExternalUpdate as EventListener);
        };
    }, [selectedTreeIds]);

    const updateSelectedChannels = useCallback(
        async (digits: string, ids: string[] = selectedTreeIds) => {
            if (!activeScene) return;
            const targetIds = ids.filter((id) => treeDeviceIds.has(id) && id !== "root");
            if (!targetIds.length) return;
            const formatted = formatChannel(digits);
            setChannelsById((prev) => {
                const next = { ...prev };
                let changed = false;
                for (const id of targetIds) {
                    if (next[id] !== formatted) {
                        next[id] = formatted;
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
            const channelNumber = Number(formatted);
            if (!Number.isFinite(channelNumber)) return;
            const payloads = targetIds
                .map((id) => ({
                    path: activeScene,
                    deviceId: id,
                    channel: channelNumber,
                }));
            if (!payloads.length) return;
            const api = (window as any).nevealdj;
            if (!api?.setLightingDeviceChannel) {
                notifyError(t("lighting.error.apiUnavailable"), "lighting");
                return;
            }
            const results = await Promise.allSettled(
                payloads.map((p) => api.setLightingDeviceChannel(p)),
            );
            const failedIds: string[] = [];
            results.forEach((result, index) => {
                const payload = payloads[index];
                if (!payload) return;
                if (result.status === "fulfilled") {
                    window.dispatchEvent(
                        new CustomEvent("dmx-device-updated", {
                            detail: { deviceId: payload.deviceId, channel: payload.channel },
                        }),
                    );
                } else {
                    failedIds.push(payload.deviceId);
                    console.warn("Failed to persist channel", result.reason);
                }
            });
            if (failedIds.length) {
                notifyError(t("lighting.error.channelSaveSomeFailed"), "lighting");
                setChannelsById((prev) => {
                    const next = { ...prev };
                    failedIds.forEach((id) => {
                        const device = devices.find((d) => String(d.id) === id);
                        const fallback = device
                            ? formatChannel(initialChannelDigits(getAssignedChannel(device)))
                            : prev[id];
                        if (fallback !== undefined) {
                            next[id] = fallback;
                        }
                    });
                    return next;
                });
            }
        },
        [activeScene, devices, selectedTreeIds, t, treeDeviceIds],
    );

    const handleContextMenu = useCallback(
        (event: ReactMouseEvent<HTMLDivElement>) => {
            const target = event.target as HTMLElement | null;
            const nodeEl = target?.closest?.("[data-tree-node-id]") as HTMLElement | null;
            const rawId = nodeEl?.getAttribute("data-tree-node-id");
            const deviceId = rawId && rawId !== "root" ? String(rawId) : null;
            event.preventDefault();
            event.stopPropagation();
            let selectionIds = selectedDeviceIds;
            if (deviceId) {
                const treeSelected = selectedDeviceIds.filter((id) => treeDeviceIds.has(String(id)));
                const nonTreeSelected = selectedDeviceIds.filter(
                    (id) => !treeDeviceIds.has(String(id)),
                );
                const alreadySelected = treeSelected.includes(deviceId);
                let nextTree = treeSelected;
                if (event.shiftKey) {
                    if (!alreadySelected) nextTree = [...treeSelected, deviceId];
                } else if (!alreadySelected) {
                    nextTree = [deviceId];
                }
                const merged = Array.from(new Set([...nonTreeSelected, ...nextTree]));
                selectionIds = merged;
                if (
                    merged.length !== selectedDeviceIds.length ||
                    merged.some((id, index) => id !== selectedDeviceIds[index])
                ) {
                    setSelectedDeviceIds(merged);
                    setChannelInput("");
                }
                setActiveDeviceId(deviceId);
            }
            window.dispatchEvent(
                new CustomEvent("lighting:context-menu", {
                    detail: {
                        source: "tree",
                        deviceId,
                        x: event.clientX,
                        y: event.clientY,
                        shiftKey: event.shiftKey,
                        selectionIds,
                    },
                }),
            );
        },
        [selectedDeviceIds, setActiveDeviceId, setChannelInput, setSelectedDeviceIds, treeDeviceIds],
    );

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (!selectedTreeIds.length) return;
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
                return;
            }
            const key = event.key;
            let nextRaw: string | null = null;
            // Ensure focus is within the tree
            if (!(internalTreeRef.current as any)?.listEl?.current?.contains(document.activeElement))
                return;
            if (/^[0-9]$/.test(key) && parseInt(channelInput + key) < 1000) {
                nextRaw = sanitizeChannelDigits((channelInput + key).slice(-3));
            } else if (key === "Backspace") {
                nextRaw = channelInput.slice(0, -1);
            } else {
                return;
            }
            event.preventDefault();
            setChannelInput(nextRaw);
            void updateSelectedChannels(nextRaw, selectedTreeIds);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [activeScene, channelInput, selectedTreeIds, updateSelectedChannels]);

    if (!activeScene) {
        return null;
    }

    if (loading) {
        return <p className="text-xs text-gray-500">{t("lighting.devices.loading")}</p>;
    }

    if (error) {
        return <p className="text-xs text-red-400">{error}</p>;
    }

    const treeData = [
        {
            name: sceneTitle,
            id: "root",
            children: [...treeDevices].sort((a, b) => {
                const aIndex = Number.isFinite(a.positionIndex) ? a.positionIndex : Number.POSITIVE_INFINITY;
                const bIndex = Number.isFinite(b.positionIndex) ? b.positionIndex : Number.POSITIVE_INFINITY;
                if (aIndex === bIndex) {
                    return String(a.name ?? "").localeCompare(String(b.name ?? ""));
                }
                return aIndex - bIndex;
            }),
            icon: "pi pi-sliders-v",
            open: true,
        },
    ];

    const renderNode = (nodeProps: NodeRendererProps<Device>) => {
        const rawId = nodeProps?.node?.data?.id;
        const id = rawId == null ? "" : String(rawId);
        const channelDigits =
            channelsById[id] ?? formatChannel(initialChannelDigits(getAssignedChannel(nodeProps?.node?.data)));
        return (
            <Node
                {...nodeProps}
                channelDigits={channelDigits}
                placeholder={channelPlaceholder}
            />
        );
    };

    return (
        <div
            ref={containerRef}
            data-lighting-tree
            className="p-1 h-full overflow-auto"
            onContextMenu={handleContextMenu}
        >
            <Tree
                ref={internalTreeRef}
                data={treeData}
                openByDefault
                disableDrag={(data) => data?.id === "root"}
                disableDrop={({ parentNode }) => parentNode?.data?.id !== "root"}
                onToggle={(id) => {
                    if (id === "root") {
                        return false;
                    }
                }}
                onSelect={(nodes) => {
                    const ids = (nodes ?? [])
                        .map((n) => String(n?.data?.id ?? ""))
                        .filter((id) => id && id !== "root");
                    const nonTreeSelected = selectedDeviceIds.filter(
                        (id) => !treeDeviceIds.has(String(id)),
                    );
                    const merged = Array.from(new Set([...nonTreeSelected, ...ids]));
                    setSelectedDeviceIds(merged);
                    setChannelInput("");
                    const first = ids[0] ?? null;
                    setActiveDeviceId(first);
                }}
                height={containerHeight || 0}
                width="100%"
                className="h-full"
            >
                {renderNode}
            </Tree>
        </div>
    );
}

export default DMXDevicesList;
