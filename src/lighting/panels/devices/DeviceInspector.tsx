import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLighting } from "@/lighting/Context";
import { DMX_GROUP_VALUES, DMXGroup } from "@/lighting/Channels";
import type { SceneData, SceneDevice } from "@/lighting/scenes/SceneSystem";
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

export function DeviceInspector({ device }: { device: SceneDevice }) {
    const { sceneData, saveScene } = useLighting();
    const sceneDevice = useMemo(
        () => sceneData?.devices.find((entry) => entry.id === device.id) ?? device,
        [sceneData, device],
    );
    const [addressDigits, setAddressDigits] = useState(() => toAddressDigits(sceneDevice.channel));
    const [label, setLabel] = useState(() => sceneDevice.label);
    const [modelWindowOpen, setModelWindowOpen] = useState(false);
    const latestSceneRef = useRef<SceneData | null>(sceneData);
    const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
    const deviceModels = useMemo(() => listDeviceModels(), []);
    const selectedDeviceModel = useMemo(
        () => deviceModels.find((entry) => entry.id === sceneDevice.device_model) ?? null,
        [deviceModels, sceneDevice.device_model],
    );
    const addressValue = `${sceneDevice.channels_group}${addressDigits.padStart(3, "0")}`;

    useEffect(() => {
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

    const persistDevicePatch = useCallback((patch: Partial<SceneDevice>) => {
        saveQueueRef.current = saveQueueRef.current
            .then(async () => {
                const currentScene = latestSceneRef.current;
                if (!currentScene) return;
                const deviceIndex = currentScene.devices.findIndex((entry) => entry.id === sceneDevice.id);
                if (deviceIndex < 0) return;

                const nextDevices = [...currentScene.devices];
                nextDevices[deviceIndex] = { ...nextDevices[deviceIndex], ...patch };
                const nextScene = { ...currentScene, devices: nextDevices };
                latestSceneRef.current = nextScene;
                await saveScene(nextScene);
            })
            .catch((error) => {
                console.warn("failed to queue device patch", error);
            });
    }, [saveScene, sceneDevice.id]);

    const commitChannelIfValid = useCallback((channelCandidate: number) => {
        if (channelCandidate < MIN_CHANNEL || channelCandidate > MAX_CHANNEL) return;
        persistDevicePatch({ channel: channelCandidate });
    }, [persistDevicePatch]);
    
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
                    persistDevicePatch({ device_model: modelId });
                    setModelWindowOpen(false);
                }}
            />
            <div className="flex-1 bg-module-1"></div>
        </main>
    );
}
