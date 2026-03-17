import Fader from "@/components/Fader";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DMX_GROUP_VALUES } from "../Channels";
import { ChannelController } from "../channels/ChannelSystem";
import { ChannelValue } from "../components/ChannelValue";
import { Channels as DeviceChannels } from "../devices/Channel";
import { getDeviceModelById } from "../devices/List";
import type { SceneDevice } from "../scenes/SceneSystem";
import { type CueEntry, type RecordingEntry, useLighting } from "../Context";

const MIN_CHANNEL_INDEX = 1;
const MAX_CHANNEL_INDEX = 512;
const CUES_PER_PAGE = 14;
const SMOOTH_MAX_MS = 5000;
const SMOOTH_FPS = 30;

function resolveRecordingChannelId(record: RecordingEntry): string | null {
    const DeviceClass = getDeviceModelById(record.device.device_model);
    if (!DeviceClass) return null;

    const channelOffset = DeviceClass.CHANNELS.findIndex((channelType) => channelType.id === record.channel.id);
    if (channelOffset < 0) return null;

    const baseChannelRaw = Number.isFinite(record.device.channel)
        ? Math.trunc(Number(record.device.channel))
        : MIN_CHANNEL_INDEX;
    const baseChannel = Math.max(MIN_CHANNEL_INDEX, Math.min(MAX_CHANNEL_INDEX, baseChannelRaw));
    const absoluteChannel = baseChannel + channelOffset;
    if (absoluteChannel < MIN_CHANNEL_INDEX || absoluteChannel > MAX_CHANNEL_INDEX) return null;

    return `${record.device.channels_group}${absoluteChannel.toString().padStart(3, "0")}`;
}

function resolveStoredCueChannelId(
    record: CueEntry,
    devicesById: ReadonlyMap<string, SceneDevice>,
): string | null {
    const device = devicesById.get(record.device);
    if (!device) return null;

    const DeviceClass = getDeviceModelById(device.device_model);
    if (!DeviceClass) return null;

    const channelOffset = DeviceClass.CHANNELS.findIndex((channelType) => channelType.id === record.channel);
    if (channelOffset < 0) return null;

    const baseChannelRaw = Number.isFinite(device.channel)
        ? Math.trunc(Number(device.channel))
        : MIN_CHANNEL_INDEX;
    const baseChannel = Math.max(MIN_CHANNEL_INDEX, Math.min(MAX_CHANNEL_INDEX, baseChannelRaw));
    const absoluteChannel = baseChannel + channelOffset;
    if (absoluteChannel < MIN_CHANNEL_INDEX || absoluteChannel > MAX_CHANNEL_INDEX) return null;

    const group = device.channels_group ?? DMX_GROUP_VALUES[0];
    return `${group}${absoluteChannel.toString().padStart(3, "0")}`;
}

