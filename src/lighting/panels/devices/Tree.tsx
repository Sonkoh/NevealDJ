import { useDeviceSelectionActions, useLighting, useSelectedDevices } from "@/lighting/Context";
import { DMXGroup } from "@/lighting/Channels";
import { useNotify } from "@/notifications/NotificationsContext";
import type { SceneDevice, SceneFolder } from "@/lighting/scenes/SceneSystem";
import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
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

    const { roots, rootDevices } = useMemo(() => {
        if (!sceneData) return { roots: [], rootDevices: [] };
        return buildTree(sceneData.folders, sceneData.devices);
    }, [sceneData]);

    const rootLabel = sceneData?.title || "Root";
    const selectedIds = useMemo(
        () => new Set(selectedDevices.map((device) => device.id)),
        [selectedDevices],
    );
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

    useEffect(() => {
        setSelectedFolderId(null);
    }, [selectedScenePath]);

    useEffect(() => {
        if (!selectedFolderId || !sceneData) return;
        if (sceneData.folders.some((folder) => folder.id === selectedFolderId)) return;
        setSelectedFolderId(null);
    }, [sceneData, selectedFolderId]);

    const parentRef = useRef<HTMLDivElement | null>(null);
    const rowVirtualizer = useVirtualizer({
        count: flatNodes.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 26,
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
            channel: 0,
            channels_group: DMXGroup.A,
            device_model: "",
            properties: { position: { x: 0, y: 0 } },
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
            className="h-full overflow-auto"
            onClick={() => deviceSelection.clear()}
        >
            <div className="relative w-full" style={{ height: rowVirtualizer.getTotalSize() }}>
                {rowVirtualizer.getVirtualItems().map((row) => {
                    const node = flatNodes[row.index];
                    if (!node) return null;

                    if (node.type === "root" || node.type === "folder") {
                        const isFolder = node.type === "folder";
                        const folderId = isFolder ? node.id.replace("folder:", "") : "";
                        const isOpen = isFolder ? expanded.has(folderId) : true;
                        const isSelected = isFolder
                            ? (() => {
                                const stats = folderSelection.get(folderId);
                                return stats ? stats.total > 0 && stats.selected === stats.total : false;
                            })()
                            : rootSelection.total > 0 && rootSelection.selected === rootSelection.total;
                        const content = (
                            <div
                                className={`w-full text-left flex items-center justify-between gap-2 py-0.5 px-2 border-0 text-gray-200 
                                    ${isSelected ? "bg-module" : ""}`}
                                style={{ paddingLeft: node.depth * 16 + 8 }}
                            >
                                <div className="flex items-center gap-1">
                                    {node.type === "folder" ? <span className={`transition-transform origin-center duration-100 ${isOpen ? "rotate-90" : ""}`}>
                                        <span className="material-symbols-outlined text-base!">
                                            arrow_right
                                        </span></span> : null}
                                    <span className={`truncate ${isFolder ? "" : "font-semibold"}`}>{node.label}</span>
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
                        );

                        return (
                            <div
                                key={node.id}
                                className="absolute left-0 w-full text-sm"
                                style={{ transform: `translateY(${row.start}px)` }}
                            >
                                {isFolder ? (
                                    <button
                                        type="button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setSelectedFolderId(folderId);
                                            toggleFolder(folderId);
                                        }}
                                        className="w-full border-0 p-0 bg-transparent cursor-pointer"
                                    >
                                        {content}
                                    </button>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setSelectedFolderId(null);
                                        }}
                                        className="w-full border-0 p-0 bg-transparent cursor-pointer"
                                    >
                                        {content}
                                    </button>
                                )}
                            </div>
                        );
                    }

                    return (
                        <div
                            key={node.id}
                            className="absolute left-0 w-full text-sm h-7.5 flex items-center"
                            style={{ transform: `translateY(${row.start}px)` }}
                        >
                            {(() => {
                                const deviceId = node.id.replace("device:", "");
                                const isSelected = selectedIds.has(deviceId);
                                return (
                                    <div
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            const device = devicesById.get(deviceId);
                                            if (!device) return;
                                            if (event.shiftKey) {
                                                deviceSelection.add(device);
                                            } else {
                                                deviceSelection.setSelection([device]);
                                            }
                                        }}
                                        className={`py-0.5 px-2 text-gray-300 cursor-pointer w-full ${isSelected ? "bg-white/10" : ""}`}
                                        style={{ paddingLeft: node.depth * 16 + 12 }}
                                    >
                                        <span className="inline-flex items-center rounded bg-gray-400/10 px-1 py-0.5 text-xs font-medium text-gray-400 mr-1">
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                pattern="[A-P][0-9]{3}"
                                                value={`${node.channels_group ?? DMXGroup.A}${String(node.channel ?? 0).padStart(3, "0").slice(-3)}`}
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
