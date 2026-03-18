
import { useLighting } from "@/lighting/Context";
import type { RecordingEntry } from "@/lighting/Context";
import { ChannelController } from "@/lighting/channels/ChannelSystem";
import { TimelineContextMenu, type TimelineContextMenuAction } from "@/lighting/context_menu/Timeline";
import { Channels as DeviceChannels } from "@/lighting/devices/Channel";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import {
    BAR_BEATS,
    BASE_PX_PER_BEAT,
    CLIP_CANVAS_HEIGHT,
    CLIP_CANVAS_TOP,
    CLIP_POINT_MIN_GAP,
    DISPLAY_SYNC_MS,
    HISTORY_LIMIT,
    KEYFRAME_VERTICAL_VALUE,
    LEFT_GUTTER_WIDTH,
    MIN_CLIP_LENGTH_BEATS,
    MIN_TIMELINE_BARS,
    RULER_HEIGHT,
    ROW_HEIGHT,
    SNAP_STEP,
    TRAILING_BARS_AFTER_LAST_KEYFRAME,
} from "./constants";
import { resolveRecordingChannelId } from "./recording";
import { TimelineControls } from "./TimelineControls";
import { TimelineRows } from "./TimelineRows";
import { TimelineRuler } from "./TimelineRuler";
import type {
    AutomationClip,
    ClipboardKeyframe,
    ClipResizeState,
    DragState,
    HoverPreview,
    Keyframe,
    LoopDragState,
    PlayheadDragState,
    TimelineContextMenuState,
    TimelineEvent,
    TimelineTrack,
} from "./types";
import {
    clamp,
    clampByte,
    cloneTracks,
    createEmptyTrack,
    createDefaultAutomationClip,
    createId,
    enforceTrackRules,
    evaluateClipAmount,
    getGridStep,
    isNearlyInteger,
    makeSelectionKey,
    normalizeClipPoints,
    sortClipPoints,
    sortKeyframes,
    valueToY,
} from "./utils";

type SelectionMarquee = {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    additive: boolean;
    moved: boolean;
};

type SelectionRect = {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
};

