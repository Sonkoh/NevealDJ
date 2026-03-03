import { NavSelect } from "@/components/NavSelect";
import { useLighting } from "@/lighting/Context";
import { useNotify } from "@/notifications/NotificationsContext";
import { openPath } from "@tauri-apps/plugin-opener";
import { useEffect, useMemo, useRef, useState } from "react";
import AddSceneWindow from "./AddSceneWindow";

export function WorkspacePanel() {
    const { scenes, scenesDir, selectedScenePath, setSelectedScenePath, refreshScenes } = useLighting();
    const notify = useNotify();
    const NONE_VALUE = "__none__";
    const ADD_VALUE = "__add_scene__";
    const [addSceneOpen, setAddSceneOpen] = useState(false);
    const lastValidSelectionRef = useRef<string | null>(selectedScenePath ?? null);
    const items = useMemo(
        () => {
            const list = [
                {
                    value: NONE_VALUE,
                    content: "None",
                    selected: !selectedScenePath,
                },
                ...scenes.map((scene) => {
                    const label = scene.name.replace(/\.nveal\.scene$/i, "");
                    return {
                        value: scene.path,
                        content: label,
                        selected: scene.path === selectedScenePath,
                    };
                }),
                {
                    value: ADD_VALUE,
                    content: "Add Scene",
                    selected: false,
                },
            ];
            return list;
        },
        [scenes, selectedScenePath],
    );

    useEffect(() => {
        if (!selectedScenePath) {
            lastValidSelectionRef.current = null;
            return;
        }
        if (scenes.some((scene) => scene.path === selectedScenePath)) {
            lastValidSelectionRef.current = selectedScenePath;
        }
    }, [selectedScenePath, scenes]);

    const handleSceneChange = (value: string) => {
        if (value === NONE_VALUE) {
            setSelectedScenePath(null);
            lastValidSelectionRef.current = null;
            return;
        }
        if (value === ADD_VALUE) {
            const isStillValid = lastValidSelectionRef.current
                ? scenes.some((scene) => scene.path === lastValidSelectionRef.current)
                : false;
            setSelectedScenePath(isStillValid ? lastValidSelectionRef.current : null);
            setAddSceneOpen(true);
            return;
        }
        setSelectedScenePath(value || null);
        lastValidSelectionRef.current = value || null;
    };

    const handleOpenScenesFolder = async () => {
        if (!scenesDir) return;
        try {
            await openPath(scenesDir);
        } catch (error) {
            console.warn("failed to open scenes folder", error);
            notify({ message: "Failed to open scenes folder", kind: "error" });
        }
    };

    return (
        <main className="flex flex-col gap-px h-full">
            <main className="h-6 flex" onMouseDown={() => { void refreshScenes(); }}>
                <div className="bg-module flex-1">
                    <NavSelect
                        label={"Scenes"}
                        onValueChange={handleSceneChange}
                        value={selectedScenePath ?? NONE_VALUE}
                        data-tauri-drag-region="false"
                        items={items}
                    />
                </div>
                <main>
                    <button
                        type="button"
                        onClick={handleOpenScenesFolder}
                        className="bg-module flex size-6 items-center justify-center cursor-pointer active:!bg-[#020409]"
                    >
                        <span className="material-symbols-outlined text-[14px]! filled">
                            folder
                        </span>
                    </button>
                </main>
            </main>
            <div className="flex-1 module-1">
                asd
            </div>
            <AddSceneWindow open={addSceneOpen} onClose={() => setAddSceneOpen(false)} />
        </main>
    );
}
