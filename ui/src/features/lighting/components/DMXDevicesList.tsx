import { Tree, type NodeRendererProps, type TreeApi } from "react-arborist";
import { useDragDropManager } from "react-dnd";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useLightingContext, type DeviceFolderEntry, type SceneCueEntry } from "../context/LightingContext";
import type { RefObject } from "react";
import { notifyError } from "../../../shared/utils/notifications";
import type Device from "../workspace/devices/Device";
import { DEFAULT_TRUSS_WIDTH_PX, MOVE_STEP_PX } from "../workspace/constants";
import { normalizeSceneDeviceTypes, type DeviceTypeEntry } from "../workspace/devices/deviceTypes";
import { useI18n } from "../../../i18n";
import { nextId } from "../workspace/helpers";

type FolderNode = {
    id: string;
    name: string;
    kind: "folder";
    parentId?: string | null;
    position?: number;
    children?: TreeItem[];
};

type RootNode = {
    id: "root";
    name: string;
    kind: "root";
    children: TreeItem[];
    open?: boolean;
};

type TreeItem = Device | FolderNode | RootNode;

type Props = {
    refreshToken?: number;
    treeRef?: RefObject<TreeApi<TreeItem>>;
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
        const folderIdRaw = raw?.folder_id ?? raw?.folderId ?? null;
        const folderId =
            typeof folderIdRaw === "string" && folderIdRaw.trim() ? folderIdRaw.trim() : undefined;
        const enabled =
            raw?.enabled === undefined || raw?.enabled === null ? true : Boolean(raw.enabled);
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
            enabled,
            channels,
            assigned_channel:
                item?.assigned_channel !== undefined ? item.assigned_channel : item?.assignedChannel ?? null,
            position,
            positionIndex,
            folder_id: folderId,
            folderId,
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
            const timelineRaw = raw?.timeline ?? raw?.timelineCue ?? raw?.timeline_cue;
            let timeline = undefined;
            if (timelineRaw && typeof timelineRaw === "object") {
                const actions = Array.isArray(timelineRaw?.actions)
                    ? timelineRaw.actions
                        .map((action: any) => ({
                            id: String(action?.id ?? ""),
                            start: Number(action?.start),
                            end: Number(action?.end),
                            effectId: String(action?.effectId ?? action?.effect_id ?? "record_point"),
                        }))
                        .filter((action: any) => action.id && Number.isFinite(action.start) && Number.isFinite(action.end))
                    : [];
                const records = Array.isArray(timelineRaw?.records)
                    ? timelineRaw.records
                        .map((record: any) => ({
                            time: Number(record?.time),
                            deviceId: String(record?.deviceId ?? record?.device_id ?? ""),
                            channelId: String(record?.channelId ?? record?.channel_id ?? ""),
                            value: Number(record?.value),
                            actionId: String(record?.actionId ?? record?.action_id ?? ""),
                        }))
                        .filter(
                            (record: any) =>
                                Number.isFinite(record.time) &&
                                record.deviceId &&
                                record.channelId &&
                                Number.isFinite(record.value) &&
                                record.actionId,
                        )
                    : [];
                const automationRaw = timelineRaw?.automation;
                const automation: Record<string, Array<{ id: string; x: number; y: number }>> = {};
                if (automationRaw && typeof automationRaw === "object") {
                    Object.entries(automationRaw).forEach(([key, points]) => {
                        if (!Array.isArray(points)) return;
                        const normalized = points
                            .map((point: any) => ({
                                id: String(point?.id ?? ""),
                                x: Number(point?.x),
                                y: Number(point?.y),
                            }))
                            .filter((point) => point.id && Number.isFinite(point.x) && Number.isFinite(point.y));
                        if (normalized.length) {
                            automation[key] = normalized;
                        }
                    });
                }
                const endTimeRaw = Number(timelineRaw?.endTime ?? timelineRaw?.end_time);
                const endTimeCandidates = [
                    Number.isFinite(endTimeRaw) ? endTimeRaw : 0,
                    ...actions.map((action) => action.end),
                    ...records.map((record) => record.time),
                ];
                const endTime = Math.max(0, ...endTimeCandidates);
                const loop = typeof timelineRaw?.loop === "boolean" ? timelineRaw.loop : false;
                if (actions.length && records.length) {
                    timeline = { actions, records, automation, endTime, loop };
                }
            }
            return { id, name, channels, dmx, timeline };
        })
        .filter((cue) => cue.id);
};

