import type { SceneDevice } from "@/lighting/scenes/SceneSystem";

export function DeviceInspector({ device }: { device: SceneDevice }) {
    return (
        <main className="h-full">
            <div className="module py-2 flex justify-center justify-center">
                <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{0,3}"
                    placeholder={"000"}
                    onKeyDown={(e) => {
                        const isDigit = /^[0-9]$/.test(e.key);
                        if (!isDigit && e.key !== "Backspace" && e.key !== "Delete" && e.key !== "Tab") {
                            e.preventDefault();
                        }
                    }}
                    className="text-end text-2xl text-gray-500 sevenseg appearance-none w-full bg-transparent border-0 outline-none"
                />
            </div>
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
