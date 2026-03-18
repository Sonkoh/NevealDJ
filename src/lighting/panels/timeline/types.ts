export type KeyframeRecord = {
    channelId: string;
    value: number;
};

export type ClipPoint = {
    id: string;
    position: number;
    amount: number;
};

export type AutomationClip = {
    lengthBeats: number;
    points: ClipPoint[];
};

export type Keyframe = {
    id: string;
    beat: number;
    value: number;
    records: KeyframeRecord[];
    clip: AutomationClip | null;
};

export type TimelineTrack = {
    id: string;
    name: string;
    color: string;
    keyframes: Keyframe[];
};

export type DragStateEntry = {
    trackId: string;
    trackIndex: number;
    keyframeId: string;
    beat: number;
};

export type DragState = {
    pointerId: number;
    startBeat: number;
    startRowIndex: number;
    entries: DragStateEntry[];
    sourceTracks: TimelineTrack[];
};

export type LoopDragState = {
    pointerId: number;
    edge: "start" | "end";
};

export type PlayheadDragState = {
    pointerId: number;
};

export type ClipResizeState = {
    pointerId: number;
    trackId: string;
    keyframeId: string;
    edge: "start" | "end";
};

export type HoverPreview = {
    trackId: string;
    beat: number;
};

export type TimelineContextMenuState = {
    x: number;
    y: number;
    trackId: string | null;
    keyframeId: string | null;
};

export type ClipboardKeyframe = {
    trackOffset: number;
    beatOffset: number;
    value: number;
    records: KeyframeRecord[];
    clip: AutomationClip | null;
};

export type TimelineEvent = {
    beat: number;
    trackIndex: number;
    keyframeId: string;
    records: KeyframeRecord[];
    clip: AutomationClip | null;
};
