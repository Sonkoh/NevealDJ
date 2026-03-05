import { useInspectorView } from "@/lighting/Context";
import { DeviceInspector } from "./devices/DeviceInspector";

export function InspectorPanel() {
    const view = useInspectorView();
    return (
        <main className="flex flex-col gap-px h-full">
            <main className="h-6 flex">
                <div className="bg-module flex-1 flex px-1 items-center text-sm text-gray-300 font-semibold">Inspector</div>
                {/* <main>
                    <button
                        type="button"
                        onClick={handleOpenScenesFolder}
                        className="bg-module flex size-6 items-center justify-center cursor-pointer active:!bg-[#020409]"
                    >
                        <span className="material-symbols-outlined text-[14px]! filled">
                            folder
                        </span>
                    </button>
                </main> */}
            </main>
            <div className="flex-1 module-1" id="lighting_inspector">
                {view.type === "device" ? <DeviceInspector device={view.device} /> : null}
            </div>
        </main>
    );
}