export function CuesLauncher() {
    const { cues, recording, setRecording, saveCue, sceneData } = useLighting();
    const isRecording = Array.isArray(recording);
    const [shiftHeld, setShiftHeld] = useState(false);
    const [page, setPage] = useState(0);
    const [smoothMs, setSmoothMs] = useState(0);
    const smoothFrameRef = useRef<number | null>(null);
    const smoothDisplay = useMemo(
        () => (Math.max(0, Math.min(SMOOTH_MAX_MS, Math.round(smoothMs))) / 1000).toFixed(3),
        [smoothMs],
    );
    const hasPreviousPage = page > 0;
    const cueOffset = page * CUES_PER_PAGE;
    const cueSlots = useMemo(
        () => Array.from({ length: CUES_PER_PAGE }, (_, idx) => cueOffset + idx),
        [cueOffset],
    );
    const resetUpdates = useMemo(() => {
        const updates: { id: string; value: number }[] = [];
        for (const group of DMX_GROUP_VALUES) {
            for (let channel = MIN_CHANNEL_INDEX; channel <= MAX_CHANNEL_INDEX; channel += 1) {
                updates.push({
                    id: `${group}${channel.toString().padStart(3, "0")}`,
                    value: 0,
                });
            }
        }
        return updates;
    }, []);
    const cueDevicesById = useMemo(
        () => new Map((sceneData?.devices ?? []).map((device) => [device.id, device])),
        [sceneData],
    );

    const completeColorRecords = useCallback((records: RecordingEntry[]): RecordingEntry[] => {
        const nextRecords = [...records];
        const entryKeys = new Set(
            nextRecords.map((entry) => `${entry.device.id}:${entry.channel.id}`),
        );
        const colorDeviceMap = new Map<string, RecordingEntry["device"]>();

        nextRecords.forEach((entry) => {
            if (
                entry.channel.id !== DeviceChannels.Red.id
                && entry.channel.id !== DeviceChannels.Green.id
                && entry.channel.id !== DeviceChannels.Blue.id
            ) {
                return;
            }
            colorDeviceMap.set(entry.device.id, entry.device);
        });

        colorDeviceMap.forEach((device) => {
            const colorChannels = [DeviceChannels.Red, DeviceChannels.Green, DeviceChannels.Blue] as const;
            colorChannels.forEach((channel) => {
                const recordKey = `${device.id}:${channel.id}`;
                if (entryKeys.has(recordKey)) return;

                const channelId = resolveRecordingChannelId({
                    device,
                    channel,
                    value: 0,
                });
                if (!channelId) return;

                nextRecords.push({
                    device,
                    channel,
                    value: ChannelController.getInstance().getValue(channelId),
                });
                entryKeys.add(recordKey);
            });
        });

        return nextRecords;
    }, []);

    const stopSmoothTransition = useCallback(() => {
        if (smoothFrameRef.current == null) return;
        cancelAnimationFrame(smoothFrameRef.current);
        smoothFrameRef.current = null;
    }, []);

    const applyCueUpdates = useCallback((updates: { id: string; value: number }[]) => {
        const controller = ChannelController.getInstance();
        stopSmoothTransition();
        if (updates.length === 0) return;

        const duration = Math.max(0, Math.min(SMOOTH_MAX_MS, Math.round(smoothMs)));
        if (duration === 0) {
            void controller.setValues(updates);
            return;
        }

        const startValues = new Map<string, number>();
        updates.forEach((update) => {
            startValues.set(update.id, controller.getValue(update.id));
        });

        const startAt = performance.now();
        let lastEmit = startAt;
        const frameInterval = 1000 / SMOOTH_FPS;
        const step = (now: number) => {
            const elapsed = now - startAt;
            const progress = Math.min(1, elapsed / duration);

            if (progress >= 1 || now - lastEmit >= frameInterval) {
                lastEmit = now;
                const nextUpdates = updates.map((update) => {
                    const startValue = startValues.get(update.id) ?? 0;
                    return {
                        id: update.id,
                        value: Math.round(startValue + ((update.value - startValue) * progress)),
                    };
                });
                void controller.setValues(nextUpdates);
            }

            if (progress >= 1) {
                smoothFrameRef.current = null;
                return;
            }
            smoothFrameRef.current = requestAnimationFrame(step);
        };

        smoothFrameRef.current = requestAnimationFrame(step);
    }, [smoothMs, stopSmoothTransition]);

    const playCue = useCallback((idx: number) => {
        if (Array.isArray(recording)) {
            const completeRecording = completeColorRecords(recording);
            void saveCue(idx, completeRecording).finally(() => {
                setRecording(false);
            });
            return;
        }

        const cueRecords = cues[String(idx)];
        if (!Array.isArray(cueRecords) || cueRecords.length === 0) return;

        const updatesById = new Map<string, number>();
        cueRecords.forEach((entry) => {
            const channelId = resolveStoredCueChannelId(entry, cueDevicesById);
            if (!channelId) return;
            updatesById.set(channelId, entry.value);
        });

        if (updatesById.size === 0) return;
        const updates = Array.from(updatesById.entries()).map(([id, value]) => ({ id, value }));
        applyCueUpdates(updates);
    }, [applyCueUpdates, completeColorRecords, cueDevicesById, cues, recording, saveCue, setRecording]);

    const goToPreviousPage = useCallback(() => {
        setPage((current) => Math.max(0, current - 1));
    }, []);

    const goToNextPage = useCallback(() => {
        setPage((current) => current + 1);
    }, []);

    const handleReset = useCallback(() => {
        const controller = ChannelController.getInstance();
        const updates = resetUpdates.filter((update) => controller.getValue(update.id) !== 0);
        applyCueUpdates(updates);
    }, [applyCueUpdates, resetUpdates]);

    const handleCueClick = useCallback((cueIndex: number) => {
        if (shiftHeld) {
            void saveCue(cueIndex, []);
            return;
        }
        playCue(cueIndex);
    }, [playCue, saveCue, shiftHeld]);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Shift") setShiftHeld(true);
        };
        const handleKeyUp = (event: KeyboardEvent) => {
            if (event.key === "Shift") setShiftHeld(false);
        };
        const handleWindowBlur = () => {
            setShiftHeld(false);
        };

        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        window.addEventListener("blur", handleWindowBlur);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
            window.removeEventListener("blur", handleWindowBlur);
        };
    }, []);

    useEffect(() => {
        return () => {
            stopSmoothTransition();
        };
    }, [stopSmoothTransition]);

    return (
        <main className="flex flex-col gap-px h-full">
            <main className="h-6 flex">
                <div className="bg-module flex-1 flex px-1 items-center text-sm text-gray-300 font-semibold">Cues</div>
                <main className="flex">
                    <button
                        type="button"
                        onClick={goToPreviousPage}
                        disabled={!hasPreviousPage}
                        className={`bg-module flex h-6 text-[12px] px-1 font-bold items-center justify-center ${hasPreviousPage ? "cursor-pointer active:bg-module-1 text-gray-400" : "cursor-not-allowed text-gray-600"}`}
                    >
                        <span className="material-symbols-outlined text-sm!">
                            keyboard_arrow_left
                        </span>
                    </button>
                    <div className="bg-module flex h-6 text-[11px] px-2 text-gray-400 font-bold items-center justify-center">
                        {page + 1}
                    </div>
                    <button
                        type="button"
                        onClick={goToNextPage}
                        className="bg-module flex h-6 text-[12px] px-1 text-gray-400 font-bold items-center justify-center cursor-pointer active:bg-module-1"
                    >
                        <span className="material-symbols-outlined text-sm!">
                            keyboard_arrow_right
                        </span>
                    </button>
                </main>
            </main>
            <main className="flex-1 flex gap-px">
                <main className="grid grid-cols-3 h-full flex-1">
                    <div
                        className="flex-1 cursor-pointer px-2 pt-2 bg-module-1"
                        onClick={handleReset}
                    >
                        <div className="h-px w-full bg-red-300/80"></div>
                        <div className="flex justify-between py-1 text-[.7em]! items-center text-red-300">
                            <span className="material-symbols-outlined text-sm!">
                                refresh
                            </span>

                            <div>RESET</div>
                        </div>
                    </div>
                    {cueSlots.map((cueIndex) => {
                        let mode = "bg-gray-500";
                        let text = "text-gray-400";
                        if (Array.isArray(cues[String(cueIndex)]) && cues[String(cueIndex)].length > 0) {
                            mode = "bg-emerald-500";
                            text = "text-emerald-500";
                        }
                        if (isRecording && !Array.isArray(cues[String(cueIndex)])) {
                            mode = "bg-amber-400 cue-recording";
                            text = "text-amber-400 cue-recording";
                        }
                        if (shiftHeld && Array.isArray(cues[String(cueIndex)])) {
                            mode = "bg-red-400 cue-recording";
                            text = "text-red-400 cue-recording";
                        }
                        return (
                            <div
                                className={`module-1 flex-1 cursor-pointer px-2 pt-2 active:bg-module-1`}
                                key={cueIndex}
                                onClick={() => handleCueClick(cueIndex)}
                            >
                                <div className={`h-px w-full ${mode}`}></div>
                                <div className={`flex justify-between py-1 text-[.7em] items-center ${text}`}>
                                    <span className="material-symbols-outlined text-sm!">
                                        play_arrow
                                    </span>
                                    <div className="text-right">CUE {cueIndex + 1}</div>
                                </div>
                            </div>
                        );
                    })}
                </main>
                <main className="h-full min-h-0 w-[66px] flex flex-col">
                    <div
                        className={`p-1 cursor-grab active:cursor-grabbing bg-module shrink-0`}
                    >
                        <p className={`text-sm text-center font-bold text-[.8em] text-gray-300`}>Smooth</p>
                    </div>
                    <div className="flex-1 min-h-0">
                        <div className="module-1 h-full p-2 px-4 flex justify-center flex-col items-center">
                            <ChannelValue value={smoothDisplay} chars={5} />
                            <Fader
                                value={smoothMs}
                                height={"100%"}
                                ticks={25}
                                min={0}
                                max={SMOOTH_MAX_MS}
                                progressive
                                onChange={(next) => {
                                    setSmoothMs(Math.max(0, Math.min(SMOOTH_MAX_MS, Math.round(next))));
                                }}
                            />
                        </div>
                    </div>
                </main>
            </main>
        </main>
    );
}
