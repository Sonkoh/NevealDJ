import { Tree, type NodeRendererProps, type TreeApi } from "react-arborist";
import { useEffect, useRef, useState } from "react";
import { useDevicesScenes } from '../contexts/DevicesScenesContext';
import { useSelectedScene } from "../contexts/SelectedSceneContext";
import type { RefObject } from "react";
import { type LightingDevice } from "../types/lighting";

type Props = {
    refreshToken?: number;
    focusDeviceId?: string | number | null;
    onSelectDevice?: (device: LightingDevice | null) => void;
    treeRef?: RefObject<TreeApi<LightingDevice>>;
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

const normalizeDevices = (input: any[], parentId = "device"): LightingDevice[] => {
    if (!Array.isArray(input)) return [];
    return input.map((item, index) => {
        const id = String(item?.id ?? `${parentId}-${index}`);
        const name =
            typeof item?.name === "string" && item.name.trim()
                ? item.name.trim()
                : `Device ${index + 1}`;
        const device_type = normalizeTypeId(item?.device_type ?? item?.deviceType ?? item?.type);
        return {
            ...item,
            id,
            name,
            device_type,
            deviceType: undefined,
            type: undefined,
            children: null,
        };
    });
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
};

function Node({ node, style, dragHandle, channelDigits }: NodeRendererProps<any> & NodeExtras) {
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
            style={{ ...style, backgroundColor: isSelected ? "var(--color-gray-900)" : undefined }}
            ref={dragHandle}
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
                            placeholder="---"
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


// devices and selectedIds are managed inside the component (hooks must not run at module scope)

function DMXDevicesList({ refreshToken = 0, focusDeviceId, onSelectDevice, treeRef }: Props) {
    const internalTreeRef = treeRef ?? useRef<TreeApi<LightingDevice>>(null);
    const { devices, setDevices } = useDevicesScenes();
    const { selectedScene } = useSelectedScene();
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const containerRef = useRef<HTMLDivElement>(null);
    const [containerHeight, setContainerHeight] = useState<number>(300);
    const [sceneTitle, setSceneTitle] = useState<string>("Scene");
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [channelsById, setChannelsById] = useState<Record<string, string>>({});
    const [channelInput, setChannelInput] = useState<string>("");
    const activeScene = selectedScene && selectedScene !== "none" ? selectedScene : null;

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

    useEffect(() => {
        if (!focusDeviceId || !internalTreeRef.current || !devices.length) return;
        const id = String(focusDeviceId);
        const raf = requestAnimationFrame(() => {
            internalTreeRef.current?.select(id);
        });
        return () => cancelAnimationFrame(raf);
    }, [focusDeviceId, devices, internalTreeRef]);

    // palette-created is handled by DevicesScenesProvider; selection handled here via Tree onSelect

    useEffect(() => {
        if (!activeScene) {
            setDevices([]);
            setError(null);
            return;
        }

        let mounted = true;
        (async () => {
            setLoading(true);
            setError(null);
            try {
                const scene = await (window as any).nevealdj?.readLightingScene?.(activeScene);
                if (!mounted) return;
                const list = normalizeDevices(Array.isArray(scene?.devices) ? scene.devices : []);
                const title = typeof scene?.name === "string" && scene.name.trim()
                    ? scene.name.trim()
                    : activeScene.split(/[\\/]/).pop() || "Scene";
                setDevices(list);
                setSceneTitle(title);
            } catch (err: any) {
                console.warn("Failed to load devices from scene", err);
                if (!mounted) return;
                setError("Failed to load devices.");
                setDevices([]);
            } finally {
                if (mounted) setLoading(false);
            }
        })();

        return () => {
            mounted = false;
        };
    }, [activeScene, refreshToken]);

    useEffect(() => {
        setChannelsById((prev) => {
            const next: Record<string, string> = {};
            for (const device of devices) {
                const id = String(device.id);
                const existing = prev[id] ?? initialChannelDigits(getAssignedChannel(device));
                next[id] = formatChannel(existing);
            }
            return next;
        });
    }, [devices]);

    useEffect(() => {
        const handleExternalUpdate = (event: CustomEvent) => {
            const deviceId = String(event?.detail?.deviceId ?? "");
            if (!deviceId) return;
            const { channel, name, enabled, device_type, deviceType, channels } = event.detail || {};
            console.log("[DevicesList] dmx-device-updated", { deviceId, channel, name, enabled, device_type, deviceType, channels });
            const nextType = device_type ?? deviceType;

            if (channel !== undefined) {
                const digits = sanitizeChannelDigits(String(channel ?? ""));
                const formatted = formatChannel(digits);
                setChannelsById((prev) => ({ ...prev, [deviceId]: formatted }));
                if (selectedIds.includes(deviceId)) {
                    setChannelInput(digits);
                }
            }

            if (name !== undefined || enabled !== undefined || nextType !== undefined || channels !== undefined) {
                setDevices((prev) =>
                    prev.map((d) =>
                        String(d.id) === deviceId
                            ? {
                                  ...d,
                                  name: name !== undefined ? name : d.name,
                                  enabled: enabled !== undefined ? enabled : d.enabled,
                                  device_type: nextType !== undefined ? nextType : (d as any).device_type,
                                  channels: channels !== undefined ? channels : d.channels,
                            }
                            : d,
                    ),
                );
            }
        };
        // @ts-ignore CustomEvent typing
        window.addEventListener("dmx-device-updated", handleExternalUpdate as EventListener);
        return () => {
            // @ts-ignore
            window.removeEventListener("dmx-device-updated", handleExternalUpdate as EventListener);
        };
    }, [selectedIds]);

    const updateSelectedChannels = (digits: string, ids: string[] = selectedIds) => {
        if (!activeScene) return;
        if (!ids.length) return;
        const formatted = formatChannel(digits);
        setChannelsById((prev) => {
            const next = { ...prev };
            let changed = false;
            for (const id of ids) {
                if (id === "root") continue;
                if (next[id] !== formatted) {
                    next[id] = formatted;
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
        const channelNumber = Number(formatted);
        if (!Number.isFinite(channelNumber)) return;
        const payloads = ids
            .filter((id) => id && id !== "root")
            .map((id) => ({
                path: activeScene,
                deviceId: id,
                channel: channelNumber,
            }));
        if (payloads.length) {
            payloads.forEach((p) => {
                try {
                    (window as any).nevealdj?.setLightingDeviceChannel?.(p);
                    window.dispatchEvent(
                        new CustomEvent("dmx-device-updated", {
                            detail: { deviceId: p.deviceId, channel: p.channel },
                        }),
                    );
                } catch (err) {
                    console.warn("Failed to persist channel", err);
                }
            });
        }
    };

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (!selectedIds.length) return;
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
            updateSelectedChannels(nextRaw);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [activeScene, channelInput, selectedIds]);

    if (!activeScene) {
        return null;
    }

    if (loading) {
        return <p className="text-xs text-gray-500">Loading devices...</p>;
    }

    if (error) {
        return <p className="text-xs text-red-400">{error}</p>;
    }

    const treeData = [
        {
            name: sceneTitle,
            id: "root",
            children: [...devices].sort((a, b) => a.position - b.position),
            icon: "pi pi-sliders-v",
            open: true,
        },
    ];

    const renderNode = (nodeProps: NodeRendererProps<any>) => {
        const rawId = nodeProps?.node?.data?.id;
        const id = rawId == null ? "" : String(rawId);
        const channelDigits =
            channelsById[id] ?? formatChannel(initialChannelDigits(getAssignedChannel(nodeProps?.node?.data)));
        return (
            <Node
                {...nodeProps}
                channelDigits={channelDigits}
            />
        );
    };

    return (
        <div ref={containerRef} className="p-1 h-full overflow-auto">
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
                    setSelectedIds(ids);
                    setChannelInput("");
                    const first = nodes?.[0];
                    if (onSelectDevice && first && first.data?.id !== "root") {
                        onSelectDevice(first.data as LightingDevice);
                    }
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
