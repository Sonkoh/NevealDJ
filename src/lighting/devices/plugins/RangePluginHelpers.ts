import type { DeviceControllerContext } from "../DeviceModel";

export function resolvePluginRange(
    context: DeviceControllerContext,
    options: {
        pluginKey: string;
        defaultValue: number;
        min?: number;
    },
): number {
    const pluginRange = context.plugins.get<number>(options.pluginKey);
    const range = Number(pluginRange);
    if (!Number.isFinite(range)) return options.defaultValue;
    return Math.max(options.min ?? 0, range);
}

