import {
    BAR_BEATS,
    CLIP_POINT_MIN_GAP,
    KEYFRAME_VERTICAL_VALUE,
    MIN_TRACK_ROWS,
    ROW_VALUE_HEIGHT,
    ROW_VALUE_TOP,
    TRACK_COLORS,
} from "./constants";
import type {
    AutomationClip,
    ClipPoint,
    Keyframe,
    TimelineTrack,
} from "./types";

export function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

export function createId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `kf_${Math.random().toString(36).slice(2, 11)}`;
}

export function sortKeyframes(keyframes: Keyframe[]): Keyframe[] {
    return [...keyframes].sort((a, b) => {
        if (a.beat === b.beat) return a.id.localeCompare(b.id);
        return a.beat - b.beat;
    });
}

export function sortClipPoints(points: ClipPoint[]): ClipPoint[] {
    return [...points].sort((a, b) => {
        if (a.position === b.position) return a.id.localeCompare(b.id);
        return a.position - b.position;
    });
}

export function normalizeClipPoints(input: ClipPoint[]): ClipPoint[] {
    if (input.length === 0) {
        return [
            { id: createId(), position: 0, amount: 1 },
            { id: createId(), position: 1, amount: 1 },
        ];
    }

    const clamped = sortClipPoints(input).map((point) => ({
        ...point,
        position: clamp(point.position, 0, 1),
        amount: clamp(point.amount, 0, 1),
    }));

    if (clamped.length === 1) {
        const first = clamped[0];
        if (first.position <= 0.5) {
            return [
                { ...first, position: 0 },
                { id: createId(), position: 1, amount: first.amount },
            ];
        }
        return [
            { id: createId(), position: 0, amount: first.amount },
            { ...first, position: 1 },
        ];
    }

    const next = [...clamped];
    next[0] = { ...next[0], position: 0 };
    next[next.length - 1] = { ...next[next.length - 1], position: 1 };

    for (let index = 1; index < next.length - 1; index += 1) {
        const prev = next[index - 1];
        const curr = next[index];
        const minPosition = prev.position + CLIP_POINT_MIN_GAP;
        const maxPosition = (next[index + 1]?.position ?? 1) - CLIP_POINT_MIN_GAP;
        next[index] = {
            ...curr,
            position: clamp(curr.position, minPosition, maxPosition),
        };
    }

    return next;
}

export function createDefaultAutomationClip(): AutomationClip {
    return {
        lengthBeats: 1,
        points: normalizeClipPoints([
            { id: createId(), position: 0, amount: 1 },
            { id: createId(), position: 1, amount: 1 },
        ]),
    };
}

export function evaluateClipAmount(points: ClipPoint[], position: number): number {
    const normalizedPoints = normalizeClipPoints(points);
    const t = clamp(position, 0, 1);
    if (normalizedPoints.length === 0) return 1;
    if (normalizedPoints.length === 1) return normalizedPoints[0].amount;

    let left = normalizedPoints[0];
    for (let index = 1; index < normalizedPoints.length; index += 1) {
        const right = normalizedPoints[index];
        if (t > right.position) {
            left = right;
            continue;
        }
        const span = Math.max(1e-6, right.position - left.position);
        const alpha = clamp((t - left.position) / span, 0, 1);
        return left.amount + ((right.amount - left.amount) * alpha);
    }
    return normalizedPoints[normalizedPoints.length - 1].amount;
}

export function valueToY(value: number): number {
    const normalized = clamp(value, 0, 1);
    return ROW_VALUE_TOP + ((1 - normalized) * ROW_VALUE_HEIGHT);
}

export function formatTransport(beat: number): string {
    const clampedBeat = Math.max(0, beat);
    const bar = Math.floor(clampedBeat / BAR_BEATS) + 1;
    const beatInBar = Math.floor(clampedBeat % BAR_BEATS) + 1;
    const ticks = Math.floor((clampedBeat % 1) * 1000);
    return `${bar}.${beatInBar}.${ticks.toString().padStart(3, "0")}`;
}

export function isNearlyInteger(value: number): boolean {
    return Math.abs(value - Math.round(value)) <= 1e-6;
}

export function getGridStep(zoom: number): number {
    if (zoom >= 3) return 0.25;
    if (zoom >= 1.75) return 0.5;
    return 1;
}

export function toSnapLabel(step: number): string {
    if (step === 1) return "1/4";
    if (step === 0.5) return "1/8";
    return "1/16";
}

export function clampByte(value: number): number {
    return Math.max(0, Math.min(255, Math.round(value)));
}

export function makeSelectionKey(trackId: string, keyframeId: string): string {
    return `${trackId}::${keyframeId}`;
}

export function cloneTracks(input: TimelineTrack[]): TimelineTrack[] {
    return input.map((track) => ({
        ...track,
        keyframes: track.keyframes.map((keyframe) => ({
            ...keyframe,
            records: keyframe.records.map((record) => ({ ...record })),
            clip: keyframe.clip
                ? {
                    ...keyframe.clip,
                    points: keyframe.clip.points.map((point) => ({ ...point })),
                }
                : null,
        })),
    }));
}

export function getTrackNameByIndex(index: number): string {
    return `Row ${index + 1}`;
}

export function createEmptyTrack(index: number): TimelineTrack {
    return {
        id: createId(),
        name: getTrackNameByIndex(index),
        color: TRACK_COLORS[index % TRACK_COLORS.length],
        keyframes: [],
    };
}

export function enforceTrackRules(input: TimelineTrack[]): TimelineTrack[] {
    const next = [...input];

    while (next.length < MIN_TRACK_ROWS) {
        next.push(createEmptyTrack(next.length));
    }

    while (next.length > MIN_TRACK_ROWS) {
        const lastTrack = next[next.length - 1];
        const penultimateTrack = next[next.length - 2];
        if (lastTrack.keyframes.length === 0 && penultimateTrack.keyframes.length === 0) {
            next.pop();
            continue;
        }
        break;
    }

    const lastTrack = next[next.length - 1];
    if (lastTrack?.keyframes.length > 0) {
        next.push(createEmptyTrack(next.length));
    }

    return next;
}

export function createKeyframe({
    id,
    beat,
    records,
}: {
    id: string;
    beat: number;
    records: { channelId: string; value: number }[];
}): Keyframe {
    return {
        id,
        beat,
        value: KEYFRAME_VERTICAL_VALUE,
        records,
        clip: null,
    };
}
