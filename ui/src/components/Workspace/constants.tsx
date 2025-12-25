import type { PaletteItem } from "./types";

import TrussIcon from "./Icons/TrussIcon";
import ParLed from "./Icons/ParLed";

export const TRUSS_HEIGHT = 25;
export const DEFAULT_TRUSS_WIDTH_PX = 390;
export const DEFAULT_ROTATION = 0;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2;
export const ZOOM_STEP = 0.1;
export const MOVE_STEP_PX = 5;
export const RESIZE_STEP_PX = 30;
export const GUIDE_TOLERANCE_PX = 4;
export const MIN_POS = -400;
export const MAX_POS = 400;


export const PALETTE: PaletteItem[] = [
    // { id: "moving-head", kind: "moving-head", label: "Moving Head", color: "#6dd3ff", createsDevice: true },
    // { id: "wash", kind: "wash", label: "Wash", color: "#f6d34f", createsDevice: true },
    // { id: "strobe", kind: "strobe", label: "Strobe", color: "#ff8ad9", createsDevice: true },
    // { id: "laser", kind: "laser", label: "Laser", color: "#7cfab7", createsDevice: true },
    { id: "truss", kind: "truss", label: "Truss", color: "#cbd5e1", icon: <TrussIcon /> },
    { id: "truss", kind: "truss", label: "Truss", color: "#cbd5e1", icon: <ParLed /> },
];
