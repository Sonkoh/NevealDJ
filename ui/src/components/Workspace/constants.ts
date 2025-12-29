import Truss from "./Devices/Truss";

import type Device from "./Devices/Device";
import ParLed from "./Devices/ParLed";
import Strobe from "./Devices/Strobe";

export const TRUSS_HEIGHT = 25;
export const DEFAULT_TRUSS_WIDTH_PX = 390;
export const DEFAULT_TRUSS_WIDTH_PCT = 40;
export const DEFAULT_ROTATION = 0;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2;
export const ZOOM_STEP = 0.1;
export const MOVE_STEP_PX = 5;
export const RESIZE_STEP_PX = 30;
export const GUIDE_TOLERANCE_PX = 4;
export const MIN_POS = -400;
export const MAX_POS = 400;

export const PALETTE: (typeof Device)[] = [
    Truss,
    ParLed,
    Strobe
];
