import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
    TimelineAction,
    TimelineEffect,
    TimelineRow,
    TimelineState,
} from '@xzdarcy/react-timeline-editor';
import type { SceneCueTimeline, SceneCueTimelineAction } from '../types';
import AutomatizationClips from './AutomatizationClips';
import Fader from '../../../shared/components/Fader';

const Timeline = React.lazy(() =>
    import('@xzdarcy/react-timeline-editor').then((mod) => ({
        default: mod.Timeline,
    }))
);

export type AutomationPoint = {
    id: string;
    x: number;
    y: number;
};

export type TimelineCueSnapshot = SceneCueTimeline;

export type TimelineCueApi = {
    captureSnapshot: () => TimelineCueSnapshot | null;
    cueKeyDown: (cueId: string, snapshot: TimelineCueSnapshot) => void;
    cueKeyUp: (cueId: string, snapshot: TimelineCueSnapshot) => void;
    stopCuePlayback: (cueId: string) => void;
    stopAllCuePlayback: () => void;
    loadCueSnapshot: (snapshot: TimelineCueSnapshot) => void;
    isRecording: () => boolean;
};

type DMXTimelineProps = {
    recordingDeviceIds: Set<string>;
    selectedChannelIds: Set<string>;
    resolveChannelTargets: (channelId: string, deviceIds: Set<string>) => Set<number>;
    setDmxValue: (channel: number, value: number) => void;
    isCueRecording: boolean;
    stopCueRecording: (reset?: boolean) => void;
    onProvideRecorder?: ((fn: ((channelId: string, raw: number, deviceId?: string) => void) | null) => void) | null;
    isTimelineCueRecording: boolean;
    onToggleTimelineCueRecording: () => void;
    onProvideCueApi?: ((api: TimelineCueApi | null) => void) | null;
    onCueProgress?: (cueId: string, progress: number, playing: boolean) => void;
};

