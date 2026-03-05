import type { SceneDevice } from "@/lighting/scenes/SceneSystem";

export function DeviceInspector({ device }: { device: SceneDevice }) {
    return (
        <main className="h-full">
            <input
                defaultValue={device.label}
                placeholder="Device name"
                autoComplete="false"
                className="module-1 border-0 px-2 py-1 text-sm text-gray-200 outline-none flex-1 w-full"
                maxLength={24}
            />
        </main>
    );
}
