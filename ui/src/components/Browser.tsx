
import { memo, useEffect, useRef, useState } from "react";
import {
    APP_ERROR_EVENT,
    type AppErrorDetail,
    dispatchAppError,
    dispatchFileSelection,
} from "../utils/appEvents";
import { useI18n } from "../i18n";

type HotCueMetadata = {
    positionSeconds: number;
    label?: string | null;
};

type DirectoryNode = {
    name: string;
    path: string;
    isExpanded: boolean;
    isLoading: boolean;
    hasLoadedChildren: boolean;
    children?: DirectoryNode[];
};

type DirectoryListResponse = {
    path: string;
    parent: string | null;
    files?: BrowserFile[];
    directories: Array<{ name: string; path: string }>;
};

type BrowserFile = {
    name: string;
    path: string;
    title: string;
    artist?: string | null;
    bpm?: number | null;
    durationSeconds?: number | null;
    hotCues: HotCueMetadata[];
    waveform?: {
        bins: Array<{
            min: number;
            max: number;
            rms: number;
            low: number;
            mid: number;
            high: number;
        }>;
    } | null;
    metadataLoaded?: boolean;
};

const formatBpm = (value?: number | null) => {
    if (typeof value !== "number" || Number.isNaN(value) || value <= 0) {
        return "--";
    }
    return value.toFixed(2);
};

const formatDuration = (value?: number | null) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        return "--:--";
    }
    const totalSeconds = Math.max(0, Math.floor(value));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
};

const createNode = (name: string, pathValue: string): DirectoryNode => ({
    name,
    path: pathValue,
    isExpanded: false,
    isLoading: false,
    hasLoadedChildren: false,
    children: undefined,
});

const updateNode = (
    node: DirectoryNode,
    targetPath: string,
    updater: (node: DirectoryNode) => DirectoryNode,
): DirectoryNode => {
    if (node.path === targetPath) {
        return updater(node);
    }
    if (!node.children) {
        return node;
    }
    return {
        ...node,
        children: node.children.map((child) => updateNode(child, targetPath, updater)),
    };
};

const findNode = (node: DirectoryNode | null, targetPath: string): DirectoryNode | null => {
    if (!node) return null;
    if (node.path === targetPath) {
        return node;
    }
    if (!node.children) {
        return null;
    }
    for (const child of node.children) {
        const found = findNode(child, targetPath);
        if (found) return found;
    }
    return null;
};

type MiniWaveBin = { min: number; max: number; rms: number; low?: number; mid?: number; high?: number };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const binAmp = (bin: MiniWaveBin) => Math.max(Math.abs(bin.min), Math.abs(bin.max), bin.rms);
const MiniWave = ({ bins }: { bins?: MiniWaveBin[] }) => {
    const maxLen = 140;
    if (!bins || bins.length === 0) {
        return (
            <div className="h-4 w-full bg-[#0b0f16] rounded-sm text-[10px] text-gray-500 flex items-center justify-center">
                --
            </div>
        );
    }
    const step = Math.max(1, Math.ceil(bins.length / maxLen));
    const sampled: MiniWaveBin[] = [];
    for (let i = 0; i < bins.length; i += step) {
        sampled.push(bins[i]);
    }
    const ampValues = sampled.map(binAmp);
    const maxAmp = Math.max(...ampValues, 1e-4);
    const bandMax = sampled.reduce(
        (acc, bin) => ({
            low: Math.max(acc.low, bin.low ?? 0),
            mid: Math.max(acc.mid, bin.mid ?? 0),
            high: Math.max(acc.high, bin.high ?? 0),
        }),
        { low: 0.0001, mid: 0.0001, high: 0.0001 },
    );

    const intensity = sampled.map((bin, idx) => {
        const amp = binAmp(bin);
        const norm = Math.max(amp - 0, 0) / maxAmp;
        const y = 12 - Math.pow(clamp(norm, 0, 1), 0.65) * 12;
        return `${idx},${y.toFixed(2)}`;
    });

    return (
        <svg viewBox={`0 0 ${sampled.length || 1} 12`} preserveAspectRatio="none" className="w-full h-4">
            
            <rect x="0" y="0" width={sampled.length || 1} height="12" fill="url(#mw-bg)" />
            {sampled.map((bin, idx) => {
                const amp = binAmp(bin);
                const normAmp = Math.max(amp - 0, 0) / maxAmp;
                const eased = Math.pow(clamp(normAmp, 0, 1), 0.65);
                const baseH = eased * 12;
                const lowNorm = clamp((bin.low ?? 0) / bandMax.low, 0, 1);
                const midNorm = clamp((bin.mid ?? 0) / bandMax.mid, 0, 1);
                const highNorm = clamp((bin.high ?? 0) / bandMax.high, 0, 1);
                const lowH = Math.max(1, baseH * 0.3 + lowNorm * 8);
                const midH = Math.max(1, baseH * 0.2 + midNorm * 6);
                const highH = Math.max(1, baseH * 0.15 + highNorm * 4);
                return (
                    <g key={idx}>
                        <rect x={idx} y={12 - lowH} width="1" height={lowH} fill="#0ea5e9" opacity={0.8} />
                        <rect x={idx} y={12 - midH} width="1" height={midH} fill="#fbbf24" opacity={0.75} />
                        <rect x={idx} y={12 - highH} width="1" height={highH} fill="#f43f5e" opacity={0.7} />
                    </g>
                );
            })}
            {intensity.length > 0 && (
                <path
                    d={`M0 12 L${intensity.join(" ")} L${sampled.length} 12 Z`}
                    fill="#a855f7"
                    fillOpacity={0.25}
                />
            )}
        </svg>
    );
};

