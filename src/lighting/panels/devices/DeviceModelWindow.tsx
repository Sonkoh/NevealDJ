import DraggableWindow from "@/components/DraggableWindow";
import type { CategoryClass } from "@/lighting/devices/Categories";
import { List } from "@/lighting/devices/List";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/i18n";

const WINDOW_WIDTH = 820;
const WINDOW_HEIGHT = 600;

type DeviceModelStatic = {
    ID?: string;
    LABEL?: string;
    BRAND?: string;
    MODEL?: string;
    CHANNELS?: unknown;
    CATEGORY?: CategoryClass;
    image?: string;
    IMAGE?: string;
};

export type DeviceModelEntry = {
    id: string;
    label: string;
    brand: string;
    model: string;
    channels: number | null;
    categoryId: string;
    categoryLabel: string;
    image: string | null;
};

export function listDeviceModels(): DeviceModelEntry[] {
    const rawModels = List();
    const unique = new Set<string>();
    const resolved: DeviceModelEntry[] = [];

    rawModels.forEach((raw, index) => {
        const model = raw as unknown as DeviceModelStatic;
        const id = typeof model.ID === "string" && model.ID.length > 0 ? model.ID : `MODEL_${index + 1}`;
        if (unique.has(id)) return;
        unique.add(id);

        const label = typeof model.LABEL === "string" && model.LABEL.length > 0 ? model.LABEL : id;
        const brand = typeof model.BRAND === "string" && model.BRAND.length > 0 ? model.BRAND : "";
        const modelName = typeof model.MODEL === "string" && model.MODEL.length > 0 ? model.MODEL : label;
        const channels = Array.isArray(model.CHANNELS)
            ? model.CHANNELS.length
            : Number.isFinite(model.CHANNELS)
                ? Number(model.CHANNELS)
                : null;
        const categoryId = typeof model.CATEGORY?.ID === "string" && model.CATEGORY.ID.length > 0
            ? model.CATEGORY.ID
            : "UNKNOWN";
        const categoryLabel = typeof model.CATEGORY?.LABEL === "string" && model.CATEGORY.LABEL.length > 0
            ? model.CATEGORY.LABEL
            : "";
        const imageFromLower = typeof model.image === "string" && model.image.length > 0 ? model.image : null;
        const imageFromUpper = typeof model.IMAGE === "string" && model.IMAGE.length > 0 ? model.IMAGE : null;
        const image = imageFromLower ?? imageFromUpper;

        resolved.push({
            id,
            label,
            brand,
            model: modelName,
            channels,
            categoryId,
            categoryLabel,
            image,
        });
    });

    return resolved;
}

type DeviceModelWindowProps = {
    open: boolean;
    onClose: () => void;
    selectedModelId: string;
    onSelect: (modelId: string) => void;
};

