import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { useLightingContext } from "../context/LightingContext";
import Device from "../workspace/devices/Device";
import { PALETTE } from "../workspace/constants";
import { nextId } from "../workspace/helpers";
import {
    normalizeSceneDeviceTypes,
    serializeSceneDeviceTypes,
    getDeviceLabelKey,
    type DeviceTypeEntry,
} from "../workspace/devices/deviceTypes";
import { Channels, type Channel } from "../workspace/devices/Channel";
import DMXChannel from "./DMXChannel";
import { useI18n } from "../../../i18n";
import { notifyError, notifySuccess } from "../../../shared/utils/notifications";

type Props = {
    containerRef: RefObject<HTMLElement>;
    onClose?: () => void;
};

type DragState = {
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    target: HTMLElement | null;
};

const DEFAULT_POSITION = { x: 0, y: 0 };
const DEFAULT_DEVICE_TYPE_ID =
    String(PALETTE.find((entry) => (entry as any).device !== false)?.ID ?? "").trim() || "CUSTOM";
const channelById = new Map<string, Channel>(
    Object.values(Channels).map((channel) => [channel.id, channel]),
);
const paletteById = new Map<string, typeof Device>();
PALETTE.forEach((entry) => {
    const id = String((entry as any).ID ?? "").toUpperCase();
    if (id) paletteById.set(id, entry);
});