export function TimelinePanel() {
    const [tempoBpm, setTempoBpm] = useState(128);
    const [zoom, setZoom] = useState(1.4);
    const [loopEnabled, setLoopEnabled] = useState(false);
    const [loopStartBeat, setLoopStartBeat] = useState(0);
    const [loopEndBeat, setLoopEndBeat] = useState(16);
    const [isPlaying, setIsPlaying] = useState(false);
    const [playheadDisplay, setPlayheadDisplay] = useState(0);
    const { recording, setRecording } = useLighting();
    const [tracks, setTracks] = useState<TimelineTrack[]>(() => enforceTrackRules([]));
    const [selectedKeyframeKeys, setSelectedKeyframeKeys] = useState<string[]>([]);
    const [hoverPreview, setHoverPreview] = useState<HoverPreview | null>(null);
    const [contextMenu, setContextMenu] = useState<TimelineContextMenuState | null>(null);

    const historyRef = useRef<TimelineTrack[][]>([]);
    const clipboardRef = useRef<ClipboardKeyframe[] | null>(null);
    const baselineByChannelRef = useRef<Map<string, number>>(new Map());

    const setTracksWithRules = useCallback((updater: (current: TimelineTrack[]) => TimelineTrack[]) => {
        setTracks((current) => enforceTrackRules(updater(current)));
    }, []);

    const setTracksWithHistory = useCallback((updater: (current: TimelineTrack[]) => TimelineTrack[]) => {
        setTracks((current) => {
            historyRef.current.push(cloneTracks(current));
            if (historyRef.current.length > HISTORY_LIMIT) {
                historyRef.current.shift();
            }
            return enforceTrackRules(updater(current));
        });
    }, []);

    const recordingEntries = Array.isArray(recording) ? recording : null;
    const isRecordingMode = recordingEntries != null;
    const canCreateRecordedKeyframe = (recordingEntries?.length ?? 0) > 0;

    const lastKeyframeBeat = useMemo(() => {
        let maxBeat = 0;
        tracks.forEach((track) => {
            track.keyframes.forEach((keyframe) => {
                const keyframeEndBeat = keyframe.beat + (keyframe.clip?.lengthBeats ?? 0);
                if (keyframeEndBeat > maxBeat) {
                    maxBeat = keyframeEndBeat;
                }
            });
        });
        return maxBeat;
    }, [tracks]);

    const bars = useMemo(() => {
        const lastBarIndex = Math.floor(Math.max(0, lastKeyframeBeat) / BAR_BEATS);
        return Math.max(
            MIN_TIMELINE_BARS,
            lastBarIndex + 1 + TRAILING_BARS_AFTER_LAST_KEYFRAME,
        );
    }, [lastKeyframeBeat]);

    const totalBeats = bars * BAR_BEATS;
    const pxPerBeat = BASE_PX_PER_BEAT * zoom;
    const timelineWidth = Math.max(1, totalBeats * pxPerBeat);

    const scrollRef = useRef<HTMLDivElement | null>(null);
    const playheadLineRef = useRef<HTMLDivElement | null>(null);

    const playbackRafRef = useRef<number | null>(null);
    const playbackLastTimeRef = useRef<number | null>(null);
    const playbackDisplaySyncRef = useRef(0);
    const playheadBeatRef = useRef(0);

    const dragStateRef = useRef<DragState | null>(null);
    const loopDragRef = useRef<LoopDragState | null>(null);
    const playheadDragRef = useRef<PlayheadDragState | null>(null);
    const clipResizeRef = useRef<ClipResizeState | null>(null);
    const marqueeRef = useRef<SelectionMarquee | null>(null);
    const suppressTrackClickRef = useRef(false);
    const loopStartBeatRef = useRef(loopStartBeat);
    const loopEndBeatRef = useRef(loopEndBeat);

    const [viewport, setViewport] = useState({ left: 0, width: 1 });
    const [selectionRect, setSelectionRect] = useState<SelectionRect | null>(null);

    const trackIndexById = useMemo(() => {
        const map = new Map<string, number>();
        tracks.forEach((track, index) => map.set(track.id, index));
        return map;
    }, [tracks]);
    const selectedKeyframeKeySet = useMemo(() => new Set(selectedKeyframeKeys), [selectedKeyframeKeys]);

    const timelineEvents = useMemo(() => {
        const events: TimelineEvent[] = [];
        tracks.forEach((track, trackIndex) => {
            track.keyframes.forEach((keyframe) => {
                events.push({
                    beat: keyframe.beat,
                    trackIndex,
                    keyframeId: keyframe.id,
                    records: keyframe.records,
                    clip: keyframe.clip,
                });
            });
        });
        events.sort((a, b) => {
            if (a.beat !== b.beat) return a.beat - b.beat;
            if (a.trackIndex !== b.trackIndex) return a.trackIndex - b.trackIndex;
            return a.keyframeId.localeCompare(b.keyframeId);
        });
        return events;
    }, [tracks]);

    const timelineChannelIds = useMemo(() => {
        const ids = new Set<string>();
        timelineEvents.forEach((event) => {
            event.records.forEach((record) => ids.add(record.channelId));
        });
        return ids;
    }, [timelineEvents]);

    const rowVirtualizer = useVirtualizer({
        count: tracks.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => ROW_HEIGHT,
        overscan: 8,
        paddingStart: RULER_HEIGHT,
    });

    const contentWidth = LEFT_GUTTER_WIDTH + timelineWidth;
    const contentHeight = rowVirtualizer.getTotalSize();

    useEffect(() => {
        const baseline = baselineByChannelRef.current;
        Array.from(baseline.keys()).forEach((channelId) => {
            if (!timelineChannelIds.has(channelId)) {
                baseline.delete(channelId);
            }
        });
    }, [timelineChannelIds]);

    useEffect(() => {
        setLoopStartBeat((current) => clamp(current, 0, totalBeats));
        setLoopEndBeat((current) => {
            const next = clamp(current, 0, totalBeats);
            return next <= loopStartBeat ? clamp(loopStartBeat + 1, 0, totalBeats) : next;
        });
        if (playheadBeatRef.current > totalBeats) {
            playheadBeatRef.current = totalBeats;
            setPlayheadDisplay(totalBeats);
        }
    }, [loopStartBeat, totalBeats]);

    useEffect(() => {
        loopStartBeatRef.current = loopStartBeat;
        loopEndBeatRef.current = loopEndBeat;
    }, [loopStartBeat, loopEndBeat]);

    const syncPlayheadLine = useCallback((beat: number) => {
        if (!playheadLineRef.current) return;
        playheadLineRef.current.style.transform = `translateX(${LEFT_GUTTER_WIDTH + (beat * pxPerBeat)}px)`;
    }, [pxPerBeat]);

    const commitPlayhead = useCallback((beat: number, forceDisplay = false) => {
        const nextBeat = clamp(beat, 0, totalBeats);
        playheadBeatRef.current = nextBeat;
        syncPlayheadLine(nextBeat);
        if (forceDisplay) {
            setPlayheadDisplay(nextBeat);
            playbackDisplaySyncRef.current = performance.now();
        }
    }, [syncPlayheadLine, totalBeats]);

    useEffect(() => {
        syncPlayheadLine(playheadBeatRef.current);
    }, [syncPlayheadLine]);

    useEffect(() => {
        const element = scrollRef.current;
        if (!element) return;

        let frame: number | null = null;
        const scheduleViewportUpdate = () => {
            if (frame != null) return;
            frame = requestAnimationFrame(() => {
                frame = null;
                setViewport((previous) => {
                    const next = { left: element.scrollLeft, width: element.clientWidth };
                    if (previous.left === next.left && previous.width === next.width) {
                        return previous;
                    }
                    return next;
                });
            });
        };

        scheduleViewportUpdate();
        element.addEventListener("scroll", scheduleViewportUpdate, { passive: true });

        const resizeObserver = new ResizeObserver(() => {
            scheduleViewportUpdate();
        });
        resizeObserver.observe(element);

        return () => {
            element.removeEventListener("scroll", scheduleViewportUpdate);
            resizeObserver.disconnect();
            if (frame != null) cancelAnimationFrame(frame);
        };
    }, []);

    const visibleStartBeat = useMemo(() => {
        const px = viewport.left - LEFT_GUTTER_WIDTH;
        return clamp((px / pxPerBeat) - 6, 0, totalBeats);
    }, [pxPerBeat, totalBeats, viewport.left]);

    const visibleEndBeat = useMemo(() => {
        const px = viewport.left + viewport.width - LEFT_GUTTER_WIDTH;
        return clamp((px / pxPerBeat) + 6, 0, totalBeats);
    }, [pxPerBeat, totalBeats, viewport.left, viewport.width]);

    const gridStep = useMemo(() => getGridStep(zoom), [zoom]);

    const gridLines = useMemo(() => {
        const lines: { beat: number; kind: "bar" | "beat" | "sub" }[] = [];
        const start = Math.floor(visibleStartBeat / gridStep) * gridStep;

        for (let beat = start; beat <= visibleEndBeat + gridStep; beat += gridStep) {
            const snapped = Number(beat.toFixed(4));
            if (snapped < 0 || snapped > totalBeats) continue;

            if (isNearlyInteger(snapped / BAR_BEATS)) {
                lines.push({ beat: snapped, kind: "bar" });
            } else if (isNearlyInteger(snapped)) {
                lines.push({ beat: snapped, kind: "beat" });
            } else {
                lines.push({ beat: snapped, kind: "sub" });
            }
        }

        return lines;
    }, [gridStep, totalBeats, visibleEndBeat, visibleStartBeat]);

    const barMarkers = useMemo(() => {
        const markers: { beat: number; label: string }[] = [];
        const firstBar = Math.floor(visibleStartBeat / BAR_BEATS);
        const lastBar = Math.ceil(visibleEndBeat / BAR_BEATS);
        for (let bar = firstBar; bar <= lastBar; bar += 1) {
            const beat = bar * BAR_BEATS;
            if (beat < 0 || beat > totalBeats) continue;
            markers.push({ beat, label: String(bar + 1) });
        }
        return markers;
    }, [totalBeats, visibleEndBeat, visibleStartBeat]);

    const clientXToBeat = useCallback((clientX: number): number => {
        const element = scrollRef.current;
        if (!element) return 0;
        const rect = element.getBoundingClientRect();
        const contentX = element.scrollLeft + (clientX - rect.left);
        const beat = (contentX - LEFT_GUTTER_WIDTH) / pxPerBeat;
        return clamp(beat, 0, totalBeats);
    }, [pxPerBeat, totalBeats]);

    const snapBeat = useCallback((beat: number): number => {
        const snapped = Math.round(beat / SNAP_STEP) * SNAP_STEP;
        return clamp(Number(snapped.toFixed(4)), 0, totalBeats);
    }, [totalBeats]);

    const snapBeatDelta = useCallback((deltaBeat: number): number => {
        const snapped = Math.round(deltaBeat / SNAP_STEP) * SNAP_STEP;
        return Number(snapped.toFixed(4));
    }, []);

    const clientYToTrackIndex = useCallback((clientY: number) => {
        const element = scrollRef.current;
        if (!element) return 0;
        const rect = element.getBoundingClientRect();
        const contentY = element.scrollTop + (clientY - rect.top);
        const rowY = contentY - RULER_HEIGHT;
        const rawIndex = Math.floor(rowY / ROW_HEIGHT);
        return clamp(rawIndex, 0, Math.max(0, tracks.length - 1));
    }, [tracks.length]);

    const clientToTimelinePosition = useCallback((clientX: number, clientY: number) => {
        const element = scrollRef.current;
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        const rawX = element.scrollLeft + (clientX - rect.left) - LEFT_GUTTER_WIDTH;
        const rawY = element.scrollTop + (clientY - rect.top) - RULER_HEIGHT;
        return {
            x: clamp(rawX, 0, timelineWidth),
            y: clamp(rawY, 0, Math.max(0, rowVirtualizer.getTotalSize())),
        };
    }, [rowVirtualizer, timelineWidth]);

    const completeColorRecords = useCallback((records: RecordingEntry[]): RecordingEntry[] => {
        const nextRecords = [...records];
        const entryKeys = new Set(
            nextRecords.map((entry) => `${entry.device.id}:${entry.channel.id}`),
        );
        const colorDeviceMap = new Map<string, RecordingEntry["device"]>();

        nextRecords.forEach((entry) => {
            if (
                entry.channel.id !== DeviceChannels.Red.id
                && entry.channel.id !== DeviceChannels.Green.id
                && entry.channel.id !== DeviceChannels.Blue.id
            ) {
                return;
            }
            colorDeviceMap.set(entry.device.id, entry.device);
        });

        colorDeviceMap.forEach((device) => {
            const colorChannels = [DeviceChannels.Red, DeviceChannels.Green, DeviceChannels.Blue] as const;
            colorChannels.forEach((channel) => {
                const recordKey = `${device.id}:${channel.id}`;
                if (entryKeys.has(recordKey)) return;

                const channelId = resolveRecordingChannelId({
                    device,
                    channel,
                    value: 0,
                });
                if (!channelId) return;

                nextRecords.push({
                    device,
                    channel,
                    value: ChannelController.getInstance().getValue(channelId),
                });
                entryKeys.add(recordKey);
            });
        });

        return nextRecords;
    }, []);

    const getSelectedKeyframes = useCallback((sourceTracks: TimelineTrack[]) => {
        if (selectedKeyframeKeySet.size === 0) return [] as Array<{ trackId: string; trackIndex: number; keyframe: Keyframe }>;
        const selected: Array<{ trackId: string; trackIndex: number; keyframe: Keyframe }> = [];
        sourceTracks.forEach((track, trackIndex) => {
            track.keyframes.forEach((keyframe) => {
                if (!selectedKeyframeKeySet.has(makeSelectionKey(track.id, keyframe.id))) return;
                selected.push({ trackId: track.id, trackIndex, keyframe });
            });
        });
        return selected;
    }, [selectedKeyframeKeySet]);

    const computeRectSelectionKeys = useCallback((rect: SelectionRect) => {
        const minX = Math.min(rect.x1, rect.x2);
        const maxX = Math.max(rect.x1, rect.x2);
        const minY = Math.min(rect.y1, rect.y2);
        const maxY = Math.max(rect.y1, rect.y2);

        const hits: string[] = [];
        tracks.forEach((track, trackIndex) => {
            const rowOffsetY = trackIndex * ROW_HEIGHT;
            track.keyframes.forEach((keyframe) => {
                const key = makeSelectionKey(track.id, keyframe.id);
                if (keyframe.clip) {
                    const left = keyframe.beat * pxPerBeat;
                    const right = left + (keyframe.clip.lengthBeats * pxPerBeat);
                    const top = rowOffsetY + CLIP_CANVAS_TOP;
                    const bottom = top + CLIP_CANVAS_HEIGHT;
                    const intersects = left <= maxX && right >= minX && top <= maxY && bottom >= minY;
                    if (intersects) hits.push(key);
                    return;
                }

                const centerX = keyframe.beat * pxPerBeat;
                const centerY = rowOffsetY + valueToY(KEYFRAME_VERTICAL_VALUE);
                const half = 6;
                const left = centerX - half;
                const right = centerX + half;
                const top = centerY - half;
                const bottom = centerY + half;
                const intersects = left <= maxX && right >= minX && top <= maxY && bottom >= minY;
                if (intersects) hits.push(key);
            });
        });
        return hits;
    }, [pxPerBeat, tracks]);

    const startDragFromKeyframe = useCallback((
        pointerId: number,
        clientX: number,
        clientY: number,
        trackId: string,
        keyframeId: string,
    ) => {
        const clickedKey = makeSelectionKey(trackId, keyframeId);
        const dragKeys = selectedKeyframeKeySet.has(clickedKey)
            ? selectedKeyframeKeys
            : [clickedKey];
        if (!selectedKeyframeKeySet.has(clickedKey)) {
            setSelectedKeyframeKeys([clickedKey]);
        }

        const dragKeySet = new Set(dragKeys);
        const entries: DragState["entries"] = [];
        tracks.forEach((track, trackIndex) => {
            track.keyframes.forEach((keyframe) => {
                if (!dragKeySet.has(makeSelectionKey(track.id, keyframe.id))) return;
                entries.push({
                    trackId: track.id,
                    trackIndex,
                    keyframeId: keyframe.id,
                    beat: keyframe.beat,
                });
            });
        });
        if (entries.length === 0) return;

        dragStateRef.current = {
            pointerId,
            startBeat: clientXToBeat(clientX),
            startRowIndex: clientYToTrackIndex(clientY),
            entries,
            sourceTracks: cloneTracks(tracks),
        };
    }, [clientXToBeat, clientYToTrackIndex, selectedKeyframeKeySet, selectedKeyframeKeys, tracks]);

    const applyDragMove = useCallback((dragState: DragState, deltaBeat: number, rowDelta: number) => {
        const selectedSet = new Set(
            dragState.entries.map((entry) => makeSelectionKey(entry.trackId, entry.keyframeId)),
        );
        const next = cloneTracks(dragState.sourceTracks);
        const movingByKey = new Map<string, Keyframe>();

        next.forEach((track) => {
            track.keyframes.forEach((keyframe) => {
                const key = makeSelectionKey(track.id, keyframe.id);
                if (!selectedSet.has(key)) return;
                movingByKey.set(key, keyframe);
            });
            track.keyframes = track.keyframes.filter((keyframe) => !selectedSet.has(makeSelectionKey(track.id, keyframe.id)));
        });

        const maxRawTargetIndex = dragState.entries.reduce(
            (max, entry) => Math.max(max, entry.trackIndex + rowDelta),
            next.length - 1,
        );
        while (next.length <= maxRawTargetIndex) {
            next.push(createEmptyTrack(next.length));
        }

        dragState.entries.forEach((entry) => {
            const key = makeSelectionKey(entry.trackId, entry.keyframeId);
            const keyframe = movingByKey.get(key);
            if (!keyframe) return;

            const targetTrackIndex = clamp(entry.trackIndex + rowDelta, 0, next.length - 1);
            const targetTrack = next[targetTrackIndex];
            if (!targetTrack) return;

            const moved: Keyframe = {
                ...keyframe,
                beat: clamp(entry.beat + deltaBeat, 0, totalBeats),
            };
            targetTrack.keyframes = sortKeyframes([...targetTrack.keyframes, moved]);
        });

        setTracks(enforceTrackRules(next));
    }, [totalBeats]);

    const updateClip = useCallback((
        trackId: string,
        keyframeId: string,
        updater: (clip: AutomationClip) => AutomationClip,
        withHistory: boolean,
    ) => {
        const applyUpdate = withHistory ? setTracksWithHistory : setTracksWithRules;
        applyUpdate((current) =>
            current.map((track) => {
                if (track.id !== trackId) return track;
                let changed = false;
                const nextKeyframes = track.keyframes.map((keyframe) => {
                    if (keyframe.id !== keyframeId || !keyframe.clip) return keyframe;
                    const nextClipRaw = updater(keyframe.clip);
                    const maxLength = Math.max(MIN_CLIP_LENGTH_BEATS, totalBeats - keyframe.beat);
                    const nextClip: AutomationClip = {
                        lengthBeats: clamp(nextClipRaw.lengthBeats, MIN_CLIP_LENGTH_BEATS, maxLength),
                        points: normalizeClipPoints(nextClipRaw.points),
                    };
                    if (
                        nextClip.lengthBeats === keyframe.clip.lengthBeats
                        && JSON.stringify(nextClip.points) === JSON.stringify(keyframe.clip.points)
                    ) {
                        return keyframe;
                    }
                    changed = true;
                    return { ...keyframe, clip: nextClip };
                });
                if (!changed) return track;
                return { ...track, keyframes: sortKeyframes(nextKeyframes) };
            }),
        );
    }, [setTracksWithHistory, setTracksWithRules, totalBeats]);

    const convertKeyframeToClip = useCallback((trackId: string, keyframeId: string) => {
        setTracksWithHistory((current) =>
            current.map((track) => {
                if (track.id !== trackId) return track;
                const nextKeyframes = track.keyframes.map((keyframe) => {
                    if (keyframe.id !== keyframeId || keyframe.clip) return keyframe;
                    return {
                        ...keyframe,
                        clip: createDefaultAutomationClip(),
                    };
                });
                return { ...track, keyframes: sortKeyframes(nextKeyframes) };
            }),
        );
    }, [setTracksWithHistory]);

    const addClipPoint = useCallback((trackId: string, keyframeId: string, position: number, amount: number) => {
        updateClip(
            trackId,
            keyframeId,
            (clip) => {
                const points = normalizeClipPoints(clip.points);
                const insertPos = clamp(position, 0, 1);
                let leftIndex = -1;
                for (let index = 0; index < points.length; index += 1) {
                    if (points[index].position < insertPos) {
                        leftIndex = index;
                        continue;
                    }
                    break;
                }
                const rightIndex = leftIndex + 1;
                const minPos = leftIndex >= 0 ? (points[leftIndex].position + CLIP_POINT_MIN_GAP) : CLIP_POINT_MIN_GAP;
                const maxPos = rightIndex < points.length ? (points[rightIndex].position - CLIP_POINT_MIN_GAP) : (1 - CLIP_POINT_MIN_GAP);
                if (minPos >= maxPos) return clip;
                const nextPosition = clamp(insertPos, minPos, maxPos);
                const nextPoints = sortClipPoints([
                    ...points,
                    { id: createId(), position: nextPosition, amount: clamp(amount, 0, 1) },
                ]);
                return { ...clip, points: normalizeClipPoints(nextPoints) };
            },
            true,
        );
    }, [updateClip]);

    const removeClipPoint = useCallback((trackId: string, keyframeId: string, pointId: string) => {
        updateClip(
            trackId,
            keyframeId,
            (clip) => {
                const points = normalizeClipPoints(clip.points);
                const index = points.findIndex((point) => point.id === pointId);
                if (index < 0) return clip;
                if (index === 0 || index === points.length - 1) return clip;
                const nextPoints = points.filter((point) => point.id !== pointId);
                return { ...clip, points: normalizeClipPoints(nextPoints) };
            },
            true,
        );
    }, [updateClip]);

    const moveClipPoint = useCallback((trackId: string, keyframeId: string, pointId: string, position: number, amount: number) => {
        updateClip(
            trackId,
            keyframeId,
            (clip) => {
                const points = normalizeClipPoints(clip.points);
                const index = points.findIndex((point) => point.id === pointId);
                if (index < 0) return clip;
                const isFirst = index === 0;
                const isLast = index === points.length - 1;
                const prevPoint = points[index - 1];
                const nextPoint = points[index + 1];

                let nextPosition = clamp(position, 0, 1);
                if (isFirst) {
                    nextPosition = 0;
                } else if (isLast) {
                    nextPosition = 1;
                } else {
                    const minPos = (prevPoint?.position ?? 0) + CLIP_POINT_MIN_GAP;
                    const maxPos = (nextPoint?.position ?? 1) - CLIP_POINT_MIN_GAP;
                    nextPosition = clamp(nextPosition, minPos, maxPos);
                }

                const nextPoints = [...points];
                nextPoints[index] = {
                    ...nextPoints[index],
                    position: nextPosition,
                    amount: clamp(amount, 0, 1),
                };
                return { ...clip, points: normalizeClipPoints(sortClipPoints(nextPoints)) };
            },
            false,
        );
    }, [updateClip]);

    const resizeClipEdge = useCallback((trackId: string, keyframeId: string, edge: "start" | "end", beat: number) => {
        setTracksWithRules((current) =>
            current.map((track) => {
                if (track.id !== trackId) return track;
                let changed = false;
                const nextKeyframes = track.keyframes.map((keyframe) => {
                    if (keyframe.id !== keyframeId || !keyframe.clip) return keyframe;
                    const endBeat = keyframe.beat + keyframe.clip.lengthBeats;
                    if (edge === "start") {
                        const nextStart = clamp(beat, 0, endBeat - MIN_CLIP_LENGTH_BEATS);
                        if (nextStart === keyframe.beat) return keyframe;
                        changed = true;
                        return {
                            ...keyframe,
                            beat: nextStart,
                            clip: {
                                ...keyframe.clip,
                                lengthBeats: endBeat - nextStart,
                            },
                        };
                    }

                    const nextEnd = clamp(beat, keyframe.beat + MIN_CLIP_LENGTH_BEATS, totalBeats);
                    const nextLength = nextEnd - keyframe.beat;
                    if (nextLength === keyframe.clip.lengthBeats) return keyframe;
                    changed = true;
                    return {
                        ...keyframe,
                        clip: {
                            ...keyframe.clip,
                            lengthBeats: nextLength,
                        },
                    };
                });
                if (!changed) return track;
                return { ...track, keyframes: sortKeyframes(nextKeyframes) };
            }),
        );
    }, [setTracksWithRules, totalBeats]);

    const deleteSelectedKeyframes = useCallback(() => {
        if (selectedKeyframeKeySet.size === 0) return;
        setTracksWithHistory((current) =>
            current.map((track) => {
                return {
                    ...track,
                    keyframes: track.keyframes.filter((keyframe) => !selectedKeyframeKeySet.has(makeSelectionKey(track.id, keyframe.id))),
                };
            }),
        );
        setSelectedKeyframeKeys([]);
    }, [selectedKeyframeKeySet, setTracksWithHistory]);

    const createKeyframeFromRecording = useCallback((trackId: string, beat: number) => {
        if (!recordingEntries || recordingEntries.length === 0) return;

        const completeRecording = completeColorRecords(recordingEntries);
        const updatesById = new Map<string, number>();
        completeRecording.forEach((entry) => {
            const channelId = resolveRecordingChannelId(entry);
            if (!channelId) return;
            updatesById.set(channelId, clampByte(entry.value));
        });
        if (updatesById.size === 0) return;

        const id = createId();
        const records = Array.from(updatesById.entries()).map(([channelId, nextValue]) => ({
            channelId,
            value: nextValue,
        }));

        setTracksWithHistory((current) =>
            current.map((track) => {
                if (track.id !== trackId) return track;
                const next = sortKeyframes([
                    ...track.keyframes,
                    { id, beat, value: KEYFRAME_VERTICAL_VALUE, records, clip: null },
                ]);
                return { ...track, keyframes: next };
            }),
        );
        setSelectedKeyframeKeys([makeSelectionKey(trackId, id)]);
        setRecording(false);
    }, [completeColorRecords, recordingEntries, setRecording, setTracksWithHistory]);

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const dragState = dragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;

            const beatDelta = snapBeatDelta(clientXToBeat(event.clientX) - dragState.startBeat);
            const rowDelta = clientYToTrackIndex(event.clientY) - dragState.startRowIndex;
            applyDragMove(dragState, beatDelta, rowDelta);
        };

        const clearDrag = (event: PointerEvent) => {
            const dragState = dragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;
            dragStateRef.current = null;
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", clearDrag);
        window.addEventListener("pointercancel", clearDrag);

        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", clearDrag);
            window.removeEventListener("pointercancel", clearDrag);
        };
    }, [applyDragMove, clientXToBeat, clientYToTrackIndex, snapBeatDelta]);

    const undoTracks = useCallback(() => {
        const snapshot = historyRef.current.pop();
        if (!snapshot) return;
        setTracks(enforceTrackRules(cloneTracks(snapshot)));
        setSelectedKeyframeKeys([]);
    }, []);

    const copySelection = useCallback(() => {
        const selected = getSelectedKeyframes(tracks);
        if (selected.length === 0) return;
        const minTrack = Math.min(...selected.map((entry) => entry.trackIndex));
        const minBeat = Math.min(...selected.map((entry) => entry.keyframe.beat));
        clipboardRef.current = selected.map((entry) => ({
            trackOffset: entry.trackIndex - minTrack,
            beatOffset: entry.keyframe.beat - minBeat,
            value: KEYFRAME_VERTICAL_VALUE,
            records: entry.keyframe.records.map((record) => ({ ...record })),
            clip: entry.keyframe.clip
                ? {
                    ...entry.keyframe.clip,
                    points: entry.keyframe.clip.points.map((point) => ({ ...point })),
                }
                : null,
        }));
    }, [getSelectedKeyframes, tracks]);

    const cutSelection = useCallback(() => {
        copySelection();
        deleteSelectedKeyframes();
    }, [copySelection, deleteSelectedKeyframes]);

    const pasteSelection = useCallback(() => {
        const clipboard = clipboardRef.current;
        if (!clipboard || clipboard.length === 0) return;
        const baseBeat = snapBeat(playheadBeatRef.current);
        const selected = getSelectedKeyframes(tracks);
        const anchorTrack = selected.length > 0
            ? Math.min(...selected.map((entry) => entry.trackIndex))
            : 0;

        const nextSelection: string[] = [];
        setTracksWithHistory((current) => {
            const next = cloneTracks(current);
            const maxTargetIndex = clipboard.reduce((max, entry) => Math.max(max, anchorTrack + entry.trackOffset), 0);
            while (next.length <= maxTargetIndex) {
                next.push(createEmptyTrack(next.length));
            }

            clipboard.forEach((entry) => {
                const targetTrackIndex = anchorTrack + entry.trackOffset;
                const track = next[targetTrackIndex];
                if (!track) return;
                const id = createId();
                const nextBeat = clamp(baseBeat + entry.beatOffset, 0, totalBeats);
                track.keyframes = sortKeyframes([
                    ...track.keyframes,
                    {
                        id,
                        beat: nextBeat,
                        value: KEYFRAME_VERTICAL_VALUE,
                        records: entry.records.map((record) => ({ ...record })),
                        clip: entry.clip
                            ? {
                                ...entry.clip,
                                points: entry.clip.points.map((point) => ({ ...point })),
                            }
                            : null,
                    },
                ]);
                nextSelection.push(makeSelectionKey(track.id, id));
            });
            return next;
        });
        setSelectedKeyframeKeys(nextSelection);
    }, [getSelectedKeyframes, setTracksWithHistory, snapBeat, totalBeats, tracks]);

    const selectAllKeyframes = useCallback(() => {
        const nextSelection: string[] = [];
        tracks.forEach((track) => {
            track.keyframes.forEach((keyframe) => {
                nextSelection.push(makeSelectionKey(track.id, keyframe.id));
            });
        });
        setSelectedKeyframeKeys(nextSelection);
    }, [tracks]);

    const handleContextMenuAction = useCallback((action: TimelineContextMenuAction) => {
        if (action === "undo") {
            undoTracks();
            setContextMenu(null);
            return;
        }
        if (action === "select_all") {
            selectAllKeyframes();
            setContextMenu(null);
            return;
        }
        if (action === "copy") {
            copySelection();
            setContextMenu(null);
            return;
        }
        if (action === "cut") {
            cutSelection();
            setContextMenu(null);
            return;
        }
        if (action === "paste") {
            pasteSelection();
            setContextMenu(null);
            return;
        }
        if (action === "delete") {
            deleteSelectedKeyframes();
            setContextMenu(null);
        }
    }, [copySelection, cutSelection, deleteSelectedKeyframes, pasteSelection, selectAllKeyframes, undoTracks]);

    useEffect(() => {
        const handleShortcuts = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            const tag = target?.tagName?.toLowerCase();
            if (tag === "input" || tag === "textarea" || target?.isContentEditable) return;

            if (event.code === "Space" || event.key === " ") {
                if (event.repeat) return;
                event.preventDefault();
                setIsPlaying((playing) => !playing);
                return;
            }

            if (event.key === "Delete" || event.key === "Backspace") {
                if (selectedKeyframeKeySet.size === 0) return;
                event.preventDefault();
                deleteSelectedKeyframes();
                return;
            }

            if (!(event.ctrlKey || event.metaKey)) return;
            const key = event.key.toLowerCase();
            if (key === "a") {
                event.preventDefault();
                selectAllKeyframes();
                return;
            }
            if (key === "z") {
                event.preventDefault();
                undoTracks();
                return;
            }
            if (key === "c") {
                event.preventDefault();
                copySelection();
                return;
            }
            if (key === "x") {
                event.preventDefault();
                cutSelection();
                return;
            }
            if (key === "v") {
                event.preventDefault();
                pasteSelection();
            }
        };

        window.addEventListener("keydown", handleShortcuts);
        return () => {
            window.removeEventListener("keydown", handleShortcuts);
        };
    }, [copySelection, cutSelection, deleteSelectedKeyframes, pasteSelection, selectAllKeyframes, selectedKeyframeKeySet.size, undoTracks]);

    useEffect(() => {
        if (canCreateRecordedKeyframe) return;
        setHoverPreview(null);
    }, [canCreateRecordedKeyframe]);

    const applyChannelUpdates = useCallback((updatesById: Map<string, number>) => {
        if (updatesById.size === 0) return;
        const controller = ChannelController.getInstance();
        const baselineByChannel = baselineByChannelRef.current;

        updatesById.forEach((_, channelId) => {
            if (!baselineByChannel.has(channelId)) {
                baselineByChannel.set(channelId, clampByte(controller.getValue(channelId)));
            }
        });

        const updates = Array.from(updatesById.entries())
            .map(([id, value]) => ({ id, value: clampByte(value) }))
            .filter(({ id, value }) => controller.getValue(id) !== value);
        if (updates.length === 0) return;
        void controller.setValues(updates);
        setRecording(false);
    }, [setRecording]);

    const buildUpdatesAtBeat = useCallback((beat: number) => {
        const updatesById = new Map<string, number>();
        const baselineByChannel = baselineByChannelRef.current;
        const controller = ChannelController.getInstance();
        const getBaselineValue = (channelId: string) => {
            const baseline = baselineByChannel.get(channelId);
            if (baseline != null) return baseline;
            const current = clampByte(controller.getValue(channelId));
            baselineByChannel.set(channelId, current);
            return current;
        };

        for (const event of timelineEvents) {
            if (event.beat > beat) break;
            if (!event.clip) {
                event.records.forEach((record) => {
                    updatesById.set(record.channelId, clampByte(record.value));
                });
                continue;
            }

            const clipLength = Math.max(MIN_CLIP_LENGTH_BEATS, event.clip.lengthBeats);
            const clipProgress = clamp((beat - event.beat) / clipLength, 0, 1);
            const clipAmount = evaluateClipAmount(event.clip.points, clipProgress);

            event.records.forEach((record) => {
                const targetValue = clampByte(record.value);
                const previousValue = updatesById.has(record.channelId)
                    ? (updatesById.get(record.channelId) ?? targetValue)
                    : getBaselineValue(record.channelId);
                const interpolatedValue = previousValue + ((targetValue - previousValue) * clipAmount);
                updatesById.set(record.channelId, clampByte(interpolatedValue));
            });
        }

        timelineChannelIds.forEach((channelId) => {
            if (updatesById.has(channelId)) return;
            updatesById.set(channelId, getBaselineValue(channelId));
        });
        return updatesById;
    }, [timelineChannelIds, timelineEvents]);

    const seekPlayheadAndApply = useCallback((beat: number) => {
        commitPlayhead(beat, true);
        const updatesById = buildUpdatesAtBeat(beat);
        applyChannelUpdates(updatesById);
    }, [applyChannelUpdates, buildUpdatesAtBeat, commitPlayhead]);

    const stopPlayback = useCallback((resetToLoopStart: boolean) => {
        setIsPlaying(false);
        if (playbackRafRef.current != null) {
            cancelAnimationFrame(playbackRafRef.current);
            playbackRafRef.current = null;
        }
        playbackLastTimeRef.current = null;

        const targetBeat = resetToLoopStart
            ? (loopEnabled ? loopStartBeat : 0)
            : playheadBeatRef.current;
        commitPlayhead(targetBeat, true);
    }, [commitPlayhead, loopEnabled, loopStartBeat]);

    useEffect(() => {
        if (!isPlaying) {
            if (playbackRafRef.current != null) {
                cancelAnimationFrame(playbackRafRef.current);
                playbackRafRef.current = null;
            }
            playbackLastTimeRef.current = null;
            return;
        }

        const tick = (timestamp: number) => {
            const previous = playbackLastTimeRef.current ?? timestamp;
            playbackLastTimeRef.current = timestamp;
            const deltaSeconds = Math.max(0, timestamp - previous) / 1000;
            const beatsDelta = deltaSeconds * (tempoBpm / 60);

            const currentBeat = playheadBeatRef.current;
            let nextBeat = currentBeat + beatsDelta;
            if (loopEnabled) {
                const safeEnd = Math.max(loopStartBeat + 0.001, loopEndBeat);
                const loopLength = safeEnd - loopStartBeat;
                if (nextBeat >= safeEnd) {
                    nextBeat = loopStartBeat + ((nextBeat - loopStartBeat) % loopLength);
                }
            } else if (nextBeat >= totalBeats) {
                nextBeat = totalBeats;
                commitPlayhead(nextBeat, true);
                applyChannelUpdates(buildUpdatesAtBeat(nextBeat));
                stopPlayback(false);
                return;
            }

            commitPlayhead(nextBeat, false);
            applyChannelUpdates(buildUpdatesAtBeat(nextBeat));
            if (timestamp - playbackDisplaySyncRef.current >= DISPLAY_SYNC_MS) {
                playbackDisplaySyncRef.current = timestamp;
                setPlayheadDisplay(playheadBeatRef.current);
            }

            playbackRafRef.current = requestAnimationFrame(tick);
        };

        playbackRafRef.current = requestAnimationFrame(tick);

        return () => {
            if (playbackRafRef.current != null) {
                cancelAnimationFrame(playbackRafRef.current);
                playbackRafRef.current = null;
            }
            playbackLastTimeRef.current = null;
        };
    }, [applyChannelUpdates, buildUpdatesAtBeat, commitPlayhead, isPlaying, loopEnabled, loopEndBeat, loopStartBeat, stopPlayback, tempoBpm, totalBeats]);

    useEffect(() => {
        return () => {
            if (playbackRafRef.current != null) cancelAnimationFrame(playbackRafRef.current);
        };
    }, []);

    const handleKeyframePointerDown = useCallback((event: ReactPointerEvent<HTMLElement>, trackId: string, keyframeId: string, isClip: boolean) => {
        const trackExists = trackIndexById.has(trackId);
        if (!trackExists) return;

        event.preventDefault();
        event.stopPropagation();
        if (isClip) {
            const key = makeSelectionKey(trackId, keyframeId);
            if (!selectedKeyframeKeySet.has(key)) {
                setSelectedKeyframeKeys([key]);
            }
            return;
        }
        startDragFromKeyframe(event.pointerId, event.clientX, event.clientY, trackId, keyframeId);
    }, [selectedKeyframeKeySet, startDragFromKeyframe, trackIndexById]);

    const handleClipBarPointerDown = useCallback((
        event: ReactPointerEvent<HTMLDivElement>,
        trackId: string,
        keyframeId: string,
    ) => {
        const trackExists = trackIndexById.has(trackId);
        if (!trackExists) return;
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        startDragFromKeyframe(event.pointerId, event.clientX, event.clientY, trackId, keyframeId);
    }, [startDragFromKeyframe, trackIndexById]);

    const handleKeyframeDoubleClick = useCallback((event: ReactMouseEvent<HTMLElement>, trackId: string, keyframeId: string) => {
        event.preventDefault();
        event.stopPropagation();
        convertKeyframeToClip(trackId, keyframeId);
    }, [convertKeyframeToClip]);

    const handleSelectKeyframe = useCallback((event: ReactMouseEvent<HTMLElement>, trackId: string, keyframeId: string) => {
        const key = makeSelectionKey(trackId, keyframeId);
        if (event.ctrlKey || event.metaKey || event.shiftKey) {
            setSelectedKeyframeKeys((current) => {
                const next = new Set(current);
                if (next.has(key)) {
                    next.delete(key);
                } else {
                    next.add(key);
                }
                return Array.from(next);
            });
            return;
        }
        setSelectedKeyframeKeys([key]);
    }, []);

    const handleTimelineBackgroundClick = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
        if ((event.target as HTMLElement).dataset.keyframe === "true") return;
        if (event.button !== 0) return;
        const beat = snapBeat(clientXToBeat(event.clientX));
        seekPlayheadAndApply(beat);
    }, [clientXToBeat, seekPlayheadAndApply, snapBeat]);

    const handleTrackPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>, trackId: string) => {
        void trackId;
        if ((event.target as HTMLElement).dataset.keyframe === "true") return;
        if (event.button !== 0) return;
        if (canCreateRecordedKeyframe) return;

        const start = clientToTimelinePosition(event.clientX, event.clientY);
        if (!start) return;
        event.preventDefault();
        event.stopPropagation();

        marqueeRef.current = {
            pointerId: event.pointerId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            startX: start.x,
            startY: start.y,
            additive: event.ctrlKey || event.metaKey || event.shiftKey,
            moved: false,
        };
        setSelectionRect({
            x1: start.x,
            y1: start.y,
            x2: start.x,
            y2: start.y,
        });
    }, [canCreateRecordedKeyframe, clientToTimelinePosition]);

    const handleTrackClick = useCallback((event: ReactMouseEvent<HTMLDivElement>, trackId: string) => {
        if (suppressTrackClickRef.current) {
            suppressTrackClickRef.current = false;
            return;
        }
        if ((event.target as HTMLElement).dataset.keyframe === "true") return;
        if (event.button !== 0) return;
        if (!canCreateRecordedKeyframe) {
            const beat = snapBeat(clientXToBeat(event.clientX));
            seekPlayheadAndApply(beat);
            setSelectedKeyframeKeys([]);
            return;
        }
        const beat = snapBeat(clientXToBeat(event.clientX));
        createKeyframeFromRecording(trackId, beat);
    }, [canCreateRecordedKeyframe, clientXToBeat, createKeyframeFromRecording, seekPlayheadAndApply, snapBeat]);

    const handleTrackMouseMove = useCallback((event: ReactMouseEvent<HTMLDivElement>, trackId: string) => {
        if (!canCreateRecordedKeyframe) return;
        const beat = snapBeat(clientXToBeat(event.clientX));
        setHoverPreview((current) => {
            if (
                current
                && current.trackId === trackId
                && current.beat === beat
            ) {
                return current;
            }
            return { trackId, beat };
        });
    }, [canCreateRecordedKeyframe, clientXToBeat, snapBeat]);

    const handleTrackMouseLeave = useCallback((trackId: string) => {
        setHoverPreview((current) => {
            if (!current) return null;
            if (current.trackId !== trackId) return current;
            return null;
        });
    }, []);

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const marquee = marqueeRef.current;
            if (!marquee || marquee.pointerId !== event.pointerId) return;
            const current = clientToTimelinePosition(event.clientX, event.clientY);
            if (!current) return;

            const moved = Math.abs(event.clientX - marquee.startClientX) > 3
                || Math.abs(event.clientY - marquee.startClientY) > 3;
            marquee.moved = marquee.moved || moved;
            setSelectionRect({
                x1: marquee.startX,
                y1: marquee.startY,
                x2: current.x,
                y2: current.y,
            });
        };

        const handlePointerUp = (event: PointerEvent) => {
            const marquee = marqueeRef.current;
            if (!marquee || marquee.pointerId !== event.pointerId) return;
            marqueeRef.current = null;

            const current = clientToTimelinePosition(event.clientX, event.clientY);
            if (!current) {
                setSelectionRect(null);
                return;
            }

            if (!marquee.moved) {
                const beat = snapBeat(clientXToBeat(event.clientX));
                seekPlayheadAndApply(beat);
                setSelectedKeyframeKeys([]);
                suppressTrackClickRef.current = true;
                setSelectionRect(null);
                return;
            }

            const rect: SelectionRect = {
                x1: marquee.startX,
                y1: marquee.startY,
                x2: current.x,
                y2: current.y,
            };
            const hits = computeRectSelectionKeys(rect);
            setSelectedKeyframeKeys((existing) => {
                if (!marquee.additive) return hits;
                const next = new Set(existing);
                hits.forEach((key) => {
                    if (next.has(key)) {
                        next.delete(key);
                    } else {
                        next.add(key);
                    }
                });
                return Array.from(next);
            });
            suppressTrackClickRef.current = true;
            setSelectionRect(null);
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", handlePointerUp);
        window.addEventListener("pointercancel", handlePointerUp);

        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", handlePointerUp);
            window.removeEventListener("pointercancel", handlePointerUp);
        };
    }, [clientToTimelinePosition, clientXToBeat, computeRectSelectionKeys, seekPlayheadAndApply, snapBeat]);

    const openTimelineContextMenu = useCallback((event: ReactMouseEvent<HTMLElement>, trackId: string | null, keyframeId: string | null) => {
        event.preventDefault();
        event.stopPropagation();
        if (trackId && keyframeId) {
            setSelectedKeyframeKeys([makeSelectionKey(trackId, keyframeId)]);
        }
        setContextMenu({
            x: event.clientX,
            y: event.clientY,
            trackId,
            keyframeId,
        });
    }, []);

    const updatePlayheadFromClientX = useCallback((clientX: number) => {
        const beat = snapBeat(clientXToBeat(clientX));
        seekPlayheadAndApply(beat);
    }, [clientXToBeat, seekPlayheadAndApply, snapBeat]);

    const handleClipResizePointerDown = useCallback((
        event: ReactPointerEvent<HTMLDivElement>,
        trackId: string,
        keyframeId: string,
        edge: "start" | "end",
    ) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        clipResizeRef.current = {
            pointerId: event.pointerId,
            trackId,
            keyframeId,
            edge,
        };
        const beat = snapBeat(clientXToBeat(event.clientX));
        resizeClipEdge(trackId, keyframeId, edge, beat);
    }, [clientXToBeat, resizeClipEdge, snapBeat]);

    const handlePlayheadPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        playheadDragRef.current = { pointerId: event.pointerId };
        updatePlayheadFromClientX(event.clientX);
    }, [updatePlayheadFromClientX]);

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const drag = playheadDragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            updatePlayheadFromClientX(event.clientX);
        };

        const handlePointerUp = (event: PointerEvent) => {
            const drag = playheadDragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            playheadDragRef.current = null;
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", handlePointerUp);
        window.addEventListener("pointercancel", handlePointerUp);

        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", handlePointerUp);
            window.removeEventListener("pointercancel", handlePointerUp);
        };
    }, [updatePlayheadFromClientX]);

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const resizeState = clipResizeRef.current;
            if (!resizeState || resizeState.pointerId !== event.pointerId) return;
            const beat = snapBeat(clientXToBeat(event.clientX));
            resizeClipEdge(resizeState.trackId, resizeState.keyframeId, resizeState.edge, beat);
        };

        const handlePointerUp = (event: PointerEvent) => {
            const resizeState = clipResizeRef.current;
            if (!resizeState || resizeState.pointerId !== event.pointerId) return;
            clipResizeRef.current = null;
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", handlePointerUp);
        window.addEventListener("pointercancel", handlePointerUp);

        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", handlePointerUp);
            window.removeEventListener("pointercancel", handlePointerUp);
        };
    }, [clientXToBeat, resizeClipEdge, snapBeat]);

    const updateLoopEdgeFromClientX = useCallback((clientX: number, edge: "start" | "end") => {
        const beat = snapBeat(clientXToBeat(clientX));
        const minLength = Math.max(0.001, SNAP_STEP);

        if (edge === "start") {
            const maxStart = Math.max(0, loopEndBeatRef.current - minLength);
            setLoopStartBeat(clamp(beat, 0, maxStart));
            return;
        }

        const minEnd = Math.min(totalBeats, loopStartBeatRef.current + minLength);
        setLoopEndBeat(clamp(beat, minEnd, totalBeats));
    }, [clientXToBeat, snapBeat, totalBeats]);

    const handleLoopEdgePointerDown = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>, edge: "start" | "end") => {
            event.preventDefault();
            event.stopPropagation();
            loopDragRef.current = { pointerId: event.pointerId, edge };
            updateLoopEdgeFromClientX(event.clientX, edge);
        },
        [updateLoopEdgeFromClientX],
    );

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const drag = loopDragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            updateLoopEdgeFromClientX(event.clientX, drag.edge);
        };

        const handlePointerUp = (event: PointerEvent) => {
            const drag = loopDragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            loopDragRef.current = null;
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", handlePointerUp);
        window.addEventListener("pointercancel", handlePointerUp);

        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", handlePointerUp);
            window.removeEventListener("pointercancel", handlePointerUp);
        };
    }, [updateLoopEdgeFromClientX]);

    const loopStartPx = LEFT_GUTTER_WIDTH + (loopStartBeat * pxPerBeat);
    const loopEndPx = LEFT_GUTTER_WIDTH + (loopEndBeat * pxPerBeat);

    return (
        <main className="flex h-full min-h-0 flex-col gap-px">
            <TimelineControls
                isPlaying={isPlaying}
                loopEnabled={loopEnabled}
                playheadDisplay={playheadDisplay}
                tempoBpm={tempoBpm}
                zoom={zoom}
                gridStep={gridStep}
                onTogglePlay={() => setIsPlaying((playing) => !playing)}
                onStop={() => stopPlayback(true)}
                onToggleLoop={() => setLoopEnabled((current) => !current)}
                onTempoChange={setTempoBpm}
                onZoomChange={setZoom}
            />

            <div
                ref={scrollRef}
                className="module-1 relative min-h-0 flex-1 overflow-auto"
                onContextMenu={(event) => openTimelineContextMenu(event, null, null)}
            >
                <div className="relative" style={{ width: contentWidth, height: contentHeight }}>
                    <div className="pointer-events-none absolute inset-0 z-0">
                        {loopEnabled && (
                            <div
                                className="absolute top-0 bottom-0 bg-emerald-400/7"
                                style={{
                                    left: loopStartPx,
                                    width: Math.max(2, loopEndPx - loopStartPx),
                                }}
                            />
                        )}
                        {gridLines.map((line) => {
                            const className = isRecordingMode
                                ? (line.kind === "bar"
                                    ? "bg-red-500/45"
                                    : line.kind === "beat"
                                        ? "bg-red-500/28"
                                        : "bg-red-500/16")
                                : (line.kind === "bar"
                                    ? "bg-gray-500/45"
                                    : line.kind === "beat"
                                        ? "bg-gray-500/25"
                                        : "bg-gray-500/12");
                            return (
                                <div
                                    key={`grid-${line.beat}-${line.kind}`}
                                    className={`absolute top-0 bottom-0 w-px ${className}`}
                                    style={{ left: LEFT_GUTTER_WIDTH + (line.beat * pxPerBeat) }}
                                />
                            );
                        })}
                    </div>

                    <TimelineRuler
                        contentWidth={contentWidth}
                        timelineWidth={timelineWidth}
                        pxPerBeat={pxPerBeat}
                        barMarkers={barMarkers}
                        loopEnabled={loopEnabled}
                        loopStartBeat={loopStartBeat}
                        loopEndBeat={loopEndBeat}
                        onBackgroundClick={handleTimelineBackgroundClick}
                        onLoopEdgePointerDown={handleLoopEdgePointerDown}
                    />

                    <TimelineRows
                        virtualRows={rowVirtualizer.getVirtualItems()}
                        tracks={tracks}
                        contentWidth={contentWidth}
                        timelineWidth={timelineWidth}
                        pxPerBeat={pxPerBeat}
                        visibleStartBeat={visibleStartBeat}
                        visibleEndBeat={visibleEndBeat}
                        hoverPreview={hoverPreview}
                        canCreateRecordedKeyframe={canCreateRecordedKeyframe}
                        selectedKeyframeKeySet={selectedKeyframeKeySet}
                        onTrackClick={handleTrackClick}
                        onTrackPointerDown={handleTrackPointerDown}
                        onTrackMouseMove={handleTrackMouseMove}
                        onTrackMouseLeave={handleTrackMouseLeave}
                        onTrackContextMenu={openTimelineContextMenu}
                        onSelectKeyframe={handleSelectKeyframe}
                        onKeyframePointerDown={handleKeyframePointerDown}
                        onClipBarPointerDown={handleClipBarPointerDown}
                        onKeyframeDoubleClick={handleKeyframeDoubleClick}
                        onClipResizePointerDown={handleClipResizePointerDown}
                        onAddClipPoint={addClipPoint}
                        onRemoveClipPoint={removeClipPoint}
                        onMoveClipPoint={moveClipPoint}
                    />

                    {selectionRect && (
                        <div
                            className="pointer-events-none absolute z-50 border border-sky-300/85 bg-sky-300/10"
                            style={{
                                left: LEFT_GUTTER_WIDTH + Math.min(selectionRect.x1, selectionRect.x2),
                                top: RULER_HEIGHT + Math.min(selectionRect.y1, selectionRect.y2),
                                width: Math.max(1, Math.abs(selectionRect.x2 - selectionRect.x1)),
                                height: Math.max(1, Math.abs(selectionRect.y2 - selectionRect.y1)),
                            }}
                        />
                    )}

                    <div
                        ref={playheadLineRef}
                        className="absolute bottom-0 z-40 w-[2px] cursor-ew-resize bg-red-400/95"
                        style={{
                            top: RULER_HEIGHT,
                            transform: `translateX(${LEFT_GUTTER_WIDTH}px)`,
                        }}
                        onPointerDown={handlePlayheadPointerDown}
                        onClick={(event) => event.stopPropagation()}
                    >
                        <div className="absolute left-1/2 top-0 size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-red-400" />
                    </div>
                </div>
            </div>
            <TimelineContextMenu
                open={contextMenu != null}
                x={contextMenu?.x ?? 0}
                y={contextMenu?.y ?? 0}
                canUndo={historyRef.current.length > 0}
                canCopy={selectedKeyframeKeySet.size > 0}
                canCut={selectedKeyframeKeySet.size > 0}
                canPaste={Array.isArray(clipboardRef.current) && clipboardRef.current.length > 0}
                canDelete={selectedKeyframeKeySet.size > 0}
                onAction={handleContextMenuAction}
                onClose={() => setContextMenu(null)}
            />
        </main>
    );
}