export default function DeviceModelWindow({
    open,
    onClose,
    selectedModelId,
    onSelect,
}: DeviceModelWindowProps) {
    const { t } = useI18n();
    const models = useMemo(() => listDeviceModels(), []);
    const [focusedModelId, setFocusedModelId] = useState(selectedModelId);
    const groupedModels = useMemo(() => {
        const groups = new Map<string, { categoryId: string; categoryLabel: string; models: DeviceModelEntry[] }>();
        const sorted = [...models].sort((a, b) => {
            const byCategory = a.categoryLabel.localeCompare(b.categoryLabel, undefined, { sensitivity: "base" });
            if (byCategory !== 0) return byCategory;
            return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
        });

        sorted.forEach((model) => {
            const existing = groups.get(model.categoryId);
            if (existing) {
                existing.models.push(model);
                return;
            }
            groups.set(model.categoryId, {
                categoryId: model.categoryId,
                categoryLabel: model.categoryLabel,
                models: [model],
            });
        });

        return Array.from(groups.values());
    }, [models]);
    const focusedModel = useMemo(
        () => models.find((model) => model.id === focusedModelId) ?? null,
        [models, focusedModelId],
    );

    useEffect(() => {
        if (!open) return;
        setFocusedModelId(selectedModelId);
    }, [open, selectedModelId]);

    return (
        <DraggableWindow
            open={open}
            onClose={onClose}
            title={t("workspace.device_model.title")}
            width={WINDOW_WIDTH}
            height={WINDOW_HEIGHT}
            initialPosition={{ y: 96 }}
            contentClassName="p-0"
        >
            <main className="flex h-full">
                <div className="flex-1 bg-module-1 overflow-auto p-2">
                    {groupedModels.length === 0 ? (
                        <div className="module-1 px-2 py-1.5 text-xs text-gray-500">
                            {t("workspace.device_model.no_models")}
                        </div>
                    ) : null}
                    {groupedModels.map((group) => (
                        <div key={group.categoryId} className="flex flex-col">
                            <span className="mb-1">{group.categoryLabel}</span>
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-px">
                                {group.models.map((model) => {
                                    const selected = focusedModelId === model.id;
                                    return (
                                        <button
                                            key={model.id}
                                            type="button"
                                            onClick={() => setFocusedModelId(model.id)}
                                            onDoubleClick={() => onSelect(model.id)}
                                            className={`border-0 px-2 py-1.5 text-left cursor-pointer ${selected ? "bg-white/5 text-gray-100" : "text-gray-300 hover:bg-module"}`}
                                        >
                                            {model.image ? (
                                                <img
                                                    src={model.image}
                                                    alt={model.label}
                                                    className="m-auto flex size-14 object-cover rounded mb-1"
                                                />
                                            ) : (
                                                <div className="size-14 rounded mb-1 flex items-center justify-center text-[10px] text-gray-500">
                                                    {t("workspace.device_model.no_image")}
                                                </div>
                                            )}
                                            <div className="text-[.8em] font-semibold text-center">{model.label} ({model.channels})</div>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
                <main className="w-[300px] flex flex-col">
                    {focusedModel ? (
                        <>
                            <main className="flex">
                                <span className="bg-module flex-1 flex px-1 items-center text-sm text-gray-300 font-semibold justify-between py-0.5">
                                    {focusedModel?.label}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!focusedModel) return;
                                        onSelect(focusedModel.id);
                                    }}
                                    disabled={!focusedModel}
                                    className="cursor-pointer disabled:cursor-default disabled:text-gray-600 text-gray-400 hover:text-gray-300 bg-module px-2 text-[.8em] font-bold"
                                >
                                    {t("workspace.device_model.set")}
                                </button>
                            </main>
                            <main className="flex flex-col gap-2">
                                <main className="flex">
                                    <main className="flex-1 text-sm text-gray-500 flex flex-col">
                                        <ul className="bg-module-1 p-2">
                                            <li>{t("workspace.device_model.brand")}: {focusedModel?.brand || t("workspace.device_model.unknown")}</li>
                                            <li>{t("workspace.device_model.model")}: {focusedModel?.model || t("workspace.device_model.unknown")}</li>
                                            <li>{t("workspace.device_model.channels")}: {focusedModel?.channels ?? t("workspace.device_model.unknown")}</li>
                                        </ul>
                                    </main>
                                    <div className="bg-module-1 p-2">
                                        {focusedModel?.image ? (
                                            <img src={focusedModel.image} alt={focusedModel.label} className="size-15 object-cover select-none [user-drag:none] [-webkit-user-drag:none]" />
                                        ) : (
                                            <div className="size-15 bg-module flex items-center justify-center text-gray-500 text-[10px]">
                                                {t("workspace.device_model.no_image")}
                                            </div>
                                        )}
                                    </div>
                                </main>
                            </main>
                            <span className="bg-module flex px-1 items-center text-sm text-gray-300 font-semibold justify-between py-0.5">
                                {t("workspace.device_model.channels")} ({focusedModel?.channels ?? "0"})
                            </span>
                            <div className="bg-module-1 flex-1">
                                ...
                            </div>
                        </>
                    ) : (
                        <div className="bg-module h-full"></div>
                    )}
                </main>
            </main>
        </DraggableWindow>
    );
}
