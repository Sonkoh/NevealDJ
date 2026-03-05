import { useLighting } from "@/lighting/Context";
import { useNotify } from "@/notifications/NotificationsContext";
import type { SceneDevice, SceneFolder } from "@/lighting/scenes/SceneSystem";
import { useEffect, useMemo, useRef, useState } from "react";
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
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);

    const { roots, rootDevices } = useMemo(() => {
        if (!sceneData) return { roots: [], rootDevices: [] };
        return buildTree(sceneData.folders, sceneData.devices);
    }, [sceneData]);

    const rootLabel = sceneData?.title || "Root";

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
        if (!sceneData) return "New Folder";
        const siblings = sceneData.folders.filter((folder) => (folder.parentId ?? null) === parentId);
        const base = "New Folder";
        if (!siblings.some((folder) => folder.label === base)) return base;
        let idx = 2;
        while (siblings.some((folder) => folder.label === `${base} ${idx}`)) {
            idx += 1;
        }
        return `${base} ${idx}`;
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

    if (!selectedScenePath) return null;

    if (sceneLoading) return null;

    return (
        <div ref={parentRef} className="h-full overflow-auto">
            <div className="relative w-full" style={{ height: rowVirtualizer.getTotalSize() }}>
                {rowVirtualizer.getVirtualItems().map((row) => {
                    const node = flatNodes[row.index];
                    if (!node) return null;

                    if (node.type === "root" || node.type === "folder") {
                        const isFolder = node.type === "folder";
                        const folderId = isFolder ? node.id.replace("folder:", "") : "";
                        const isOpen = isFolder ? expanded.has(folderId) : true;
                        const isSelected = isFolder
                            ? selectedFolderId === folderId
                            : selectedFolderId === null;
                        const content = (
                            <div
                                className={`w-full text-left flex items-center justify-between gap-2 py-0.5 px-2 border-0 text-gray-200 ${isFolder ? "module-1 hover:bg-white/5" : "module"
                                    } ${isSelected ? "bg-white/10" : ""}`}
                                style={{ paddingLeft: node.depth * 12 + 8 }}
                            >
                                <div className="flex items-center gap-1">
                                    <span className={`transition-transform origin-center duration-100 ${isOpen ? "rotate-90" : ""}`}>
                                        <span className="material-symbols-outlined text-base!">
                                        arrow_right
                                    </span></span>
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
                                        onClick={(event) => event.stopPropagation()}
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
                                        onClick={() => {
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
                                        onClick={() => setSelectedFolderId(null)}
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
                            className="absolute left-0 w-full text-sm"
                            style={{ transform: `translateY(${row.start}px)` }}
                        >
                            <div
                                className="py-0.5 px-2 text-xs text-gray-300"
                                style={{ paddingLeft: node.depth * 12 + 20 }}
                            >
                                {node.label} <span className="text-gray-500">CH {node.channel}</span>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
