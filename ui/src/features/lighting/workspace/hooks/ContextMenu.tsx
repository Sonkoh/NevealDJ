import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { notifyError } from "../../../../shared/utils/notifications";
import { useLightingContext } from "../../context/LightingContext";
import { useWorkspaceViewContext } from "../../context/WorkspaceViewContext";
import { useI18n } from "../../../../i18n";
import { mapClientToContent } from "./Cursor";
import { clamp, nextId } from "../helpers";
import {
    DEFAULT_TRUSS_WIDTH_PX,
    MAX_POS,
    MIN_POS,
    MOVE_STEP_PX,
    PALETTE,
} from "../constants";

type ContextMenuSource = "workspace" | "tree" | "timeline";

type TimelineMenuActions = {
    canCopy?: boolean;
    canCut?: boolean;
    canPaste?: boolean;
    onCopy?: () => void;
    onCut?: () => void;
    onPaste?: () => void;
};

type ContextMenuDetail = {
    source: ContextMenuSource;
    x: number;
    y: number;
    deviceId?: string | null;
    folderId?: string | null;
    shiftKey?: boolean;
    selectionIds?: string[];
    timeline?: TimelineMenuActions;
};

type MenuState = {
    source: ContextMenuSource;
    x: number;
    y: number;
    deviceId: string | null;
    folderId: string | null;
    selectionIds?: string[];
    timeline?: TimelineMenuActions;
};

type ClipboardItem = {
    kind: "device" | "decoration";
    position: { x: number; y: number };
    name?: string;
    label?: string;
    enabled?: boolean;
    assigned_channel?: number | null;
    device_type_id?: string;
    typeId?: string;
    width?: number;
    height?: number;
    rotation?: number;
    beam_height?: number;
    color?: string;
};

type ClipboardState = {
    items: ClipboardItem[];
    origin: { x: number; y: number };
};

const CONTEXT_MENU_EVENT = "lighting:context-menu";

const paletteById = new Map<string, any>();
PALETTE.forEach((Item: any) => {
    const id = String(Item?.ID ?? "").toUpperCase();
    if (id) paletteById.set(id, Item);
});

const isDecorationDevice = (device: any) => {
    if (!device) return false;
    if (device.device === false) return true;
    const type = String(device.ID ?? device.device_type ?? device.deviceType ?? device.type ?? "").toUpperCase();
    return type === "TRUSS" || type === "STAGE";
};

const getDeviceTypeId = (device: any) => {
    const raw = device?.ID ?? device?.device_type ?? device?.deviceType ?? device?.type;
    const id = raw == null ? "" : String(raw);
    return id ? id.toUpperCase() : "";
};