function Browser() {
    const { t } = useI18n();
    const [rootNode, setRootNode] = useState<DirectoryNode | null>(null);
    const [selectedPath, setSelectedPath] = useState<string | null>(null);
    const [selectedFiles, setSelectedFiles] = useState<BrowserFile[]>([]);
    const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
    const [waveformCache, setWaveformCache] = useState<Record<string, MiniWaveBin[]>>({});
    const [statusMessage, setStatusMessage] = useState<{ message: string; source?: string | null } | null>(null);
    const statusTimeoutRef = useRef<number | null>(null);
    const pendingMetadataQueue = useRef<string[]>([]);
    const idleRequestId = useRef<number | null>(null);

    useEffect(() => {
        const loadRoot = async () => {
            try {
                const response: DirectoryListResponse = await (window as any).nevealdj?.listDirectories?.();
                const children = response?.directories?.map((entry) => createNode(entry.name, entry.path)) ?? [];
                setRootNode({
                    name: response?.path || "/",
                    path: response?.path || "/",
                    isExpanded: true,
                    isLoading: false,
                    hasLoadedChildren: true,
                    children,
                });
                const rootPath = response?.path || "/";
                setSelectedPath(rootPath);
                const files =
                    response?.files?.map((f) => ({
                        ...f,
                        metadataLoaded: false,
                    })) ?? [];
                pendingMetadataQueue.current = [];
                setWaveformCache({});
                setSelectedFiles(files);
                setSelectedFilePath(null);
                dispatchFileSelection(null);
            } catch (err) {
                const message = (err as Error).message || t("errors.loadRoot");
                dispatchAppError(message, "Browser");
            }
        };

        loadRoot();
    }, [t]);

    useEffect(() => {
        const api = (window as any).nevealdj;
        if (!api?.getTrackMetadata) return;

        let cancelled = false;
        if (idleRequestId.current !== null) {
            if ("cancelIdleCallback" in window) {
                (window as any).cancelIdleCallback(idleRequestId.current);
            } else {
                window.clearTimeout(idleRequestId.current);
            }
            idleRequestId.current = null;
        }

        pendingMetadataQueue.current = selectedFiles.filter((file) => !file.metadataLoaded).map((f) => f.path);
        if (pendingMetadataQueue.current.length === 0) return;

        const schedule = (cb: (deadline: { timeRemaining: () => number }) => void) => {
            if (typeof (window as any).requestIdleCallback === "function") {
                idleRequestId.current = (window as any).requestIdleCallback(cb, { timeout: 100 });
            } else {
                idleRequestId.current = window.setTimeout(() => cb({ timeRemaining: () => 0 }), 16);
            }
        };

        const processIndex = (idx: number) => {
            if (cancelled || idx >= pendingMetadataQueue.current.length) return;
            const pathValue = pendingMetadataQueue.current[idx];
            if (!pathValue) return;
            const run = async () => {
                try {
                    const metadata = await api.getTrackMetadata(pathValue);
                    if (cancelled) return;
                    setSelectedFiles((prev) =>
                        prev.map((f) =>
                            f.path === pathValue
                                ? {
                                      ...f,
                                      title: metadata?.title ?? f.title,
                                      artist: metadata?.artist ?? f.artist,
                                      bpm: metadata?.bpm ?? f.bpm,
                                      durationSeconds: metadata?.durationSeconds ?? f.durationSeconds,
                                      hotCues: metadata?.hotCues ?? f.hotCues,
                                      waveform: metadata?.waveform ?? f.waveform,
                                      metadataLoaded: true,
                                  }
                                : f,
                        ),
                    );
                    if (metadata?.waveform?.bins) {
                        setWaveformCache((prev) => {
                            if (prev[pathValue]) return prev;
                            return { ...prev, [pathValue]: metadata.waveform.bins };
                        });
                    }
                } catch {
                    // ignore errors per file
                } finally {
                    if (!cancelled && idx + 1 < pendingMetadataQueue.current.length) {
                        schedule(() => processIndex(idx + 1));
                    }
                }
            };

            run();
        };

        schedule(() => processIndex(0));

        return () => {
            cancelled = true;
            if (idleRequestId.current !== null) {
                if ("cancelIdleCallback" in window) {
                    (window as any).cancelIdleCallback(idleRequestId.current);
                } else {
                    window.clearTimeout(idleRequestId.current);
                }
                idleRequestId.current = null;
            }
        };
    }, [selectedFiles]);

    useEffect(() => {
        const handleAppError = (event: Event) => {
            const detail = (event as CustomEvent<AppErrorDetail>).detail;
            if (!detail?.message) {
                setStatusMessage(null);
                if (statusTimeoutRef.current) {
                    window.clearTimeout(statusTimeoutRef.current);
                    statusTimeoutRef.current = null;
                }
                return;
            }
            setStatusMessage({
                message: detail.message,
                source: detail.source ?? null,
            });
            if (statusTimeoutRef.current) {
                window.clearTimeout(statusTimeoutRef.current);
            }
            statusTimeoutRef.current = window.setTimeout(() => {
                setStatusMessage(null);
                statusTimeoutRef.current = null;
            }, 5000);
        };

        if (typeof window !== "undefined") {
            window.addEventListener(APP_ERROR_EVENT, handleAppError as EventListener);
        }

        return () => {
            if (typeof window !== "undefined") {
                window.removeEventListener(APP_ERROR_EVENT, handleAppError as EventListener);
            }
            if (statusTimeoutRef.current) {
                window.clearTimeout(statusTimeoutRef.current);
            }
        };
    }, []);

    const handleToggleNode = async (pathValue: string) => {
        setSelectedPath(pathValue);
        const existingNode = findNode(rootNode, pathValue);
        if (!existingNode) {
            return;
        }

        const willCollapse = existingNode.isExpanded && existingNode.hasLoadedChildren;
        if (willCollapse) {
            setRootNode((prev) =>
                prev
                    ? updateNode(prev, pathValue, (node) => ({
                          ...node,
                          isExpanded: false,
                      }))
                    : prev,
            );
            return;
        }

        setRootNode((prev) =>
            prev
                ? updateNode(prev, pathValue, (node) => ({
                      ...node,
                      isExpanded: true,
                      isLoading: !node.hasLoadedChildren,
                  }))
                : prev,
        );

        try {
            const response: DirectoryListResponse = await (window as any).nevealdj?.listDirectories?.(pathValue);
            const children = response?.directories?.map((entry) => createNode(entry.name, entry.path)) ?? [];
            setRootNode((prev) =>
                prev
                    ? updateNode(prev, pathValue, (node) => ({
                          ...node,
                          isExpanded: true,
                          isLoading: false,
                          hasLoadedChildren: true,
                          children,
                      }))
                    : prev,
            );
            const files =
                response?.files?.map((f) => ({
                    ...f,
                    metadataLoaded: false,
                })) ?? [];
            pendingMetadataQueue.current = [];
            setWaveformCache({});
            setSelectedFiles(files);
            setSelectedFilePath(null);
            dispatchFileSelection(null);
        } catch (err) {
            setRootNode((prev) =>
                prev
                    ? updateNode(prev, pathValue, (node) => ({
                          ...node,
                          isLoading: false,
                      }))
                    : prev,
            );
            const message = (err as Error).message || t("errors.readFolder");
            dispatchAppError(message, "Browser");
        }
    };

    const handleFileSelection = (pathValue: string) => {
        setSelectedFilePath(pathValue);
        dispatchFileSelection(pathValue);
    };

    const TableRow = memo(
        ({
            file,
            selected,
            bins,
            onSelect,
        }: {
            file: BrowserFile;
            selected: boolean;
            bins?: MiniWaveBin[];
            onSelect: (path: string) => void;
        }) => (
            <tr
                onClick={() => onSelect(file.path)}
                className={`border-b border-white/5 cursor-pointer ${
                    selected ? "bg-white/10 text-white" : "hover:bg-white/5"
                }`}
                aria-selected={selected}
            >
                <td className="py-2 w-32">
                    <MiniWave bins={bins} />
                </td>
                <td className="py-2 px-3">{file.title || file.name.replace(/\.[^.]+$/, "")}</td>
                <td className="py-2 px-3 text-gray-300">{file.artist?.trim() || t("browser.unknownArtist")}</td>
                <td className="py-2 px-3">{formatBpm(file.bpm)}</td>
                <td className="py-2 px-3">{formatDuration(file.durationSeconds)}</td>
            </tr>
        ),
        (prev, next) =>
            prev.selected === next.selected &&
            prev.bins === next.bins &&
            prev.file === next.file &&
            prev.file.metadataLoaded === next.file.metadataLoaded,
    );

    const renderNode = (node: DirectoryNode, depth = 0) => (
        <div key={node.path} className="text-sm">
            <button
                onClick={() => handleToggleNode(node.path)}
                className={`w-full text-left flex items-center gap-2 py-1 px-2 border-0 cursor-pointer ${selectedPath === node.path ? "module text-white" : "text-gray-200 module-1 hover:bg-white/5"
                    }`}
                style={{ paddingLeft: depth * 12 + 8 }}
            >
                <span className="text-xs">{node.isExpanded ? "▾" : "▸"}</span>
                <span className="truncate">{node.name}</span>
                {node.isLoading && <span className="text-[10px] text-gray-400">...</span>}
            </button>
            {node.isExpanded && node.children?.map((child) => renderNode(child, depth + 1))}
        </div>
    );

    return (
        <>
            <div className="flex flex-1 min-h-0 gap-px overflow-hidden">
                <div className="module-1 w-[320px] h-full overflow-y-scroll">
                    {rootNode ? (
                        renderNode(rootNode)
                    ) : (
                        <div className="p-3 text-sm text-gray-400">{t("browser.loadingTree")}</div>
                    )}
                </div>
                <div className="module-1 flex-1 h-full text-sm overflow-auto">
                    <table className="w-full text-left text-sm">
                        <thead className="text-gray-400">
                            <tr>
                                <th className="py-1 px-3 w-32">{t("browser.wave")}</th>
                                <th className="py-1 px-3">{t("browser.title")}</th>
                                <th className="py-1 px-3">{t("browser.artist")}</th>
                                <th className="py-1 px-3">{t("browser.bpm")}</th>
                                <th className="py-1 px-3">{t("browser.time")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {selectedFiles.length === 0 ? (
                                <tr>
                                    <td colSpan={5} className="py-2 px-3 text-gray-500 text-sm">
                                        {t("browser.noFiles")}
                                    </td>
                                </tr>
                            ) : (
                                selectedFiles.map((file) => (
                                    <TableRow
                                        key={file.path}
                                        file={file}
                                        selected={selectedFilePath === file.path}
                                        bins={waveformCache[file.path]}
                                        onSelect={handleFileSelection}
                                    />
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
            <div className="module-1 px-2">
                {statusMessage ? (
                    <div className="text-red-400 break-all">
                        {statusMessage.source ? `[${statusMessage.source}] ` : ""}
                        {statusMessage.message}
                    </div>
                ) : selectedPath ? (
                    <div>
                        <p className="text-gray-300 break-all">
                            {t("browser.statusPrefix")} {selectedPath}
                        </p>
                    </div>
                ) : (
                    <p className="text-gray-400">{t("browser.selectFolder")}</p>
                )}
            </div>
        </>
    );
}

export default Browser;