export default function ConfigDevicesWindow({ containerRef, onClose }: Props) {
    const windowRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<DragState | null>(null);
    const lastSelectedTypeRef = useRef<string | null>(null);
    const [position, setPosition] = useState(DEFAULT_POSITION);
    const { deviceTypes, setDeviceTypes, configScenePath, selectedScene, devices, setDevices } = useLightingContext();
    const [loadingTypes, setLoadingTypes] = useState(false);
    const [selectedTypeId, setSelectedTypeId] = useState<string | null>(null);
    const [nameDraft, setNameDraft] = useState("");
    const [draftDeviceId, setDraftDeviceId] = useState("");
    const [draftConfig, setDraftConfig] = useState<Channel[]>([]);
    const [draftType, setDraftType] = useState<DeviceTypeEntry | null>(null);
    const [draftChannelCount, setDraftChannelCount] = useState<number>(18);
    const { t } = useI18n();
    const scenePath =
        configScenePath ?? (selectedScene && selectedScene !== "none" ? selectedScene : null);

    const clampPosition = useCallback(
        (x: number, y: number) => {
            const container = containerRef.current;
            const windowEl = windowRef.current;
            if (!container || !windowEl) return { x, y };
            const containerRect = container.getBoundingClientRect();
            const windowRect = windowEl.getBoundingClientRect();
            const maxX = Math.max(0, containerRect.width - windowRect.width);
            const maxY = Math.max(0, containerRect.height - windowRect.height);
            return {
                x: Math.min(Math.max(0, x), maxX),
                y: Math.min(Math.max(0, y), maxY),
            };
        },
        [containerRef],
    );

    const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        const target = event.currentTarget;
        target.setPointerCapture(event.pointerId);
        dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            originX: position.x,
            originY: position.y,
            target,
        };
    };

    useEffect(() => {
        const handleMove = (event: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag || event.pointerId !== drag.pointerId) return;
            const nextX = drag.originX + (event.clientX - drag.startX);
            const nextY = drag.originY + (event.clientY - drag.startY);
            setPosition(clampPosition(nextX, nextY));
        };

        const handleUp = (event: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag || event.pointerId !== drag.pointerId) return;
            dragRef.current = null;
            if (drag.target) {
                try {
                    drag.target.releasePointerCapture(event.pointerId);
                } catch (err) {
                    // ignore release errors
                }
            }
        };

        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", handleUp);
        window.addEventListener("pointercancel", handleUp);
        return () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", handleUp);
            window.removeEventListener("pointercancel", handleUp);
        };
    }, [clampPosition]);

    useEffect(() => {
        let raf = 0;
        let attempts = 0;
        const centerWindow = () => {
            const container = containerRef.current;
            const windowEl = windowRef.current;
            if (!container || !windowEl) return;
            const containerRect = container.getBoundingClientRect();
            const windowRect = windowEl.getBoundingClientRect();
            if (
                containerRect.width <= 0 ||
                containerRect.height <= 0 ||
                windowRect.width <= 0 ||
                windowRect.height <= 0
            ) {
                attempts += 1;
                if (attempts < 5) {
                    raf = window.requestAnimationFrame(centerWindow);
                }
                return;
            }
            const nextX = (containerRect.width - windowRect.width) / 2;
            const nextY = (containerRect.height - windowRect.height) / 2;
            setPosition(clampPosition(nextX, nextY));
        };
        raf = window.requestAnimationFrame(centerWindow);
        return () => {
            if (raf) {
                window.cancelAnimationFrame(raf);
            }
        };
    }, [clampPosition, containerRef]);

    useEffect(() => {
        const clampCurrent = () => {
            setPosition((prev) => clampPosition(prev.x, prev.y));
        };
        clampCurrent();
        window.addEventListener("resize", clampCurrent);
        return () => window.removeEventListener("resize", clampCurrent);
    }, [clampPosition]);

    useEffect(() => {
        setLoadingTypes(false);
    }, [scenePath]);

    const selectedType = useMemo(() => {
        if (draftType && draftType.id === selectedTypeId) return draftType;
        return deviceTypes.find((entry) => entry.id === selectedTypeId) ?? null;
    }, [deviceTypes, draftType, selectedTypeId]);

    const isDraftType = useMemo(() => {
        if (!selectedType) return false;
        return !deviceTypes.some((entry) => entry.id === selectedType.id);
    }, [deviceTypes, selectedType]);

    const buildConfigArray = useCallback((input: Channel[] | undefined, size = 18) => {
        const length = Number.isFinite(size)
            ? Math.min(32, Math.max(1, Math.floor(size)))
            : 18;
        const result: Channel[] = Array.from({ length }, () => Channels.None);
        (input ?? []).forEach((channel, idx) => {
            if (idx < 0 || idx >= result.length) return;
            result[idx] = channel ?? Channels.None;
        });
        return result;
    }, []);

    const activeDevice = useMemo(() => {
        const selected = draftDeviceId.trim();
        if (selected) {
            return paletteById.get(selected) ?? Device;
        }
        return selectedType?.device ?? Device;
    }, [draftDeviceId, selectedType]);

    const requiredChannelCount = useMemo(() => {
        const required = activeDevice?.SUPPORT?.filter(([, requiredFlag]) => requiredFlag) ?? [];
        return required.length;
    }, [activeDevice]);
    const displayChannelCount = useMemo(() => {
        const base = Number.isFinite(draftChannelCount) ? Math.round(draftChannelCount) : 18;
        return Math.min(32, Math.max(requiredChannelCount, base));
    }, [draftChannelCount, requiredChannelCount]);

    const isDirty = useMemo(() => {
        if (!selectedType) return false;
        if (isDraftType) return true;
        const trimmedName = nameDraft.trim();
        if (trimmedName && trimmedName !== selectedType.name) return true;
        if (draftDeviceId.trim() && draftDeviceId.trim() !== selectedType.deviceId) return true;
        const baseCount = Math.min(
            32,
            Math.max(
                requiredChannelCount,
                Number.isFinite(Number(selectedType.channelCount))
                    ? Math.round(Number(selectedType.channelCount))
                    : Array.isArray(selectedType.config)
                        ? selectedType.config.length
                        : 18,
            ),
        );
        if (Math.round(Number(draftChannelCount)) !== baseCount) return true;
        const baseConfig = buildConfigArray(selectedType.config, baseCount);
        for (let i = 0; i < baseConfig.length; i += 1) {
            const baseId = baseConfig[i]?.id ?? Channels.None.id;
            const draftId = (draftConfig[i]?.id ?? Channels.None.id) || Channels.None.id;
            if (baseId !== draftId) return true;
        }
        return false;
    }, [buildConfigArray, draftConfig, draftDeviceId, isDraftType, nameDraft, selectedType]);

    const configByIndex = useMemo(() => {
        return draftConfig.length
            ? buildConfigArray(draftConfig, displayChannelCount)
            : buildConfigArray(selectedType?.config, displayChannelCount);
    }, [buildConfigArray, draftConfig, displayChannelCount, selectedType]);

    const buildDeviceChannels = useCallback((config: Channel[]) => (
        config.map((channel, idx) => ({
            key: idx,
            name: channel?.id ?? Channels.None.id,
        }))
    ), []);

    const usedChannelIds = useMemo(() => {
        const used = new Map<string, number>();
        configByIndex.forEach((channel, idx) => {
            if (!channel || channel.id === Channels.None.id) return;
            used.set(channel.id, idx);
        });
        return used;
    }, [configByIndex]);

    const deviceTypeCards = useMemo(
        () => {
            const entries =
                draftType && !deviceTypes.some((entry) => entry.id === draftType.id)
                    ? [...deviceTypes, draftType]
                    : deviceTypes;
            return entries.map((entry, _) => {
                const deviceLabelKey = getDeviceLabelKey(entry.device);
                const deviceLabel = deviceLabelKey ? t(deviceLabelKey, entry.device.LABEL) : entry.device.LABEL;
                return (
                    <div
                        key={entry.id}
                        className="p-1 module flex cursor-pointer"
                        onClick={() => setSelectedTypeId(entry.id)}
                    >
                        <div
                            className="size-10 border border-gray-700 text-gray-100 bg-gray-800 hover:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center"
                            title={entry.name}
                        >
                            {entry.device.icon}
                        </div>
                        <div className="flex flex-col justify-center px-2">
                            <h3 className="text-sm">{entry.name}</h3>
                            <p className="text-gray-400 text-[.6em]">{deviceLabel}</p>
                        </div>
                    </div>
                );
            });
        },
        [deviceTypes, draftType, t],
    );

    useEffect(() => {
        if (!selectedType) {
            lastSelectedTypeRef.current = null;
            setNameDraft("");
            setDraftDeviceId("");
            setDraftConfig([]);
            setDraftType(null);
            return;
        }
        const selectionChanged = lastSelectedTypeRef.current !== selectedType.id;
        if (selectionChanged) {
            setNameDraft(selectedType.name);
            setDraftDeviceId(selectedType.deviceId);
            const baseCount = Math.min(
                32,
                Math.max(
                    requiredChannelCount,
                    Number.isFinite(Number(selectedType.channelCount))
                        ? Math.round(Number(selectedType.channelCount))
                        : Array.isArray(selectedType.config)
                            ? selectedType.config.length
                            : 18,
                ),
            );
            setDraftChannelCount(baseCount);
            setDraftConfig(buildConfigArray(selectedType.config, baseCount));
        }
        lastSelectedTypeRef.current = selectedType.id;
    }, [buildConfigArray, requiredChannelCount, selectedType]);

    const persistDeviceTypes = async (nextList: DeviceTypeEntry[]) => {
        if (!scenePath) return;
        const api = (window as any).nevealdj;
        if (!api?.setLightingDeviceTypes) {
            console.warn("[ConfigDevicesWindow] setLightingDeviceTypes not available");
            return false;
        }
        try {
            const scene = await api.setLightingDeviceTypes({
                path: scenePath,
                deviceTypes: serializeSceneDeviceTypes(nextList),
            });
            const rawTypes = Array.isArray(scene?.device_types)
                ? scene.device_types
                : Array.isArray(scene?.deviceTypes)
                    ? scene.deviceTypes
                    : [];
            setDeviceTypes(normalizeSceneDeviceTypes(rawTypes));
            return true;
        } catch (err) {
            const message =
                err instanceof Error
                    ? err.message
                    : typeof err === "string"
                        ? err
                        : "";
            console.warn("[ConfigDevicesWindow] failed to persist device types", err);
            notifyError(
                message
                    ? `${t("lighting.deviceTypes.saveFailed")} (${message})`
                    : t("lighting.deviceTypes.saveFailed"),
                "lighting",
            );
            return false;
        }
    };

    const handleCreateDeviceType = async () => {
        if (!scenePath) return;
        const deviceId = DEFAULT_DEVICE_TYPE_ID;
        const device = paletteById.get(deviceId) ?? Device;
        const usedNames = new Set(
            deviceTypes.map((entry) => entry.name.trim().toLowerCase()).filter(Boolean),
        );
        const baseName = t("lighting.deviceTypes.newName");
        let name = baseName;
        let suffix = 1;
        while (usedNames.has(name.toLowerCase())) {
            suffix += 1;
            name = `${baseName} ${suffix}`;
        }
        const baseCount = Math.max(requiredChannelCount, 18);
        const nextEntry: DeviceTypeEntry = {
            id: nextId(),
            name,
            device,
            config: [],
            deviceId,
            channelCount: baseCount,
        };
        setDraftType(nextEntry);
        setSelectedTypeId(nextEntry.id);
        setNameDraft(nextEntry.name);
        setDraftDeviceId(nextEntry.deviceId);
        setDraftChannelCount(baseCount);
        setDraftConfig(buildConfigArray(nextEntry.config, baseCount));
    };

    const handleNameBlur = async () => {
        if (!selectedType) return;
        const trimmed = nameDraft.trim();
        if (!trimmed) {
            setNameDraft(selectedType.name);
            return;
        }
        setNameDraft(trimmed);
    };

    const handleNameKeyDown = async (event: ReactKeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter") {
            event.currentTarget.blur();
        }
        if (event.key === "Escape") {
            if (selectedType) {
                setNameDraft(selectedType.name);
            }
            event.currentTarget.blur();
        }
    };

    const handleChannelChange = async (index: number, value: string) => {
        if (!selectedType) return;
        const nextChannel =
            value === Channels.None.id
                ? Channels.None
                : channelById.get(value) ?? { id: value, name: value, description: "" };
        const nextConfig = [...configByIndex];
        nextConfig[index] = nextChannel;
        setDraftConfig(nextConfig);
    };

    const handleDeviceTypeSelect = async (value: string) => {
        if (!selectedType) return;
        if (!isDraftType) {
            const hasAssignedDevices = devices.some(
                (device) => String((device as any)?.device_type_id ?? "") === String(selectedType.id),
            );
            if (hasAssignedDevices) {
                notifyError(t("lighting.deviceTypes.changeBlocked"), "lighting");
                return;
            }
        }
        const nextId = value.trim();
        if (!nextId || nextId === draftDeviceId) return;
        setDraftDeviceId(nextId);
        const baseCount = Math.max(requiredChannelCount, 18);
        setDraftChannelCount(baseCount);
        setDraftConfig(buildConfigArray([], baseCount));
    };

    const handleChannelCountChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const raw = Number(event.target.value);
        if (!Number.isFinite(raw)) return;
        const nextCount = Math.min(32, Math.max(requiredChannelCount, Math.round(raw)));
        setDraftChannelCount(nextCount);
        setDraftConfig((prev) => buildConfigArray(prev, nextCount));
    };

    const handleDeleteDeviceType = async () => {
        if (!selectedType) return;
        if (isDraftType) {
            setDraftType(null);
            setSelectedTypeId(null);
            return;
        }
        const hasAssignedDevices = devices.some(
            (device) => String((device as any)?.device_type_id ?? "") === String(selectedType.id),
        );
        if (hasAssignedDevices) {
            notifyError(t("lighting.deviceTypes.deleteBlocked"), "lighting");
            return;
        }
        const nextList = deviceTypes.filter((entry) => entry.id !== selectedType.id);
        setDeviceTypes(nextList);
        setSelectedTypeId(null);
        await persistDeviceTypes(nextList);
    };

    const handleSave = async () => {
        if (!selectedType) return;
        if (!scenePath) return;
        const trimmedName = nameDraft.trim();
        if (!trimmedName) {
            notifyError(t("lighting.deviceTypes.nameRequired"), "lighting");
            return;
        }
        const nextDeviceId = draftDeviceId.trim();
        if (!nextDeviceId) {
            notifyError(t("lighting.deviceTypes.deviceRequired"), "lighting");
            return;
        }
        // Allow saving with CH_NONE in any slot, even if supported channels are missing.
        const nextDevice = paletteById.get(nextDeviceId) ?? Device;
        const updatedEntry: DeviceTypeEntry = {
            id: selectedType.id,
            name: trimmedName,
            device: nextDevice,
            deviceId: nextDeviceId,
            config: configByIndex,
            channelCount: Math.min(32, Math.max(requiredChannelCount, draftChannelCount)),
        };
        const nextList = isDraftType
            ? [...deviceTypes, updatedEntry]
            : deviceTypes.map((entry) =>
                entry.id === selectedType.id ? updatedEntry : entry,
            );
        setDeviceTypes(nextList);
        setDraftType(null);
        const saved = await persistDeviceTypes(nextList);
        if (saved) {
            notifySuccess(t("lighting.deviceTypes.saved"), "lighting");
        }
        setNameDraft(updatedEntry.name);
        setDraftDeviceId(updatedEntry.deviceId);
        setDraftChannelCount(updatedEntry.channelCount ?? displayChannelCount);
        setDraftConfig(buildConfigArray(updatedEntry.config, updatedEntry.channelCount ?? displayChannelCount));
        const nextChannels = buildDeviceChannels(configByIndex);
        setDevices((prev) =>
            prev.map((device) => {
                if (String((device as any)?.device_type_id ?? "") !== String(updatedEntry.id)) {
                    return device;
                }
                if (device && typeof (device as any).render === "function") {
                    (device as any).channels = nextChannels;
                    return device;
                }
                return { ...device, channels: nextChannels };
            }),
        );
    };

    return (
        <main
            ref={windowRef}
            className="absolute z-50 rounded-sm overflow-hidden border border-gray-700 shadow-xl flex flex-col"
            style={{ left: position.x, top: position.y, width: 500, height: 500 }}
            onPointerDown={(event) => event.stopPropagation()}
        >
            <div
                className="module flex justify-between items-center px-1 min-h-7 cursor-grab active:cursor-grabbing"
                onPointerDown={handlePointerDown}
            >
                <p className="text-sm text-gray-400 font-bold">{t("lighting.deviceTypes.title")}</p>
                <div className="flex gap-1">
                    <button
                        onClick={handleCreateDeviceType}
                        onPointerDown={(event) => event.stopPropagation()}
                        className='border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer'
                    >
                        <i className="pi pi-plus text-gray-500 text-[.8em]"></i>
                    </button>
                    <button
                        onClick={onClose}
                        onPointerDown={(event) => event.stopPropagation()}
                        className='border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer'
                    >
                        <i className="pi pi-times text-gray-500 text-[.8em]"></i>
                    </button>
                </div>
            </div>
            <main className="flex-row h-full">
                <main className="module">
                    <main className="w-[200px] border-b-2 border-[#31363c]">
                        {!scenePath ? (
                            <p className="text-gray-500">{t("lighting.deviceTypes.noScene")}</p>
                        ) : loadingTypes ? (
                            <p className="text-gray-500">{t("lighting.deviceTypes.loading")}</p>
                        ) : deviceTypeCards.length ? (
                            deviceTypeCards
                        ) : (
                            <></>
                        )}
                    </main>
                </main>
                <main className="w-full">
                    {selectedType ? (
                        <>
                            <div className="module-1 w-full p-2 text-xs text-gray-500">
                                <div className="flex gap-2 items-center">
                                    <strong className="text-[.9em] text-gray-400 text-end">{t("lighting.field.name")}</strong>
                                    <input
                                        className="border-0 bg-gray-700 rounded-sm px-1 text-gray-400 outline-0 w-full"
                                        maxLength={18}
                                        type="text"
                                        value={nameDraft}
                                        onChange={(event) => {
                                            const nextValue = event.target.value;
                                            setNameDraft(nextValue);
                                        }}
                                        onBlur={handleNameBlur}
                                        onKeyDown={handleNameKeyDown}
                                        disabled={!selectedType}
                                    />
                                    <div className="flex gap-1">
                                        <button
                                            className='border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-red-950 hover:text-red-800 hover:border-red-800 transition-colors cursor-pointer'
                                            onClick={() => void handleDeleteDeviceType()}
                                        >
                                            <i className="pi pi-trash text-gray-500 text-[.8em]"></i>
                                        </button>
                                        <button
                                            className={`border-solid border rounded size-5 flex items-center justify-center cursor-pointer transition-colors ${isDirty
                                                ? "bg-amber-900 border-amber-800 text-amber-700 hover:bg-amber-800 hover:text-amber-600 hover:border-amber-700"
                                                : "bg-gray-800 border-gray-700 text-gray-500 hover:bg-gray-700"
                                                }`}
                                            onClick={() => void handleSave()}
                                        >
                                            <i className="pi pi-save text-[.8em] text-inherit"></i>
                                        </button>
                                    </div>
                                </div>
                            </div>
                            <div className="module p-1 space-y-2">
                                <label
                                    htmlFor="device-type-name"
                                    className="text-sm text-gray-500 w-100px flex items-center justify-between gap-2 cursor-pointer"
                                >
                                    <i className="pi pi-angle-left"></i>
                                    <select
                                        id="device-type-name"
                                        className="border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer text-center"
                                        value={draftDeviceId}
                                        onChange={(event) => {
                                            void handleDeviceTypeSelect(event.target.value);
                                        }}
                                        disabled={!selectedType}
                                    >
                                        {PALETTE.map((dv, idx) => {
                                            if (dv.device) {
                                                const deviceLabelKey = getDeviceLabelKey(dv);
                                                const deviceLabel = deviceLabelKey ? t(deviceLabelKey, dv.LABEL) : dv.LABEL;
                                                return (
                                                    <option key={`${dv.ID}-${idx}`} value={dv.ID}>
                                                        {deviceLabel}
                                                    </option>
                                                );
                                            }
                                            return null;
                                        })}
                                    </select>
                                    <i className="pi pi-angle-right"></i>
                                </label>
                            </div>
                            <div className="module-1 p-2 min-h-auto">
                                <p className="text-gray-500 text-[.8em]">{t(activeDevice?.DESCRIPTION ?? "") ?? ""}</p>
                            </div>
                            <div className="module-1 p-2">
                                <div className="flex items-center gap-2 text-xs text-gray-500">
                                    <span className="min-w-[80px]">{t("lighting.deviceTypes.channelCount", "Channels")}</span>
                                    <input
                                        type="range"
                                        min={Math.max(1, requiredChannelCount)}
                                        max={32}
                                        value={displayChannelCount}
                                        onChange={handleChannelCountChange}
                                        className="flex-1"
                                        disabled={!selectedType}
                                    />
                                    <span className="w-8 text-right text-gray-400">
                                        {displayChannelCount}
                                    </span>
                                </div>
                            </div>
                            <div
                                className="module-1 h-full p-2 overflow-y-scroll"
                                onWheel={(event) => event.stopPropagation()}
                            >
                                {Array.from({ length: displayChannelCount }).map((_, idx) => {
                                    const selectedId = configByIndex[idx]?.id ?? Channels.None.id;
                                    return (
                                        <div className="py-1 border-b border-[#31363c]">
                                            <div className="flex justify-between items-center" key={idx}>
                                                <DMXChannel value={(idx + 1).toString().padStart(3, "0").slice(-3)} />
                                                <label
                                                    htmlFor={`device-type-name-${idx}`}
                                                    className="text-sm text-gray-500 w-100px flex items-center justify-between gap-2 cursor-pointer"
                                                >
                                                    <i className="pi pi-angle-left"></i>
                                                    <select
                                                        id={`device-type-name-${idx}`}
                                                        className="border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer text-center"
                                                        value={selectedId}
                                                        onChange={(event) => {
                                                            void handleChannelChange(idx, event.target.value);
                                                        }}
                                                        disabled={!selectedType}
                                                    >
                                                        <option value={Channels.None.id}>{t("lighting.channelName.ch_none")}</option>
                                                        {activeDevice?.SUPPORT.map((sp, optionIdx) => {
                                                            const optionId = sp[0].id;
                                                            const optionLabel = t(sp[0].name, sp[0].name);
                                                            const usedIndex = usedChannelIds.get(optionId);
                                                            const disabled =
                                                                optionId !== Channels.None.id &&
                                                                usedIndex !== undefined &&
                                                                usedIndex !== idx;
                                                            const isRequired = Boolean(sp[1]);
                                                            return (
                                                                <option
                                                                    key={`${optionId}-${optionIdx}`}
                                                                    value={optionId}
                                                                    disabled={disabled}
                                                                >
                                                                    {optionLabel}{isRequired ? " (*)" : ""}
                                                                </option>
                                                            );
                                                        })}
                                                    </select>
                                                    <i className="pi pi-angle-right"></i>
                                                </label>
                                            </div>
                                            <p className="text-gray-500 text-[.8em]">
                                                {configByIndex[idx]?.description
                                                    ? t(configByIndex[idx]?.description ?? "", configByIndex[idx]?.description ?? "")
                                                    : ""}
                                            </p>
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    )
                        : <div className="module-1 w-full h-full"></div>}
                </main>
            </main>
        </main>
    );
}
