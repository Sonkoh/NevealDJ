import { useMemo, useState } from "react";
import DeviceModelWindow, { DeviceModelEntry, listDeviceModels } from "../devices/DeviceModelWindow";
import { useI18n } from "@/i18n";

type PaletteProps = {
    device: DeviceModelEntry | null;
    setDevice: (device: DeviceModelEntry | null) => void;
    deleteMode: boolean;
    setDeleteMode: (enabled: boolean) => void;
};

export function Palette({ device, setDevice, deleteMode, setDeleteMode }: PaletteProps) {
    const { t } = useI18n();
    const [modelWindowOpen, setModelWindowOpen] = useState<boolean>(false);
    const deviceModels = useMemo(() => listDeviceModels(), []);

    const handleDeleteToggle = () => {
        const nextEnabled = !deleteMode;
        setDeleteMode(nextEnabled);
        if (nextEnabled) {
            setDevice(null);
        }
    };

    const handleSelectModel = (model: DeviceModelEntry) => {
        setDeleteMode(false);
        setDevice(model.id === device?.id ? null : model);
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
                            className={`items-center size-10 border text-gray-100 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer ${deleteMode ? "border-red-500 bg-red-900/60" : "border-gray-700 bg-gray-800 hover:bg-gray-700"} text-[.8em]`}
                            onClick={handleDeleteToggle}
                        >
                            <span className="relative top-0.5">{t("workspace.palette.delete")}</span>
                        </button>
                        {deviceModels.map((el, index) => (
                            <button
                                key={`${el.id}-${index}`}
                                type="button"
                                className={`size-10 border border-gray-700 text-gray-100 ${el.id == device?.id && !deleteMode ? "bg-gray-900" : "bg-gray-800"} shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-pointer`}
                                onClick={() => handleSelectModel(el)}
                            >
                                <img src={el.image ?? ""} alt={el.label} />
                            </button>
                        ))}
                        {/* 
                        {[].map((el, index) => (
                            <button key={`${el}-${index}`} className="size-10 border border-gray-700 text-gray-100 bg-gray-800 hover:bg-gray-700 shadow-[0_0_8px_rgba(0,0,0,0.4)] flex items-center justify-center cursor-grab active:cursor-grabbing">
                                {el}
                            </button>
                        ))} */}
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
            </div>
            <DeviceModelWindow
                open={modelWindowOpen}
                onClose={() => setModelWindowOpen(false)}
                selectedModelId={device?.id ?? ""}
                onSelect={(modelId) => {
                    const selected = deviceModels.find((model) => model.id === modelId) ?? null;
                    setDevice(selected);
                    setDeleteMode(false);
                    setModelWindowOpen(false);
                }}
            />
        </>
    );

}
