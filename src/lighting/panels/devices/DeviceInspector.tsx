import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLighting, useSelectedDevices } from "@/lighting/Context";
import { DMX_GROUP_VALUES, DMXGroup } from "@/lighting/Channels";
import Fader from "@/components/Fader";
import type { SceneData, SceneDevice } from "@/lighting/scenes/SceneSystem";
import { getDeviceModelById } from "@/lighting/devices/List";
import { NavSelect } from "@/components/NavSelect";
import DeviceModelWindow, { listDeviceModels } from "./DeviceModelWindow";

const MIN_CHANNEL = 1;
const MAX_CHANNEL = 512;

function toAddressDigits(channel: number): string {
    const normalized = Math.max(0, Math.min(MAX_CHANNEL, Math.trunc(channel)));
    return normalized.toString();
}

function toChannelNumber(digits: string): number {
    if (!digits) return 0;
    const parsed = Number.parseInt(digits, 10);
    if (!Number.isFinite(parsed)) return 0;
    return Math.max(0, Math.min(MAX_CHANNEL, parsed));
}

function normalizeAddressDigits(digits: string): string {
    const normalized = toChannelNumber(digits);
    return normalized === 0 ? "0" : normalized.toString();
}

function shallowEqualRecord(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
    if (left === right) return true;
    const leftEntries = Object.entries(left);
    const rightEntries = Object.entries(right);
    if (leftEntries.length !== rightEntries.length) return false;
    for (const [key, leftValue] of leftEntries) {
        if (!Object.prototype.hasOwnProperty.call(right, key)) return false;
        if (!Object.is(leftValue, right[key])) return false;
    }
    return true;
}

