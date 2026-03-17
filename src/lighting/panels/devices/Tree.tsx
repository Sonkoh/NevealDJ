import { useDeviceSelectionActions, useLighting, useSelectedDevices } from "@/lighting/Context";
import { DMXGroup } from "@/lighting/Channels";
import { useNotify } from "@/notifications/NotificationsContext";
import type { SceneDevice, SceneFolder } from "@/lighting/scenes/SceneSystem";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

type FolderNode = {
    folder: SceneFolder;
    children: FolderNode[];
    devices: SceneDevice[];
};

type FlatNode = {
    id: string;
    type: "root" | "folder" | "device";
    label: string;
    depth: number;
    channel?: number;
    channels_group?: DMXGroup;
};

type SelectionStats = {
    total: number;
    selected: number;
};

type DeviceDropTarget =
    | { type: "device"; deviceId: string; position: "before" | "after" }
    | { type: "folder"; folderId: string | null };

type PointerDragState = {
    pointerId: number;
    sourceDeviceId: string;
    startX: number;
    startY: number;
    active: boolean;
};

function buildTree(folders: SceneFolder[], devices: SceneDevice[]) {
    const map = new Map<string, FolderNode>();

    folders.forEach((folder) => {
        map.set(folder.id, { folder, children: [], devices: [] });
    });

    const roots: FolderNode[] = [];
    map.forEach((node) => {
        const parentId = node.folder.parentId ?? null;
        const parent = parentId ? map.get(parentId) : null;
        if (parent) {
            parent.children.push(node);
        } else {
            roots.push(node);
        }
    });

    const rootDevices: SceneDevice[] = [];
    devices.forEach((device) => {
        const folderId = device.folderId ?? null;
        const parent = folderId ? map.get(folderId) : null;
        if (parent) {
            parent.devices.push(device);
        } else {
            rootDevices.push(device);
        }
    });

    return { roots, rootDevices };
}

function buildFlatNodes(
    roots: FolderNode[],
    rootDevices: SceneDevice[],
    expanded: Set<string>,
    rootLabel: string,
): FlatNode[] {
    const nodes: FlatNode[] = [];
    nodes.push({ id: "root", type: "root", label: rootLabel, depth: 0 });

    const pushDevice = (device: SceneDevice, depth: number) => {
        nodes.push({
            id: `device:${device.id}`,
            type: "device",
            label: device.label,
            depth,
            channel: device.channel,
            channels_group: device.channels_group,
        });
    };

    const walkFolder = (node: FolderNode, depth: number) => {
        nodes.push({
            id: `folder:${node.folder.id}`,
            type: "folder",
            label: node.folder.label,
            depth,
        });

        if (!expanded.has(node.folder.id)) return;

        node.children.forEach((child) => walkFolder(child, depth + 1));
        node.devices.forEach((device) => pushDevice(device, depth + 1));
    };

    roots.forEach((node) => walkFolder(node, 1));
    rootDevices.forEach((device) => pushDevice(device, 1));

    return nodes;
}

