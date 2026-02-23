import { useNotify } from "@/notifications/NotificationsContext";
import { invoke } from "@/tauri/invoke";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";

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

    const render = (node: DirectoryNode, depth = 0) => (
        <div key={node.path} className="text-sm">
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
            {node.isExpanded && node.children?.map((child) => render(child, depth + 1))}
        </div>
    );

    return render(rootNode);
}

export default BrowserNode;