const getDevicePosition = (device: any) => {
    const pos =
        device?.position && typeof device.position === "object"
            ? device.position
            : { x: device?.x, y: device?.y };
    const x = Number(pos?.x);
    const y = Number(pos?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
};

const getDeviceFolderId = (device: any): string | null => {
    if (!device) return null;
    const raw = device.folder_id ?? device.folderId ?? device.folder;
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    return trimmed ? trimmed : null;
};

const normalizeSceneDecorations = (input: any[], fallbackLabel: string): any[] => {
    if (!Array.isArray(input)) return [];
    return input.map((item, index) => {
        const raw = item ?? {};
        const id = String(raw?.id ?? `truss-${index}`);
        const rawType =
            raw?.type ?? raw?.device_type ?? raw?.deviceType ?? raw?.kind ?? "TRUSS";
        const type = String(rawType).trim().toUpperCase() || "TRUSS";
        const label =
            typeof raw?.label === "string" && raw.label.trim()
                ? raw.label.trim()
                : fallbackLabel;
        const x = Number.isFinite(raw?.x) ? raw.x : 50;
        const y = Number.isFinite(raw?.y) ? raw.y : 50;
        const width = Number.isFinite(raw?.width) ? raw.width : DEFAULT_TRUSS_WIDTH_PX;
        const height = Number.isFinite(raw?.height) ? raw.height : undefined;
        const rotation = Number.isFinite(raw?.rotation) ? raw.rotation : 0;
        const color = typeof raw?.color === "string" && raw.color.trim() ? raw.color : undefined;
        return {
            ...raw,
            id,
            name: label,
            label,
            device_type: type,
            position: { x, y },
            width,
            height,
            rotation,
            color,
        };
    });
};

export default function ContextMenu() {
    const { t } = useI18n();
    const {
        devices,
        addDevice,
        setDevices,
        selectedDeviceIds,
        setSelectedDeviceIds,
        setActiveDeviceId,
        configScenePath,
        selectedScene,
        deviceTypes,
        deviceFolders,
        setDeviceFolders,
    } = useLightingContext();
    const { stageRef, pan, zoom } = useWorkspaceViewContext();
    const [menu, setMenu] = useState<MenuState | null>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const clipboardRef = useRef<ClipboardState | null>(null);
    const [, setClipboardVersion] = useState(0);
    const pasteIndexRef = useRef(0);
    const lastContextPointRef = useRef<{ x: number; y: number } | null>(null);
    const deviceTypeById = useMemo(() => {
        const map = new Map<string, (typeof deviceTypes)[number]>();
        deviceTypes.forEach((entry) => {
            if (entry?.id) {
                map.set(entry.id, entry);
            }
        });
        return map;
    }, [deviceTypes]);

    const scenePath =
        configScenePath ?? (selectedScene && selectedScene !== "none" ? selectedScene : null);
    const trussLabel = t("lighting.deviceLabel.truss");
    const genericDeviceLabel = t("lighting.device.generic", "Device");

    const selection = useMemo(() => {
        const selectionIds = menu?.selectionIds ?? selectedDeviceIds;
        const byId = new Map<string, any>();
        devices.forEach((device) => byId.set(String(device?.id), device));
        const ordered = selectionIds
            .map((id) => byId.get(String(id)))
            .filter(Boolean);
        if (menu?.deviceId) {
            const fallback = byId.get(String(menu.deviceId));
            if (fallback && !ordered.includes(fallback)) ordered.push(fallback);
        }
        return ordered;
    }, [devices, menu?.deviceId, menu?.selectionIds, selectedDeviceIds]);

    const selectedFolder = useMemo(() => {
        const folderId = menu?.folderId ? String(menu.folderId) : "";
        if (!folderId) return null;
        return deviceFolders.find((folder) => String(folder?.id ?? "") === folderId) ?? null;
    }, [deviceFolders, menu?.folderId]);
    const folderDeviceIds = useMemo(() => {
        if (!selectedFolder) return [];
        const folderId = String(selectedFolder.id ?? "");
        if (!folderId) return [];
        return devices
            .filter((device) => getDeviceFolderId(device) === folderId)
            .map((device) => String(device?.id ?? ""))
            .filter(Boolean);
    }, [devices, selectedFolder]);
    const hasSelection = selection.length > 0;
    const hasFolderSelection = Boolean(selectedFolder);
    const isFolderMenu = Boolean(menu?.folderId);
    const hasClipboard = Boolean(clipboardRef.current?.items?.length);
    const canRename = Boolean(menu?.deviceId || menu?.folderId);

    const buildClipboardFromSelection = useCallback((items: any[]) => {
        const mapped = items
            .map((device) => {
                const position = getDevicePosition(device);
                if (!position) return null;
                if (isDecorationDevice(device)) {
                    const width = Number(device?.width);
                    const height = Number(device?.height);
                    const rotation = Number(device?.rotation);
                    const typeId = getDeviceTypeId(device) || "TRUSS";
                    return {
                        kind: "decoration",
                        position,
                        label: device?.label ?? device?.name ?? trussLabel,
                        name: device?.name ?? device?.label,
                        typeId,
                        width: Number.isFinite(width) ? width : DEFAULT_TRUSS_WIDTH_PX,
                        height: Number.isFinite(height) ? height : undefined,
                        rotation: Number.isFinite(rotation) ? rotation : 0,
                        color: device?.color ?? undefined,
                    } as ClipboardItem;
                }
                const typeId = getDeviceTypeId(device);
                if (!typeId || typeId === "TRUSS") return null;
                const assignedRaw =
                    device?.assigned_channel !== undefined
                        ? device.assigned_channel
                        : device?.assignedChannel ?? null;
                const assignedNumber =
                    assignedRaw === null || assignedRaw === undefined ? null : Number(assignedRaw);
                const assigned =
                    typeof assignedNumber === "number" && Number.isFinite(assignedNumber)
                        ? assignedNumber
                        : null;
                const rotationRaw = Number(device?.rotation);
                const rotationValue = Number.isFinite(rotationRaw) ? rotationRaw : undefined;
                const beamRaw = Number(device?.beam_height ?? device?.beamHeight);
                const beamHeight = Number.isFinite(beamRaw) ? beamRaw : undefined;
                return {
                    kind: "device",
                    position,
                    name: device?.name ?? device?.label ?? "",
                    enabled: device?.enabled !== undefined ? Boolean(device.enabled) : true,
                    assigned_channel: assigned,
                    typeId,
                    device_type_id: device?.device_type_id ?? device?.deviceTypeId ?? undefined,
                    rotation: rotationValue,
                    beam_height: beamHeight,
                } as ClipboardItem;
            })
            .filter(Boolean) as ClipboardItem[];
        if (!mapped.length) return null;
        const minX = Math.min(...mapped.map((item) => item.position.x));
        const minY = Math.min(...mapped.map((item) => item.position.y));
        return { items: mapped, origin: { x: minX, y: minY } } as ClipboardState;
    }, [trussLabel]);

    const closeMenu = useCallback(() => setMenu(null), []);

    const updateClipboard = useCallback((next: ClipboardState | null) => {
        clipboardRef.current = next;
        setClipboardVersion((prev) => prev + 1);
    }, []);

    const deleteSelection = useCallback(
        async (items: any[]) => {
            if (!items.length) return;
            if (!scenePath) {
                notifyError(t("lighting.error.noSceneActive"), "lighting");
                return;
            }
            const api = (window as any).nevealdj;
            const tasks: Promise<unknown>[] = [];
            const fallback: any[] = [];

            items.forEach((device) => {
                if (typeof device?.delete === "function") {
                    tasks.push(device.delete(scenePath));
                } else {
                    fallback.push(device);
                }
            });

            const decorationFallback = fallback.filter((device) => isDecorationDevice(device));
            const deviceFallback = fallback.filter((device) => !isDecorationDevice(device));

            if (deviceFallback.length) {
                if (!api?.deleteLightingDevice) {
                    notifyError(t("lighting.error.apiUnavailable"), "lighting");
                    return;
                }
                tasks.push(
                    (async () => {
                        const results = await Promise.allSettled(
                            deviceFallback.map((device) =>
                                api.deleteLightingDevice({
                                    path: scenePath ?? undefined,
                                    deviceId: String(device?.id ?? ""),
                                }),
                            ),
                        );
                        results.forEach((result, index) => {
                            if (result.status === "fulfilled") {
                                const device = deviceFallback[index];
                                if (!device) return;
                                window.dispatchEvent(
                                    new CustomEvent("dmx-device-removed", {
                                        detail: { deviceId: String(device?.id ?? "") },
                                    }),
                                );
                            }
                        });
                    })(),
                );
            }

            if (decorationFallback.length) {
                if (!api?.readLightingScene || !api?.setLightingTrusses) {
                    notifyError(t("lighting.error.apiUnavailable"), "lighting");
                    return;
                }
                tasks.push(
                    (async () => {
                        const sceneData = await api.readLightingScene(scenePath);
                        const decorations = Array.isArray(sceneData?.decorations)
                            ? sceneData.decorations
                            : Array.isArray(sceneData?.trusses)
                                ? sceneData.trusses
                                : [];
                        const removeIds = new Set(decorationFallback.map((entry) => String(entry?.id)));
                        const next = decorations.filter((entry: any) => !removeIds.has(String(entry?.id)));
                        await api.setLightingTrusses({ path: scenePath, trusses: next });
                        decorationFallback.forEach((entry) => {
                            window.dispatchEvent(
                                new CustomEvent("dmx-device-removed", {
                                    detail: { deviceId: String(entry?.id ?? "") },
                                }),
                            );
                        });
                    })(),
                );
            }

            if (tasks.length) {
                await Promise.allSettled(tasks);
            } else if (fallback.length) {
                setDevices((prev) =>
                    prev.filter((device) => !fallback.some((item) => String(item?.id) === String(device?.id))),
                );
            }

            setSelectedDeviceIds([]);
            setActiveDeviceId(null);
        },
        [scenePath, setActiveDeviceId, setDevices, setSelectedDeviceIds, t],
    );

    const handleDeleteFolder = useCallback(async () => {
        if (!selectedFolder) return;
        if (!scenePath) {
            notifyError(t("lighting.error.noSceneActive"), "lighting");
            return;
        }
        const folderId = String(selectedFolder.id ?? "");
        if (!folderId) return;
        const api = (window as any).nevealdj;
        if (!api?.setLightingDeviceFolders) {
            notifyError(t("lighting.error.apiUnavailable"), "lighting");
            return;
        }

        const nextFolders = deviceFolders.filter(
            (folder) => String(folder?.id ?? "") !== folderId,
        );
        setDeviceFolders(nextFolders);

        if (folderDeviceIds.length) {
            setDevices((prev) =>
                prev.map((device: any) => {
                    const id = String(device?.id ?? "");
                    if (!folderDeviceIds.includes(id)) return device;
                    if (device && typeof device.render === "function") {
                        device.folder_id = undefined;
                        device.folderId = undefined;
                        return device;
                    }
                    return { ...device, folder_id: undefined, folderId: undefined };
                }),
            );
        }

        const tasks: Promise<unknown>[] = [
            api.setLightingDeviceFolders({ path: scenePath, deviceFolders: nextFolders }),
        ];
        if (folderDeviceIds.length) {
            if (!api?.setLightingDeviceMeta) {
                notifyError(t("lighting.error.apiUnavailable"), "lighting");
            } else {
                tasks.push(
                    Promise.allSettled(
                        folderDeviceIds.map((id) =>
                            api.setLightingDeviceMeta({
                                path: scenePath,
                                deviceId: id,
                                folderId: "",
                            }),
                        ),
                    ),
                );
            }
        }

        await Promise.allSettled(tasks);
        closeMenu();
    }, [
        closeMenu,
        deviceFolders,
        folderDeviceIds,
        scenePath,
        selectedFolder,
        setDeviceFolders,
        setDevices,
        t,
    ]);

    const handleRenameNode = useCallback(() => {
        const targetId = menu?.folderId ?? menu?.deviceId;
        if (!targetId) return;
        window.dispatchEvent(
            new CustomEvent("lighting:rename-node", { detail: { id: targetId } }),
        );
        closeMenu();
    }, [closeMenu, menu?.deviceId, menu?.folderId]);

    const getAnchorPoint = useCallback(
        (clientX?: number | null, clientY?: number | null) => {
            const stage = stageRef.current;
            if (!stage) return { x: 50, y: 50 };
            const rect = stage.getBoundingClientRect();
            if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 50, y: 50 };
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            const safeX =
                typeof clientX === "number" &&
                    clientX >= rect.left &&
                    clientX <= rect.right
                    ? clientX
                    : centerX;
            const safeY =
                typeof clientY === "number" &&
                    clientY >= rect.top &&
                    clientY <= rect.bottom
                    ? clientY
                    : centerY;
            const mapped = mapClientToContent(stage, safeX, safeY, pan, zoom);
            if (!mapped) return { x: 50, y: 50 };
            return { x: mapped.x, y: mapped.y };
        },
        [pan, stageRef, zoom],
    );

    const getPasteOffset = useCallback((stepIndex: number) => {
        const offsetPx = MOVE_STEP_PX * 2 * stepIndex;
        return { x: offsetPx, y: offsetPx };
    }, []);

    const pasteItems = useCallback(
        async (options?: { clipboard?: ClipboardState | null; offsetStep?: number }) => {
            const clipboard = options?.clipboard ?? clipboardRef.current;
            if (!clipboard?.items?.length) return;
            if (!scenePath) {
                notifyError(t("lighting.error.noSceneActive"), "lighting");
                return;
            }
            const api = (window as any).nevealdj;
            if (!api) {
                notifyError(t("lighting.error.apiUnavailable"), "lighting");
                return;
            }

            const pointer = lastContextPointRef.current;
            const anchor = getAnchorPoint(pointer?.x ?? null, pointer?.y ?? null);
            const stepIndex = pasteIndexRef.current + (options?.offsetStep ?? 0);
            const offset = getPasteOffset(stepIndex);
            pasteIndexRef.current = stepIndex + 1;

            const positioned = clipboard.items.map((item, index) => {
                const x = clamp(
                    anchor.x + (item.position.x - clipboard.origin.x) + offset.x,
                    MIN_POS,
                    MAX_POS,
                );
                const y = clamp(
                    anchor.y + (item.position.y - clipboard.origin.y) + offset.y,
                    MIN_POS,
                    MAX_POS,
                );
                return { item, index, position: { x, y } };
            });

            const decorationEntries = positioned
                .filter((entry) => entry.item.kind === "decoration")
                .map((entry) => ({ ...entry, id: String(nextId()) }));
            const decorationIdByIndex = new Map<number, string>(
                decorationEntries.map((entry) => [entry.index, entry.id]),
            );
            const deviceIdByIndex = new Map<number, string>();

            if (decorationEntries.length) {
                if (!api?.readLightingScene || !api?.setLightingTrusses) {
                    notifyError(t("lighting.error.apiUnavailable"), "lighting");
                    return;
                }
                try {
                    const sceneData = await api.readLightingScene(scenePath);
                    const existing = Array.isArray(sceneData?.decorations)
                        ? sceneData.decorations
                        : Array.isArray(sceneData?.trusses)
                            ? sceneData.trusses
                            : [];
                    const newDecorations = decorationEntries.map(({ item, id, position }) => ({
                        id,
                        label: item.label ?? item.name ?? trussLabel,
                        type: item.typeId ?? "TRUSS",
                        x: position.x,
                        y: position.y,
                        width:
                            Number.isFinite(Number(item.width)) ? Number(item.width) : DEFAULT_TRUSS_WIDTH_PX,
                        height: Number.isFinite(Number(item.height)) ? Number(item.height) : undefined,
                        rotation: Number.isFinite(Number(item.rotation)) ? Number(item.rotation) : 0,
                        color: item.color ?? undefined,
                    }));
                    await api.setLightingTrusses({ path: scenePath, trusses: [...existing, ...newDecorations] });
                    newDecorations.forEach((decoration) => {
                        const typeId = String(decoration.type ?? "TRUSS").toUpperCase();
                        const DecorationClass = paletteById.get(typeId) ?? paletteById.get("TRUSS");
                        if (!DecorationClass) return;
                        const decorationDevice: any = new DecorationClass(
                            decoration.id,
                            decoration.label ?? trussLabel,
                            [],
                            { x: decoration.x, y: decoration.y },
                        );
                        decorationDevice.device_type = typeId;
                        decorationDevice.width = decoration.width;
                        if (decoration.height !== undefined) {
                            decorationDevice.height = decoration.height;
                        }
                        decorationDevice.rotation = decoration.rotation;
                        decorationDevice.color = decoration.color;
                        decorationDevice.label = decoration.label;
                        addDevice(decorationDevice);
                    });
                } catch (err) {
                    console.warn("[ContextMenu] failed to paste decorations", err);
                    notifyError(t("lighting.error.pasteTrussesFailed"), "lighting");
                }
            }

            const deviceEntries = positioned.filter((entry) => entry.item.kind === "device");
            if (deviceEntries.length && !api?.addLightingDevice) {
                notifyError(t("lighting.error.apiUnavailable"), "lighting");
                return;
            }

            for (const entry of deviceEntries) {
                const entryTypeId = entry.item.device_type_id;
                const typeEntry = entryTypeId ? deviceTypeById.get(entryTypeId) : undefined;
                const typeId = typeEntry?.deviceId
                    ? String(typeEntry.deviceId).toUpperCase()
                    : entry.item.typeId
                        ? entry.item.typeId.toUpperCase()
                        : "";
                if (!typeId) continue;
                const DeviceClass = paletteById.get(typeId);
                if (!DeviceClass) continue;
                try {
                    const deviceTypeId = typeEntry?.id ?? entry.item.device_type_id;
                    const result = await api.addLightingDevice(scenePath, typeId, deviceTypeId);
                    const node = result?.devices?.[result.devices.length - 1];
                    if (!node) continue;
                    const deviceId = String(node.id);
                    deviceIdByIndex.set(entry.index, deviceId);
                    const payload: any = {
                        path: scenePath,
                        deviceId,
                        x: entry.position.x,
                        y: entry.position.y,
                    };
                    if (entry.item.name) payload.name = entry.item.name;
                    if (entry.item.enabled !== undefined) payload.enabled = entry.item.enabled;
                    if (entry.item.rotation !== undefined) payload.rotation = entry.item.rotation;
                    if (entry.item.beam_height !== undefined) payload.beamHeight = entry.item.beam_height;
                    if (api?.setLightingDeviceMeta) {
                        await api.setLightingDeviceMeta(payload);
                    }
                    const assignedRaw = entry.item.assigned_channel;
                    const assigned =
                        typeof assignedRaw === "number" && Number.isFinite(assignedRaw)
                            ? assignedRaw
                            : null;
                    if (assigned !== null && api?.setLightingDeviceChannel) {
                        await api.setLightingDeviceChannel({
                            path: scenePath,
                            deviceId,
                            channel: assigned,
                        });
                    }
                    const channels = typeEntry?.config?.length
                        ? typeEntry.config.map((channel, idx) => ({
                            key: idx,
                            name: channel.id,
                          }))
                        : Array.isArray(node?.channels)
                            ? node.channels
                            : [];
                    const name = entry.item.name ?? node?.name ?? DeviceClass.LABEL ?? genericDeviceLabel;
                    const instance: any = new DeviceClass(deviceId, name, channels, entry.position);
                    if (entry.item.enabled !== undefined) instance.enabled = entry.item.enabled;
                    if (assigned !== null) instance.assigned_channel = assigned;
                    if (entry.item.rotation !== undefined) instance.rotation = entry.item.rotation;
                    if (entry.item.beam_height !== undefined) instance.beam_height = entry.item.beam_height;
                    if (deviceTypeId) instance.device_type_id = deviceTypeId;
                    instance.device_type = typeId;
                    instance.channels = channels;
                    addDevice(instance);
                } catch (err) {
                    console.warn("[ContextMenu] failed to paste device", err);
                }
            }

            const createdIds = positioned
                .map((entry) =>
                    entry.item.kind === "decoration"
                        ? decorationIdByIndex.get(entry.index)
                        : deviceIdByIndex.get(entry.index),
                )
                .filter(Boolean) as string[];
            if (createdIds.length) {
                setSelectedDeviceIds(createdIds);
                setActiveDeviceId(createdIds[0] ?? null);
            }
        },
        [
            addDevice,
            deviceTypeById,
            getAnchorPoint,
            getPasteOffset,
            genericDeviceLabel,
            scenePath,
            setActiveDeviceId,
            setSelectedDeviceIds,
            t,
            trussLabel,
        ],
    );

    const handleCopy = useCallback(() => {
        if (!hasSelection) return;
        const clip = buildClipboardFromSelection(selection);
        if (!clip) return;
        updateClipboard(clip);
        pasteIndexRef.current = 0;
        closeMenu();
    }, [buildClipboardFromSelection, closeMenu, hasSelection, selection, updateClipboard]);

    const handleCut = useCallback(async () => {
        if (!hasSelection) return;
        const clip = buildClipboardFromSelection(selection);
        if (!clip) return;
        updateClipboard(clip);
        pasteIndexRef.current = 0;
        closeMenu();
        await deleteSelection(selection);
    }, [buildClipboardFromSelection, closeMenu, deleteSelection, hasSelection, selection, updateClipboard]);

    const handlePaste = useCallback(
        async (offsetStep = 0, clipboard?: ClipboardState | null) => {
            closeMenu();
            await pasteItems({ clipboard: clipboard ?? undefined, offsetStep });
        },
        [closeMenu, pasteItems],
    );

    const handleDuplicate = useCallback(async () => {
        if (!hasSelection) return;
        const clip = buildClipboardFromSelection(selection);
        if (!clip) return;
        closeMenu();
        await pasteItems({ clipboard: clip, offsetStep: 1 });
    }, [buildClipboardFromSelection, closeMenu, hasSelection, pasteItems, selection]);

    const handleDelete = useCallback(async () => {
        if (!hasSelection) return;
        closeMenu();
        await deleteSelection(selection);
    }, [closeMenu, deleteSelection, hasSelection, selection]);

    const handleUndo = useCallback(async () => {
        if (!scenePath) {
            notifyError(t("lighting.error.noSceneActive"), "lighting");
            return;
        }
        const api = (window as any).nevealdj;
        if (!api?.undoLightingScene) {
            notifyError(t("lighting.error.apiUnavailable"), "lighting");
            return;
        }
        try {
            const scene = await api.undoLightingScene(scenePath);
            const trusses = normalizeSceneDecorations(
                Array.isArray(scene?.decorations)
                    ? scene.decorations
                    : Array.isArray(scene?.trusses)
                        ? scene.trusses
                        : [],
                trussLabel,
            );
            const devices = Array.isArray(scene?.devices) ? scene.devices : [];
            const nextDevices = [...trusses, ...devices];
            setDevices(nextDevices);
            const idSet = new Set(nextDevices.map((device) => String(device?.id ?? "")));
            setSelectedDeviceIds((prev) => prev.filter((id) => idSet.has(String(id))));
            setActiveDeviceId((prev) => (prev && idSet.has(String(prev)) ? prev : null));
            closeMenu();
        } catch (err) {
            console.warn("[ContextMenu] failed to undo scene", err);
            notifyError(t("lighting.error.undoFailed"), "lighting");
        }
    }, [closeMenu, scenePath, setActiveDeviceId, setDevices, setSelectedDeviceIds, t, trussLabel]);

    const handleSelectAll = useCallback(() => {
        const ids = devices.map((device) => String(device?.id ?? "")).filter(Boolean);
        setSelectedDeviceIds(ids);
        setActiveDeviceId(ids[0] ?? null);
        closeMenu();
    }, [closeMenu, devices, setActiveDeviceId, setSelectedDeviceIds]);

    useEffect(() => {
        const handleOpen = (event: Event) => {
            const detail = (event as CustomEvent<ContextMenuDetail>).detail;
            if (!detail) return;
            const deviceId = detail.deviceId ? String(detail.deviceId) : null;
            const folderId = detail.folderId ? String(detail.folderId) : null;
            lastContextPointRef.current = { x: detail.x, y: detail.y };
            let nextSelectionIds: string[] | undefined = detail.selectionIds;
            if (!nextSelectionIds && deviceId && detail.source === "workspace") {
                const current = selectedDeviceIds;
                const alreadySelected = current.includes(deviceId);
                let next = current;
                if (detail.shiftKey) {
                    if (!alreadySelected) next = [...current, deviceId];
                } else if (!alreadySelected) {
                    next = [deviceId];
                }
                nextSelectionIds = next;
                if (next !== current) {
                    setSelectedDeviceIds(next);
                }
                setActiveDeviceId(deviceId);
            } else if (folderId) {
                setActiveDeviceId(null);
            }
            setMenu({
                source: detail.source,
                x: detail.x,
                y: detail.y,
                deviceId,
                folderId,
                selectionIds: nextSelectionIds,
                timeline: detail.timeline,
            });
        };
        window.addEventListener(CONTEXT_MENU_EVENT, handleOpen as EventListener);
        return () => window.removeEventListener(CONTEXT_MENU_EVENT, handleOpen as EventListener);
    }, [selectedDeviceIds, setActiveDeviceId, setSelectedDeviceIds]);

    useEffect(() => {
        if (!menu) return;
        const handlePointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            const target = event.target as Node | null;
            if (menuRef.current && target && menuRef.current.contains(target)) return;
            setMenu(null);
        };
        const handleScroll = () => setMenu(null);
        const handleEscape = (event: KeyboardEvent) => {
            if (event.key === "Escape") setMenu(null);
        };
        window.addEventListener("pointerdown", handlePointerDown, true);
        window.addEventListener("scroll", handleScroll, true);
        window.addEventListener("keydown", handleEscape);
        return () => {
            window.removeEventListener("pointerdown", handlePointerDown, true);
            window.removeEventListener("scroll", handleScroll, true);
            window.removeEventListener("keydown", handleEscape);
        };
    }, [menu]);

    useEffect(() => {
        if (!menu || !menuRef.current) return;
        const rect = menuRef.current.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const padding = 8;
        let nextX = menu.x;
        let nextY = menu.y;
        if (nextX + rect.width > window.innerWidth - padding) {
            nextX = Math.max(padding, window.innerWidth - rect.width - padding);
        }
        if (nextY + rect.height > window.innerHeight - padding) {
            nextY = Math.max(padding, window.innerHeight - rect.height - padding);
        }
        if (nextX !== menu.x || nextY !== menu.y) {
            setMenu((prev) => (prev ? { ...prev, x: nextX, y: nextY } : prev));
        }
    }, [menu]);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (
                target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.tagName === "SELECT" ||
                    target.isContentEditable)
            ) {
                return;
            }
            if (menu?.source === "timeline" && menu.timeline) {
                const key = event.key;
                const mod = event.metaKey || event.ctrlKey;
                if (!mod) return;
                const lower = key.toLowerCase();
                if (lower === "c") {
                    if (!menu.timeline.canCopy) return;
                    event.preventDefault();
                    menu.timeline.onCopy?.();
                } else if (lower === "x") {
                    if (!menu.timeline.canCut) return;
                    event.preventDefault();
                    menu.timeline.onCut?.();
                } else if (lower === "v") {
                    if (!menu.timeline.canPaste) return;
                    event.preventDefault();
                    menu.timeline.onPaste?.();
                }
                return;
            }
            const active = document.activeElement as HTMLElement | null;
            const stage = stageRef.current;
            const tree = document.querySelector("[data-lighting-tree]") as HTMLElement | null;
            const withinLighting =
                Boolean(menu) ||
                (stage && active && stage.contains(active)) ||
                (tree && active && tree.contains(active));
            if (!withinLighting) return;

            const key = event.key;
            const mod = event.metaKey || event.ctrlKey;
            if (mod) {
                const lower = key.toLowerCase();
                if (lower === "c") {
                    if (!hasSelection) return;
                    event.preventDefault();
                    handleCopy();
                } else if (lower === "x") {
                    if (!hasSelection) return;
                    event.preventDefault();
                    void handleCut();
                } else if (lower === "v") {
                    if (!hasClipboard) return;
                    event.preventDefault();
                    void handlePaste();
                } else if (lower === "d") {
                    if (!hasSelection) return;
                    event.preventDefault();
                    void handleDuplicate();
                } else if (lower === "z") {
                    event.preventDefault();
                    void handleUndo();
                } else if (lower === "a") {
                    event.preventDefault();
                    handleSelectAll();
                }
                return;
            }

            if (key === "Delete" || key === "Backspace") {
                if (!hasSelection) return;
                if (stage && active && stage.contains(active)) return;
                event.preventDefault();
                void handleDelete();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [
        handleCopy,
        handleCut,
        handleDelete,
        handleDuplicate,
        handlePaste,
        handleSelectAll,
        handleUndo,
        hasClipboard,
        hasSelection,
        menu,
        stageRef,
    ]);

    if (!menu || typeof document === "undefined") {
        return null;
    }

    const modLabel =
        typeof navigator !== "undefined" && /Mac|iPod|iPhone|iPad/.test(navigator.platform)
            ? "Cmd"
            : "Ctrl";

    const isTimelineMenu = menu?.source === "timeline";
    const timelineMenu = menu?.timeline;

    const menuItems: Array<{
        id: string;
        label: string;
        shortcut?: string;
        disabled?: boolean;
        onClick: () => void;
        separator?: boolean;
    }> = isTimelineMenu
        ? [
            {
                id: "copy",
                label: t("lighting.context.copy"),
                shortcut: `${modLabel}+C`,
                disabled: !timelineMenu?.canCopy,
                onClick: () => {
                    timelineMenu?.onCopy?.();
                    closeMenu();
                },
            },
            {
                id: "cut",
                label: t("lighting.context.cut"),
                shortcut: `${modLabel}+X`,
                disabled: !timelineMenu?.canCut,
                onClick: () => {
                    timelineMenu?.onCut?.();
                    closeMenu();
                },
            },
            {
                id: "paste",
                label: t("lighting.context.paste"),
                shortcut: `${modLabel}+V`,
                disabled: !timelineMenu?.canPaste,
                onClick: () => {
                    timelineMenu?.onPaste?.();
                    closeMenu();
                },
            },
        ]
        : isFolderMenu
        ? [
            {
                id: "rename-folder",
                label: t("lighting.context.rename", "Rename"),
                shortcut: "F2",
                disabled: !hasFolderSelection || !scenePath,
                onClick: handleRenameNode,
            },
            {
                id: "delete-folder",
                label: t("lighting.context.delete"),
                shortcut: "Del",
                disabled: !hasFolderSelection || !scenePath,
                onClick: () => void handleDeleteFolder(),
            },
        ]
        : [
            ...(canRename
                ? [
                    {
                        id: "rename",
                        label: t("lighting.context.rename", "Rename"),
                        shortcut: "F2",
                        disabled: !scenePath,
                        onClick: handleRenameNode,
                    },
                    { id: "sep-rename", label: "", separator: true, onClick: () => undefined },
                ]
                : []),
            {
                id: "copy",
                label: t("lighting.context.copy"),
                shortcut: `${modLabel}+C`,
                disabled: !hasSelection,
                onClick: handleCopy,
            },
            {
                id: "cut",
                label: t("lighting.context.cut"),
                shortcut: `${modLabel}+X`,
                disabled: !hasSelection || !scenePath,
                onClick: () => void handleCut(),
            },
            {
                id: "paste",
                label: t("lighting.context.paste"),
                shortcut: `${modLabel}+V`,
                disabled: !hasClipboard || !scenePath,
                onClick: () => void handlePaste(),
            },
            {
                id: "duplicate",
                label: t("lighting.context.duplicate"),
                shortcut: `${modLabel}+D`,
                disabled: !hasSelection || !scenePath,
                onClick: () => void handleDuplicate(),
            },
            { id: "sep-1", label: "", separator: true, onClick: () => undefined },
            {
                id: "delete",
                label: t("lighting.context.delete"),
                shortcut: "Del",
                disabled: !hasSelection || !scenePath,
                onClick: () => void handleDelete(),
            },
            { id: "sep-2", label: "", separator: true, onClick: () => undefined },
            {
                id: "select-all",
                label: t("lighting.context.selectAll"),
                shortcut: `${modLabel}+A`,
                disabled: devices.length === 0,
                onClick: handleSelectAll,
            },
        ];

    return createPortal(
        <div
            ref={menuRef}
            role="menu"
            data-context-menu
            className="fixed z-100 min-w-[150px] rounded border border-[#31363c] bg-[#0e1116] shadow-xl backdrop-blur-sm"
            style={{ left: menu.x, top: menu.y }}
        >
            {menuItems.map((item) => {
                if (item.separator) {
                    return <div key={item.id} className="my-1 h-px bg-gray-700/80" />;
                }
                return (
                    <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        disabled={item.disabled}
                        onClick={() => {
                            if (item.disabled) return;
                            item.onClick();
                        }}
                        className={`flex w-full items-center justify-between gap-px px-2 py-1 text-xs border-0 bg-transparent ${item.disabled
                                ? "text-gray-500 cursor-not-allowed"
                                : "text-gray-100 hover:bg-gray-700/60 cursor-pointer"
                            }`}
                    >
                        <span>{item.label}</span>
                        {item.shortcut ? (
                            <span className="text-[10px] text-gray-400">{item.shortcut}</span>
                        ) : null}
                    </button>
                );
            })}
        </div>,
        document.body,
    );
}
