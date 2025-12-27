import type { DragEvent } from "react";
import Background from "./Hooks/Background";
import Content from "./Hooks/Content";
import Drag from "./Hooks/Drag";
import { useZoomContext } from "../../contexts/ZoomContext";
import { useDevicesScenes } from "../../contexts/DevicesScenesContext";
import { useSelectedScene } from "../../contexts/SelectedSceneContext";
import { PALETTE } from "./constants";
import * as Cursor from "./Hooks/Cursor";

function Workspace() {
    const { devices } = useDevicesScenes();
    const { Controls, stageRef, zoom, pan } = useZoomContext();
    const { selectedScene } = useSelectedScene();

    const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        const deviceId =
            event.dataTransfer.getData("application/x-stage-palette") ||
            event.dataTransfer.getData("text/plain");
        const device = PALETTE.find((p) => p.ID === deviceId);
        const target = stageRef.current ?? (event.currentTarget as HTMLElement);
        const point = target ? Cursor.getRelativePoint(target, event.clientX, event.clientY, pan, zoom) : null;
        const scene = selectedScene && selectedScene !== "none" ? selectedScene : null;
        if (!device || !point || !scene) return;
        try {
            await device.create(scene, point);
        } catch (err) {
            console.warn("[Workspace] failed to create palette device", err);
        }
    };

    return (
        <div
            ref={stageRef as any}
            className="h-full relative module-1 overflow-hidden"
            onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
            }}
            onDrop={handleDrop}
        >
            <Background />
            <Content devices={devices} zoom={zoom} pan={pan} />
            <Controls />
            <Drag />
        </div>
    );
}

export default Workspace;
