import { Tree, type NodeRendererProps, type TreeApi } from "react-arborist";
import { useEffect, useState } from "react";
import type { RefObject } from "react";
import { type LightingDevice } from "../types/lighting";

type Props = {
    scenePath: string | null;
    refreshToken?: number;
    focusDeviceId?: string | number | null;
    onSelectDevice?: (device: LightingDevice | null) => void;
    treeRef?: RefObject<TreeApi<LightingDevice>>;
};

const type_to_icon = {
    "FOG_MACHINE": "pi pi-cloud",
    "BEAM_LIGHT": "pi pi-lightbulb",
    "PAR_LED": "pi pi-circle-on",
}

const normalizeDevices = (input: any[], parentId = "device"): LightingDevice[] => {
    if (!Array.isArray(input)) return [];
    return input.map((item, index) => {
        const id = String(item?.id ?? `${parentId}-${index}`);
        const name =
            typeof item?.name === "string" && item.name.trim()
                ? item.name.trim()
                : `Device ${index + 1}`;
        return {
            ...item,
            id,
            name,
            children: null,
            icon: item?.icon ?? "pi pi-sliders-v",
        };
    });
};

function Node({ node, style, dragHandle }: NodeRendererProps<any>) {
    const iconClass = node.data.icon ? String(node.data.icon) : "pi pi-sliders-v";
    const isSelected = node.isSelected;
    return (
        <div
            style={{ ...style, backgroundColor: isSelected ? "var(--color-gray-900)" : undefined }}
            ref={dragHandle}
            onClick={() => {
                if (node.data.id === "root") return;
                if (!node.isLeaf) node.toggle();
            }}
            className="cursor-pointer"
        >
            <i className={`${iconClass} text-[.8em] mr-1`} /> {node.data.name}
        </div>
    );
}

function DMXDevicesList({ scenePath, refreshToken = 0, focusDeviceId, onSelectDevice, treeRef }: Props) {
    const [devices, setDevices] = useState<LightingDevice[]>([]);
    const [sceneTitle, setSceneTitle] = useState<string>("Scene");
    const [loading, setLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!focusDeviceId || !treeRef?.current || !devices.length) return;
        const id = String(focusDeviceId);
        const raf = requestAnimationFrame(() => {
            treeRef.current?.select(id);
        });
        return () => cancelAnimationFrame(raf);
    }, [focusDeviceId, devices, treeRef]);

    useEffect(() => {
        if (!scenePath) {
            setDevices([]);
            setError(null);
            return;
        }

        let mounted = true;
        (async () => {
            setLoading(true);
            setError(null);
            try {
                const scene = await (window as any).nevealdj?.readLightingScene?.(scenePath);
                if (!mounted) return;
                const list = normalizeDevices(Array.isArray(scene?.devices) ? scene.devices : []);
                const title = typeof scene?.name === "string" && scene.name.trim()
                    ? scene.name.trim()
                    : scenePath.split(/[\\/]/).pop() || "Scene";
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
    }, [scenePath, refreshToken]);

    if (!scenePath) {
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

    return (
        <Tree
            ref={treeRef ?? undefined}
            data={treeData}
            openByDefault
            disableDrag={(data) => data?.id === "root"}
            disableDrop={({ parentNode }) => parentNode?.data?.id !== "root"}
            selection={focusDeviceId ? String(focusDeviceId) : undefined}
            onToggle={(id) => {
                if (id === "root") {
                    return false;
                }
            }}
            onSelect={(nodes) => {
                if (!onSelectDevice) return;
                const first = nodes?.[0];
                if (!first || first.data?.id === "root") {
                    return; // keep current focus; root/empty shouldn't clear selection
                }
                onSelectDevice(first.data as LightingDevice);
            }}
            className="p-1"
        >
            {Node}
        </Tree>
    );
}

export default DMXDevicesList;
