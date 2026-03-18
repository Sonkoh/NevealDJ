export const BAR_BEATS = 4;
export const MIN_BPM = 20;
export const MAX_BPM = 300;
export const MIN_TIMELINE_BARS = 20;
export const TRAILING_BARS_AFTER_LAST_KEYFRAME = 4;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 4;
export const BASE_PX_PER_BEAT = 28;
export const LEFT_GUTTER_WIDTH = 176;
export const RULER_HEIGHT = 34;
export const ROW_HEIGHT = 58;
export const ROW_VALUE_TOP = 5;
export const ROW_VALUE_HEIGHT = ROW_HEIGHT - (ROW_VALUE_TOP * 2);
export const DISPLAY_SYNC_MS = 90;
export const MIN_TRACK_ROWS = 2;
export const SNAP_STEP = 0.25;
export const HISTORY_LIMIT = 100;
export const MIN_CHANNEL_INDEX = 1;
export const MAX_CHANNEL_INDEX = 512;
export const KEYFRAME_VERTICAL_VALUE = 0.5;
export const MIN_CLIP_LENGTH_BEATS = SNAP_STEP;
export const CLIP_CANVAS_TOP = 6;
export const CLIP_CANVAS_HEIGHT = ROW_HEIGHT - 12;
export const CLIP_POINT_HIT_RADIUS = 8;
export const CLIP_POINT_MIN_GAP = 0.01;

export const TRACK_COLORS = [
    "#60a5fa",
    "#34d399",
    "#f59e0b",
    "#f472b6",
    "#22d3ee",
    "#a78bfa",
    "#f87171",
    "#4ade80",
] as const;
