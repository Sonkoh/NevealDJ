import Truss from "./devices/Truss";

import type Device from "./devices/Device";
import ParLed from "./devices/ParLed";
import Strobe from "./devices/Strobe";
import BeamLight from "./devices/Beam";
import Scenary from "./devices/Scenary";

export const TRUSS_HEIGHT = 25;
export const DEFAULT_TRUSS_WIDTH_PX = 390;
export const DEFAULT_ROTATION = 0;
export const PAR_LED_BEAM_HEIGHT_DEFAULT = 220;
export const PAR_LED_BEAM_HEIGHT_MIN = 100;
export const PAR_LED_BEAM_HEIGHT_MAX = 400;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 2;
export const ZOOM_STEP = 0.1;
export const MOVE_STEP_PX = 5;
export const RESIZE_STEP_PX = 30;
export const GUIDE_TOLERANCE_PX = 4;
export const MIN_POS = -10000;
export const MAX_POS = 10000;

export const PALETTE: (typeof Device)[] = [
    Truss,
    Scenary,
    ParLed,
    BeamLight,
    Strobe,
];
