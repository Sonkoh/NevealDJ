import { NavSelect } from "@/components/NavSelect";
import { useLighting } from "@/lighting/Context";
import { useNotify } from "@/notifications/NotificationsContext";
import { openPath } from "@tauri-apps/plugin-opener";
import { useEffect, useMemo, useRef, useState } from "react";
import AddSceneWindow from "./AddSceneWindow";
import { Editor } from "./Editor";
import { useI18n } from "@/i18n";
import Fader from "@/components/Fader";

export function WorkspacePanel() {
    const { t } = useI18n();
    const {
        scenes,
        scenesDir,
        selectedScenePath,
        setSelectedScenePath,
        editMode,
        setEditMode,
        refreshScenes,
    } = useLighting();
    const notify = useNotify();
    const NONE_VALUE = "__none__";
    const ADD_VALUE = "__add_scene__";
    const [addSceneOpen, setAddSceneOpen] = useState(false);
    const [editorLightLevel, setEditorLightLevel] = useState(255);
    const lastValidSelectionRef = useRef<string | null>(selectedScenePath ?? null);
    const items = useMemo(
        () => {
            const list = [
                {
                    value: NONE_VALUE,
                    content: t("workspace.scene.none"),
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
                    content: t("workspace.scene.add"),
                    selected: false,
                },
            ];
            return list;
        },
        [scenes, selectedScenePath, t],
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
            setEditMode(false);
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
        setEditMode(false);
        setSelectedScenePath(value || null);
        lastValidSelectionRef.current = value || null;
    };

    const handleOpenScenesFolder = async () => {
        if (!scenesDir) return;
        try {
            await openPath(scenesDir);
        } catch (error) {
            console.warn("failed to open scenes folder", error);
            notify({ message: t("workspace.errors.open_scenes_folder"), kind: "error" });
        }
    };

    return (
        <main className="flex flex-col gap-px h-full">
            <main className="h-6 flex" onMouseDown={() => { void refreshScenes(); }}>
                <div className="bg-module flex-1">
                    <NavSelect
                        label={t("workspace.scenes.label")}
                        onValueChange={handleSceneChange}
                        value={selectedScenePath ?? NONE_VALUE}
                        data-tauri-drag-region="false"
                        items={items}
                    />
                </div>
                <div className="w-20 px-2 flex items-center">
                    <Fader
                        orientation="horizontal"
                        className="w-full! max-w-full!"
                        max={255}
                        min={0}
                        value={editorLightLevel}
                        onChange={(next) => setEditorLightLevel(Math.round(next))}
                        title={`Editor light ${editorLightLevel}`}
                    />
                </div>
                <button
                    type="button"
                    onClick={() => setEditMode(!editMode)}
                    className={`${editMode ? "bg-module-1 text-gray-400" : "bg-module"} flex items-center justify-center cursor-pointer text-sm px-2 active:bg-module-1`}
                >
                    {t("workspace.edit_mode")}
                </button>
                <button
                    type="button"
                    onClick={handleOpenScenesFolder}
                    className="bg-module flex size-6 items-center justify-center cursor-pointer active:bg-module-1"
                >
                    <span className="material-symbols-outlined text-[14px]! filled">
                        folder
                    </span>
                </button>
            </main>
            <div className="flex-1">
                {selectedScenePath != null ?
                    <Editor editorLightLevel={editorLightLevel} />
                    : <div className="flex items-center justify-center text-gray-400 h-full">
                        {t("workspace.no_scene_loaded")}
                    </div>}
            </div>
            <AddSceneWindow open={addSceneOpen} onClose={() => setAddSceneOpen(false)} />
        </main>
    );
}