const normalizeDeviceFolders = (input: any[]): DeviceFolderEntry[] => {
    if (!Array.isArray(input)) return [];
    return input
        .map((raw, idx) => {
            const id = typeof raw?.id === "string" && raw.id.trim() ? raw.id.trim() : `folder-${idx}`;
            const name =
                typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim() : `Folder ${idx + 1}`;
            const parentIdRaw = raw?.parent_id ?? raw?.parentId ?? null;
            const parentId =
                typeof parentIdRaw === "string" && parentIdRaw.trim() ? parentIdRaw.trim() : null;
            const positionRaw = raw?.position ?? raw?.positionIndex;
            const position = Number.isFinite(Number(positionRaw)) ? Number(positionRaw) : undefined;
            return {
                id,
                name,
                parentId,
                position,
            };
        })
        .filter((folder) => folder.id && folder.name);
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

const getDeviceFolderId = (device: any): string | null => {
    if (!device) return null;
    const raw = device.folder_id ?? device.folderId ?? device.folder;
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    return trimmed ? trimmed : null;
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

const isFolderNode = (node: any): node is FolderNode => node?.kind === "folder";
const isRootNode = (node: any): node is RootNode => node?.kind === "root" || node?.id === "root";

function Node({ node, style, dragHandle, channelDigits, placeholder }: NodeRendererProps<TreeItem> & NodeExtras) {
    const isRoot = isRootNode(node.data);
    const isFolder = isFolderNode(node.data);
    const isDevice = !isRoot && !isFolder;
    const isSelected = node.isSelected;
    const inputRef = useRef<HTMLInputElement>(null);
    const nameInputRef = useRef<HTMLInputElement>(null);
    const dragRef = isRoot ? undefined : dragHandle;
    const areAllSelected = (nodes: Array<any>): boolean => {
        if (!nodes.length) return false;
        return nodes.every((child) => {
            if (child.isSelected) return true;
            if (Array.isArray(child.children) && child.children.length) {
                return areAllSelected(child.children);
            }
            return false;
        });
    };
    const folderSelected = isFolder && Array.isArray(node.children) && areAllSelected(node.children);
    const highlight = isSelected || folderSelected;

    useEffect(() => {
        if (!isDevice) return;
        if (!inputRef.current) return;
        const displayChannel = (channelDigits || "").padStart(3, "0");
        const nextPos = displayChannel.length;
        inputRef.current.setSelectionRange(nextPos, nextPos);
    }, [channelDigits, isDevice]);

    useEffect(() => {
        if (!node.isEditing) return;
        const input = nameInputRef.current;
        if (!input) return;
        input.focus();
        input.select();
    }, [node.isEditing]);

    const displayChannel = (channelDigits || "").padStart(3, "0");
    const nameField = node.isEditing ? (
        <input
            ref={nameInputRef}
            defaultValue={node.data?.name ?? ""}
            className="border-0 bg-transparent outline-none p-0 m-0 text-inherit font-inherit tracking-inherit leading-inherit"
            size={Math.max(1, String(node.data?.name ?? "").length)}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
                if (event.key === "Escape") {
                    event.preventDefault();
                    node.reset();
                }
                if (event.key === "Enter") {
                    event.preventDefault();
                    const value = nameInputRef.current?.value ?? "";
                    node.submit(value);
                }
            }}
            onBlur={() => node.reset()}
        />
    ) : (
        <span>{node.data?.name ?? ""}</span>
    );
    return (
        <div
            style={{
                ...style,
                backgroundColor: highlight ? "var(--color-gray-900)" : undefined,
                color: isDevice ? (node.data.enabled ? undefined : "var(--color-gray-500)") : undefined,
            }}
            ref={dragRef}
            onClick={node.handleClick}
            onDoubleClick={(event) => {
                if (!isFolder) return;
                event.preventDefault();
                node.toggle();
            }}
            data-tree-node-id={node.data.id}
            data-tree-node-kind={isFolder ? "folder" : isRoot ? "root" : "device"}
            data-selected={highlight ? "true" : undefined}
            tabIndex={isRoot ? -1 : 0}
            className="cursor-pointer"
        >
            {isRoot ?
                <b className="px-1">
                    {node.data.name}
                </b>
                : isFolder ? (
                    <div className="px-1 flex items-center gap-1 text-gray-300">
                        <i
                            className={`pi ${node.isOpen ? "pi-folder-open" : "pi-folder"} text-gray-500 cursor-pointer`}
                            onClick={(event) => {
                                event.stopPropagation();
                                node.toggle();
                            }}
                        ></i>
                        {nameField}
                    </div>
                ) : (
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
                        {nameField}
                    </>
                )
            }
        </div>
    );
}


