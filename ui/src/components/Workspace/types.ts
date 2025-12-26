import type { JSX } from "react";
import type { LightingDevice } from "../../types/lighting";

// export type StageKind = "moving-head" | "wash" | "strobe" | "laser" | "TRUSS";
export type StageKind = "TRUSS" | "PAR_LED";

export type StageItem = {
    id: string;
    kind: StageKind;
    label: string;
    x: number; // percentage of the stage width (0-100)
    y: number; // percentage of the stage height (0-100)
    width?: number; // only used for trusses (percentage of stage width)
    height?: number; // px, optional for trusses
    rotation?: number;
    deviceId?: string | number;
};

export type ClipboardItem = Omit<StageItem, "id">;

export type PaletteItem = {
    id: string;
    kind: StageKind;
    label: string;
    color: string;
    icon?: JSX.Element;
    createsDevice?: boolean;
};

export type Props = {
    scenePath?: string | null;
    onCreateDevice?: () => Promise<LightingDevice | null>;
    onFocusDevice?: (deviceId: string | number) => void;
};

export type WorkspaceHandle = {
    spawnFromPalette: (paletteItem: PaletteItem, point?: { x: number; y: number }) => Promise<void> | void;
    handlePaletteDragStart: (
        paletteItem: PaletteItem,
    ) => (event: React.DragEvent<HTMLButtonElement>) => void;
    clearLayout: () => void;
};
