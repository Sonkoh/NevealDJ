import { useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import Bind from "./Bind";

type AppConfigDraft = {
    language: string;
    visibleDeckCount: number;
    lightingPath: string;
    lightingDir: string;
    lightingKeybinds: Record<string, string>;
};

type ConfigModalProps = {
    open: boolean;
    onClose: () => void;
    onVisibleDecksChange: (count: number) => void;
};

function ConfigModal({ open: isOpen, onClose, onVisibleDecksChange }: ConfigModalProps) {
    const [configLoading, setConfigLoading] = useState(false);
    const [configError, setConfigError] = useState<string | null>(null);
    const [configSection, setConfigSection] = useState<
        "general" | "mixer" | "lighting" | "keybinds"
    >("general");
    const [configDraft, setConfigDraft] = useState<AppConfigDraft>({
        language: "en",
        visibleDeckCount: 2,
        lightingPath: "",
        lightingDir: "",
        lightingKeybinds: {},
    });
    const saveTimerRef = useRef<number | null>(null);
    const skipNextSaveRef = useRef(true);

    useEffect(() => {
        if (!isOpen) return;
        let active = true;
        setConfigLoading(true);
        setConfigError(null);
        (async () => {
            try {
                const config = await (window as any).nevealdj?.getConfig?.();
                if (!active || !config) return;
                const next: AppConfigDraft = {
                    language: typeof config?.language === "string" ? config.language : "en",
                    visibleDeckCount: Number(config?.mixer?.visibleDeckCount) || 2,
                    lightingPath: typeof config?.lighting?.path === "string" ? config.lighting.path : "",
                    lightingDir: typeof config?.lighting?.dir === "string" ? config.lighting.dir : "",
                    lightingKeybinds:
                        typeof config?.keybinds?.lighting === "object" && config?.keybinds?.lighting
                            ? config.keybinds.lighting
                            : {},
                };
                setConfigDraft(next);
                skipNextSaveRef.current = true;
                window.dispatchEvent(
                    new CustomEvent("nevealdj:config:keybinds", {
                        detail: { lighting: next.lightingKeybinds },
                    }),
                );
            } catch (err) {
                if (!active) return;
                setConfigError("Failed to load configuration.");
            } finally {
                if (active) setConfigLoading(false);
            }
        })();
        return () => {
            active = false;
        };
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen || configLoading) return;
        if (skipNextSaveRef.current) {
            skipNextSaveRef.current = false;
            return;
        }
        if (saveTimerRef.current !== null) {
            window.clearTimeout(saveTimerRef.current);
        }
        saveTimerRef.current = window.setTimeout(async () => {
            saveTimerRef.current = null;
            setConfigError(null);
            try {
                const payload = {
                    language: configDraft.language,
                    mixer: {
                        visibleDeckCount: Number(configDraft.visibleDeckCount),
                    },
                    lighting: {
                        path: configDraft.lightingPath || null,
                        dir: configDraft.lightingDir || null,
                    },
                    keybinds: {
                        lighting: configDraft.lightingKeybinds,
                    },
                };
                await (window as any).nevealdj?.setConfig?.(payload);
                window.dispatchEvent(
                    new CustomEvent("nevealdj:config:keybinds", {
                        detail: { lighting: configDraft.lightingKeybinds },
                    }),
                );
                window.dispatchEvent(new CustomEvent("nevealdj:config:locale"));
            } catch (err) {
                setConfigError("Failed to save configuration.");
            }
        }, 150);
        return () => {
            if (saveTimerRef.current !== null) {
                window.clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
            }
        };
    }, [configDraft, configLoading, isOpen]);

    const handlePickLightingDir = async () => {
        try {
            if (!isOpen) return;
            const result = await openDialog({
                multiple: false,
                directory: true,
            });
            if (typeof result === "string") {
                setConfigDraft((prev) => ({
                    ...prev,
                    lightingDir: result,
                }));
            }
        } catch (err) {
            // ignore picker errors
        }
    };

    const handleResetLightingPaths = async () => {
        try {
            const dir = await (window as any).nevealdj?.getLightingDefaultScenesDir?.();
            setConfigDraft((prev) => ({
                ...prev,
                lightingDir: typeof dir === "string" ? dir : "",
            }));
        } catch (err) {
            setConfigDraft((prev) => ({
                ...prev,
                lightingDir: "",
            }));
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-100 flex items-center justify-center bg-black/60" data-config-modal="true">
            <div className="module-1 w-[600px] h-[560px] overflow-hidden rounded-md shadow-2xl">
                <div className="module flex justify-between items-center px-2 min-h-7">
                    <p className="text-sm text-gray-400 font-bold">Config</p>
                    <div className="flex gap-1">
                        <button onClick={onClose} className="border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer">
                            <i className="pi pi-times text-gray-500 text-[.8em]"></i>
                        </button>
                    </div>
                </div>
                <div className="grid grid-cols-[150px_1fr] h-[calc(100%-40px)]">
                    <aside className="border-r border-gray-800 p-2 flex flex-col gap-3">
                        <div className="module-1 flex flex-col gap-1 text-xs text-gray-400">
                            <span className="uppercase tracking-wide text-gray-500 font-bold">NEVEAL DJ</span>
                            {[
                                { id: "general", label: "General" },
                                { id: "mixer", label: "Mixer" },
                                { id: "lighting", label: "Lighting" },
                                { id: "keybinds", label: "Keybinds" },
                            ].map((item) => {
                                const active = configSection === item.id;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => setConfigSection(item.id as typeof configSection)}
                                        className={`text-left px-2 py-1 border-0 cursor-pointer border-s-2 bg-transparent text-sm ${active ? "bg-gray-800 text-gray-100 border-white" : "text-gray-400 hover:bg-gray-900 border-transparent rounded"}`}
                                    >
                                        {item.label}
                                    </button>
                                );
                            })}
                        </div>
                    </aside>
                    <section className="p-4 overflow-auto flex flex-col gap-4">
                        {configLoading ? (
                            <div className="text-sm text-gray-400">Loading configuration...</div>
                        ) : (
                            <div className="grid gap-4 max-w-[520px] overflow-y-scroll">
                                {configSection === "general" ? (
                                    <div className="grid gap-2">
                                        <div className="text-xs text-gray-500 uppercase tracking-wide">General</div>
                                        <label className="flex items-center justify-between gap-4">
                                            <span className="text-sm text-gray-300">Language</span>
                                            <select
                                                className="module w-40 h-8 px-2 text-sm text-gray-200 bg-transparent border border-gray-700 rounded"
                                                value={configDraft.language}
                                                onChange={(event) =>
                                                    setConfigDraft((prev) => ({
                                                        ...prev,
                                                        language: event.target.value,
                                                    }))
                                                }
                                            >
                                                <option value="en">English</option>
                                                <option value="es">Español</option>
                                            </select>
                                        </label>
                                    </div>
                                ) : null}
                                {configSection === "mixer" ? (
                                    <div className="grid gap-2">
                                        <div className="text-xs text-gray-500 uppercase tracking-wide">Mixer</div>
                                        <label className="flex items-center justify-between gap-4">
                                            <span className="text-sm text-gray-300">Visible decks</span>
                                            <select
                                                className="module w-40 h-8 px-2 text-sm text-gray-200 bg-transparent border border-gray-700 rounded"
                                                value={configDraft.visibleDeckCount}
                                                onChange={(event) => {
                                                    const nextValue = Number(event.target.value);
                                                    onVisibleDecksChange(nextValue);
                                                    setConfigDraft((prev) => ({
                                                        ...prev,
                                                        visibleDeckCount: nextValue,
                                                    }));
                                                }}
                                            >
                                                <option value={2}>2</option>
                                                <option value={4}>4</option>
                                                <option value={6}>6</option>
                                            </select>
                                        </label>
                                    </div>
                                ) : null}
                                {configSection === "lighting" ? (
                                    <div className="grid gap-2">
                                        <div className="text-xs text-gray-500 uppercase tracking-wide">Lighting</div>
                                        <label className="grid gap-1">
                                            <span className="text-sm text-gray-300">Scenes dir</span>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    className="module h-8 flex-1 px-2 text-sm text-gray-200 bg-transparent border border-gray-700 rounded"
                                                    value={configDraft.lightingDir}
                                                    readOnly
                                                    onClick={handlePickLightingDir}
                                                    placeholder="directory"
                                                />
                                                <button
                                                    type="button"
                                                    className="h-8 px-3 text-xs rounded border border-gray-700 bg-gray-900 text-gray-300 hover:bg-gray-800"
                                                    onClick={handlePickLightingDir}
                                                    data-no-drag="true"
                                                >
                                                    Browse
                                                </button>
                                                <button
                                                    type="button"
                                                    className="h-8 px-3 text-xs rounded border border-gray-700 bg-transparent text-gray-400 hover:bg-gray-900"
                                                    onClick={handleResetLightingPaths}
                                                    data-no-drag="true"
                                                >
                                                    Reset
                                                </button>
                                            </div>
                                        </label>
                                    </div>
                                ) : null}
                                {configSection === "keybinds" ? (
                                    <div className="grid gap-2">
                                        <div className="text-xs text-gray-500 uppercase tracking-wide">Keybinds</div>
                                        <div className="module-1 p-2 grid gap-3">
                                            <div className="text-xs text-gray-400 uppercase tracking-wide">Lighting</div>
                                            <div>
                                                {Array.from({ length: 100 }).map((_, idx) => {
                                                    const cueId = `cue-${idx + 1}`;
                                                    return (
                                                        <Bind
                                                            key={cueId}
                                                            label={`Cue ${idx + 1}`}
                                                            value={configDraft.lightingKeybinds[cueId]}
                                                            onChange={(next) =>
                                                                setConfigDraft((prev) => ({
                                                                    ...prev,
                                                                    lightingKeybinds: {
                                                                        ...prev.lightingKeybinds,
                                                                        [cueId]: next ?? "",
                                                                    },
                                                                }))
                                                            }
                                                        />
                                                    );
                                                })}
                                                <Bind
                                                    label="Reset"
                                                    value={configDraft.lightingKeybinds.reset}
                                                    onChange={(next) =>
                                                        setConfigDraft((prev) => ({
                                                            ...prev,
                                                            lightingKeybinds: {
                                                                ...prev.lightingKeybinds,
                                                                reset: next ?? "",
                                                            },
                                                        }))
                                                    }
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ) : null}
                                {configError ? (
                                    <div className="text-xs text-red-400">{configError}</div>
                                ) : null}
                            </div>
                        )}
                    </section>
                </div>
            </div>
        </div>
    );
}

export default ConfigModal;