// devices and selectedDeviceIds are managed inside the component (hooks must not run at module scope)

function DMXDevicesList({ refreshToken = 0, treeRef }: Props) {
    const internalTreeRef = treeRef ?? useRef<TreeApi<TreeItem>>(null);
    const dndManager = useDragDropManager();
    const { t } = useI18n();
    const {
        devices,
        setDevices,
        setDeviceTypes,
        deviceFolders,
        setDeviceFolders,
        configScenePath,
        selectedScene,
        scenes,
        sceneName,
        setSceneName,
        selectedDeviceIds,
        setSelectedDeviceIds,
        activeDeviceId,
        setActiveDeviceId,
        setCues,
        setCueSmoothMs,
        setSceneLayoutUnit,
        setSceneLoadedPath,
    } = useLightingContext();
    const containerRef = useRef<HTMLDivElement>(null);
    const activeScene =
        configScenePath ?? (selectedScene && selectedScene !== "none" ? selectedScene : null);
    const [sceneTitleOverride, setSceneTitleOverride] = useState<string | null>(null);
    const sceneTitle = useMemo(() => {
        if (sceneName && sceneName.trim()) return sceneName.trim();
        if (sceneTitleOverride && sceneTitleOverride.trim()) return sceneTitleOverride.trim();
        if (activeScene) {
            const meta = scenes.find((scene) => scene.path === activeScene);
            if (meta?.name && meta.name.trim()) return meta.name.trim();
        }
        if (!activeScene) return t("lighting.scene.defaultName");
        const file = activeScene.split(/[\\/]/).pop();
        return file || t("lighting.scene.defaultName");
    }, [activeScene, sceneName, sceneTitleOverride, scenes, t]);
    const [channelsById, setChannelsById] = useState<Record<string, string>>({});
    const lastDevicesKeyRef = useRef<string>("");
    const [channelInput, setChannelInput] = useState<string>("");
    const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>([]);
    const [dndRootElement, setDndRootElement] = useState<HTMLElement | null>(null);
    const [treeHeight, setTreeHeight] = useState<number>(300);
    const channelPlaceholder = t("lighting.placeholder.channel");
    const treeDevices = useMemo(() => devices.filter(isTreeDevice), [devices]);
    const treeDeviceIds = useMemo(
        () => new Set(treeDevices.map((device) => String(device.id))),
        [treeDevices],
    );
    const folderIdSet = useMemo(() => {
        const ids = new Set<string>();
        deviceFolders.forEach((folder) => {
            const id = String(folder?.id ?? "").trim();
            if (id) ids.add(id);
        });
        return ids;
    }, [deviceFolders]);
    const selectedTreeIds = useMemo(
        () => selectedDeviceIds.map((id) => String(id)).filter((id) => treeDeviceIds.has(id)),
        [selectedDeviceIds, treeDeviceIds],
    );

    useEffect(() => {
        if (!containerRef.current) return;
        setDndRootElement(containerRef.current);
    }, []);

    const fallbackLoadedSceneRef = useRef<string | null>(null);
    const fallbackLoadingRef = useRef<boolean>(false);

    useEffect(() => {
        if (!activeScene) {
            fallbackLoadedSceneRef.current = null;
            return;
        }
        if (devices.length || treeDevices.length) {
            fallbackLoadedSceneRef.current = activeScene;
            return;
        }
        if (fallbackLoadingRef.current || fallbackLoadedSceneRef.current === activeScene) return;
        const api = (window as any).nevealdj;
        if (!api?.readLightingScene) return;
        fallbackLoadingRef.current = true;
        let mounted = true;
        (async () => {
            try {
                const scene = await api.readLightingScene(activeScene);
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
                const folders = normalizeDeviceFolders(
                    Array.isArray(scene?.device_folders)
                        ? scene.device_folders
                        : Array.isArray(scene?.deviceFolders)
                            ? scene.deviceFolders
                            : [],
                );
                const cues = normalizeCues(Array.isArray(scene?.cues) ? scene.cues : []);
                const smoothRaw = scene?.cue_smooth_ms ?? scene?.cueSmoothMs ?? scene?.cueSmooth;
                const smoothMs = Number(smoothRaw);
                const layoutUnit =
                    typeof scene?.layout_unit === "string"
                        ? scene.layout_unit
                        : typeof scene?.layoutUnit === "string"
                            ? scene.layoutUnit
                            : null;
                const nextName =
                    typeof scene?.name === "string" && scene.name.trim() ? scene.name.trim() : null;
                setDevices([...decorations, ...list]);
                setDeviceTypes(normalizedTypes);
                setDeviceFolders(folders);
                setCues(cues);
                setCueSmoothMs(Number.isFinite(smoothMs) ? Math.max(0, Math.round(smoothMs)) : 0);
                setSceneLayoutUnit(layoutUnit);
                setSceneLoadedPath(activeScene);
                setSceneName(nextName);
            } catch (err) {
                // ignore; LightingSceneSync will handle if available
            } finally {
                if (mounted) {
                    fallbackLoadedSceneRef.current = activeScene;
                    fallbackLoadingRef.current = false;
                }
            }
        })();
        return () => {
            mounted = false;
        };
    }, [
        activeScene,
        devices.length,
        treeDevices.length,
        setCueSmoothMs,
        setCues,
        setDeviceFolders,
        setDeviceTypes,
        setDevices,
        setSceneLayoutUnit,
        setSceneLoadedPath,
        setSceneName,
        t,
    ]);

    useEffect(() => {
        if (!activeScene) {
            setSceneTitleOverride(null);
            return;
        }
        if (sceneName && sceneName.trim()) {
            setSceneTitleOverride(null);
            return;
        }
        let mounted = true;
        (async () => {
            try {
                const scene = await (window as any).nevealdj?.readLightingScene?.(activeScene);
                if (!mounted) return;
                const name =
                    typeof scene?.name === "string" && scene.name.trim() ? scene.name.trim() : null;
                setSceneTitleOverride(name);
            } catch (err) {
                if (!mounted) return;
                setSceneTitleOverride(null);
            }
        })();
        return () => {
            mounted = false;
        };
    }, [activeScene, sceneName]);

    useEffect(() => {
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
                setTreeHeight((prev) => {
                    if (next <= 0) return prev;
                    return prev === next ? prev : next;
                });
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
        if (typeof window === "undefined") return;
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

    useEffect(() => {
        setSelectedFolderIds((prev) => {
            const next = prev.filter((id) => folderIdSet.has(id));
            if (next.length === prev.length && next.every((id, idx) => id === prev[idx])) {
                return prev;
            }
            return next;
        });
    }, [folderIdSet]);

    // palette-created is handled by DevicesScenesProvider; selection handled here via Tree onSelect

    useEffect(() => {
        const key = treeDevices
            .map((device) => `${String(device.id)}:${String(getAssignedChannel(device) ?? "")}`)
            .join("|");
        if (key === lastDevicesKeyRef.current) return;
        lastDevicesKeyRef.current = key;
        setChannelsById((prev) => {
            const next: Record<string, string> = {};
            let changed = false;
            for (const device of treeDevices) {
                const id = String(device.id);
                const existing = prev[id] ?? initialChannelDigits(getAssignedChannel(device));
                const formatted = formatChannel(existing);
                next[id] = formatted;
                if (prev[id] !== formatted) changed = true;
            }
            if (!changed && Object.keys(prev).length === Object.keys(next).length) {
                return prev;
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

    const persistDeviceFolders = useCallback(
        async (folders: DeviceFolderEntry[]) => {
            if (!activeScene) return;
            const api = (window as any).nevealdj;
            if (!api?.setLightingDeviceFolders) {
                notifyError(t("lighting.error.apiUnavailable"), "lighting");
                return;
            }
            try {
                await api.setLightingDeviceFolders({ path: activeScene, deviceFolders: folders });
            } catch (err) {
                console.warn("[DMXDevicesList] failed to persist device folders", err);
                notifyError(t("lighting.error.foldersSaveFailed", "Could not save folders."), "lighting");
            }
        },
        [activeScene, t],
    );

    const assignFolderToDevices = useCallback(
        async (folderId: string, deviceIds: string[]) => {
            if (!activeScene || !deviceIds.length) return;
            setDevices((prev) =>
                prev.map((device: any) => {
                    const id = String(device?.id ?? "");
                    if (!deviceIds.includes(id)) return device;
                    if (device && typeof device.render === "function") {
                        device.folder_id = folderId;
                        device.folderId = folderId;
                        return device;
                    }
                    return { ...device, folder_id: folderId, folderId };
                }),
            );
            const api = (window as any).nevealdj;
            if (!api?.setLightingDeviceMeta) {
                notifyError(t("lighting.error.apiUnavailable"), "lighting");
                return;
            }
            const results = await Promise.allSettled(
                deviceIds.map((id) =>
                    api.setLightingDeviceMeta({ path: activeScene, deviceId: id, folderId }),
                ),
            );
            const failed = results.some((res) => res.status === "rejected");
            if (failed) {
                notifyError(t("lighting.error.foldersSaveFailed", "Could not save folders."), "lighting");
            }
        },
        [activeScene, setDevices, t],
    );

    const handleCreateFolder = useCallback(async () => {
        if (!activeScene) return;
        const baseTemplate = t("lighting.folders.defaultName", "Folder {index}");
        const existingNames = new Set(deviceFolders.map((folder) => folder.name));
        let index = deviceFolders.length + 1;
        let name = baseTemplate.replace("{index}", String(index));
        while (existingNames.has(name)) {
            index += 1;
            name = baseTemplate.replace("{index}", String(index));
        }
        const nextFolder: DeviceFolderEntry = {
            id: String(nextId()),
            name,
            position: deviceFolders.length,
        };
        const nextFolders = [...deviceFolders, nextFolder];
        setDeviceFolders(nextFolders);
        await persistDeviceFolders(nextFolders);
        if (selectedTreeIds.length) {
            await assignFolderToDevices(nextFolder.id, selectedTreeIds);
        }
    }, [
        activeScene,
        assignFolderToDevices,
        deviceFolders,
        persistDeviceFolders,
        selectedTreeIds,
        setDeviceFolders,
        t,
    ]);

    const handleRename = useCallback(
        async ({ id, name, node }: { id: string; name: string; node: any }) => {
            const trimmed = String(name ?? "").trim();
            if (!trimmed) {
                node?.reset?.();
                return;
            }
            if (!activeScene) {
                notifyError(t("lighting.error.noSceneActive"), "lighting");
                node?.reset?.();
                return;
            }
            const data = node?.data as any;
            if (isRootNode(data)) {
                node?.reset?.();
                return;
            }
            if (isFolderNode(data)) {
                const nextFolders = deviceFolders.map((folder) => {
                    if (String(folder?.id ?? "") !== String(id)) return folder;
                    return { ...folder, name: trimmed };
                });
                setDeviceFolders(nextFolders);
                await persistDeviceFolders(nextFolders);
                return;
            }
            setDevices((prev) =>
                prev.map((device: any) => {
                    const devId = String(device?.id ?? "");
                    if (devId !== String(id)) return device;
                    if (device && typeof device.render === "function") {
                        device.name = trimmed;
                        return device;
                    }
                    return { ...device, name: trimmed };
                }),
            );
            const api = (window as any).nevealdj;
            if (!api?.setLightingDeviceMeta) {
                notifyError(t("lighting.error.apiUnavailable"), "lighting");
                return;
            }
            try {
                await api.setLightingDeviceMeta({
                    path: activeScene,
                    deviceId: String(id),
                    name: trimmed,
                });
            } catch (err) {
                console.warn("[DMXDevicesList] failed to rename device", err);
                notifyError(t("lighting.error.deviceRenameFailed", "Could not rename device."), "lighting");
            }
        },
        [activeScene, deviceFolders, persistDeviceFolders, setDeviceFolders, setDevices, t],
    );

    useEffect(() => {
        const handleRenameRequest = (event: Event) => {
            const detail = (event as CustomEvent<{ id?: string | null }>).detail;
            const id = String(detail?.id ?? "");
            if (!id) return;
            internalTreeRef.current?.edit(id);
        };
        window.addEventListener("lighting:rename-node", handleRenameRequest as EventListener);
        return () =>
            window.removeEventListener("lighting:rename-node", handleRenameRequest as EventListener);
    }, []);

    useEffect(() => {
        const handler = () => {
            void handleCreateFolder();
        };
        window.addEventListener("lighting:create-folder", handler as EventListener);
        return () => window.removeEventListener("lighting:create-folder", handler as EventListener);
    }, [handleCreateFolder]);

    const handleContextMenu = useCallback(
        (event: ReactMouseEvent<HTMLDivElement>) => {
            const target = event.target as HTMLElement | null;
            const nodeEl = target?.closest?.("[data-tree-node-id]") as HTMLElement | null;
            const rawId = nodeEl?.getAttribute("data-tree-node-id");
            const nodeKind = nodeEl?.getAttribute("data-tree-node-kind");
            const nodeId = rawId && rawId !== "root" ? String(rawId) : null;
            const folderId = nodeKind === "folder" ? nodeId : null;
            const deviceId = folderId ? null : nodeId;
            event.preventDefault();
            event.stopPropagation();
            let selectionIds = selectedDeviceIds;
            if (folderId) {
                if (
                    selectedFolderIds.length !== 1 ||
                    selectedFolderIds[0] !== folderId
                ) {
                    setSelectedFolderIds([folderId]);
                }
                setActiveDeviceId(null);
                selectionIds = [];
            } else if (deviceId) {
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
                        folderId,
                        x: event.clientX,
                        y: event.clientY,
                        shiftKey: event.shiftKey,
                        selectionIds,
                    },
                }),
            );
        },
        [
            selectedDeviceIds,
            selectedFolderIds,
            setActiveDeviceId,
            setChannelInput,
            setSelectedDeviceIds,
            setSelectedFolderIds,
            treeDeviceIds,
        ],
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

    const treeData = useMemo<RootNode[]>(() => {
        if (!activeScene) return [];
        const sortDevices = (a: any, b: any) => {
            const aIndex = Number.isFinite(a.positionIndex) ? a.positionIndex : Number.POSITIVE_INFINITY;
            const bIndex = Number.isFinite(b.positionIndex) ? b.positionIndex : Number.POSITIVE_INFINITY;
            if (aIndex === bIndex) {
                return String(a.name ?? "").localeCompare(String(b.name ?? ""));
            }
            return aIndex - bIndex;
        };
        const sortFolders = (a: FolderNode, b: FolderNode) => {
            const aIndex = Number.isFinite(a.position) ? (a.position as number) : Number.POSITIVE_INFINITY;
            const bIndex = Number.isFinite(b.position) ? (b.position as number) : Number.POSITIVE_INFINITY;
            if (aIndex === bIndex) {
                return a.name.localeCompare(b.name);
            }
            return aIndex - bIndex;
        };
        const folderMap = new Map<string, FolderNode>();
        deviceFolders.forEach((folder, idx) => {
            const id = String(folder.id ?? "").trim();
            if (!id) return;
            folderMap.set(id, {
                id,
                name: folder.name ?? `Folder ${idx + 1}`,
                kind: "folder",
                parentId: folder.parentId ?? null,
                position: folder.position,
                children: [],
            });
        });

        const rootChildren: TreeItem[] = [];
        const ungrouped: Device[] = [];
        treeDevices.forEach((device) => {
            const folderId = getDeviceFolderId(device);
            if (folderId && folderMap.has(folderId)) {
                const node = folderMap.get(folderId);
                node?.children?.push(device);
            } else {
                ungrouped.push(device);
            }
        });

        const folderNodes = Array.from(folderMap.values()).map((folder) => {
            const children = (folder.children ?? []).sort(sortDevices);
            return { ...folder, children };
        });

        folderNodes.sort(sortFolders);
        ungrouped.sort(sortDevices);
        rootChildren.push(...folderNodes, ...ungrouped);

        return [
            {
                name: sceneTitle,
                id: "root",
                kind: "root",
                children: rootChildren,
                open: true,
            },
        ];
    }, [activeScene, deviceFolders, sceneTitle, treeDevices]);

    const handleToggle = useCallback((id: string) => {
        if (id === "root") {
            return false;
        }
    }, []);

    const handleSelect = useCallback(
        (nodes: Array<any>) => {
            const ids: string[] = [];
            const seen = new Set<string>();
            const folderIds: string[] = [];
            const pushId = (value: unknown) => {
                const id = String(value ?? "");
                if (!id || id === "root") return;
                if (!treeDeviceIds.has(id)) return;
                if (seen.has(id)) return;
                seen.add(id);
                ids.push(id);
            };
            const collectFromNode = (node: any) => {
                if (!node) return;
                const data = node?.data as any;
                if (data && isFolderNode(data)) {
                    const folderId = String(data.id ?? "").trim();
                    if (folderId) folderIds.push(folderId);
                }
                if (data && !isFolderNode(data) && !isRootNode(data)) {
                    pushId(data.id);
                    return;
                }
                const children = Array.isArray(node?.children) ? node.children : [];
                children.forEach((child: any) => collectFromNode(child));
            };
            (nodes ?? []).forEach((node) => collectFromNode(node));
            const nextIds = [...ids].sort();
            const nextFolderIds = [...folderIds].sort();
            const nonTreeSelected = selectedDeviceIds
                .filter((id) => !treeDeviceIds.has(String(id)))
                .sort();
            const merged = Array.from(new Set([...nonTreeSelected, ...nextIds]));
            const isSame =
                merged.length === selectedDeviceIds.length &&
                merged.every((id, index) => id === selectedDeviceIds[index]);
            if (!isSame) {
                setSelectedDeviceIds(merged);
                setChannelInput("");
            }
            if (nextFolderIds.length || selectedFolderIds.length) {
                const uniqueFolders = Array.from(new Set(nextFolderIds));
                const foldersSame =
                    uniqueFolders.length === selectedFolderIds.length &&
                    uniqueFolders.every((id, index) => id === selectedFolderIds[index]);
                if (!foldersSame) {
                    setSelectedFolderIds(uniqueFolders);
                }
            }
            const first = nextIds[0] ?? null;
            if (first !== activeDeviceId) {
                setActiveDeviceId(first);
            }
        },
        [
            activeDeviceId,
            selectedDeviceIds,
            selectedFolderIds,
            setActiveDeviceId,
            setChannelInput,
            setSelectedDeviceIds,
            setSelectedFolderIds,
            treeDeviceIds,
        ],
    );

    const disableDrag = useCallback((data: any) => {
        if (!data) return true;
        if (isRootNode(data)) return true;
        if (isFolderNode(data)) return true;
        return false;
    }, []);
    const disableDrop = useCallback(
        ({ parentNode }: { parentNode?: any }) => {
            if (!parentNode) return false;
            if (parentNode.isRoot) return false;
            if (parentNode.id === "__REACT_ARBORIST_INTERNAL_ROOT__") return false;
            if (isRootNode(parentNode.data)) return false;
            if (isFolderNode(parentNode.data)) return false;
            return true;
        },
        [],
    );

    const renderNode = useCallback((nodeProps: NodeRendererProps<TreeItem>) => {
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
    }, [channelPlaceholder, channelsById]);

    const handleMove = useCallback(
        async ({
            dragIds,
            parentId,
            parentNode,
            index,
        }: {
            dragIds: string[];
            parentId: string | null;
            parentNode: any;
            index: number;
        }) => {
            if (!activeScene) return;
            const movedIds = (dragIds ?? []).map((id) => String(id)).filter((id) => treeDeviceIds.has(id));
            if (!movedIds.length) return;
            const parentData = parentNode?.data;
            const isFolderTarget = parentData && isFolderNode(parentData);
            const isRootTarget =
                !parentId ||
                parentId === "root" ||
                parentNode?.isRoot ||
                parentNode?.id === "__REACT_ARBORIST_INTERNAL_ROOT__" ||
                isRootNode(parentData);
            const targetFolderId = isFolderTarget ? String(parentData.id) : null;

            setDevices((prev) => {
                const movedSet = new Set(movedIds);
                const next = prev.map((device: any) => {
                    const id = String(device?.id ?? "");
                    if (!movedSet.has(id)) return device;
                    const nextFolder = isRootTarget ? undefined : targetFolderId ?? undefined;
                    if (device && typeof device.render === "function") {
                        device.folder_id = nextFolder;
                        device.folderId = nextFolder;
                        return device;
                    }
                    return { ...device, folder_id: nextFolder, folderId: nextFolder };
                });

                const containerId = isRootTarget ? null : targetFolderId;
                const containerDevices = next.filter(
                    (device: any) =>
                        isTreeDevice(device) &&
                        (getDeviceFolderId(device) ?? null) === containerId,
                );
                const remaining = containerDevices.filter(
                    (device: any) => !movedSet.has(String(device?.id ?? "")),
                );
                const insertAt = Math.max(0, Math.min(Number(index) || 0, remaining.length));
                const movedDevices = movedIds
                    .map((id) => containerDevices.find((device: any) => String(device?.id ?? "") === id))
                    .filter(Boolean);
                const ordered = [
                    ...remaining.slice(0, insertAt),
                    ...movedDevices,
                    ...remaining.slice(insertAt),
                ];
                const orderMap = new Map<string, number>();
                ordered.forEach((device: any, idx: number) => {
                    orderMap.set(String(device?.id ?? ""), idx);
                });

                return next.map((device: any) => {
                    const id = String(device?.id ?? "");
                    if (!orderMap.has(id)) return device;
                    const positionIndex = orderMap.get(id);
                    if (device && typeof device.render === "function") {
                        device.positionIndex = positionIndex;
                        return device;
                    }
                    return { ...device, positionIndex };
                });
            });

            const api = (window as any).nevealdj;
            if (!api?.setLightingDeviceMeta) {
                notifyError(t("lighting.error.apiUnavailable"), "lighting");
                return;
            }
            const folderPayload = isRootTarget ? "" : targetFolderId ?? "";
            const results = await Promise.allSettled(
                movedIds.map((id) =>
                    api.setLightingDeviceMeta({ path: activeScene, deviceId: id, folderId: folderPayload }),
                ),
            );
            if (results.some((res) => res.status === "rejected")) {
                notifyError(t("lighting.error.foldersSaveFailed", "Could not save folders."), "lighting");
            }
        },
        [activeScene, setDevices, t, treeDeviceIds],
    );

    if (!activeScene) {
        return null;
    }
    return (
        <div
            ref={containerRef}
            data-lighting-tree
            className="p-1 h-full overflow-auto relative"
            onContextMenu={handleContextMenu}
        >
            <Tree
                ref={internalTreeRef}
                key={activeScene}
                data={treeData}
                openByDefault
                dndManager={dndManager}
                dndRootElement={dndRootElement ?? undefined}
                disableEdit={(data) => isRootNode(data)}
                disableDrag={disableDrag}
                disableDrop={disableDrop}
                onToggle={handleToggle}
                onSelect={handleSelect}
                onMove={handleMove}
                onRename={handleRename}
                height={treeHeight}
                width="100%"
                className="h-full"
            >
                {renderNode}
            </Tree>
        </div>
    );
}

export default DMXDevicesList;
