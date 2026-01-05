import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
    TimelineAction,
    TimelineEffect,
    TimelineRow,
    TimelineState,
} from '@xzdarcy/react-timeline-editor';
import AutomatizationClips from './AutomatizationClips';
import Fader from '../../../shared/components/Fader';

const Timeline = React.lazy(() =>
    import('@xzdarcy/react-timeline-editor').then((mod) => ({
        default: mod.Timeline,
    }))
);

type AutomationPoint = {
    id: string;
    x: number;
    y: number;
};

type DMXTimelineProps = {
    recordingDeviceIds: Set<string>;
    selectedChannelIds: Set<string>;
    resolveChannelTargets: (channelId: string, deviceIds: Set<string>) => Set<number>;
    setDmxValue: (channel: number, value: number) => void;
    isCueRecording: boolean;
    stopCueRecording: (reset?: boolean) => void;
    onProvideRecorder?: ((fn: ((channelId: string, raw: number, deviceId?: string) => void) | null) => void) | null;
};

function DMXTimeline({
    recordingDeviceIds,
    selectedChannelIds,
    resolveChannelTargets,
    setDmxValue,
    isCueRecording,
    stopCueRecording,
    onProvideRecorder,
}: DMXTimelineProps) {
    const timelineRef = useRef<TimelineState | null>(null);
    const [isRecording, setIsRecording] = useState(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const timelineRecordingRef = useRef(false);
    const timelinePlayingRef = useRef(false);
    const timelineRecordsRef = useRef<
        Array<{ time: number; deviceId: string; channelId: string; value: number; actionId: string }>
    >([]);
    const timelinePlaybackTimeRef = useRef(0);
    const timelineTimeRef = useRef(0);
    const recordBatchRef = useRef<{ time: number | null; raf: number | null }>({
        time: null,
        raf: null,
    });
    const timelineActionIdRef = useRef(0);
    const timelineLastMarkerTimeRef = useRef<number | null>(null);
    const timelineLastActionIdRef = useRef<string | null>(null);
    const timelineMarkerTimeByIdRef = useRef<Map<string, number>>(new Map());
    const [timelineAutomationById, setTimelineAutomationById] = useState<
        Record<string, AutomationPoint[]>
    >({});
    const [timelineEditorData, setTimelineEditorData] = useState<TimelineRow[]>([
        { id: "record-1", actions: [] },
        { id: "record-2", actions: [] },
    ]);
    const timelineEffects = useMemo<Record<string, TimelineEffect>>(
        () => ({ record_point: { id: "record_point", name: "Record Point" } }),
        [],
    );
    const timelineRowHeight = 72;
    const timelineScale = 1;
    const timelineScaleWidthMin = 60;
    const timelineScaleWidthMax = 220;
    const timelineScaleWidthDefault = Math.round((timelineScaleWidthMin + timelineScaleWidthMax) / 2);
    const [timelineScaleWidth, setTimelineScaleWidth] = useState(timelineScaleWidthDefault);
    const timelineStartLeft = 20;
    const timelineScaleSplitCount = 10;
    const timelineScrollLeftRef = useRef(0);
    const timelineScrollTopRef = useRef(0);
    const pauseCenterTimeRef = useRef<number | null>(null);
    const [selectedActionId, setSelectedActionId] = useState<string | null>(null);
    const timelineRowIdRef = useRef(3);
    const [draggingActionId, setDraggingActionId] = useState<string | null>(null);
    const dragActionRef = useRef<{
        actionId: string;
        pointerId: number;
        startX: number;
        start: number;
        end: number;
        rowIndex: number;
        currentStart: number;
        currentRowIndex: number;
    } | null>(null);
    const lastScaleWidthRef = useRef(timelineScaleWidthDefault);

    const clampByte = useCallback((value: number) => {
        const n = Math.round(Number(value));
        if (!Number.isFinite(n)) return 0;
        return Math.min(255, Math.max(0, n));
    }, []);

    const getTimelineTime = useCallback(() => {
        const displayTime = Number(timelineTimeRef.current);
        if (Number.isFinite(displayTime)) {
            return Math.max(0, displayTime);
        }
        const engineTime = timelineRef.current?.getTime?.();
        if (Number.isFinite(engineTime)) {
            return Math.max(0, Number(engineTime));
        }
        return 0;
    }, []);

    const getRecordStamp = useCallback(() => {
        const current = recordBatchRef.current.time;
        if (Number.isFinite(current)) {
            return Number(current);
        }
        const time = getTimelineTime();
        recordBatchRef.current.time = time;
        if (typeof requestAnimationFrame !== "undefined") {
            recordBatchRef.current.raf = requestAnimationFrame(() => {
                recordBatchRef.current.time = null;
                recordBatchRef.current.raf = null;
            });
        } else {
            recordBatchRef.current.time = null;
        }
        return time;
    }, [getTimelineTime]);

    useEffect(() => {
        timelineRecordingRef.current = isRecording;
    }, [isRecording]);

    useEffect(() => {
        timelinePlayingRef.current = isPlaying;
    }, [isPlaying]);

    useEffect(() => {
        const timeline = timelineRef.current;
        if (!timeline?.setScrollLeft) {
            lastScaleWidthRef.current = timelineScaleWidth;
            return;
        }
        const prevScaleWidth = lastScaleWidthRef.current;
        if (prevScaleWidth === timelineScaleWidth) return;
        const time = getTimelineTime();
        const delta = (time / timelineScale) * (timelineScaleWidth - prevScaleWidth);
        const nextScrollLeft = Math.max(0, timelineScrollLeftRef.current + delta);
        timeline.setScrollLeft(nextScrollLeft);
        timelineScrollLeftRef.current = nextScrollLeft;
        lastScaleWidthRef.current = timelineScaleWidth;
    }, [getTimelineTime, timelineScale, timelineScaleWidth]);

    const applyActionSelection = useCallback((data: TimelineRow[], actionId: string | null) => (
        data.map((row) => ({
            ...row,
            actions: row.actions.map((action) => ({
                ...action,
                selected: action.id === actionId,
            })),
        }))
    ), []);

    const ensureTrailingEmptyRow = useCallback((rows: TimelineRow[]) => {
        const normalized = rows.map((row) => ({
            ...row,
            actions: row.actions ?? [],
        }));
        const filled = normalized.filter((row) => row.actions.length > 0);
        if (filled.length === 0) {
            const first = normalized[0] ?? { id: `record-${timelineRowIdRef.current++}`, actions: [] };
            const second = normalized[1] ?? { id: `record-${timelineRowIdRef.current++}`, actions: [] };
            return [first, second];
        }
        const existingEmpty = normalized.find((row) => row.actions.length === 0);
        const emptyRow = existingEmpty ?? { id: `record-${timelineRowIdRef.current++}`, actions: [] };
        return [...filled, emptyRow];
    }, []);

    const handleActionSelect = useCallback((actionId: string | null) => {
        setSelectedActionId(actionId);
        setTimelineEditorData((prev) => applyActionSelection(prev, actionId));
    }, [applyActionSelection]);

    const handleGrabPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>, actionId: string) => {
        event.preventDefault();
        event.stopPropagation();
        handleActionSelect(actionId);
        const rowIndex = timelineEditorData.findIndex((row) => row.actions.some((item) => item.id === actionId));
        if (rowIndex < 0) return;
        const action = timelineEditorData[rowIndex].actions.find((item) => item.id === actionId);
        if (!action) return;
        if (event.currentTarget.setPointerCapture) {
            event.currentTarget.setPointerCapture(event.pointerId);
        }
        dragActionRef.current = {
            actionId,
            pointerId: event.pointerId,
            startX: event.clientX,
            start: action.start,
            end: action.end,
            rowIndex,
            currentStart: action.start,
            currentRowIndex: rowIndex,
        };
        setDraggingActionId(actionId);
    }, [handleActionSelect, timelineEditorData]);

    const renderTimelineAction = useCallback((action: TimelineAction) => {
        if (action.effectId !== "record_point") return null;
        const points = timelineAutomationById[action.id] ?? [
            { id: `${action.id}-start`, x: 0, y: 1 },
            { id: `${action.id}-end`, x: 1, y: 1 },
        ];
        return (
            <div className="timeline-record-envelope h-full">
                <div className="timeline-record-graph h-full">
                    <AutomatizationClips
                        value={points}
                        onChange={(next) => {
                            setTimelineAutomationById((prev) => ({ ...prev, [action.id]: next }));
                        }}
                        onGrabPointerDown={(event) => {
                            handleGrabPointerDown(event, action.id);
                        }}
                    />
                </div>
            </div>
        );
    }, [handleGrabPointerDown, timelineAutomationById]);

    const evaluateAutomationAt = useCallback((points: AutomationPoint[], t: number) => {
        if (!points.length) return 1;
        const sorted = [...points].sort((a, b) => a.x - b.x);
        if (t <= sorted[0].x) return sorted[0].y;
        for (let i = 1; i < sorted.length; i += 1) {
            const prev = sorted[i - 1];
            const next = sorted[i];
            if (t <= next.x) {
                const span = next.x - prev.x || 1e-6;
                const ratio = (t - prev.x) / span;
                return prev.y + (next.y - prev.y) * ratio;
            }
        }
        return sorted[sorted.length - 1].y;
    }, []);

    const applyTimelineStateAt = useCallback(
        (time: number) => {
            const records = timelineRecordsRef.current;
            if (!records.length) return;
            const actions = timelineEditorData
                .flatMap((row) => row.actions ?? [])
                .sort((a, b) => a.start - b.start);
            const recordsByActionId = new Map<string, typeof records>();
            const keys = new Map<string, { deviceId: string; channelId: string }>();
            records.forEach((record) => {
                const key = `${record.deviceId}::${record.channelId}`;
                keys.set(key, { deviceId: record.deviceId, channelId: record.channelId });
                const list = recordsByActionId.get(record.actionId) ?? [];
                list.push(record);
                recordsByActionId.set(record.actionId, list);
            });
            const values = new Map<string, number>();
            actions.forEach((action) => {
                if (time < action.start) return;
                const entries = recordsByActionId.get(action.id);
                if (!entries || !entries.length) return;
                const duration = Math.max(action.end - action.start, 1e-4);
                const progress = Math.min(1, Math.max(0, (time - action.start) / duration));
                const curvePoints = timelineAutomationById[action.id] ?? [
                    { id: `${action.id}-start`, x: 0, y: 1 },
                    { id: `${action.id}-end`, x: 1, y: 1 },
                ];
                const curveValue = evaluateAutomationAt(curvePoints, progress);
                entries.forEach((entry) => {
                    const key = `${entry.deviceId}::${entry.channelId}`;
                    const target = entry.value;
                    const nextValue = Math.round(target * curveValue);
                    values.set(key, nextValue);
                });
            });
            keys.forEach(({ deviceId, channelId }, key) => {
                const value = values.get(key) ?? 0;
                const targets = resolveChannelTargets(channelId, new Set([deviceId]));
                targets.forEach((channel) => {
                    setDmxValue(channel, value);
                });
            });
        },
        [evaluateAutomationAt, resolveChannelTargets, setDmxValue, timelineAutomationById, timelineEditorData],
    );

    const handleTimelineSeek = useCallback(
        (time: number) => {
            if (timelinePlayingRef.current) {
                pauseCenterTimeRef.current = time;
                timelinePlaybackTimeRef.current = time;
                timelineTimeRef.current = time;
                timelineRef.current?.pause?.();
                timelinePlayingRef.current = false;
                setIsPlaying(false);
            }
            timelinePlaybackTimeRef.current = time;
            timelineTimeRef.current = time;
            recordBatchRef.current.time = null;
            applyTimelineStateAt(time);
        },
        [applyTimelineStateAt],
    );

    const handleTimelineActionMoveEnd = useCallback(
        ({ action, start }: { action: TimelineAction; row: TimelineRow; start: number; end: number }) => {
            if (action.effectId !== "record_point") return;
            const prevTime = timelineMarkerTimeByIdRef.current.get(action.id);
            if (prevTime === undefined) return;
            const nextTime = Math.round(start * 1000) / 1000;
            timelineMarkerTimeByIdRef.current.set(action.id, nextTime);
            if (timelineLastActionIdRef.current === action.id) {
                timelineLastMarkerTimeRef.current = nextTime;
            }
            timelineRecordsRef.current = timelineRecordsRef.current
                .map((record) => (record.actionId === action.id ? { ...record, time: nextTime } : record))
                .sort((a, b) => a.time - b.time);
        },
        [],
    );

    const handleTimelineActionResizeEnd = useCallback(
        ({ action, start }: { action: TimelineAction; row: TimelineRow; start: number; end: number }) => {
            if (action.effectId !== "record_point") return;
            const prevTime = timelineMarkerTimeByIdRef.current.get(action.id);
            if (prevTime === undefined) return;
            const nextTime = Math.round(start * 1000) / 1000;
            if (nextTime === prevTime) return;
            timelineMarkerTimeByIdRef.current.set(action.id, nextTime);
            if (timelineLastActionIdRef.current === action.id) {
                timelineLastMarkerTimeRef.current = nextTime;
            }
            timelineRecordsRef.current = timelineRecordsRef.current
                .map((record) => (record.actionId === action.id ? { ...record, time: nextTime } : record))
                .sort((a, b) => a.time - b.time);
        },
        [],
    );

    const handleTimelineDataChange = useCallback((nextData: TimelineRow[]) => {
        const normalized = ensureTrailingEmptyRow(nextData);
        setTimelineEditorData(applyActionSelection(normalized, selectedActionId));
        const nextMap = new Map<string, number>();
        normalized.forEach((row) => {
            row.actions.forEach((action) => {
                if (timelineMarkerTimeByIdRef.current.has(action.id)) {
                    nextMap.set(action.id, timelineMarkerTimeByIdRef.current.get(action.id) ?? action.start);
                } else {
                    nextMap.set(action.id, action.start);
                }
            });
        });
        timelineMarkerTimeByIdRef.current = nextMap;
        setTimelineAutomationById((prev) => {
            const next: Record<string, AutomationPoint[]> = {};
            normalized.forEach((row) => {
                row.actions.forEach((action) => {
                    next[action.id] =
                        prev[action.id] ?? [
                            { id: `${action.id}-start`, x: 0, y: 1 },
                            { id: `${action.id}-end`, x: 1, y: 1 },
                        ];
                });
            });
            return next;
        });
    }, [applyActionSelection, ensureTrailingEmptyRow, selectedActionId]);

    const moveSelectedAction = useCallback((direction: -1 | 1) => {
        if (!selectedActionId) return;
        setTimelineEditorData((prev) => {
            const sourceIndex = prev.findIndex((row) => row.actions.some((action) => action.id === selectedActionId));
            if (sourceIndex < 0) return prev;
            const targetIndex = sourceIndex + direction;
            if (targetIndex < 0 || targetIndex >= prev.length) return prev;
            const action = prev[sourceIndex].actions.find((item) => item.id === selectedActionId);
            if (!action) return prev;
            const next = prev.map((row) => ({ ...row, actions: [...row.actions] }));
            next[sourceIndex].actions = next[sourceIndex].actions.filter((item) => item.id !== selectedActionId);
            next[targetIndex].actions = [...next[targetIndex].actions, action].sort((a, b) => a.start - b.start);
            const normalized = ensureTrailingEmptyRow(next);
            return applyActionSelection(normalized, selectedActionId);
        });
    }, [applyActionSelection, ensureTrailingEmptyRow, selectedActionId]);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (!selectedActionId) return;
            if (!event.altKey) return;
            if (event.key === "ArrowUp") {
                event.preventDefault();
                moveSelectedAction(-1);
            }
            if (event.key === "ArrowDown") {
                event.preventDefault();
                moveSelectedAction(1);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [moveSelectedAction, selectedActionId]);

    useEffect(() => {
        if (!draggingActionId) return;
        const handleMove = (event: PointerEvent) => {
            const drag = dragActionRef.current;
            if (!drag || event.pointerId !== drag.pointerId) return;
            const deltaX = event.clientX - drag.startX;
            const duration = drag.end - drag.start;
            const nextStart = Math.max(0, Math.round((drag.start + (deltaX / timelineScaleWidth) * timelineScale) * 1000) / 1000);
            const nextEnd = nextStart + duration;
            let nextRowIndex = drag.currentRowIndex;
            const editArea = timelineRef.current?.target?.querySelector(".timeline-editor-edit-area") as HTMLElement | null;
            if (editArea) {
                const rect = editArea.getBoundingClientRect();
                const localY = event.clientY - rect.top + timelineScrollTopRef.current;
                if (Number.isFinite(localY)) {
                    const rawIndex = Math.floor(localY / timelineRowHeight);
                    const maxIndex = timelineEditorData.length - 1;
                    nextRowIndex = Math.max(0, Math.min(maxIndex, rawIndex));
                }
            }
            if (nextStart === drag.currentStart && nextRowIndex === drag.currentRowIndex) return;
            drag.currentStart = nextStart;
            drag.currentRowIndex = nextRowIndex;
            setTimelineEditorData((prev) => {
                let sourceIndex = -1;
                let action: TimelineAction | null = null;
                prev.forEach((row, idx) => {
                    if (action) return;
                    const found = row.actions.find((item) => item.id === drag.actionId);
                    if (found) {
                        sourceIndex = idx;
                        action = found;
                    }
                });
                if (!action) return prev;
                const next = prev.map((row) => ({ ...row, actions: [...row.actions] }));
                if (sourceIndex >= 0) {
                    next[sourceIndex].actions = next[sourceIndex].actions.filter((item) => item.id !== drag.actionId);
                }
                const updatedAction: TimelineAction = { ...action, start: nextStart, end: nextEnd };
                next[nextRowIndex].actions = [...next[nextRowIndex].actions, updatedAction].sort((a, b) => a.start - b.start);
                const normalized = ensureTrailingEmptyRow(next);
                return applyActionSelection(normalized, drag.actionId);
            });
        };
        const handleUp = (event: PointerEvent) => {
            const drag = dragActionRef.current;
            if (!drag || event.pointerId !== drag.pointerId) return;
            const markerTime = Math.round(drag.currentStart * 1000) / 1000;
            timelineMarkerTimeByIdRef.current.set(drag.actionId, markerTime);
            if (timelineLastActionIdRef.current === drag.actionId) {
                timelineLastMarkerTimeRef.current = markerTime;
            }
            timelineRecordsRef.current = timelineRecordsRef.current
                .map((record) => (record.actionId === drag.actionId ? { ...record, time: markerTime } : record))
                .sort((a, b) => a.time - b.time);
            dragActionRef.current = null;
            setDraggingActionId(null);
        };
        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", handleUp);
        window.addEventListener("pointercancel", handleUp);
        return () => {
            window.removeEventListener("pointermove", handleMove);
            window.removeEventListener("pointerup", handleUp);
            window.removeEventListener("pointercancel", handleUp);
        };
    }, [applyActionSelection, draggingActionId, ensureTrailingEmptyRow, timelineEditorData.length, timelineRowHeight, timelineScale, timelineScaleWidth]);


    const recordTimelineEvent = useCallback(
        (deviceId: string, channelId: string, raw: number) => {
            if (!timelineRecordingRef.current) return;
            const id = channelId.trim();
            const device = String(deviceId ?? "");
            if (!id || !device) return;
            const value = clampByte(raw);
            const time = Math.max(0, Number(getRecordStamp()));
            const markerTime = Math.round(time * 1000) / 1000;
            let actionId = timelineLastActionIdRef.current;
            if (timelineLastMarkerTimeRef.current !== markerTime || !actionId) {
                actionId = `rec-${timelineActionIdRef.current++}`;
                timelineLastMarkerTimeRef.current = markerTime;
                timelineLastActionIdRef.current = actionId;
                const markerDuration = 0.4;
                const action: TimelineAction = {
                    id: actionId,
                    start: markerTime,
                    end: markerTime + markerDuration,
                    effectId: "record_point",
                    movable: true,
                    flexible: true,
                    minStart: 0,
                };
                timelineMarkerTimeByIdRef.current.set(actionId, markerTime);
                setTimelineAutomationById((prev) =>
                    prev[actionId]
                        ? prev
                        : {
                            ...prev,
                            [actionId]: [
                                { id: `${actionId}-start`, x: 0, y: 1 },
                                { id: `${actionId}-end`, x: 1, y: 1 },
                            ],
                        },
                );
                setTimelineEditorData((prev) => {
                    const row = prev[0] ?? { id: `record-${timelineRowIdRef.current++}`, actions: [] };
                    const actions = [...row.actions, action].sort((a, b) => a.start - b.start);
                    const next = [...prev];
                    next[0] = { ...row, actions };
                    const normalized = ensureTrailingEmptyRow(next);
                    return applyActionSelection(normalized, selectedActionId);
                });
            }
            const entry = { time: markerTime, deviceId: device, channelId: id, value, actionId };
            timelineRecordsRef.current = [...timelineRecordsRef.current, entry].sort((a, b) => a.time - b.time);
        },
        [applyActionSelection, clampByte, ensureTrailingEmptyRow, selectedActionId],
    );

    const recordChannelChange = useCallback(
        (channelId: string, raw: number, deviceId?: string) => {
            if (!timelineRecordingRef.current) return;
            const id = channelId.trim();
            if (!id) return;
            if (deviceId) {
                recordTimelineEvent(String(deviceId), id, raw);
                return;
            }
            if (!recordingDeviceIds.size) return;
            if (!selectedChannelIds.has(id)) return;
            const deviceIds = Array.from(recordingDeviceIds.values()).map((entry) => String(entry));
            deviceIds.forEach((entryId) => {
                recordTimelineEvent(entryId, id, raw);
            });
        },
        [recordTimelineEvent, recordingDeviceIds, selectedChannelIds],
    );

    useEffect(() => {
        if (onProvideRecorder) {
            onProvideRecorder(recordChannelChange);
            return () => onProvideRecorder(null);
        }
        return undefined;
    }, [onProvideRecorder, recordChannelChange]);

    useEffect(() => {
        return () => {
            if (recordBatchRef.current.raf !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(recordBatchRef.current.raf);
            }
        };
    }, []);

    const stopTimelineRecording = useCallback(() => {
        if (!timelineRecordingRef.current) return;
        timelineRecordingRef.current = false;
        setIsRecording(false);
        if (recordBatchRef.current.raf !== null) {
            cancelAnimationFrame(recordBatchRef.current.raf);
        }
        recordBatchRef.current = { time: null, raf: null };
    }, []);

    useEffect(() => {
        if (!isCueRecording) return;
        stopTimelineRecording();
    }, [isCueRecording, stopTimelineRecording]);

    const toggleTimelineRecording = useCallback(() => {
        setIsRecording((prev) => {
            const next = !prev;
            if (next && timelinePlayingRef.current) {
                timelineRef.current?.pause?.();
                timelinePlayingRef.current = false;
                setIsPlaying(false);
            }
            if (next && isCueRecording) {
                stopCueRecording(false);
            }
            timelineRecordingRef.current = next;
            timelineTimeRef.current = getTimelineTime();
            recordBatchRef.current.time = null;
            if (!next && recordBatchRef.current.raf !== null) {
                cancelAnimationFrame(recordBatchRef.current.raf);
                recordBatchRef.current = { time: null, raf: null };
            }
            return next;
        });
    }, [getTimelineTime, isCueRecording, stopCueRecording]);

    const toggleTimelinePlayback = useCallback(() => {
        const timeline = timelineRef.current;
        if (!timeline) return;
        if (timelineRecordingRef.current) {
            stopTimelineRecording();
        }
        if (timelinePlayingRef.current) {
            timeline.pause();
            setIsPlaying(false);
            return;
        }
        const startTime = Math.max(0, Number(timeline.getTime?.() ?? 0));
        const actions = timelineEditorData.flatMap((row) => row.actions ?? []);
        const actionStarts = actions.map((action) => action.start);
        const minActionStart = actionStarts.length ? Math.min(...actionStarts) : 0;
        let effectiveStart = startTime;
        if (!Number.isFinite(effectiveStart)) {
            effectiveStart = minActionStart;
            timeline.setTime(effectiveStart);
        }
        applyTimelineStateAt(effectiveStart);
        timelinePlaybackTimeRef.current = effectiveStart;
        timelineTimeRef.current = effectiveStart;
        timeline.setPlayRate?.(1);
        const started = timeline.play({ autoEnd: false });
        if (started) {
            setIsPlaying(true);
        }
    }, [applyTimelineStateAt, stopTimelineRecording, timelineEditorData]);

    useEffect(() => {
        let rafId: number | null = null;
        let attachedListener: TimelineState["listener"] | null = null;
        const handleTick = ({ time }: { time: number }) => {
            const lastTime = timelinePlaybackTimeRef.current;
            if (time < lastTime) {
                timelinePlaybackTimeRef.current = time;
            }
            applyTimelineStateAt(time);
            timelinePlaybackTimeRef.current = time;
            timelineTimeRef.current = time;
            recordBatchRef.current.time = null;
        };
        const handleSetTime = ({ time }: { time: number }) => {
            timelinePlaybackTimeRef.current = time;
            timelineTimeRef.current = time;
            recordBatchRef.current.time = null;
        };
        const handlePaused = () => {
            setIsPlaying(false);
            const timeline = timelineRef.current;
            if (!timeline?.setScrollLeft) return;
            const viewWidth = timeline.target?.clientWidth ?? 0;
            if (!viewWidth) return;
            const centerTime = pauseCenterTimeRef.current ?? timelineTimeRef.current;
            pauseCenterTimeRef.current = null;
            const position = timelineStartLeft + (centerTime / timelineScale) * timelineScaleWidth;
            const scrollLeft = Number.isFinite(timelineScrollLeftRef.current)
                ? timelineScrollLeftRef.current
                : timeline.target?.scrollLeft ?? 0;
            const viewLeft = scrollLeft;
            const viewRight = scrollLeft + viewWidth;
            if (position < viewLeft || position > viewRight) {
                const targetScrollLeft = Math.max(0, position - viewWidth / 2);
                timeline.setScrollLeft(targetScrollLeft);
                timelineScrollLeftRef.current = targetScrollLeft;
            }
        };
        const handleEnded = () => setIsPlaying(false);
        const attach = () => {
            const listener = timelineRef.current?.listener;
            if (!listener) return false;
            listener.on("setTimeByTick", handleTick);
            listener.on("afterSetTime", handleSetTime);
            listener.on("paused", handlePaused);
            listener.on("ended", handleEnded);
            attachedListener = listener;
            return true;
        };
        const ensure = () => {
            if (attach()) return;
            if (typeof requestAnimationFrame !== "undefined") {
                rafId = requestAnimationFrame(ensure);
            }
        };
        ensure();
        return () => {
            if (rafId !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(rafId);
            }
            if (attachedListener) {
                attachedListener.off("setTimeByTick", handleTick);
                attachedListener.off("afterSetTime", handleSetTime);
                attachedListener.off("paused", handlePaused);
                attachedListener.off("ended", handleEnded);
            }
        };
    }, [applyTimelineStateAt, timelineScale, timelineScaleWidth, timelineStartLeft]);

    const formatTimelineTime = useCallback((seconds: number) => {
        const total = Math.max(0, Math.floor(seconds));
        const mins = Math.floor(total / 60);
        const secs = total % 60;
        return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }, []);

    return (
        <main className="flex flex-col h-full min-h-0">
            <main className="flex flex-row module-1 justify-between min-h-[30px] h-[30px]">
                <main className="flex flex-row module-1">
                    <button
                        type="button"
                        className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${isPlaying
                            ? "border-emerald-400 text-emerald-200"
                            : "border-transparent text-gray-500 hover:text-gray-300"}`}
                        title={isPlaying ? "Pause" : "Play"}
                        onClick={toggleTimelinePlayback}
                    >
                        <i className={`pi ${isPlaying ? "pi-pause" : "pi-play"} text-[.8em]`}></i>
                    </button>
                </main>
                <div className="flex flex-row module-1 ">
                    <Fader
                        value={timelineScaleWidth}
                        min={timelineScaleWidthMin}
                        max={timelineScaleWidthMax}
                        onChange={setTimelineScaleWidth}
                        ticks={6}
                        orientation="horizontal"
                        height={100}
                        title="Zoom"
                        className="mx-2 !my-0 scale-y-80"
                        handleSize={1}
                    />
                    <button
                        type="button"
                        onClick={toggleTimelineRecording}
                        className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${isRecording
                            ? "border-red-400 text-red-200"
                            : "border-transparent text-gray-500 hover:text-gray-300"}`}
                        title={isRecording ? "Recording" : "Record"}
                    >
                        <i className={`pi ${isRecording ? "pi-stop" : "pi-circle-fill"} text-red-400`}></i>
                    </button>
                </div>
            </main>
            <div className="module-1 flex-1 min-h-0">
                <Suspense fallback={null}>
                    <div className="h-full w-full">
                        <Timeline
                            style={{ height: '100%', width: '100%' }}
                            ref={timelineRef}
                            scale={timelineScale}
                            scaleSplitCount={timelineScaleSplitCount}
                            scaleWidth={timelineScaleWidth}
                            startLeft={timelineStartLeft}
                            gridSnap={true}
                            rowHeight={timelineRowHeight}
                            getActionRender={renderTimelineAction}
                            getScaleRender={(scale) => (
                                <button
                                    type="button"
                                    className="timeline-scale-label"
                                    onClick={() => {
                                        timelineRef.current?.setTime?.(scale);
                                        handleTimelineSeek(scale);
                                    }}
                                >
                                    {formatTimelineTime(scale)}
                                </button>
                            )}
                            onScroll={(params) => {
                                timelineScrollLeftRef.current = params.scrollLeft;
                                timelineScrollTopRef.current = params.scrollTop;
                            }}
                            onActionMoveEnd={handleTimelineActionMoveEnd}
                            onActionResizeEnd={handleTimelineActionResizeEnd}
                            onChange={handleTimelineDataChange}
                            onCursorDrag={handleTimelineSeek}
                            onCursorDragEnd={handleTimelineSeek}
                            onClickActionOnly={(_, { action }) => {
                                handleActionSelect(action.id);
                            }}
                            onClickTimeArea={(time) => {
                                handleTimelineSeek(time);
                                return true;
                            }}
                            editorData={timelineEditorData}
                            effects={timelineEffects} />
                    </div>
                </Suspense>
            </div>
        </main>
    )
}

export default DMXTimeline;
