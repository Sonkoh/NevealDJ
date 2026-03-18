
import { useLighting } from "@/lighting/Context";
import type { RecordingEntry } from "@/lighting/Context";
import { ChannelController } from "@/lighting/channels/ChannelSystem";
import { TimelineContextMenu, type TimelineContextMenuAction } from "@/lighting/context_menu/Timeline";
import { Channels as DeviceChannels } from "@/lighting/devices/Channel";
import { getDeviceModelById } from "@/lighting/devices/List";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

type KeyframeRecord = {
    channelId: string;
    value: number;
};

type Keyframe = {
    id: string;
    beat: number;
    value: number;
    records: KeyframeRecord[];
};

type TimelineTrack = {
    id: string;
    name: string;
    color: string;
    keyframes: Keyframe[];
};

type DragState = {
    pointerId: number;
    trackId: string;
    keyframeId: string;
};

type LoopDragState = {
    pointerId: number;
    edge: "start" | "end";
};

type PlayheadDragState = {
    pointerId: number;
};

type HoverPreview = {
    trackId: string;
    beat: number;
};

type TimelineContextMenuState = {
    x: number;
    y: number;
    trackId: string | null;
    keyframeId: string | null;
};

type ClipboardKeyframe = {
    trackOffset: number;
    beatOffset: number;
    value: number;
    records: KeyframeRecord[];
};

type TimelineEvent = {
    beat: number;
    trackIndex: number;
    keyframeId: string;
    records: KeyframeRecord[];
};

const BAR_BEATS = 4;
const MIN_BPM = 20;
const MAX_BPM = 300;
const MIN_TIMELINE_BARS = 20;
const TRAILING_BARS_AFTER_LAST_KEYFRAME = 4;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;
const BASE_PX_PER_BEAT = 28;
const LEFT_GUTTER_WIDTH = 176;
const RULER_HEIGHT = 34;
const ROW_HEIGHT = 58;
const ROW_VALUE_TOP = 5;
const ROW_VALUE_HEIGHT = ROW_HEIGHT - (ROW_VALUE_TOP * 2);
const DISPLAY_SYNC_MS = 90;
const MIN_TRACK_ROWS = 2;
const SNAP_STEP = 0.25;
const HISTORY_LIMIT = 100;
const MIN_CHANNEL_INDEX = 1;
const MAX_CHANNEL_INDEX = 512;
const KEYFRAME_VERTICAL_VALUE = 0.5;

const TRACK_COLORS = [
    "#60a5fa",
    "#34d399",
    "#f59e0b",
    "#f472b6",
    "#22d3ee",
    "#a78bfa",
    "#f87171",
    "#4ade80",
] as const;

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

function createId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return `kf_${Math.random().toString(36).slice(2, 11)}`;
}

function sortKeyframes(keyframes: Keyframe[]): Keyframe[] {
    return [...keyframes].sort((a, b) => {
        if (a.beat === b.beat) return a.id.localeCompare(b.id);
        return a.beat - b.beat;
    });
}

function valueToY(value: number): number {
    const normalized = clamp(value, 0, 1);
    return ROW_VALUE_TOP + ((1 - normalized) * ROW_VALUE_HEIGHT);
}

function formatTransport(beat: number): string {
    const clampedBeat = Math.max(0, beat);
    const bar = Math.floor(clampedBeat / BAR_BEATS) + 1;
    const beatInBar = Math.floor(clampedBeat % BAR_BEATS) + 1;
    const ticks = Math.floor((clampedBeat % 1) * 1000);
    return `${bar}.${beatInBar}.${ticks.toString().padStart(3, "0")}`;
}

function isNearlyInteger(value: number): boolean {
    return Math.abs(value - Math.round(value)) <= 1e-6;
}

function getGridStep(zoom: number): number {
    if (zoom >= 3) return 0.25;
    if (zoom >= 1.75) return 0.5;
    return 1;
}

function toSnapLabel(step: number): string {
    if (step === 1) return "1/4";
    if (step === 0.5) return "1/8";
    return "1/16";
}

function clampByte(value: number): number {
    return Math.max(0, Math.min(255, Math.round(value)));
}

