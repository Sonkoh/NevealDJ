import type { DevicePluginDefinition, DevicePluginInspectorControl } from "../DeviceModel";

type PublicVariableOptions<TValue> = {
    label: string;
    defaultValue: TValue;
    inspector?: DevicePluginInspectorControl | null;
};

export abstract class PublicVariable<TValue = unknown> implements DevicePluginDefinition<TValue> {
    public readonly label: string;
    public readonly defaultValue: TValue;
    public readonly inspector: DevicePluginInspectorControl | null;

    protected constructor(options: PublicVariableOptions<TValue>) {
        this.label = options.label;
        this.defaultValue = options.defaultValue;
        this.inspector = options.inspector ?? null;
    }

    public abstract normalize(value: unknown): TValue;
}

