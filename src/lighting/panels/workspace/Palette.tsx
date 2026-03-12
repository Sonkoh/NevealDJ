import { useMemo, useState } from "react";
import DeviceModelWindow, { DeviceModelEntry, listDeviceModels } from "../devices/DeviceModelWindow";
import { useI18n } from "@/i18n";

export type WorkspaceTool = "select" | "pan" | "build" | "delete";

type PaletteProps = {
    device: DeviceModelEntry | null;
    setDevice: (device: DeviceModelEntry | null) => void;
    activeTool: WorkspaceTool;
    setActiveTool: (tool: WorkspaceTool) => void;
};

export function Palette({ device, setDevice, activeTool, setActiveTool }: PaletteProps) {
    const { t } = useI18n();
    const [modelWindowOpen, setModelWindowOpen] = useState<boolean>(false);
    const deviceModels = useMemo(() => listDeviceModels(), []);

    const handleSelectTool = () => {
        if (activeTool === "select") {
            setModelWindowOpen(true);
            return;
        }
        setActiveTool("select");
    };

    const handlePanTool = () => {
        setModelWindowOpen(false);
        setActiveTool("pan");
    };

    const handleDeleteTool = () => {
        setModelWindowOpen(false);
        setActiveTool("delete");
        setDevice(null);
    };

    const handleSelectModel = (model: DeviceModelEntry) => {
        setDevice(model);
        setActiveTool("build");
    };

    return (
        <>
            <div className="pointer-events-none h-full gap-2 flex flex-col">
                <div className="border border-gray-700 text-gray-400 text-[.8em] bg-gray-800 hover:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex py-0.5 justify-center">
                    {t("workspace.palette.title")}
                </div>
                <div className="pointer-events-auto h-full w-[88px] overflow-y-auto overflow-x-hidden pr-1">
                    <div className="grid grid-cols-2 auto-rows-[40px] content-start gap-2">
                        <button
                            type="button"
                            className={`items-center size-10 border text-gray-100 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex justify-center cursor-pointer ${activeTool === "select" ? "border-emerald-400 bg-emerald-900/50" : "border-gray-700 bg-gray-800 hover:bg-gray-700"} text-[.8em]`}
                            onClick={handleSelectTool}
                        >
                            <span className="material-symbols-outlined filled">
                                arrow_selector_tool
                            </span>
                        </button>
                        <button
                            type="button"
                            className={`items-center size-10 border text-gray-100 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex justify-center cursor-pointer ${activeTool === "pan" ? "border-emerald-400 bg-emerald-900/50" : "border-gray-700 bg-gray-800 hover:bg-gray-700"} text-[.8em]`}
                            onClick={handlePanTool}
                        >
                            <span className="material-symbols-outlined filled">
                                pan_tool
                            </span>
                        </button>
                        <button
                            type="button"
                            className={`items-center size-10 border text-gray-100 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex justify-center cursor-pointer ${activeTool === "delete" ? "border-red-500 bg-red-900/60" : "border-gray-700 bg-gray-800 hover:bg-gray-700"} text-[.8em]`}
                            onClick={handleDeleteTool}
                        >
                            <span className="relative top-0.5">{t("workspace.palette.delete")}</span>
                        </button>
                        {deviceModels.map((el, index) => (
                            el.categoryId == "DECORATION" ?
                                <button
                                    key={`${el.id}-${index}`}
                                    type="button"
                                    className={`size-10 border border-gray-700 text-gray-100 ${el.id == device?.id && activeTool === "build" ? "bg-gray-900" : "bg-gray-800"} shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer`}
                                    onClick={() => handleSelectModel(el)}
                                >
                                    <img src={el.image ?? ""} alt={el.label} />
                                </button>
                                :
                                <></>
                        ))}
                        <button
                            type="button"
                            className="size-10 border border-gray-700 text-gray-100 bg-gray-800 active:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer"
                            onClick={() => { setModelWindowOpen(!modelWindowOpen); }}
                        >
                            <span className="material-symbols-outlined text-lg! text-gray-300">
                                add
                            </span>
                        </button>
                    </div>
                </div>
            </div >
            <DeviceModelWindow
                open={modelWindowOpen}
                onClose={() => setModelWindowOpen(false)}
                selectedModelId={device?.id ?? ""}
                onSelect={(modelId) => {
                    const selected = deviceModels.find((model) => model.id === modelId) ?? null;
                    setDevice(selected);
                    setActiveTool("build");
                    setModelWindowOpen(false);
                }}
            />
        </>
    );

}
