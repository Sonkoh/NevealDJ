import { useCallback, useMemo, useState } from "react";
import { InputWindow } from "@/components/ui/InputWindow";
import { useLighting } from "@/lighting/Context";
import { getDeviceModelById } from "@/lighting/devices/List";
import { Tree } from "./Tree";

const MIN_CHANNEL = 1;
const MAX_CHANNEL = 512;

export function DevicesPanel() {
    const { sceneData, saveScene } = useLighting();
    const [autoAssignConfirmOpen, setAutoAssignConfirmOpen] = useState(false);
    const [autoAssignPending, setAutoAssignPending] = useState(false);
    const hasSceneDevices = (sceneData?.devices.length ?? 0) > 0;
    const totalChannelsRequired = useMemo(() => {
        if (!sceneData) return 0;
        return sceneData.devices.reduce((total, device) => {
            const DeviceClass = getDeviceModelById(device.device_model);
            const requiredChannels = Math.max(1, DeviceClass?.CHANNELS.length ?? 1);
            return total + requiredChannels;
        }, 0);
    }, [sceneData]);

    const handleAutoAssignConfirm = useCallback(() => {
        if (!sceneData || sceneData.devices.length === 0 || autoAssignPending) {
            setAutoAssignConfirmOpen(false);
            return;
        }

        setAutoAssignPending(true);
        let nextChannel = MIN_CHANNEL;
        const nextDevices = sceneData.devices.map((device) => {
            const DeviceClass = getDeviceModelById(device.device_model);
            const requiredChannels = Math.max(1, DeviceClass?.CHANNELS.length ?? 1);
            const assignedChannel = Math.max(MIN_CHANNEL, Math.min(MAX_CHANNEL, nextChannel));
            nextChannel += requiredChannels;
            return {
                ...device,
                channel: assignedChannel,
            };
        });

        const nextScene = {
            ...sceneData,
            devices: nextDevices,
        };
        void saveScene(nextScene)
            .finally(() => {
                setAutoAssignPending(false);
                setAutoAssignConfirmOpen(false);
            });
    }, [autoAssignPending, saveScene, sceneData]);

    return (
        <main className="flex flex-col gap-px h-full">
            <main className="h-6 flex">
                <div className="bg-module flex-1 flex px-1 items-center text-sm text-gray-300 font-semibold">Devices</div>
                <main>
                    <button
                        type="button"
                        disabled={!hasSceneDevices || autoAssignPending}
                        onClick={() => setAutoAssignConfirmOpen(true)}
                        className={`bg-module flex h-6 text-[12px] px-2 font-bold items-center justify-center ${!hasSceneDevices || autoAssignPending ? "text-gray-600 cursor-not-allowed" : "text-gray-400 cursor-pointer active:bg-module-1"}`}
                    >
                        Auto
                    </button>
                </main>
            </main>
            <div className="flex-1 module-1">
                <Tree />
            </div>
            <InputWindow
                open={autoAssignConfirmOpen}
                title="Auto assign DMX channels?"
                onClose={() => setAutoAssignConfirmOpen(false)}
                onConfirm={handleAutoAssignConfirm}
            >
                <div className="text-center">
                    {hasSceneDevices
                        ? `This will assign channels sequentially to ${sceneData?.devices.length ?? 0} devices (${totalChannelsRequired} channels total).`
                        : "No devices to assign."}
                </div>
            </InputWindow>
        </main>
    );
}
