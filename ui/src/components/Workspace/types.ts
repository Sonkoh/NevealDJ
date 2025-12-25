import type { LightingDevice } from "../../types/lighting";

export type StageKind = "moving-head" | "wash" | "strobe" | "laser" | "truss";

export type StageItem = {
    id: string;
    kind: StageKind;
    label: string;
    x: number; // percentage of the stage width (0-100)
    y: number; // percentage of the stage height (0-100)
    width?: number; // only used for trusses (percentage of stage width)
    height?: number; // px, optional for trusses
    rotation?: number;
    color?: string;
    deviceId?: string | number;
};

export type ClipboardItem = Omit<StageItem, "id">;

export type PaletteItem = {
    id: string;
    kind: StageKind;
    label: string;
    color: string;
    createsDevice?: boolean;
};

export type Props = {
    scenePath?: string | null;
    onCreateDevice?: () => Promise<LightingDevice | null>;
    onFocusDevice?: (deviceId: string | number) => void;
};
