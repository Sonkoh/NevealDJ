import { PublicVariable } from "./PublicVariable";

const DEFAULT_LABEL = "Range";
const DEFAULT_MAX = 100;

export class RangeVariable extends PublicVariable<number> {
    private readonly minValue: number;
    private readonly maxValue: number;

    constructor(max: number, defaultValue?: number) {
        const safeMax = Number.isFinite(max) ? Math.max(1, Number(max)) : DEFAULT_MAX;
        const initialValue = Number.isFinite(defaultValue) ? Number(defaultValue) : safeMax;
        const normalizedInitial = Math.max(0, Math.min(safeMax, initialValue));
        super({
            label: DEFAULT_LABEL,
            defaultValue: normalizedInitial,
            inspector: {
                type: "fader",
                min: 0,
                max: safeMax,
                step: 0.25,
                orientation: "horizontal",
            },
        });
        this.minValue = 0;
        this.maxValue = safeMax;
    }

    public normalize(value: unknown): number {
        const numericValue = Number(value);
        const candidate = Number.isFinite(numericValue) ? numericValue : this.defaultValue;
        return Math.max(this.minValue, Math.min(this.maxValue, candidate));
    }
}
