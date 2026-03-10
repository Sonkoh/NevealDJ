import DraggableWindow from "@/components/DraggableWindow";
import { useLighting } from "@/lighting/Context";
import { useNotify } from "@/notifications/NotificationsContext";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { exists, mkdir, writeTextFile } from "@tauri-apps/plugin-fs";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useI18n } from "@/i18n";

const WINDOW_WIDTH = 320;
const WINDOW_HEIGHT = 56;

function sanitizeSceneName(raw: string) {
    const trimmed = raw.trim().replace(/\.nveal\.scene$/i, "").trim();
    const cleaned = trimmed.replace(/[\\/:*?"<>|]+/g, "").trim();
    return cleaned;
}

function toSnakeCase(raw: string) {
    return raw
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
}

type AddSceneWindowProps = {
    open: boolean;
    onClose: () => void;
};

export default function AddSceneWindow({ open, onClose }: AddSceneWindowProps) {
    const { t } = useI18n();
    const notify = useNotify();
    const { scenesDir, refreshScenes, setSelectedScenePath, setEditMode } = useLighting();
    const [name, setName] = useState("");
    const [saving, setSaving] = useState(false);
    const inputRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
        if (!open) return;
        setName("");
        setSaving(false);
        const focusTimer = window.setTimeout(() => {
            inputRef.current?.focus();
        }, 0);
        return () => window.clearTimeout(focusTimer);
    }, [open]);

    const handleSubmit = async () => {
        if (saving) return;
        const safeName = sanitizeSceneName(name);
        if (!safeName) {
            notify({ message: t("workspace.add_scene.errors.name_required"), kind: "error" });
            return;
        }

        setSaving(true);
        try {
            const baseDir = await appConfigDir();
            const dir = scenesDir ?? await join(baseDir, "scenes");
            await mkdir(dir, { recursive: true });
            const base = toSnakeCase(safeName) || "scene";
            const filename = `${base}-${Date.now()}.nveal.scene`;
            const path = await join(dir, filename);

            if (await exists(path)) {
                notify({ message: t("workspace.add_scene.errors.exists"), kind: "error" });
                setSaving(false);
                return;
            }

            await writeTextFile(
                path,
                JSON.stringify({ title: safeName, devices: [], decorations: [], folders: [] }, null, 2),
            );
            await refreshScenes();
            setSelectedScenePath(path);
            setEditMode(true);
            onClose();
        } catch (error) {
            console.warn("failed to create scene", error);
            notify({ message: t("workspace.add_scene.errors.create_failed"), kind: "error" });
        } finally {
            setSaving(false);
        }
    };

    const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void handleSubmit();
    };

    return (
        <DraggableWindow
            open={open}
            onClose={onClose}
            title={t("workspace.add_scene.title")}
            width={WINDOW_WIDTH}
            height={WINDOW_HEIGHT}
            initialPosition={{ y: 96 }}
            contentClassName="p-0"
        >
            <form onSubmit={handleFormSubmit} className="flex gap-px w-full">
                <input
                    ref={inputRef}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={t("workspace.add_scene.placeholder")}
                    autoComplete="false"
                    className="module-1 border-0 px-2 py-1 text-sm text-gray-200 outline-none flex-1"
                    maxLength={24}
                />
                <div className="flex justify-end">
                    <button
                        type="submit"
                        className="bg-module disabled:bg-module-1 disabled:text-gray-500 px-3 py-1 text-xs font-semibold cursor-pointer"
                        disabled={saving || name.length == 0}
                    >
                        {t("workspace.add_scene.submit")}
                    </button>
                </div>
            </form>
        </DraggableWindow>
    );
}