export function DeviceInspector({ device }: { device: SceneDevice }) {
    const { sceneData, saveScene } = useLighting();
    const selectedDevices = useSelectedDevices();
    const sceneDevice = useMemo(
        () => sceneData?.devices.find((entry) => entry.id === device.id) ?? device,
        [sceneData, device],
    );
    const [addressDigits, setAddressDigits] = useState(() => toAddressDigits(sceneDevice.channel));
    const [label, setLabel] = useState(() => sceneDevice.label);
    const [modelWindowOpen, setModelWindowOpen] = useState(false);
    const [pluginDraftValues, setPluginDraftValues] = useState<Record<string, number>>({});
    const latestSceneRef = useRef<SceneData | null>(sceneData);
    const pendingSceneRef = useRef<SceneData | null>(null);
    const savingRef = useRef(false);
    const deviceModels = useMemo(() => listDeviceModels(), []);
    const selectedDeviceClass = useMemo(
        () => getDeviceModelById(sceneDevice.device_model),
        [sceneDevice.device_model],
    );
    const selectedDeviceModel = useMemo(
        () => deviceModels.find((entry) => entry.id === sceneDevice.device_model) ?? null,
        [deviceModels, sceneDevice.device_model],
    );
    const pluginInspectorEntries = useMemo(
        () => selectedDeviceClass?.getPluginInspectorEntries(sceneDevice.plugins) ?? [],
        [sceneDevice.plugins, selectedDeviceClass],
    );
    const pluginInspectorEntriesKey = useMemo(
        () => pluginInspectorEntries
            .map((entry) => `${entry.key}:${String(entry.value)}`)
            .join("|"),
        [pluginInspectorEntries],
    );
    const targetDeviceIds = useMemo(() => {
        const selectedIds = selectedDevices.map((entry) => entry.id);
        if (selectedIds.length === 0) return [sceneDevice.id];
        if (!selectedIds.includes(sceneDevice.id)) return [sceneDevice.id];
        return [...new Set(selectedIds)];
    }, [sceneDevice.id, selectedDevices]);
    const addressValue = `${sceneDevice.channels_group}${addressDigits.padStart(3, "0")}`;

    useEffect(() => {
        if (pendingSceneRef.current || savingRef.current) return;
        latestSceneRef.current = sceneData;
    }, [sceneData]);

    useEffect(() => {
        setAddressDigits(toAddressDigits(sceneDevice.channel));
    }, [sceneDevice.id, sceneDevice.channel]);

    useEffect(() => {
        setLabel(sceneDevice.label);
    }, [sceneDevice.id]);

    useEffect(() => {
        setModelWindowOpen(false);
    }, [sceneDevice.id]);

    useEffect(() => {
        if (savingRef.current || pendingSceneRef.current) return;
        const nextDraftValues: Record<string, number> = {};
        pluginInspectorEntries.forEach((entry) => {
            const numericValue = Number(entry.value);
            if (!Number.isFinite(numericValue)) return;
            nextDraftValues[entry.key] = numericValue;
        });
        setPluginDraftValues(nextDraftValues);
    }, [sceneDevice.id, sceneDevice.device_model, pluginInspectorEntriesKey, pluginInspectorEntries]);

    const flushPendingScene = useCallback(() => {
        if (savingRef.current) return;
        savingRef.current = true;

        void (async () => {
            try {
                while (pendingSceneRef.current) {
                    const nextScene = pendingSceneRef.current;
                    pendingSceneRef.current = null;
                    await saveScene(nextScene);
                }
            } catch (error) {
                console.warn("failed to queue device patch", error);
            } finally {
                savingRef.current = false;
                if (pendingSceneRef.current) {
                    flushPendingScene();
                }
            }
        })();
    }, [saveScene]);

    const persistSelectedDevices = useCallback((update: (current: SceneDevice) => SceneDevice) => {
        const currentScene = latestSceneRef.current;
        if (!currentScene) return;
        const targets = new Set(targetDeviceIds);
        if (targets.size === 0) return;

        let changed = false;
        const nextDevices = currentScene.devices.map((entry) => {
            if (!targets.has(entry.id)) return entry;
            const nextEntry = update(entry);
            if (nextEntry !== entry) {
                changed = true;
            }
            return nextEntry;
        });
        if (!changed) return;
        const nextScene = { ...currentScene, devices: nextDevices };
        latestSceneRef.current = nextScene;
        pendingSceneRef.current = nextScene;
        flushPendingScene();
    }, [flushPendingScene, targetDeviceIds]);

    const persistDevicePatch = useCallback((patch: Partial<SceneDevice>) => {
        persistSelectedDevices((current) => {
            let changed = false;
            const next: SceneDevice = { ...current };
            (Object.keys(patch) as Array<keyof SceneDevice>).forEach((key) => {
                const value = patch[key];
                if (value === undefined) return;
                if (Object.is(current[key], value)) return;
                (next as unknown as Record<string, unknown>)[key] = value as unknown;
                changed = true;
            });
            return changed ? next : current;
        });
    }, [persistSelectedDevices]);

    const commitChannelIfValid = useCallback((channelCandidate: number) => {
        if (channelCandidate < MIN_CHANNEL || channelCandidate > MAX_CHANNEL) return;
        persistDevicePatch({ channel: channelCandidate });
    }, [persistDevicePatch]);

    const updatePluginValue = useCallback((pluginKey: string, value: number) => {
        persistSelectedDevices((current) => {
            const DeviceClass = getDeviceModelById(current.device_model);
            if (!DeviceClass) return current;
            const currentValue = DeviceClass.getPluginValue(current.plugins, pluginKey);
            if (currentValue === undefined) return current;

            const nextPlugins = DeviceClass.setPluginValue(current.plugins, pluginKey, value);
            if (shallowEqualRecord(current.plugins, nextPlugins)) return current;
            return {
                ...current,
                plugins: nextPlugins,
            };
        });
    }, [persistSelectedDevices]);
    
    return (
        <main className="h-full flex flex-col gap-px">
            <div className="module py-2 flex justify-center">
                <input
                    type="text"
                    inputMode="numeric"
                    pattern="[A-P][0-9]{3}"
                    value={addressValue}
                    readOnly
                    onKeyDown={(e) => {
                        if (e.ctrlKey || e.metaKey || e.altKey) {
                            return;
                        }

                        if (e.key === "Backspace" || e.key === "Delete") {
                            e.preventDefault();
                            setAddressDigits((prev) => {
                                const nextRaw = prev === "0" ? "0" : prev.slice(0, -1);
                                const nextDigits = normalizeAddressDigits(nextRaw);
                                const nextChannel = toChannelNumber(nextDigits);
                                commitChannelIfValid(nextChannel);
                                return nextDigits;
                            });
                            return;
                        }

                        if (
                            e.key === "Tab" ||
                            e.key === "ArrowLeft" ||
                            e.key === "ArrowRight" ||
                            e.key === "Home" ||
                            e.key === "End"
                        ) {
                            return;
                        }

                        const isDigit = /^[0-9]$/.test(e.key);
                        if (isDigit) {
                            e.preventDefault();
                            setAddressDigits((prev) => {
                                const base = prev === "0" ? "" : prev;
                                if (base.length >= 3) return prev;
                                const nextRaw = base + e.key;
                                const nextDigits = normalizeAddressDigits(nextRaw);
                                const nextChannel = toChannelNumber(nextDigits);
                                commitChannelIfValid(nextChannel);
                                return nextDigits;
                            });
                            return;
                        }

                        e.preventDefault();
                    }}
                    className="text-end text-2xl text-gray-500 sevenseg appearance-none w-[5ch] bg-transparent border-0 outline-none"
                />
            </div>
            <div className="bg-module flex items-center justify-between px-2">
                <p className="text-gray-500 text-sm">DMX Group</p>
                <NavSelect
                    label={"DMX Group"}
                    value={sceneDevice.channels_group}
                    onValueChange={(value) => {
                        if (!DMX_GROUP_VALUES.includes(value as DMXGroup)) return;
                        persistDevicePatch({ channels_group: value as DMXGroup });
                    }}
                    data-tauri-drag-region="false"
                    items={DMX_GROUP_VALUES.map((group, i) => ({
                        value: group,
                        content: `DMX ${group} (${i + 1})`,
                        selected: sceneDevice.channels_group === group,
                    }))}
                />
            </div>
            <main className="flex">
                <div className="bg-module flex items-center w-14 px-2">
                    <p className="text-gray-500 text-sm">Name</p>
                </div>
                <input
                    value={label}
                    onChange={(e) => {
                        const nextLabel = e.target.value;
                        setLabel(nextLabel);
                        persistDevicePatch({ label: nextLabel === "" ? "New Device" : nextLabel });
                    }}
                    onBlur={() => {
                        if (label !== "") return;
                        const fallbackLabel = "New Device";
                        setLabel(fallbackLabel);
                        persistDevicePatch({ label: fallbackLabel });
                    }}
                    placeholder="Device name"
                    autoComplete="off"
                    className="module-1 border-0 px-2 py-1 text-sm text-gray-200 outline-none flex-1 w-full"
                    maxLength={12}
                />
            </main>
            <main className="flex flex-col">
                <main className="flex">
                    <span className="bg-module flex-1 flex px-1 items-center text-sm text-gray-300 font-semibold justify-between py-0.5">
                        {selectedDeviceModel?.label ?? "No model selected"}
                    </span>
                    <button
                        type="button"
                        onClick={() => setModelWindowOpen(true)}
                        className="cursor-pointer text-gray-400 hover:text-gray-300 bg-module px-2 text-[.8em] font-bold"
                    >
                        Set
                    </button>
                </main>
                <main className="flex">
                    <main className="flex-1 text-sm text-gray-500 flex flex-col">
                        <ul className="bg-module-1 p-2">
                            <li>Brand: {selectedDeviceModel?.brand ?? "Unknown"}</li>
                            <li>Model: {selectedDeviceModel?.model ?? "Unknown"}</li>
                            <li>Channels: {selectedDeviceModel?.channels ?? "Unknown"}</li>
                        </ul>
                    </main>
                    <div className="bg-module-1 p-2">
                        {selectedDeviceModel?.image ? (
                            <img src={selectedDeviceModel.image} alt={selectedDeviceModel.label} className="size-15 object-cover select-none [user-drag:none] [-webkit-user-drag:none]" />
                        ) : (
                            <div className="size-15 bg-module flex items-center justify-center text-gray-500 text-[10px]">No image</div>
                        )}
                    </div>
                </main>
            </main>
            <DeviceModelWindow
                open={modelWindowOpen}
                onClose={() => setModelWindowOpen(false)}
                selectedModelId={sceneDevice.device_model}
                onSelect={(modelId) => {
                    const DeviceClass = getDeviceModelById(modelId);
                    persistSelectedDevices((current) => {
                        const nextPlugins = DeviceClass
                            ? DeviceClass.normalizePluginState(current.plugins)
                            : {};
                        if (
                            current.device_model === modelId &&
                            shallowEqualRecord(current.plugins, nextPlugins)
                        ) {
                            return current;
                        }
                        return {
                            ...current,
                            device_model: modelId,
                            plugins: nextPlugins,
                        };
                    });
                    setModelWindowOpen(false);
                }}
            />
            {pluginInspectorEntries.map((entry) => {
                if (entry.control.type !== "fader") return null;
                const min = Number.isFinite(entry.control.min) ? entry.control.min : 0;
                const max = Number.isFinite(entry.control.max) ? entry.control.max : min;
                const rawValue = Number(entry.value);
                const draftValue = pluginDraftValues[entry.key];
                const value = Number.isFinite(draftValue)
                    ? draftValue
                    : Number.isFinite(rawValue)
                        ? rawValue
                        : min;
                const step = Number.isFinite(entry.control.step) ? Number(entry.control.step) : null;
                const decimals = step && step > 0 && step < 1 ? 2 : 0;

                return (
                    <main key={entry.key} className="flex">
                        <div className="bg-module flex items-center w-14 px-2">
                            <p className="text-gray-500 text-sm">{entry.label}</p>
                        </div>
                        <div className="module-1 flex-1 px-2 flex items-center gap-2">
                            <Fader
                                orientation={entry.control.orientation ?? "horizontal"}
                                className="w-full! max-w-full! my-2"
                                height="100%"
                                min={min}
                                max={max}
                                value={value}
                                onChange={(next) => {
                                    const candidate = step && step > 0
                                        ? Number((Math.round(next / step) * step).toFixed(2))
                                        : next;
                                    setPluginDraftValues((current) => {
                                        if (Object.is(current[entry.key], candidate)) return current;
                                        return {
                                            ...current,
                                            [entry.key]: candidate,
                                        };
                                    });
                                    updatePluginValue(entry.key, candidate);
                                }}
                            />
                            <span className="text-[11px] text-gray-400 w-11 text-right">
                                {decimals > 0 ? value.toFixed(decimals) : Math.round(value)}
                            </span>
                        </div>
                    </main>
                );
            })}
            <div className="flex-1 bg-module-1"></div>
        </main>
    );
}
