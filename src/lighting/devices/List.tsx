import { DeviceModel } from "./DeviceModel";

type DeviceModule = {
    default: typeof DeviceModel;
};

const deviceModules = import.meta.glob("./list/**/Device.tsx", { eager: true }) as Record<string, DeviceModule>;

export function List(): Array<typeof DeviceModel> {
    return Object.values(deviceModules).map((mod) => mod.default);
}