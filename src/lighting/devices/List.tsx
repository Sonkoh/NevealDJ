import { DeviceModel } from "./DeviceModel";

type DeviceModule = {
    default: typeof DeviceModel;
};

const deviceModules = import.meta.glob("./list/**/Device.tsx", { eager: true }) as Record<string, DeviceModule>;
const deviceModels = Object.values(deviceModules).map((mod) => mod.default);
const deviceModelsById = new Map(deviceModels.map((model) => [model.ID, model]));

export function List(): Array<typeof DeviceModel> {
    return deviceModels;
}

export function getDeviceModelById(id: string): typeof DeviceModel | null {
    if (!id) return null;
    return deviceModelsById.get(id) ?? null;
}