function DMXTimeline({
    recordingDeviceIds,
    selectedChannelIds,
    resolveChannelTargets,
    setDmxValue,
    isCueRecording,
    stopCueRecording,
    onProvideRecorder,
    isTimelineCueRecording,
    onToggleTimelineCueRecording,
    onProvideCueApi,
    onCueProgress,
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
    const cuePlaybackRef = useRef<Map<string, { raf: number | null; startMs: number | null; snapshot: TimelineCueSnapshot }>>(new Map());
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
    const [selectedActionIds, setSelectedActionIds] = useState<string[]>([]);
    const selectedActionIdsRef = useRef<string[]>([]);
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
    const timelineRootRef = useRef<HTMLDivElement | null>(null);
    const [timelineSelectionBox, setTimelineSelectionBox] = useState<{
        startX: number;
        startY: number;
        endX: number;
        endY: number;
    } | null>(null);
    const timelineSelectionRef = useRef<{
        startX: number;
        startY: number;
        endX: number;
        endY: number;
    } | null>(null);
    const timelineRightClickRef = useRef<{
        pointerId: number;
        startClientX: number;
        startClientY: number;
        startPoint: { x: number; y: number } | null;
    } | null>(null);
    const timelineSuppressContextMenuRef = useRef(false);
    const timelineEditAreaOffsetRef = useRef({ left: 0, top: 0 });
    const actionClickGuardRef = useRef(false);
    const timelineHistoryRef = useRef<{
        past: Array<{
            editorData: TimelineRow[];
            records: Array<{ time: number; deviceId: string; channelId: string; value: number; actionId: string }>;
            automation: Record<string, AutomationPoint[]>;
            markerTimes: Array<[string, number]>;
            lastMarkerTime: number | null;
            lastActionId: string | null;
            nextActionId: number;
            nextRowId: number;
            selectedIds: string[];
        }>;
        future: Array<{
            editorData: TimelineRow[];
            records: Array<{ time: number; deviceId: string; channelId: string; value: number; actionId: string }>;
            automation: Record<string, AutomationPoint[]>;
            markerTimes: Array<[string, number]>;
            lastMarkerTime: number | null;
            lastActionId: string | null;
            nextActionId: number;
            nextRowId: number;
            selectedIds: string[];
        }>;
    }>({ past: [], future: [] });
    const timelineClipboardRef = useRef<{
        items: Array<{
            action: TimelineAction;
            rowIndex: number;
            records: Array<{ deviceId: string; channelId: string; value: number }>;
            automation: AutomationPoint[];
        }>;
        baseTime: number;
        baseRow: number;
    } | null>(null);

    const clampByte = useCallback((value: number) => {
        const n = Math.round(Number(value));
        if (!Number.isFinite(n)) return 0;
        return Math.min(255, Math.max(0, n));
    }, []);

    const isTimelineRecording = useCallback(() => timelineRecordingRef.current, []);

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

    const centerTimelineOnTime = useCallback((time: number) => {
        const timeline = timelineRef.current;
        if (!timeline?.setScrollLeft) return;
        const viewWidth = timeline.target?.clientWidth ?? 0;
        if (!viewWidth) return;
        const position = timelineStartLeft + (time / timelineScale) * timelineScaleWidth;
        const targetScrollLeft = Math.max(0, position - viewWidth / 2);
        timeline.setScrollLeft(targetScrollLeft);
        timelineScrollLeftRef.current = targetScrollLeft;
    }, [timelineScale, timelineScaleWidth, timelineStartLeft]);

    useEffect(() => {
        timelineRecordingRef.current = isRecording;
    }, [isRecording]);

    useEffect(() => {
        timelinePlayingRef.current = isPlaying;
    }, [isPlaying]);

    useEffect(() => {
        selectedActionIdsRef.current = selectedActionIds;
    }, [selectedActionIds]);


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

    const applyActionSelection = useCallback((data: TimelineRow[], actionIds: Set<string>) => (
        data.map((row) => ({
            ...row,
            actions: row.actions.map((action) => ({
                ...action,
                selected: actionIds.has(action.id),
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
        const ids = actionId ? [actionId] : [];
        try {
            timelineRootRef.current?.focus();
        } catch (err) {
            // ignore focus errors
        }
        setSelectedActionId(actionId);
        setSelectedActionIds(ids);
        setTimelineEditorData((prev) => applyActionSelection(prev, new Set(ids)));
    }, [applyActionSelection]);

    const setSelectionFromIds = useCallback((ids: string[]) => {
        const unique = Array.from(new Set(ids));
        setSelectedActionIds(unique);
        setSelectedActionId(unique[0] ?? null);
        setTimelineEditorData((prev) => applyActionSelection(prev, new Set(unique)));
    }, [applyActionSelection]);

    const getTimelinePoint = useCallback((clientX: number, clientY: number) => {
        const editArea = timelineRef.current?.target?.querySelector(".timeline-editor-edit-area") as HTMLElement | null;
        if (!editArea) return null;
        const rect = editArea.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        return {
            x: clientX - rect.left + timelineScrollLeftRef.current,
            y: clientY - rect.top + timelineScrollTopRef.current,
        };
    }, []);

    const getActionAtPoint = useCallback((point: { x: number; y: number }) => {
        const rowIndex = Math.floor(point.y / timelineRowHeight);
        if (rowIndex < 0 || rowIndex >= timelineEditorData.length) {
            return { action: null, rowIndex, time: 0 };
        }
        const time = (point.x - timelineStartLeft) / timelineScaleWidth * timelineScale;
        const row = timelineEditorData[rowIndex];
        const action = row.actions.find((item) => time >= item.start && time <= item.end) ?? null;
        return { action, rowIndex, time: Math.max(0, time) };
    }, [timelineEditorData, timelineRowHeight, timelineScale, timelineScaleWidth, timelineStartLeft]);

    const getSelectedRowIndex = useCallback(() => {
        if (!selectedActionId) return 0;
        const rowIndex = timelineEditorData.findIndex((row) => row.actions.some((action) => action.id === selectedActionId));
        return rowIndex >= 0 ? rowIndex : 0;
    }, [selectedActionId, timelineEditorData]);

    const cloneEditorData = useCallback((data: TimelineRow[]) => (
        data.map((row) => ({
            ...row,
            actions: row.actions.map((action) => ({ ...action })),
        }))
    ), []);

    const captureTimelineSnapshot = useCallback(() => ({
        editorData: cloneEditorData(timelineEditorData),
        records: timelineRecordsRef.current.map((record) => ({ ...record })),
        automation: Object.fromEntries(
            Object.entries(timelineAutomationById).map(([key, value]) => [
                key,
                value.map((pt) => ({ ...pt })),
            ]),
        ),
        markerTimes: Array.from(timelineMarkerTimeByIdRef.current.entries()),
        lastMarkerTime: timelineLastMarkerTimeRef.current,
        lastActionId: timelineLastActionIdRef.current,
        nextActionId: timelineActionIdRef.current,
        nextRowId: timelineRowIdRef.current,
        selectedIds: [...selectedActionIdsRef.current],
    }), [cloneEditorData, timelineAutomationById, timelineEditorData]);

    const pushTimelineHistory = useCallback(() => {
        const snapshot = captureTimelineSnapshot();
        timelineHistoryRef.current.past.push(snapshot);
        timelineHistoryRef.current.future = [];
    }, [captureTimelineSnapshot]);

    const restoreTimelineSnapshot = useCallback((snapshot: {
        editorData: TimelineRow[];
        records: Array<{ time: number; deviceId: string; channelId: string; value: number; actionId: string }>;
        automation: Record<string, AutomationPoint[]>;
        markerTimes: Array<[string, number]>;
        lastMarkerTime: number | null;
        lastActionId: string | null;
        nextActionId: number;
        nextRowId: number;
        selectedIds: string[];
    }) => {
        timelineRecordsRef.current = snapshot.records.map((record) => ({ ...record }));
        timelineMarkerTimeByIdRef.current = new Map(snapshot.markerTimes);
        timelineLastMarkerTimeRef.current = snapshot.lastMarkerTime;
        timelineLastActionIdRef.current = snapshot.lastActionId;
        timelineActionIdRef.current = snapshot.nextActionId;
        timelineRowIdRef.current = snapshot.nextRowId;
        setSelectedActionIds(snapshot.selectedIds);
        setSelectedActionId(snapshot.selectedIds[0] ?? null);
        setTimelineAutomationById(snapshot.automation);
        setTimelineEditorData(applyActionSelection(snapshot.editorData, new Set(snapshot.selectedIds)));
    }, [applyActionSelection]);

    const undoTimelineChange = useCallback(() => {
        const history = timelineHistoryRef.current;
        const snapshot = history.past.pop();
        if (!snapshot) return;
        history.future.push(captureTimelineSnapshot());
        restoreTimelineSnapshot(snapshot);
    }, [captureTimelineSnapshot, restoreTimelineSnapshot]);

    const redoTimelineChange = useCallback(() => {
        const history = timelineHistoryRef.current;
        const snapshot = history.future.pop();
        if (!snapshot) return;
        history.past.push(captureTimelineSnapshot());
        restoreTimelineSnapshot(snapshot);
    }, [captureTimelineSnapshot, restoreTimelineSnapshot]);

    const handleGrabPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>, actionId: string) => {
        event.preventDefault();
        event.stopPropagation();
        pushTimelineHistory();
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
    }, [handleActionSelect, pushTimelineHistory, timelineEditorData]);

    const removeTimelineActions = useCallback((actionIds: string[]) => {
        if (!actionIds.length) return;
        pushTimelineHistory();
        const idSet = new Set(actionIds);
        setSelectedActionId(null);
        setSelectedActionIds([]);
        setTimelineEditorData((prev) => {
            const next = prev.map((row) => ({
                ...row,
                actions: row.actions.filter((action) => !idSet.has(action.id)),
            }));
            const normalized = ensureTrailingEmptyRow(next);
            return applyActionSelection(normalized, new Set());
        });
        setTimelineAutomationById((prev) => {
            const next = { ...prev };
            actionIds.forEach((id) => {
                delete next[id];
            });
            return next;
        });
        actionIds.forEach((id) => timelineMarkerTimeByIdRef.current.delete(id));
        timelineRecordsRef.current = timelineRecordsRef.current
            .filter((record) => !idSet.has(record.actionId))
            .sort((a, b) => a.time - b.time);
    }, [applyActionSelection, ensureTrailingEmptyRow, pushTimelineHistory]);

    const copyTimelineSelection = useCallback((ids?: string[]) => {
        const actionIds = ids ?? selectedActionIdsRef.current;
        if (!actionIds.length) return;
        const idSet = new Set(actionIds);
        const recordsByAction = new Map<string, Array<{ deviceId: string; channelId: string; value: number }>>();
        timelineRecordsRef.current.forEach((record) => {
            if (!idSet.has(record.actionId)) return;
            const list = recordsByAction.get(record.actionId) ?? [];
            list.push({ deviceId: record.deviceId, channelId: record.channelId, value: record.value });
            recordsByAction.set(record.actionId, list);
        });
        const items: Array<{
            action: TimelineAction;
            rowIndex: number;
            records: Array<{ deviceId: string; channelId: string; value: number }>;
            automation: AutomationPoint[];
        }> = [];
        timelineEditorData.forEach((row, rowIndex) => {
            row.actions.forEach((action) => {
                if (!idSet.has(action.id)) return;
                items.push({
                    action: { ...action },
                    rowIndex,
                    records: recordsByAction.get(action.id) ?? [],
                    automation: timelineAutomationById[action.id]
                        ? timelineAutomationById[action.id].map((pt, idx) => ({ ...pt, id: `${action.id}-pt-${idx}` }))
                        : [
                            { id: `${action.id}-start`, x: 0, y: 1 },
                            { id: `${action.id}-end`, x: 1, y: 1 },
                        ],
                });
            });
        });
        if (!items.length) return;
        const baseTime = Math.min(...items.map((item) => item.action.start));
        const baseRow = Math.min(...items.map((item) => item.rowIndex));
        timelineClipboardRef.current = { items, baseTime, baseRow };
    }, [timelineAutomationById, timelineEditorData]);

    const cutTimelineSelection = useCallback((ids?: string[]) => {
        const actionIds = ids ?? selectedActionIdsRef.current;
        if (!actionIds.length) return;
        copyTimelineSelection(actionIds);
        removeTimelineActions(actionIds);
    }, [copyTimelineSelection, removeTimelineActions]);

    const pasteTimelineSelection = useCallback((time: number, rowIndex: number) => {
        const clipboard = timelineClipboardRef.current;
        if (!clipboard || !clipboard.items.length) return;
        pushTimelineHistory();
        const timeOffset = time - clipboard.baseTime;
        const rowOffset = rowIndex - clipboard.baseRow;
        const newActionIds: string[] = [];
        const newRecords: Array<{ time: number; deviceId: string; channelId: string; value: number; actionId: string }> = [];
        const newAutomation: Record<string, AutomationPoint[]> = {};
        setTimelineEditorData((prev) => {
            const next = prev.map((row) => ({ ...row, actions: [...row.actions] }));
            const maxRowIndex = Math.max(
                ...clipboard.items.map((item) => Math.max(0, item.rowIndex + rowOffset)),
                next.length - 1,
            );
            while (next.length <= maxRowIndex) {
                next.push({ id: `record-${timelineRowIdRef.current++}`, actions: [] });
            }
            clipboard.items.forEach((item) => {
                const newActionId = `rec-${timelineActionIdRef.current++}`;
                const duration = item.action.end - item.action.start;
                const newStart = Math.max(0, Math.round((item.action.start + timeOffset) * 1000) / 1000);
                const newEnd = Math.max(newStart, Math.round((newStart + duration) * 1000) / 1000);
                const targetRow = Math.max(0, Math.min(next.length - 1, item.rowIndex + rowOffset));
                const newAction: TimelineAction = {
                    ...item.action,
                    id: newActionId,
                    start: newStart,
                    end: newEnd,
                };
                next[targetRow].actions = [...next[targetRow].actions, newAction].sort((a, b) => a.start - b.start);
                timelineMarkerTimeByIdRef.current.set(newActionId, newStart);
                newActionIds.push(newActionId);
                newAutomation[newActionId] = (item.automation ?? []).map((pt, idx) => ({
                    ...pt,
                    id: `${newActionId}-${idx}`,
                }));
                item.records.forEach((record) => {
                    newRecords.push({
                        time: newStart,
                        deviceId: record.deviceId,
                        channelId: record.channelId,
                        value: record.value,
                        actionId: newActionId,
                    });
                });
            });
            const normalized = ensureTrailingEmptyRow(next);
            return applyActionSelection(normalized, new Set(newActionIds));
        });
        setSelectedActionIds(newActionIds);
        setSelectedActionId(newActionIds[0] ?? null);
        setTimelineAutomationById((prev) => ({ ...prev, ...newAutomation }));
        timelineRecordsRef.current = [...timelineRecordsRef.current, ...newRecords].sort((a, b) => a.time - b.time);
    }, [applyActionSelection, ensureTrailingEmptyRow, pushTimelineHistory]);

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
                        onBodyPointerDown={() => {
                            handleActionSelect(action.id);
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
        (time: number, snapshot?: TimelineCueSnapshot | null) => {
            const records = snapshot?.records ?? timelineRecordsRef.current;
            if (!records.length) return;
            const actions = (snapshot?.actions ?? timelineEditorData.flatMap((row) => row.actions ?? []))
                .filter((action) => action.effectId === "record_point")
                .sort((a, b) => a.start - b.start);
            if (!actions.length) return;
            const automation = snapshot?.automation ?? timelineAutomationById;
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
                const curvePoints = automation[action.id] ?? [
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
            applyTimelineStateAt(time, null);
        },
        [applyTimelineStateAt],
    );

    const captureTimelineCueSnapshot = useCallback((): TimelineCueSnapshot | null => {
        const actions = timelineEditorData
            .flatMap((row) => row.actions ?? [])
            .filter((action) => action.effectId === "record_point")
            .map<SceneCueTimelineAction>((action) => ({
                id: action.id,
                start: action.start,
                end: action.end,
                effectId: action.effectId ?? "record_point",
            }));
        if (!actions.length) return null;
        const actionIds = new Set(actions.map((action) => action.id));
        const records = timelineRecordsRef.current
            .filter((record) => actionIds.has(record.actionId))
            .map((record) => ({ ...record }));
        if (!records.length) return null;
        const automation: Record<string, AutomationPoint[]> = {};
        actions.forEach((action) => {
            const points = timelineAutomationById[action.id] ?? [
                { id: `${action.id}-start`, x: 0, y: 1 },
                { id: `${action.id}-end`, x: 1, y: 1 },
            ];
            automation[action.id] = points.map((point) => ({ ...point }));
        });
        const endCandidates = actions.map((action) => {
            const end = Number(action.end);
            if (Number.isFinite(end)) return end;
            const start = Number(action.start);
            return Number.isFinite(start) ? start : 0;
        });
        const recordTimes = records.map((record) => record.time);
        const endTime = Math.max(0, ...endCandidates, ...recordTimes);
        return {
            actions: actions.map((action) => ({ ...action })),
            records,
            automation,
            endTime,
        };
    }, [timelineAutomationById, timelineEditorData]);

    const stopCuePlayback = useCallback(
        (cueId: string) => {
            const state = cuePlaybackRef.current.get(cueId);
            if (!state) {
                onCueProgress?.(cueId, 0, false);
                return;
            }
            if (state.raf !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(state.raf);
            }
            cuePlaybackRef.current.delete(cueId);
            onCueProgress?.(cueId, 0, false);
        },
        [onCueProgress],
    );

    const stopAllCuePlayback = useCallback(() => {
        const cueIds = Array.from(cuePlaybackRef.current.keys());
        cueIds.forEach((cueId) => stopCuePlayback(cueId));
    }, [stopCuePlayback]);

    const loadCueSnapshot = useCallback(
        (snapshot: TimelineCueSnapshot) => {
            pushTimelineHistory();
            const rawActions = Array.isArray(snapshot?.actions) ? snapshot.actions : [];
            const sortedActions = rawActions
                .map<TimelineAction>((action) => ({
                    id: action.id,
                    start: action.start,
                    end: action.end,
                    effectId: action.effectId ?? "record_point",
                    movable: true,
                    flexible: true,
                    minStart: 0,
                }))
                .sort((a, b) => a.start - b.start);
            const nextAutomation: Record<string, AutomationPoint[]> = {};
            sortedActions.forEach((action) => {
                const points = snapshot?.automation?.[action.id] ?? [
                    { id: `${action.id}-start`, x: 0, y: 1 },
                    { id: `${action.id}-end`, x: 1, y: 1 },
                ];
                nextAutomation[action.id] = points.map((pt) => ({ ...pt }));
            });
            setTimelineAutomationById(nextAutomation);
            const rows: TimelineRow[] = [];
            let nextRowId = 1;
            const placeAction = (action: TimelineAction) => {
                for (const row of rows) {
                    const overlaps = row.actions.some(
                        (existing) => !(action.end <= existing.start || action.start >= existing.end),
                    );
                    if (!overlaps) {
                        row.actions.push(action);
                        row.actions.sort((a, b) => a.start - b.start);
                        return;
                    }
                }
                rows.push({ id: `record-${nextRowId++}`, actions: [action] });
            };
            sortedActions.forEach(placeAction);
            timelineRowIdRef.current = nextRowId;
            const normalized = ensureTrailingEmptyRow(rows);
            setSelectedActionId(null);
            setSelectedActionIds([]);
            setTimelineEditorData(applyActionSelection(normalized, new Set()));
            const nextRecords = Array.isArray(snapshot?.records) ? snapshot.records : [];
            timelineRecordsRef.current = nextRecords
                .map((record) => ({ ...record }))
                .sort((a, b) => a.time - b.time);
            const nextMarkerTimes = new Map<string, number>();
            sortedActions.forEach((action) => {
                nextMarkerTimes.set(action.id, Math.round(action.start * 1000) / 1000);
            });
            timelineMarkerTimeByIdRef.current = nextMarkerTimes;
            const lastAction = sortedActions[sortedActions.length - 1];
            timelineLastActionIdRef.current = lastAction?.id ?? null;
            timelineLastMarkerTimeRef.current = lastAction
                ? Math.round(lastAction.start * 1000) / 1000
                : null;
            let nextActionId = timelineActionIdRef.current;
            sortedActions.forEach((action) => {
                const match = /^rec-(\d+)$/.exec(action.id);
                if (!match) return;
                const numeric = Number(match[1]);
                if (Number.isFinite(numeric)) {
                    nextActionId = Math.max(nextActionId, numeric + 1);
                }
            });
            timelineActionIdRef.current = nextActionId;
        },
        [applyActionSelection, ensureTrailingEmptyRow, pushTimelineHistory],
    );

    const cueKeyDown = useCallback(
        (cueId: string, snapshot: TimelineCueSnapshot) => {
            stopCuePlayback(cueId);
            applyTimelineStateAt(0, snapshot);
            onCueProgress?.(cueId, 0, false);
        },
        [applyTimelineStateAt, onCueProgress, stopCuePlayback],
    );

    const cueKeyUp = useCallback(
        (cueId: string, snapshot: TimelineCueSnapshot) => {
            stopCuePlayback(cueId);
            const duration = Math.max(0, Number(snapshot.endTime) || 0);
            if (duration <= 0) {
                applyTimelineStateAt(0, snapshot);
                onCueProgress?.(cueId, 1, false);
                return;
            }
            const state = {
                raf: null as number | null,
                startMs: performance.now(),
                snapshot,
            };
            cuePlaybackRef.current.set(cueId, state);
            onCueProgress?.(cueId, 0, true);
            const step = (now: number) => {
                const start = state.startMs ?? now;
                const elapsed = Math.max(0, (now - start) / 1000);
                const nextTime = Math.min(duration, elapsed);
                const progress = duration > 0 ? Math.min(1, nextTime / duration) : 1;
                applyTimelineStateAt(nextTime, snapshot);
                onCueProgress?.(cueId, progress, true);
                if (elapsed >= duration) {
                    stopCuePlayback(cueId);
                    return;
                }
                state.raf = requestAnimationFrame(step);
            };
            state.raf = requestAnimationFrame(step);
        },
        [applyTimelineStateAt, onCueProgress, stopCuePlayback],
    );

    const handleTimelineActionMoveStart = useCallback(
        ({ action }: { action: TimelineAction; row: TimelineRow }) => {
            if (action.effectId !== "record_point") return;
            pushTimelineHistory();
        },
        [pushTimelineHistory],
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

    const handleTimelineActionResizeStart = useCallback(
        ({ action }: { action: TimelineAction; row: TimelineRow; dir: "right" | "left" }) => {
            if (action.effectId !== "record_point") return;
            pushTimelineHistory();
        },
        [pushTimelineHistory],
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
        const existingIds = new Set<string>();
        normalized.forEach((row) => {
            row.actions.forEach((action) => existingIds.add(action.id));
        });
        const prevSelected = selectedActionIdsRef.current;
        const nextSelected = prevSelected.filter((id) => existingIds.has(id));
        if (nextSelected.length !== prevSelected.length) {
            setSelectedActionIds(nextSelected);
            setSelectedActionId(nextSelected[0] ?? null);
        }
        setTimelineEditorData(applyActionSelection(normalized, new Set(nextSelected)));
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
            return applyActionSelection(normalized, new Set(selectedActionIdsRef.current));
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
                return applyActionSelection(normalized, new Set([drag.actionId]));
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

    useEffect(() => {
        const editArea = timelineRef.current?.target?.querySelector(".timeline-editor-edit-area") as HTMLElement | null;
        if (!editArea) return;

        const handlePointerDown = (event: PointerEvent) => {
            const isRightClick = event.button === 2 || (event.button === 0 && event.ctrlKey);
            if (!isRightClick) return;
            if (event.altKey || event.metaKey) return;
            const point = getTimelinePoint(event.clientX, event.clientY);
            if (!point) return;
            event.preventDefault();
            try {
                timelineRootRef.current?.focus();
            } catch (err) {
                // ignore focus errors
            }
            timelineSuppressContextMenuRef.current = true;
            timelineRightClickRef.current = {
                pointerId: event.pointerId,
                startClientX: event.clientX,
                startClientY: event.clientY,
                startPoint: point,
            };

            const handleMove = (moveEvent: PointerEvent) => {
                const state = timelineRightClickRef.current;
                if (!state || moveEvent.pointerId !== state.pointerId) return;
                const dx = moveEvent.clientX - state.startClientX;
                const dy = moveEvent.clientY - state.startClientY;
                const moved = Math.max(Math.abs(dx), Math.abs(dy)) > 3;
                if (!timelineSelectionRef.current && moved) {
                    const start = state.startPoint ?? getTimelinePoint(state.startClientX, state.startClientY);
                    if (!start) return;
                    setSelectionFromIds([]);
                    const box = {
                        startX: start.x,
                        startY: start.y,
                        endX: start.x,
                        endY: start.y,
                    };
                    timelineSelectionRef.current = box;
                    setTimelineSelectionBox(box);
                }
                if (!timelineSelectionRef.current) return;
                const next = getTimelinePoint(moveEvent.clientX, moveEvent.clientY);
                if (!next) return;
                setTimelineSelectionBox((prev) => {
                    if (!prev) return prev;
                    const updated = { ...prev, endX: next.x, endY: next.y };
                    timelineSelectionRef.current = updated;
                    return updated;
                });
            };

            const handleUp = (upEvent: PointerEvent) => {
                const state = timelineRightClickRef.current;
                if (!state || upEvent.pointerId !== state.pointerId) return;
                timelineRightClickRef.current = null;
                const current = timelineSelectionRef.current;
                timelineSelectionRef.current = null;
                setTimelineSelectionBox(null);
                if (current) {
                    const minX = Math.min(current.startX, current.endX);
                    const maxX = Math.max(current.startX, current.endX);
                    const minY = Math.min(current.startY, current.endY);
                    const maxY = Math.max(current.startY, current.endY);
                    const hits: string[] = [];
                    timelineEditorData.forEach((row, rowIndex) => {
                        const rowTop = rowIndex * timelineRowHeight;
                        const rowBottom = rowTop + timelineRowHeight;
                        if (rowBottom < minY || rowTop > maxY) return;
                        row.actions.forEach((action) => {
                            const left = timelineStartLeft + (action.start / timelineScale) * timelineScaleWidth;
                            const right = timelineStartLeft + (action.end / timelineScale) * timelineScaleWidth;
                            if (right < minX || left > maxX) return;
                            hits.push(action.id);
                        });
                    });
                    setSelectionFromIds(hits);
                } else {
                    const clickPoint = getTimelinePoint(upEvent.clientX, upEvent.clientY);
                    const { action, rowIndex, time } = clickPoint ? getActionAtPoint(clickPoint) : { action: null, rowIndex: 0, time: 0 };
                    let selectionIds = selectedActionIdsRef.current;
                    if (action) {
                        if (!selectionIds.includes(action.id)) {
                            selectionIds = [action.id];
                            setSelectionFromIds(selectionIds);
                        }
                    }
                    const canCopy = selectionIds.length > 0;
                    const canPaste = Boolean(timelineClipboardRef.current?.items?.length);
                    window.dispatchEvent(
                        new CustomEvent("lighting:context-menu", {
                            detail: {
                                source: "timeline",
                                x: upEvent.clientX,
                                y: upEvent.clientY,
                                selectionIds,
                                timeline: {
                                    canCopy,
                                    canPaste,
                                    canCut: canCopy,
                                    onCopy: () => copyTimelineSelection(selectionIds),
                                    onCut: () => cutTimelineSelection(selectionIds),
                                    onPaste: () => pasteTimelineSelection(time, rowIndex),
                                },
                            },
                        }),
                    );
                }
                window.removeEventListener("pointermove", handleMove);
                window.removeEventListener("pointerup", handleUp);
                window.removeEventListener("pointercancel", handleUp);
                setTimeout(() => {
                    timelineSuppressContextMenuRef.current = false;
                }, 0);
            };

            window.addEventListener("pointermove", handleMove);
            window.addEventListener("pointerup", handleUp);
            window.addEventListener("pointercancel", handleUp);
        };

        const handleContextMenu = (event: MouseEvent) => {
            if (!timelineSuppressContextMenuRef.current) return;
            event.preventDefault();
        };

        editArea.addEventListener("pointerdown", handlePointerDown);
        editArea.addEventListener("contextmenu", handleContextMenu);
        return () => {
            editArea.removeEventListener("pointerdown", handlePointerDown);
            editArea.removeEventListener("contextmenu", handleContextMenu);
        };
    }, [
        copyTimelineSelection,
        cutTimelineSelection,
        getActionAtPoint,
        getTimelinePoint,
        pasteTimelineSelection,
        setSelectionFromIds,
        timelineEditorData,
        timelineRowHeight,
        timelineScale,
        timelineScaleWidth,
        timelineStartLeft,
    ]);

    useEffect(() => {
        const root = timelineRootRef.current;
        const editArea = timelineRef.current?.target?.querySelector(".timeline-editor-edit-area") as HTMLElement | null;
        if (!root || !editArea || typeof ResizeObserver === "undefined") return;
        const updateOffset = () => {
            const rootRect = root.getBoundingClientRect();
            const editRect = editArea.getBoundingClientRect();
            timelineEditAreaOffsetRef.current = {
                left: editRect.left - rootRect.left,
                top: editRect.top - rootRect.top,
            };
        };
        updateOffset();
        const observer = new ResizeObserver(updateOffset);
        observer.observe(root);
        observer.observe(editArea);
        window.addEventListener("resize", updateOffset);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", updateOffset);
        };
    }, []);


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
                    return applyActionSelection(normalized, new Set(selectedActionIdsRef.current));
                });
            }
            const entry = { time: markerTime, deviceId: device, channelId: id, value, actionId };
            timelineRecordsRef.current = [...timelineRecordsRef.current, entry].sort((a, b) => a.time - b.time);
            centerTimelineOnTime(markerTime);
        },
        [applyActionSelection, centerTimelineOnTime, clampByte, ensureTrailingEmptyRow],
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
        if (!onProvideCueApi) return undefined;
        onProvideCueApi({
            captureSnapshot: captureTimelineCueSnapshot,
            cueKeyDown,
            cueKeyUp,
            stopCuePlayback,
            stopAllCuePlayback,
            loadCueSnapshot,
            isRecording: isTimelineRecording,
        });
        return () => onProvideCueApi(null);
    }, [
        captureTimelineCueSnapshot,
        cueKeyDown,
        cueKeyUp,
        isTimelineRecording,
        loadCueSnapshot,
        onProvideCueApi,
        stopAllCuePlayback,
        stopCuePlayback,
    ]);

    useEffect(() => {
        return () => {
            if (recordBatchRef.current.raf !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(recordBatchRef.current.raf);
            }
        };
    }, []);

    useEffect(() => {
        return () => {
            if (typeof cancelAnimationFrame === "undefined") return;
            cuePlaybackRef.current.forEach((state) => {
                if (state.raf !== null) {
                    cancelAnimationFrame(state.raf);
                }
            });
            cuePlaybackRef.current.clear();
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
        if (isTimelineCueRecording) {
            onToggleTimelineCueRecording();
        }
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
    }, [getTimelineTime, isCueRecording, isTimelineCueRecording, onToggleTimelineCueRecording, stopCueRecording]);

    const handleToggleTimelineCueRecording = useCallback(() => {
        if (isRecording) {
            stopTimelineRecording();
        }
        onToggleTimelineCueRecording();
    }, [isRecording, onToggleTimelineCueRecording, stopTimelineRecording]);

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
        applyTimelineStateAt(effectiveStart, null);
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
            applyTimelineStateAt(time, null);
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

    const handleTimelineWheel = useCallback((event: WheelEvent) => {
        if (event.deltaY === 0) return;
        event.preventDefault();
        event.stopPropagation();
        if (document.activeElement !== timelineRootRef.current) {
            timelineRootRef.current?.focus();
        }
        const step = event.deltaY < 0 ? 8 : -8;
        setTimelineScaleWidth((prev) => {
            const next = prev + step;
            return Math.max(timelineScaleWidthMin, Math.min(timelineScaleWidthMax, next));
        });
    }, [timelineScaleWidthMax, timelineScaleWidthMin]);

    useEffect(() => {
        const root = timelineRootRef.current;
        if (!root) return;
        const handleWheel = (event: WheelEvent) => {
            handleTimelineWheel(event);
        };
        root.addEventListener("wheel", handleWheel, { passive: false });
        return () => {
            root.removeEventListener("wheel", handleWheel);
        };
    }, [handleTimelineWheel]);

    const handleTimelineKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement | null;
        if (
            target &&
            (target.tagName === "INPUT" ||
                target.tagName === "TEXTAREA" ||
                target.tagName === "SELECT" ||
                target.isContentEditable)
        ) {
            return;
        }
        if (event.key === " " || event.code === "Space") {
            event.preventDefault();
            toggleTimelinePlayback();
            return;
        }
        const mod = event.metaKey || event.ctrlKey;
        if (mod) {
            const key = event.key.toLowerCase();
            if (key === "c") {
                event.preventDefault();
                copyTimelineSelection();
            } else if (key === "x") {
                event.preventDefault();
                cutTimelineSelection();
            } else if (key === "v") {
                event.preventDefault();
                const rowIndex = getSelectedRowIndex();
                pasteTimelineSelection(getTimelineTime(), rowIndex);
            } else if (key === "z") {
                event.preventDefault();
                if (event.shiftKey) {
                    redoTimelineChange();
                } else {
                    undoTimelineChange();
                }
            } else if (key === "y") {
                event.preventDefault();
                redoTimelineChange();
            }
            return;
        }
        if (event.key === "Delete" || event.key === "Backspace") {
            event.preventDefault();
            removeTimelineActions(selectedActionIdsRef.current);
        }
    }, [
        copyTimelineSelection,
        cutTimelineSelection,
        getSelectedRowIndex,
        getTimelineTime,
        pasteTimelineSelection,
        redoTimelineChange,
        removeTimelineActions,
        toggleTimelinePlayback,
        undoTimelineChange,
    ]);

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
                        onClick={handleToggleTimelineCueRecording}
                        className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${isTimelineCueRecording
                            ? "border-amber-400 text-amber-200"
                            : "border-transparent text-gray-500 hover:text-gray-300"}`}
                        title={isTimelineCueRecording ? "Saving to cue" : "Save to cue"}
                    >
                        <i className={`pi pi-save ${isTimelineCueRecording ? "text-amber-400" : "text-gray-500"}`}></i>
                    </button>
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
                    <div
                        ref={timelineRootRef}
                        className="relative h-full w-full outline-none"
                        tabIndex={0}
                        data-timeline-root
                        onPointerDown={() => timelineRootRef.current?.focus()}
                        onKeyDown={handleTimelineKeyDown}
                    >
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
                            onActionMoveStart={handleTimelineActionMoveStart}
                            onActionResizeStart={handleTimelineActionResizeStart}
                            onActionResizeEnd={handleTimelineActionResizeEnd}
                            onChange={handleTimelineDataChange}
                            onCursorDrag={handleTimelineSeek}
                            onCursorDragEnd={handleTimelineSeek}
                            onClickActionOnly={(_, { action }) => {
                                actionClickGuardRef.current = true;
                                if (typeof requestAnimationFrame !== "undefined") {
                                    requestAnimationFrame(() => {
                                        actionClickGuardRef.current = false;
                                    });
                                } else {
                                    setTimeout(() => {
                                        actionClickGuardRef.current = false;
                                    }, 0);
                                }
                                handleActionSelect(action.id);
                            }}
                            onClickTimeArea={(time, event) => {
                                if (actionClickGuardRef.current) {
                                    actionClickGuardRef.current = false;
                                    return true;
                                }
                                handleTimelineSeek(time);
                                if (!event.shiftKey) {
                                    setSelectionFromIds([]);
                                }
                                return true;
                            }}
                            editorData={timelineEditorData}
                            effects={timelineEffects} />
                        {timelineSelectionBox ? (() => {
                            const minX = Math.min(timelineSelectionBox.startX, timelineSelectionBox.endX);
                            const maxX = Math.max(timelineSelectionBox.startX, timelineSelectionBox.endX);
                            const minY = Math.min(timelineSelectionBox.startY, timelineSelectionBox.endY);
                            const maxY = Math.max(timelineSelectionBox.startY, timelineSelectionBox.endY);
                            const offset = timelineEditAreaOffsetRef.current;
                            return (
                                <div className="absolute inset-0 pointer-events-none">
                                    <div
                                        className="absolute border border-cyan-300/70 bg-cyan-300/10 rounded-sm"
                                        style={{
                                            left: offset.left + minX - timelineScrollLeftRef.current,
                                            top: offset.top + minY - timelineScrollTopRef.current,
                                            width: maxX - minX,
                                            height: maxY - minY,
                                            boxShadow: "0 0 0 1px rgba(255,255,255,0.7), 0 0 10px rgba(255,255,255,0.35)",
                                        }}
                                    />
                                </div>
                            );
                        })() : null}
                    </div>
                </Suspense>
            </div>
        </main>
    )
}

export default DMXTimeline;
