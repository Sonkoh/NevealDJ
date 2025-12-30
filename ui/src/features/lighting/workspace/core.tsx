import { useEffect, useRef, type DragEvent } from "react";
import Background from "./hooks/Background";
import Content from "./hooks/Content";
import Drag from "./hooks/Drag";
import { useLightingContext } from "../context/LightingContext";
import { useWorkspaceViewContext } from "../context/WorkspaceViewContext";
import { PALETTE } from "./constants";
import * as Cursor from "./hooks/Cursor";
import SelectionSquare from "./hooks/SelectionSquare";
import Guides from "./hooks/Guides";
import ContextMenu from "./hooks/ContextMenu";
import { useI18n } from "../../../i18n";

const LEGACY_TRUSS_WIDTH_PCT = 40;

const isTrussDevice = (device: any) => {
    if (!device) return false;
    if (device.device === false) return true;
    const type = String(device.ID ?? device.device_type ?? device.deviceType ?? "").toUpperCase();
    return type === "TRUSS";
};

function Workspace() {
    const { t } = useI18n();
    const {
        devices,
        setDevices,
        selectedScene,
        configScenePath,
        sceneLayoutUnit,
        setSceneLayoutUnit,
        sceneLoadedPath,
        deviceTypes,
    } = useLightingContext();
    const { Controls, stageRef, zoom, pan } = useWorkspaceViewContext();
    const migratedSceneRef = useRef<string | null>(null);

    useEffect(() => {
        const scenePath =
            configScenePath ?? (selectedScene && selectedScene !== "none" ? selectedScene : null);
        if (!scenePath) {
            migratedSceneRef.current = null;
            return;
        }
        if (sceneLoadedPath !== scenePath) {
            return;
        }
        const normalizedUnit =
            typeof sceneLayoutUnit === "string" ? sceneLayoutUnit.trim().toLowerCase() : "";
        if (normalizedUnit === "px") {
            migratedSceneRef.current = scenePath;
            return;
        }
        if (migratedSceneRef.current === scenePath) return;
        const stage = stageRef.current;
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return;

        const scaleX = rect.width / 100;
        const scaleY = rect.height / 100;
        const api = (window as any).nevealdj;
        const tasks: Promise<unknown>[] = [];

        const nextDevices = devices.map((device) => {
            const pos =
                device?.position && typeof device.position === "object"
                    ? device.position
                    : { x: device?.x ?? 0, y: device?.y ?? 0 };
            const rawX = Number(pos?.x ?? 0);
            const rawY = Number(pos?.y ?? 0);
            const nextPos = {
                x: (Number.isFinite(rawX) ? rawX : 0) * scaleX,
                y: (Number.isFinite(rawY) ? rawY : 0) * scaleY,
            };
            const truss = isTrussDevice(device);
            let nextWidth = device?.width;
            if (truss) {
                const widthPercent = Number.isFinite(Number(device?.width))
                    ? Number(device.width)
                    : LEGACY_TRUSS_WIDTH_PCT;
                nextWidth = (widthPercent / 100) * rect.width;
            }
            if (device && typeof device.render === "function") {
                device.position = nextPos;
                if (truss) {
                    device.width = nextWidth;
                }
                return device;
            }
            return {
                ...device,
                position: nextPos,
                x: nextPos.x,
                y: nextPos.y,
                width: truss ? nextWidth : device?.width,
            };
        });

        migratedSceneRef.current = scenePath;
        setSceneLayoutUnit("px");
        setDevices(nextDevices);

        if (api?.setLightingDeviceMeta) {
            nextDevices.forEach((device) => {
                if (!device || isTrussDevice(device)) return;
                const id = String(device.id ?? "");
                if (!id) return;
                const pos =
                    device?.position && typeof device.position === "object"
                        ? device.position
                        : { x: device?.x ?? 0, y: device?.y ?? 0 };
                tasks.push(
                    api.setLightingDeviceMeta({
                        path: scenePath,
                        deviceId: id,
                        x: pos.x ?? 0,
                        y: pos.y ?? 0,
                    }),
                );
            });
        }

        if (api?.setLightingTrusses) {
            const trussLabel = t("lighting.deviceLabel.truss");
            const trusses = nextDevices
                .filter((device) => isTrussDevice(device))
                .map((device) => ({
                    id: String(device?.id ?? ""),
                    label: device?.label ?? device?.name ?? trussLabel,
                    x: device?.position?.x ?? device?.x ?? 0,
                    y: device?.position?.y ?? device?.y ?? 0,
                    width: Number.isFinite(Number(device?.width))
                        ? Number(device.width)
                        : (LEGACY_TRUSS_WIDTH_PCT / 100) * rect.width,
                    rotation: Number.isFinite(Number(device?.rotation)) ? Number(device.rotation) : 0,
                    color: device?.color ?? undefined,
                }))
                .filter((truss) => truss.id);
            tasks.push(api.setLightingTrusses({ path: scenePath, trusses }));
        }

        if (api?.setLightingSceneLayoutUnit) {
            tasks.push(api.setLightingSceneLayoutUnit({ path: scenePath, unit: "px" }));
        }

        if (tasks.length) {
            Promise.allSettled(tasks).catch(() => undefined);
        }
    }, [
        configScenePath,
        devices,
        sceneLayoutUnit,
        selectedScene,
        sceneLoadedPath,
        setDevices,
        setSceneLayoutUnit,
        stageRef,
        t,
    ]);

    const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        const deviceId =
            event.dataTransfer.getData("application/x-stage-palette") ||
            event.dataTransfer.getData("text/plain");
        const deviceTypeId = event.dataTransfer.getData("application/x-stage-device-type-id");
        const deviceTypeEntry =
            deviceTypeId && deviceTypes.length
                ? deviceTypes.find((entry) => entry.id === deviceTypeId)
                : undefined;
        const device = deviceTypeEntry?.device ?? PALETTE.find((p) => p.ID === deviceId);
        const target = stageRef.current ?? (event.currentTarget as HTMLElement);
        const point = target ? Cursor.getRelativePoint(target, event.clientX, event.clientY, pan, zoom) : null;
        const scene = selectedScene && selectedScene !== "none" ? selectedScene : null;
        if (!device || !point || !scene) return;
        try {
            const created = await device.create(scene, point, deviceTypeEntry?.id);
            devices.forEach(dv => {
                dv.selected = dv.id == created.device.id;
            })
        } catch (err) {
            console.warn("[Workspace] failed to create palette device", err);
        }
    };

    return (
        <div
            ref={stageRef as any}
            className="h-full relative module-1 overflow-hidden focus:outline-none"
            tabIndex={0}
            onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
            }}
            onDrop={handleDrop}
        >
            <Background />
            <Content devices={devices} />
            <Controls />
            <Drag />
            <SelectionSquare />
            <Guides />
            <ContextMenu />
        </div>
    );
}

export default Workspace;