function makeSelectionKey(trackId: string, keyframeId: string): string {
    return `${trackId}::${keyframeId}`;
}

function cloneTracks(input: TimelineTrack[]): TimelineTrack[] {
    return input.map((track) => ({
        ...track,
        keyframes: track.keyframes.map((keyframe) => ({
            ...keyframe,
            records: keyframe.records.map((record) => ({ ...record })),
        })),
    }));
}

function getTrackNameByIndex(index: number): string {
    return `Row ${index + 1}`;
}

function createEmptyTrack(index: number): TimelineTrack {
    return {
        id: createId(),
        name: getTrackNameByIndex(index),
        color: TRACK_COLORS[index % TRACK_COLORS.length],
        keyframes: [],
    };
}

function enforceTrackRules(input: TimelineTrack[]): TimelineTrack[] {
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

function resolveRecordingChannelId(record: RecordingEntry): string | null {
    const DeviceClass = getDeviceModelById(record.device.device_model);
    if (!DeviceClass) return null;

    const channelOffset = DeviceClass.CHANNELS.findIndex((channelType) => channelType.id === record.channel.id);
    if (channelOffset < 0) return null;

    const baseChannelRaw = Number.isFinite(record.device.channel)
        ? Math.trunc(Number(record.device.channel))
        : MIN_CHANNEL_INDEX;
    const baseChannel = Math.max(MIN_CHANNEL_INDEX, Math.min(MAX_CHANNEL_INDEX, baseChannelRaw));
    const absoluteChannel = baseChannel + channelOffset;
    if (absoluteChannel < MIN_CHANNEL_INDEX || absoluteChannel > MAX_CHANNEL_INDEX) return null;

    return `${record.device.channels_group}${absoluteChannel.toString().padStart(3, "0")}`;
}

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
                if (keyframe.beat > maxBeat) {
                    maxBeat = keyframe.beat;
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
    const dragAnimationRef = useRef<number | null>(null);
    const pendingDragRef = useRef<{ trackId: string; keyframeId: string; beat: number } | null>(null);
    const loopDragRef = useRef<LoopDragState | null>(null);
    const playheadDragRef = useRef<PlayheadDragState | null>(null);
    const loopStartBeatRef = useRef(loopStartBeat);
    const loopEndBeatRef = useRef(loopEndBeat);

    const [viewport, setViewport] = useState({ left: 0, width: 1 });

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

    const updateKeyframe = useCallback((trackId: string, keyframeId: string, beat: number) => {
        setTracksWithRules((current) =>
            current.map((track) => {
                if (track.id !== trackId) return track;
                const next = track.keyframes.map((kf) => {
                    if (kf.id !== keyframeId) return kf;
                    return {
                        ...kf,
                        beat: clamp(beat, 0, totalBeats),
                        value: KEYFRAME_VERTICAL_VALUE,
                    };
                });
                return { ...track, keyframes: sortKeyframes(next) };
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
                    { id, beat, value: KEYFRAME_VERTICAL_VALUE, records },
                ]);
                return { ...track, keyframes: next };
            }),
        );
        setSelectedKeyframeKeys([makeSelectionKey(trackId, id)]);
        setRecording(false);
    }, [completeColorRecords, recordingEntries, setRecording, setTracksWithHistory]);

    const flushPendingDrag = useCallback(() => {
        const pending = pendingDragRef.current;
        if (!pending) return;
        pendingDragRef.current = null;
        updateKeyframe(pending.trackId, pending.keyframeId, pending.beat);
    }, [updateKeyframe]);

    const scheduleDragUpdate = useCallback((trackId: string, keyframeId: string, beat: number) => {
        pendingDragRef.current = { trackId, keyframeId, beat };
        if (dragAnimationRef.current != null) return;
        dragAnimationRef.current = requestAnimationFrame(() => {
            dragAnimationRef.current = null;
            flushPendingDrag();
        });
    }, [flushPendingDrag]);

    useEffect(() => {
        const handlePointerMove = (event: PointerEvent) => {
            const dragState = dragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;

            const beat = snapBeat(clientXToBeat(event.clientX));
            scheduleDragUpdate(dragState.trackId, dragState.keyframeId, beat);
        };

        const clearDrag = (event: PointerEvent) => {
            const dragState = dragStateRef.current;
            if (!dragState || dragState.pointerId !== event.pointerId) return;
            dragStateRef.current = null;
            flushPendingDrag();
        };

        window.addEventListener("pointermove", handlePointerMove);
        window.addEventListener("pointerup", clearDrag);
        window.addEventListener("pointercancel", clearDrag);

        return () => {
            window.removeEventListener("pointermove", handlePointerMove);
            window.removeEventListener("pointerup", clearDrag);
            window.removeEventListener("pointercancel", clearDrag);
        };
    }, [clientXToBeat, flushPendingDrag, scheduleDragUpdate, snapBeat]);

    useEffect(() => {
        return () => {
            if (dragAnimationRef.current != null) cancelAnimationFrame(dragAnimationRef.current);
        };
    }, []);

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

    const triggerKeyframesBetween = useCallback((fromBeat: number, toBeat: number, includeStart: boolean) => {
        if (toBeat < fromBeat) return;
        const updatesById = new Map<string, number>();
        for (const event of timelineEvents) {
            if (event.beat > toBeat) break;
            const isInRange = includeStart
                ? event.beat >= fromBeat
                : event.beat > fromBeat;
            if (!isInRange) continue;
            event.records.forEach((record) => {
                updatesById.set(record.channelId, clampByte(record.value));
            });
        }

        applyChannelUpdates(updatesById);
    }, [applyChannelUpdates, timelineEvents]);

    const buildUpdatesAtBeat = useCallback((beat: number) => {
        const updatesById = new Map<string, number>();
        for (const event of timelineEvents) {
            if (event.beat > beat) break;
            event.records.forEach((record) => {
                updatesById.set(record.channelId, clampByte(record.value));
            });
        }

        const baselineByChannel = baselineByChannelRef.current;
        timelineChannelIds.forEach((channelId) => {
            if (updatesById.has(channelId)) return;
            const baseline = baselineByChannel.get(channelId);
            if (baseline == null) return;
            updatesById.set(channelId, baseline);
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
                    triggerKeyframesBetween(currentBeat, safeEnd, false);
                    nextBeat = loopStartBeat + ((nextBeat - loopStartBeat) % loopLength);
                    triggerKeyframesBetween(loopStartBeat, nextBeat, true);
                } else {
                    triggerKeyframesBetween(currentBeat, nextBeat, false);
                }
            } else if (nextBeat >= totalBeats) {
                triggerKeyframesBetween(currentBeat, totalBeats, false);
                nextBeat = totalBeats;
                commitPlayhead(nextBeat, true);
                stopPlayback(false);
                return;
            } else {
                triggerKeyframesBetween(currentBeat, nextBeat, false);
            }

            commitPlayhead(nextBeat, false);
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
    }, [commitPlayhead, isPlaying, loopEnabled, loopEndBeat, loopStartBeat, stopPlayback, tempoBpm, totalBeats, triggerKeyframesBetween]);

    useEffect(() => {
        return () => {
            if (playbackRafRef.current != null) cancelAnimationFrame(playbackRafRef.current);
        };
    }, []);

    const handleKeyframePointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>, trackId: string, keyframeId: string) => {
        const trackExists = trackIndexById.has(trackId);
        if (!trackExists) return;

        event.preventDefault();
        event.stopPropagation();
        dragStateRef.current = {
            pointerId: event.pointerId,
            trackId,
            keyframeId,
        };
        setSelectedKeyframeKeys([makeSelectionKey(trackId, keyframeId)]);
    }, [trackIndexById]);

    const handleTimelineBackgroundClick = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
        if ((event.target as HTMLElement).dataset.keyframe === "true") return;
        if (event.button !== 0) return;
        const beat = snapBeat(clientXToBeat(event.clientX));
        seekPlayheadAndApply(beat);
    }, [clientXToBeat, seekPlayheadAndApply, snapBeat]);

    const handleTrackClick = useCallback((event: ReactMouseEvent<HTMLDivElement>, trackId: string) => {
        if ((event.target as HTMLElement).dataset.keyframe === "true") return;
        if (event.button !== 0) return;
        if (!canCreateRecordedKeyframe) {
            const beat = snapBeat(clientXToBeat(event.clientX));
            seekPlayheadAndApply(beat);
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
            <div className="flex h-6 shrink-0 items-center gap-px text-[11px]">
                <button
                    type="button"
                    className={`bg-module h-full px-2 cursor-pointer text-gray-300 active:bg-module-1 border-0 border-t-2 items-center flex ${isPlaying ? "border-emerald-300" : ""}`}
                    onClick={() => setIsPlaying((playing) => !playing)}
                    title={isPlaying ? "Pause" : "Play"}
                >
                    <span className="material-symbols-outlined filled text-[16px]!">
                        play_pause
                    </span>
                </button>
                <button
                    type="button"
                    className="bg-module h-full px-2 cursor-pointer text-gray-300 active:bg-module-1 border-0 border-t-2 items-center flex active:border-red-400"
                    onClick={() => stopPlayback(true)}
                    title="Stop"
                >
                    <span className="material-symbols-outlined filled text-[16px]!">
                        stop
                    </span>
                </button>
                <button
                    type="button"
                    className={`bg-module h-full px-2 cursor-pointer text-gray-300 active:bg-module-1 border-0 border-t-2 items-center flex ${loopEnabled ? "border-emerald-300 text-emerald-300" : ""} active:bg-module-1`}
                    onClick={() => setLoopEnabled((current) => !current)}
                    title="Loop"
                >
                    <span className="material-symbols-outlined text-[16px]!">
                        repeat
                    </span>
                </button>
                <div className="bg-module flex h-full min-w-32 items-center px-2 font-mono text-gray-300">
                    {formatTransport(playheadDisplay)}
                </div>
                <label className="bg-module flex h-full items-center gap-2 px-2 text-gray-300">
                    <span className="font-semibold">BPM</span>
                    <input
                        type="number"
                        min={MIN_BPM}
                        max={MAX_BPM}
                        value={tempoBpm}
                        onChange={(event) => {
                            const parsed = Number(event.target.value);
                            if (!Number.isFinite(parsed)) return;
                            setTempoBpm(clamp(Math.round(parsed), MIN_BPM, MAX_BPM));
                        }}
                        className="w-14 bg-transparent text-right outline-none"
                    />
                </label>
                <div className="module-1 flex-1 h-full"></div>
                <label className="bg-module flex h-full items-center gap-2 px-2 text-gray-300">
                    <span className="font-semibold">Zoom</span>
                    <input
                        type="range"
                        min={MIN_ZOOM}
                        max={MAX_ZOOM}
                        step={0.05}
                        value={zoom}
                        onChange={(event) => {
                            const parsed = Number(event.target.value);
                            if (!Number.isFinite(parsed)) return;
                            setZoom(clamp(parsed, MIN_ZOOM, MAX_ZOOM));
                        }}
                    />
                    <span className="w-10 text-right font-mono text-[10px] text-gray-400">
                        {toSnapLabel(gridStep)}
                    </span>
                </label>
            </div>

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

                    <div
                        className="sticky top-0 z-30 flex border-b border-gray-700/70 bg-[#131519]/95 backdrop-blur-[1px]"
                        style={{ width: contentWidth, height: RULER_HEIGHT }}
                        onClick={handleTimelineBackgroundClick}
                    >
                        <div className="sticky left-0 z-40 flex h-full w-[176px] items-center border-r border-gray-700/80 bg-module px-2 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                        </div>
                        <div className="relative h-full" style={{ width: timelineWidth }}>
                            {barMarkers.map((marker) => (
                                <div
                                    key={`bar-${marker.beat}`}
                                    className="absolute top-1 flex items-center gap-1 text-[10px] text-gray-300"
                                    style={{ left: (marker.beat * pxPerBeat) + 3 }}
                                >
                                    <span className="font-semibold">{marker.label}</span>
                                </div>
                            ))}
                            {loopEnabled && (
                                <div
                                    className="absolute inset-y-0 border border-emerald-400/40 bg-emerald-500/10"
                                    style={{
                                        left: loopStartBeat * pxPerBeat,
                                        width: Math.max(2, (loopEndBeat - loopStartBeat) * pxPerBeat),
                                    }}
                                >
                                    <div
                                        className="absolute inset-y-0 left-0 w-2 -translate-x-1/2 cursor-ew-resize bg-emerald-300/45"
                                        onPointerDown={(event) => handleLoopEdgePointerDown(event, "start")}
                                        onClick={(event) => event.stopPropagation()}
                                        title="Resize loop start"
                                    />
                                    <div
                                        className="absolute inset-y-0 right-0 w-2 translate-x-1/2 cursor-ew-resize bg-emerald-300/45"
                                        onPointerDown={(event) => handleLoopEdgePointerDown(event, "end")}
                                        onClick={(event) => event.stopPropagation()}
                                        title="Resize loop end"
                                    />
                                </div>
                            )}
                        </div>
                    </div>

                    {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                        const track = tracks[virtualRow.index];
                        if (!track) return null;

                        const keyframesInView = track.keyframes.filter(
                            (kf) => kf.beat >= visibleStartBeat && kf.beat <= visibleEndBeat,
                        );

                        return (
                            <div
                                key={virtualRow.key}
                                className="absolute left-0 top-0 flex border-b border-gray-700/70"
                                style={{
                                    width: contentWidth,
                                    height: virtualRow.size,
                                    transform: `translateY(${virtualRow.start}px)`,
                                }}
                            >
                                <div className="sticky left-0 z-20 flex h-full w-[176px] shrink-0 flex-col justify-center border-r border-gray-700/80 bg-module px-2">
                                    <div className="truncate text-[11px] font-semibold text-gray-200">{track.name}</div>
                                    <div className="text-[10px] text-gray-500">Keyframes: {track.keyframes.length}</div>
                                </div>
                                <div
                                    className="relative h-full cursor-crosshair"
                                    style={{ width: timelineWidth }}
                                    onClick={(event) => handleTrackClick(event, track.id)}
                                    onMouseMove={(event) => handleTrackMouseMove(event, track.id)}
                                    onMouseLeave={() => handleTrackMouseLeave(track.id)}
                                    onContextMenu={(event) => openTimelineContextMenu(event, track.id, null)}
                                >
                                    <div className="pointer-events-none absolute left-0 right-0 top-1/2 h-px bg-gray-500/30" />
                                    {hoverPreview?.trackId === track.id && (
                                        <div
                                            className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white bg-white/35"
                                            style={{
                                                left: hoverPreview.beat * pxPerBeat,
                                                top: valueToY(KEYFRAME_VERTICAL_VALUE),
                                            }}
                                        />
                                    )}
                                    {keyframesInView.map((keyframe) => {
                                        const selected = selectedKeyframeKeySet.has(makeSelectionKey(track.id, keyframe.id));
                                        return (
                                            <button
                                                key={keyframe.id}
                                                type="button"
                                                data-keyframe="true"
                                                className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white bg-white"
                                                style={{
                                                    left: keyframe.beat * pxPerBeat,
                                                    top: valueToY(KEYFRAME_VERTICAL_VALUE),
                                                    boxShadow: selected ? "0 0 0 2px rgba(248,250,252,0.9)" : undefined,
                                                }}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    setSelectedKeyframeKeys([makeSelectionKey(track.id, keyframe.id)]);
                                                }}
                                                onPointerDown={(event) => handleKeyframePointerDown(event, track.id, keyframe.id)}
                                                onContextMenu={(event) => openTimelineContextMenu(event, track.id, keyframe.id)}
                                                title={`${track.name} @ ${formatTransport(keyframe.beat)}`}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}

                    <div
                        ref={playheadLineRef}
                        className="absolute top-0 bottom-0 z-40 w-[2px] cursor-ew-resize bg-red-400/95"
                        style={{ transform: `translateX(${LEFT_GUTTER_WIDTH}px)` }}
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