export function Tree() {
    const { sceneData, sceneLoading, selectedScenePath, saveScene } = useLighting();
    const notify = useNotify();
    const deviceSelection = useDeviceSelectionActions();
    const selectedDevices = useSelectedDevices();
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
    const [dragTarget, setDragTarget] = useState<DeviceDropTarget | null>(null);

    const { roots, rootDevices } = useMemo(() => {
        if (!sceneData) return { roots: [], rootDevices: [] };
        return buildTree(sceneData.folders, sceneData.devices);
    }, [sceneData]);
    const devicesInFolderTree = useMemo(() => {
        const map = new Map<string, SceneDevice[]>();

        const visit = (node: FolderNode): SceneDevice[] => {
            const devices: SceneDevice[] = [...node.devices];
            for (const child of node.children) {
                devices.push(...visit(child));
            }
            map.set(node.folder.id, devices);
            return devices;
        };

        roots.forEach((node) => {
            visit(node);
        });
        return map;
    }, [roots]);

    const rootLabel = sceneData?.title || "Root";
    const selectedIds = useMemo(
        () => new Set(selectedDevices.map((device) => device.id)),
        [selectedDevices],
    );
    const selectionAnchorRef = useRef<string | null>(null);
    const dragDeviceIdsRef = useRef<string[]>([]);
    const pointerDragRef = useRef<PointerDragState | null>(null);
    const suppressClickRef = useRef(false);
    const devicesById = useMemo(() => {
        const map = new Map<string, SceneDevice>();
        if (!sceneData) return map;
        for (const device of sceneData.devices) {
            map.set(device.id, device);
        }
        return map;
    }, [sceneData]);

    const folderSelection = useMemo(() => {
        const map = new Map<string, SelectionStats>();

        const visit = (node: FolderNode): SelectionStats => {
            let total = 0;
            let selected = 0;

            for (const device of node.devices) {
                total += 1;
                if (selectedIds.has(device.id)) selected += 1;
            }

            for (const child of node.children) {
                const childStats = visit(child);
                total += childStats.total;
                selected += childStats.selected;
            }

            map.set(node.folder.id, { total, selected });
            return { total, selected };
        };

        roots.forEach((node) => visit(node));
        return map;
    }, [roots, selectedIds]);

    const rootSelection = useMemo(() => {
        let total = 0;
        let selected = 0;

        for (const device of rootDevices) {
            total += 1;
            if (selectedIds.has(device.id)) selected += 1;
        }

        for (const node of roots) {
            const stats = folderSelection.get(node.folder.id);
            if (!stats) continue;
            total += stats.total;
            selected += stats.selected;
        }

        return { total, selected };
    }, [rootDevices, roots, folderSelection, selectedIds]);

    const flatNodes = useMemo(
        () => buildFlatNodes(roots, rootDevices, expanded, rootLabel),
        [roots, rootDevices, expanded, rootLabel],
    );
    const visibleDeviceIds = useMemo(
        () => flatNodes
            .filter((node) => node.type === "device")
            .map((node) => node.id.replace("device:", "")),
        [flatNodes],
    );
    const visibleDeviceIndexById = useMemo(() => {
        const map = new Map<string, number>();
        visibleDeviceIds.forEach((id, index) => {
            map.set(id, index);
        });
        return map;
    }, [visibleDeviceIds]);

    useEffect(() => {
        setSelectedFolderId(null);
        selectionAnchorRef.current = null;
        clearDragState();
    }, [selectedScenePath]);

    useEffect(() => {
        if (!selectedFolderId || !sceneData) return;
        if (sceneData.folders.some((folder) => folder.id === selectedFolderId)) return;
        setSelectedFolderId(null);
    }, [sceneData, selectedFolderId]);

    useEffect(() => {
        const anchorId = selectionAnchorRef.current;
        if (!anchorId) return;
        if (devicesById.has(anchorId)) return;
        selectionAnchorRef.current = null;
    }, [devicesById]);

    const parentRef = useRef<HTMLDivElement | null>(null);
    const rowVirtualizer = useVirtualizer({
        count: flatNodes.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 24,
        overscan: 8,
    });

    const toggleFolder = (id: string) => {
        setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const clearDragState = () => {
        dragDeviceIdsRef.current = [];
        pointerDragRef.current = null;
        document.body.style.cursor = "";
        setDragTarget(null);
    };

    const normalizeFolderId = (folderId?: string | null) => folderId ?? null;

    const hasSameDeviceArrangement = (left: SceneDevice[], right: SceneDevice[]) => {
        if (left.length !== right.length) return false;
        for (let index = 0; index < left.length; index += 1) {
            if (left[index].id !== right[index].id) return false;
            if (normalizeFolderId(left[index].folderId) !== normalizeFolderId(right[index].folderId)) return false;
        }
        return true;
    };

    const resolveDropPositionFromElement = (element: HTMLElement, clientY: number): "before" | "after" => {
        const { top, height } = element.getBoundingClientRect();
        return clientY < top + (height / 2) ? "before" : "after";
    };

    const moveDraggedDevices = async (target: DeviceDropTarget, draggedIdsInput?: string[]) => {
        if (!sceneData) return;
        const draggedIds = draggedIdsInput && draggedIdsInput.length > 0
            ? draggedIdsInput
            : dragDeviceIdsRef.current;
        if (draggedIds.length === 0) return;

        const draggedSet = new Set(draggedIds);
        const currentDevices = sceneData.devices;
        const draggedDevices = currentDevices.filter((device) => draggedSet.has(device.id));
        if (draggedDevices.length === 0) return;

        if (target.type === "device" && draggedSet.has(target.deviceId)) {
            return;
        }

        const remainingDevices = currentDevices.filter((device) => !draggedSet.has(device.id));
        let insertionIndex = remainingDevices.length;
        let destinationFolderId: string | null = null;

        if (target.type === "device") {
            const targetIndex = remainingDevices.findIndex((device) => device.id === target.deviceId);
            if (targetIndex < 0) return;
            const targetDevice = remainingDevices[targetIndex];
            destinationFolderId = normalizeFolderId(targetDevice.folderId);
            insertionIndex = target.position === "before" ? targetIndex : targetIndex + 1;
        } else {
            destinationFolderId = target.folderId;
            let lastIndexInFolder = -1;
            for (let index = 0; index < remainingDevices.length; index += 1) {
                if (normalizeFolderId(remainingDevices[index].folderId) === destinationFolderId) {
                    lastIndexInFolder = index;
                }
            }
            insertionIndex = lastIndexInFolder >= 0 ? lastIndexInFolder + 1 : remainingDevices.length;
        }

        const movedDevices = draggedDevices.map((device) => {
            if (normalizeFolderId(device.folderId) === destinationFolderId) return device;
            return { ...device, folderId: destinationFolderId };
        });

        const nextDevices = [
            ...remainingDevices.slice(0, insertionIndex),
            ...movedDevices,
            ...remainingDevices.slice(insertionIndex),
        ];

        if (hasSameDeviceArrangement(currentDevices, nextDevices)) return;

        const nextScene = { ...sceneData, devices: nextDevices };
        await saveScene(nextScene);

        const movedSelection = nextDevices.filter((device) => draggedSet.has(device.id));
        if (movedSelection.length > 0) {
            deviceSelection.setSelection(movedSelection);
        }
    };

    const resolveDropTargetAtPoint = (clientX: number, clientY: number): DeviceDropTarget | null => {
        const element = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
        if (!element) return null;

        const deviceRow = element.closest("[data-tree-drop-device-id]") as HTMLElement | null;
        if (deviceRow) {
            const deviceId = deviceRow.dataset.treeDropDeviceId;
            if (deviceId) {
                return {
                    type: "device",
                    deviceId,
                    position: resolveDropPositionFromElement(deviceRow, clientY),
                };
            }
        }

        const folderRow = element.closest("[data-tree-drop-folder-id]") as HTMLElement | null;
        if (folderRow) {
            const rawFolderId = folderRow.dataset.treeDropFolderId;
            if (rawFolderId !== undefined) {
                return {
                    type: "folder",
                    folderId: rawFolderId === "__root__" ? null : rawFolderId,
                };
            }
        }

        const treeRoot = element.closest("[data-tree-root]");
        if (treeRoot) {
            return { type: "folder", folderId: null };
        }

        return null;
    };

    const handleDevicePointerDown = (event: ReactPointerEvent<HTMLDivElement>, deviceId: string) => {
        if (event.button !== 0) return;
        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
        pointerDragRef.current = {
            pointerId: event.nativeEvent.pointerId,
            sourceDeviceId: deviceId,
            startX: event.clientX,
            startY: event.clientY,
            active: false,
        };
    };

    useEffect(() => {
        const activatePointerDrag = (state: PointerDragState) => {
            const draggingSelection = selectedIds.has(state.sourceDeviceId);
            const dragIds = sceneData
                ? sceneData.devices
                    .filter((device) => draggingSelection ? selectedIds.has(device.id) : device.id === state.sourceDeviceId)
                    .map((device) => device.id)
                : [state.sourceDeviceId];
            dragDeviceIdsRef.current = dragIds.length > 0 ? dragIds : [state.sourceDeviceId];

            if (!draggingSelection) {
                const clickedDevice = devicesById.get(state.sourceDeviceId);
                if (clickedDevice) {
                    deviceSelection.setSelection([clickedDevice]);
                }
                selectionAnchorRef.current = state.sourceDeviceId;
            }

            suppressClickRef.current = true;
            document.body.style.cursor = "grabbing";
        };

        const handlePointerMove = (event: PointerEvent) => {
            const state = pointerDragRef.current;
            if (!state) return;
            if (event.pointerId !== state.pointerId) return;

            if (!state.active) {
                const delta = Math.abs(event.clientX - state.startX) + Math.abs(event.clientY - state.startY);
                if (delta < 6) return;
                state.active = true;
                activatePointerDrag(state);
            }

            const nextTarget = resolveDropTargetAtPoint(event.clientX, event.clientY);
            setDragTarget((prev) => {
                if (prev?.type === nextTarget?.type) {
                    if (prev?.type === "device" && nextTarget?.type === "device") {
                        if (prev.deviceId === nextTarget.deviceId && prev.position === nextTarget.position) {
                            return prev;
                        }
                    } else if (prev?.type === "folder" && nextTarget?.type === "folder") {
                        if (prev.folderId === nextTarget.folderId) {
                            return prev;
                        }
                    }
                }
                return nextTarget;
            });
        };

        const handlePointerUp = (event: PointerEvent) => {
            const state = pointerDragRef.current;
            if (!state) return;
            if (event.pointerId !== state.pointerId) return;

            if (!state.active) {
                clearDragState();
                return;
            }

            const fallbackTarget = resolveDropTargetAtPoint(event.clientX, event.clientY);
            const target = dragTarget ?? fallbackTarget;
            const draggedIds = dragDeviceIdsRef.current;
            if (!target || draggedIds.length === 0) {
                clearDragState();
                return;
            }

            void moveDraggedDevices(target, draggedIds).finally(() => {
                if (target.type === "folder" && target.folderId) {
                    setExpanded((prev) => {
                        const next = new Set(prev);
                        next.add(target.folderId as string);
                        return next;
                    });
                }
                clearDragState();
            });
        };

        const handlePointerCancel = (event: PointerEvent) => {
            const state = pointerDragRef.current;
            if (!state) return;
            if (event.pointerId !== state.pointerId) return;
            clearDragState();
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", handlePointerUp);
        window.addEventListener("pointercancel", handlePointerCancel);
        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", handlePointerUp);
            window.removeEventListener("pointercancel", handlePointerCancel);
            document.body.style.cursor = "";
        };
    }, [dragTarget, sceneData, selectedIds, devicesById, deviceSelection]);

    const resolveRangeDevices = (fromDeviceId: string, toDeviceId: string): SceneDevice[] => {
        const fromIndex = visibleDeviceIndexById.get(fromDeviceId);
        const toIndex = visibleDeviceIndexById.get(toDeviceId);
        if (fromIndex === undefined || toIndex === undefined) return [];
        const [start, end] = fromIndex <= toIndex ? [fromIndex, toIndex] : [toIndex, fromIndex];
        const devicesInRange: SceneDevice[] = [];
        for (let index = start; index <= end; index += 1) {
            const id = visibleDeviceIds[index];
            if (!id) continue;
            const device = devicesById.get(id);
            if (device) devicesInRange.push(device);
        }
        return devicesInRange;
    };

    const applyGroupSelectionFromClick = (
        event: ReactMouseEvent<HTMLButtonElement>,
        targetDevices: SceneDevice[],
    ) => {
        const toggleKey = event.ctrlKey || event.metaKey;
        const targetIds = new Set(targetDevices.map((device) => device.id));

        if (event.shiftKey) {
            const fallbackAnchor = targetDevices[0]?.id ?? null;
            const anchorId = selectionAnchorRef.current ?? fallbackAnchor;
            if (!anchorId) return;

            const visibleTargetIds = targetDevices
                .map((device) => device.id)
                .filter((id) => visibleDeviceIndexById.has(id));
            let rangeDevices: SceneDevice[] = [];
            if (visibleTargetIds.length > 0) {
                const anchorIndex = visibleDeviceIndexById.get(anchorId);
                const firstTargetId = visibleTargetIds[0];
                const lastTargetId = visibleTargetIds[visibleTargetIds.length - 1];
                const firstTargetIndex = visibleDeviceIndexById.get(firstTargetId);
                const lastTargetIndex = visibleDeviceIndexById.get(lastTargetId);
                if (
                    anchorIndex !== undefined
                    && firstTargetIndex !== undefined
                    && lastTargetIndex !== undefined
                ) {
                    const rangeTargetId = anchorIndex <= firstTargetIndex ? lastTargetId : firstTargetId;
                    rangeDevices = resolveRangeDevices(anchorId, rangeTargetId);
                }
            }

            const nextById = new Map<string, SceneDevice>();
            rangeDevices.forEach((device) => nextById.set(device.id, device));
            targetDevices.forEach((device) => nextById.set(device.id, device));

            if (toggleKey) {
                selectedDevices.forEach((device) => nextById.set(device.id, device));
            }

            deviceSelection.setSelection([...nextById.values()]);
            return;
        }

        if (toggleKey) {
            if (targetDevices.length === 0) return;
            const allAlreadySelected = targetDevices.every((device) => selectedIds.has(device.id));
            if (allAlreadySelected) {
                const next = selectedDevices.filter((device) => !targetIds.has(device.id));
                deviceSelection.setSelection(next);
            } else {
                const nextById = new Map<string, SceneDevice>();
                selectedDevices.forEach((device) => nextById.set(device.id, device));
                targetDevices.forEach((device) => nextById.set(device.id, device));
                deviceSelection.setSelection([...nextById.values()]);
            }
        } else {
            deviceSelection.setSelection(targetDevices);
        }

        selectionAnchorRef.current = targetDevices[0]?.id ?? null;
    };

    const handleDeviceClick = (event: ReactMouseEvent<HTMLDivElement>, deviceId: string) => {
        if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
        }
        event.stopPropagation();
        const clickedDevice = devicesById.get(deviceId);
        if (!clickedDevice) return;

        const toggleKey = event.ctrlKey || event.metaKey;
        if (event.shiftKey) {
            const anchorId = selectionAnchorRef.current ?? deviceId;
            if (!selectionAnchorRef.current) {
                selectionAnchorRef.current = anchorId;
            }

            const rangeDevices = resolveRangeDevices(anchorId, deviceId);
            if (rangeDevices.length === 0) {
                if (toggleKey) {
                    deviceSelection.toggle(clickedDevice);
                } else {
                    deviceSelection.setSelection([clickedDevice]);
                }
                selectionAnchorRef.current = deviceId;
                return;
            }

            if (toggleKey) {
                const nextById = new Map<string, SceneDevice>();
                selectedDevices.forEach((device) => nextById.set(device.id, device));
                rangeDevices.forEach((device) => nextById.set(device.id, device));
                deviceSelection.setSelection([...nextById.values()]);
                return;
            }

            deviceSelection.setSelection(rangeDevices);
            return;
        }

        if (toggleKey) {
            deviceSelection.toggle(clickedDevice);
        } else {
            deviceSelection.setSelection([clickedDevice]);
        }
        selectionAnchorRef.current = deviceId;
    };

    const createFolderLabel = (parentId: string | null) => {
        if (!sceneData) return "New Group";
        const siblings = sceneData.folders.filter((folder) => (folder.parentId ?? null) === parentId);
        const base = "New Group";
        if (!siblings.some((folder) => folder.label === base)) return base;
        let idx = 2;
        while (siblings.some((folder) => folder.label === `New Group ${idx}`)) {
            idx += 1;
        }
        return `New Group ${idx}`;
    };

    const handleCreateFolder = async (targetParentId?: string | null) => {
        if (!sceneData) {
            notify({ message: "Select a scene first", kind: "error" });
            return;
        }
        const parentId = targetParentId !== undefined
            ? targetParentId
            : selectedFolderId ?? null;
        const id = typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const label = createFolderLabel(parentId);
        const next = {
            ...sceneData,
            folders: [
                ...sceneData.folders,
                {
                    id,
                    label,
                    parentId,
                },
            ],
        };
        await saveScene(next);
        setExpanded((prev) => {
            const nextExpanded = new Set(prev);
            if (parentId) nextExpanded.add(parentId);
            return nextExpanded;
        });
        setSelectedFolderId(id);
    };

    const handlerAddDevice = async (
        event: ReactMouseEvent<HTMLButtonElement>,
        targetFolderId: string | null,
    ) => {
        event.stopPropagation();
        if (!sceneData) {
            notify({ message: "Select a scene first", kind: "error" });
            return;
        }
        if (targetFolderId) {
            setExpanded((prev) => {
                const next = new Set(prev);
                next.add(targetFolderId);
                return next;
            });
        }
        const id = typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const device: SceneDevice = {
            id,
            label: "New Device",
            channel: 1,
            channels_group: DMXGroup.A,
            device_model: "",
            plugins: {},
            properties: { position: { x: 0, y: 0, z: 0 } },
            ...(targetFolderId ? { folderId: targetFolderId } : {}),
        };
        const next = {
            ...sceneData,
            devices: [...sceneData.devices, device],
        };
        await saveScene(next);
        deviceSelection.setSelection([device]);
    };

    if (!selectedScenePath) return null;

    if (sceneLoading) return null;

    return (
        <div
            ref={parentRef}
            data-tree-root="true"
            className="h-full overflow-auto"
            onClick={() => {
                if (suppressClickRef.current) {
                    suppressClickRef.current = false;
                    return;
                }
                deviceSelection.clear();
                selectionAnchorRef.current = null;
            }}
        >
            <div className="relative w-full" style={{ height: rowVirtualizer.getTotalSize() }}>
                {rowVirtualizer.getVirtualItems().map((row) => {
                    const node = flatNodes[row.index];
                    if (!node) return null;

                    if (node.type === "root" || node.type === "folder") {
                        const isFolder = node.type === "folder";
                        const folderId = isFolder ? node.id.replace("folder:", "") : "";
                        const dropFolderId = isFolder ? folderId : null;
                        const isOpen = isFolder ? expanded.has(folderId) : true;
                        const isDropTarget = dragTarget?.type === "folder" && dragTarget.folderId === dropFolderId;
                        const isSelected = isFolder
                            ? (() => {
                                const stats = folderSelection.get(folderId);
                                return stats ? stats.total > 0 && stats.selected === stats.total : false;
                            })()
                            : rootSelection.total > 0 && rootSelection.selected === rootSelection.total;
                        const handleToggleClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
                            if (suppressClickRef.current) {
                                suppressClickRef.current = false;
                                return;
                            }
                            event.stopPropagation();
                            if (!isFolder) return;
                            toggleFolder(folderId);
                        };

                        const handleSelectClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
                            if (suppressClickRef.current) {
                                suppressClickRef.current = false;
                                return;
                            }
                            event.stopPropagation();
                            if (isFolder) {
                                setSelectedFolderId(folderId);
                                const devices = devicesInFolderTree.get(folderId) ?? [];
                                applyGroupSelectionFromClick(event, devices);
                                return;
                            }
                            setSelectedFolderId(null);
                            const devices = sceneData?.devices ?? [];
                            applyGroupSelectionFromClick(event, devices);
                        };

                        return (
                            <div
                                key={node.id}
                                className="absolute left-0 w-full text-sm"
                                style={{ transform: `translateY(${row.start}px)` }}
                            >
                                <div
                                    data-tree-drop-folder-id={dropFolderId ?? "__root__"}
                                    className={`w-full text-left flex items-center justify-between gap-2 py-0.5 px-2 text-gray-200 
                                    ${isSelected ? "bg-module" : ""}
                                    ${isDropTarget ? "ring-1 ring-inset ring-white/70 bg-white/10" : ""}`}
                                    style={{ paddingLeft: node.depth * 16 + 8 }}
                                >
                                    <div className="min-w-0 flex-1 flex items-center gap-1">
                                        {isFolder ? (
                                            <button
                                                type="button"
                                                onClick={handleToggleClick}
                                                className="h-4 w-4 border-0 p-0 bg-transparent cursor-pointer inline-flex items-center justify-center text-inherit shrink-0"
                                            >
                                                <span className={`transition-transform origin-center duration-100 ${isOpen ? "rotate-90" : ""}`}>
                                                    <span className="material-symbols-outlined text-base!">
                                                        arrow_right
                                                    </span>
                                                </span>
                                            </button>
                                        ) : (
                                            <span className="h-4 w-4 shrink-0"></span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={handleSelectClick}
                                            className="min-w-0 flex-1 border-0 p-0 bg-transparent cursor-pointer text-left text-inherit"
                                        >
                                            <span className={`truncate block ${isFolder ? "" : "font-semibold"}`}>{node.label}</span>
                                        </button>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                void handleCreateFolder(isFolder ? folderId : null);
                                            }}
                                            className="text-xs text-gray-600 hover:text-gray-300 cursor-pointer flex items-center"
                                        >
                                            <span className="material-symbols-outlined text-[16px]!">
                                                create_new_folder
                                            </span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={(event) => handlerAddDevice(event, isFolder ? folderId : null)}
                                            className="text-xs text-gray-600 hover:text-gray-300 cursor-pointer flex items-center"
                                        >
                                            <span className="material-symbols-outlined text-[16px]!">
                                                add_2
                                            </span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    }

                    return (
                        <div
                            key={node.id}
                            className="absolute left-0 w-full text-sm flex items-center"
                            style={{ transform: `translateY(${row.start}px)` }}
                        >
                            {(() => {
                                const deviceId = node.id.replace("device:", "");
                                const isSelected = selectedIds.has(deviceId);
                                const isDropTargetBefore = dragTarget?.type === "device"
                                    && dragTarget.deviceId === deviceId
                                    && dragTarget.position === "before";
                                const isDropTargetAfter = dragTarget?.type === "device"
                                    && dragTarget.deviceId === deviceId
                                    && dragTarget.position === "after";
                                return (
                                    <div
                                        data-tree-drop-device-id={deviceId}
                                        onPointerDown={(event) => handleDevicePointerDown(event, deviceId)}
                                        onClick={(event) => handleDeviceClick(event, deviceId)}
                                        className={`py-0.5 px-2 text-gray-300 w-full select-none 
                                        ${isSelected ? "bg-white/10" : ""}
                                        ${isDropTargetBefore ? "border-t-2 border-white" : ""}
                                        ${isDropTargetAfter ? "border-b-2 border-white" : ""}`}
                                        style={{ paddingLeft: node.depth * 16 + 12 }}
                                    >
                                        <span className="inline-flex items-center rounded bg-gray-400/10 px-1 py-0.5 text-xs font-medium text-gray-400 mr-1">
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                pattern="[A-P][0-9]{3}"
                                                value={`${node.channels_group ?? DMXGroup.A}${String(node.channel ?? 1).padStart(3, "0").slice(-3)}`}
                                                readOnly
                                                tabIndex={-1}
                                                className="border-0 bg-transparent w-[4.3ch] sevenseg appearance-none outline-none text-[.8em] text-gray-300 text-center pointer-events-none select-none"
                                            />
                                        </span>
                                        {node.label}
                                    </div>
                                );
                            })()}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
