import { useNotify } from "@/notifications/NotificationsContext";
import { invoke } from "@/tauri/invoke";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/i18n";
import { useVirtualizer } from "@tanstack/react-virtual";

type DirectoryNode = {
    name: string;
    path: string;
    isExpanded: boolean;
    isLoading: boolean;
    hasLoadedChildren: boolean;
    children?: DirectoryNode[];
};

type RustFolder = {
    name: string;
    path: string;
};

function BrowserNode({ path, setPath } : { path: string|null, setPath: React.Dispatch<React.SetStateAction<string | null>> }) {
    const { t } = useI18n();
    const ROOT_PATH = "/";
    const DEFAULT_ROOT = {
        name: t("browser.root.home"),
        path: ROOT_PATH,
        isExpanded: true,
        isLoading: false,
        hasLoadedChildren: false,
    } as DirectoryNode;

    const [rootNode, setRootNode] = useState<DirectoryNode>(DEFAULT_ROOT);
    const notify = useNotify();

    const updateNodeByPath = (
        node: DirectoryNode,
        targetPath: string,
        updater: (target: DirectoryNode) => DirectoryNode,
    ): DirectoryNode => {
        if (node.path === targetPath) {
            return updater(node);
        }

        if (!node.children || node.children.length === 0) {
            return node;
        }

        let changed = false;
        const nextChildren = node.children.map((child) => {
            const nextChild = updateNodeByPath(child, targetPath, updater);
            if (nextChild !== child) {
                changed = true;
            }
            return nextChild;
        });

        if (!changed) {
            return node;
        }

        return { ...node, children: nextChildren };
    };

    const toggleNode = async (node: DirectoryNode) => {
        if (node.isLoading) return;
        const isRoot = node.path === ROOT_PATH;

        if (node.isExpanded && !isRoot) {
            setRootNode((prev) =>
                updateNodeByPath(prev, node.path, (target) => ({
                    ...target,
                    isExpanded: false,
                })),
            );
            return;
        }

        if (node.hasLoadedChildren) {
            setRootNode((prev) =>
                updateNodeByPath(prev, node.path, (target) => ({
                    ...target,
                    isExpanded: true,
                })),
            );
            return;
        }

        setRootNode((prev) =>
            updateNodeByPath(prev, node.path, (target) => ({
                ...target,
                isLoading: true,
            })),
        );

        try {
            const data = await invoke<RustFolder[]>("get_browser", { path: node.path });
            const children = data.map(
                (folder) =>
                    ({
                        name: folder.name,
                        path: folder.path,
                        isExpanded: false,
                        isLoading: false,
                        hasLoadedChildren: false,
                    }) as DirectoryNode,
            );

            setRootNode((prev) =>
                updateNodeByPath(prev, node.path, (target) => ({
                    ...target,
                    children,
                    isExpanded: true,
                    isLoading: false,
                    hasLoadedChildren: true,
                })),
            );
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            notify({ message, kind: "error" });
            setRootNode((prev) =>
                updateNodeByPath(prev, node.path, (target) => ({
                    ...target,
                    isLoading: false,
                })),
            );
        }
    };

    useEffect(() => {
        let cancelled = false;

        const loadRoot = async () => {
            setRootNode((prev) => {
                if (prev.hasLoadedChildren || prev.isLoading) return prev;
                return { ...prev, isLoading: true, isExpanded: true };
            });

            try {
                const data = await invoke<RustFolder[]>("get_browser", { path: ROOT_PATH });
                if (cancelled) return;
                const children = data.map(
                    (folder) =>
                        ({
                            name: folder.name,
                            path: folder.path,
                            isExpanded: false,
                            isLoading: false,
                            hasLoadedChildren: false,
                        }) as DirectoryNode,
                );
                setRootNode((prev) => ({
                    ...prev,
                    children,
                    isExpanded: true,
                    isLoading: false,
                    hasLoadedChildren: true,
                }));
            } catch (e) {
                if (cancelled) return;
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
                setRootNode((prev) => ({ ...prev, isLoading: false, isExpanded: true }));
            }
        };

        void loadRoot();
        return () => {
            cancelled = true;
        };
    }, [notify]);

    useEffect(() => {
        setRootNode((prev) =>
            prev.path === ROOT_PATH
                ? { ...prev, name: t("browser.root.home") }
                : prev,
        );
    }, [t]);

    const flatNodes = useMemo(() => {
        const list: Array<{ node: DirectoryNode; depth: number }> = [];
        const walk = (node: DirectoryNode, depth: number) => {
            list.push({ node, depth });
            if (!node.isExpanded || !node.children) return;
            node.children.forEach((child) => walk(child, depth + 1));
        };
        walk(rootNode, 0);
        return list;
    }, [rootNode]);

    const parentRef = useRef<HTMLDivElement | null>(null);
    const rowVirtualizer = useVirtualizer({
        count: flatNodes.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 26,
        overscan: 8,
    });

    const virtualRows = rowVirtualizer.getVirtualItems();
    const totalSize = rowVirtualizer.getTotalSize();

    return (
        <div ref={parentRef} className="h-full overflow-auto">
            <div className="relative w-full" style={{ height: totalSize }}>
                {virtualRows.map((row) => {
                    const { node, depth } = flatNodes[row.index];
                    return (
                        <div
                            key={node.path}
                            className="absolute left-0 w-full text-sm"
                            style={{ transform: `translateY(${row.start}px)` }}
                        >
                            <button
                                onClick={() => {
                                    setPath(node.path);
                                    void toggleNode(node);
                                }}
                                className={`w-full text-left flex items-center gap-2 py-0.5 px-2 border-0 cursor-pointer ${
                                    path === node.path
                                        ? "module"
                                        : "text-gray-200 module-1 hover:bg-white/5"
                                }`}
                                style={{ paddingLeft: depth * 12 + 8 }}
                            >
                                <span className="text-xs">{node.isExpanded ? "v" : ">"}</span>
                                <span className="truncate">{node.name}</span>
                                {node.isLoading && (
                                    <span className="text-[10px] text-gray-400">{t("common.loadingShort")}</span>
                                )}
                            </button>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export default BrowserNode;
