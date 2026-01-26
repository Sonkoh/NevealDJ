import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
    TimelineAction,
    TimelineEffect,
    TimelineRow,
    TimelineState,
} from '@xzdarcy/react-timeline-editor';
import type { SceneCueTimeline, SceneCueTimelineAction } from '../types';
import AutomatizationClips from './AutomatizationClips';
import AudioWaveformClip from "./AudioWaveformClip";
import Fader from '../../../shared/components/Fader';
import { useLightingTimelineContext } from '../context/LightingContext';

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
    setCueLoop: (cueId: string, loop: boolean) => void;
    loadCueSnapshot: (snapshot: TimelineCueSnapshot) => void;
    isRecording: () => boolean;
};

type AudioWaveBin = {
    min: number;
    max: number;
    rms: number;
    low?: number;
    mid?: number;
    high?: number;
};

type AudioClipPayload = {
    path: string;
    title?: string | null;
    bpm?: number | null;
    durationSeconds?: number | null;
    waveformBins?: AudioWaveBin[] | null;
};

type AutomationClipActionProps = {
    actionId: string;
    points: AutomationPoint[];
    snapStep: number;
    gridDivisions: number;
    highlight?: boolean;
    onChangePoints: (actionId: string, next: AutomationPoint[]) => void;
    onGrab: (event: React.PointerEvent<HTMLDivElement>, actionId: string) => void;
    onSelect: (actionId: string) => void;
};

const AutomationClipAction = React.memo(function AutomationClipAction({
    actionId,
    points,
    snapStep,
    gridDivisions,
    highlight = false,
    onChangePoints,
    onGrab,
    onSelect,
}: AutomationClipActionProps) {
    const handleChange = useCallback((next: AutomationPoint[]) => {
        onChangePoints(actionId, next);
    }, [actionId, onChangePoints]);

    const handleGrab = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
        onGrab(event, actionId);
    }, [actionId, onGrab]);

    const handleSelect = useCallback(() => {
        onSelect(actionId);
    }, [actionId, onSelect]);

    return (
        <div className="timeline-record-envelope h-full relative">
            <div className="timeline-record-graph h-full">
                <AutomatizationClips
                    value={points}
                    snapStep={snapStep}
                    gridDivisions={gridDivisions}
                    highlight={highlight}
                    onChange={handleChange}
                    onGrabPointerDown={handleGrab}
                    onBodyPointerDown={handleSelect}
                />
            </div>
        </div>
    );
});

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
    onTimelineRecordingChange?: (recording: boolean) => void;
    onTimelineActiveChannelsChange?: (channels: Map<string, Set<string>>) => void;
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
    onTimelineRecordingChange,
    onTimelineActiveChannelsChange,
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
    const heldCueIdRef = useRef<string | null>(null);
    const recordIndexCacheRef = useRef(
        new WeakMap<object, {
            recordsByActionId: Map<string, Array<{ time: number; deviceId: string; channelId: string; value: number; actionId: string }>>;
            keys: Map<string, { deviceId: string; channelId: string }>;
        }>(),
    );
    const actionsCacheRef = useRef(new WeakMap<object, TimelineAction[]>());
    const [timelineAutomationById, setTimelineAutomationById] = useState<
        Record<string, AutomationPoint[]>
    >({});
    const { timelineEditorData, setTimelineEditorData } = useLightingTimelineContext();
    const recordPointEffectId = "record_point";
    const recordPointDotEffectId = "record_point_dot";
    const audioClipEffectId = "audio_clip";
    const timelineEffects = useMemo<Record<string, TimelineEffect>>(
        () => ({
            [recordPointEffectId]: { id: recordPointEffectId, name: "Record Clip" },
            [recordPointDotEffectId]: { id: recordPointDotEffectId, name: "Record Point" },
            [audioClipEffectId]: { id: audioClipEffectId, name: "Audio Clip" },
        }),
        [],
    );
    const timelineRowHeight = 72;
    const timelineScaleWidthMin = 60;
    const timelineScaleWidthMax = 220;
    const timelineScaleWidthDefault = Math.round((timelineScaleWidthMin + timelineScaleWidthMax) / 2);
    const [timelineScaleWidth, setTimelineScaleWidth] = useState(timelineScaleWidthDefault);
    const [timelineMode, setTimelineMode] = useState<"time" | "tempo">("time");
    const [tempoBpm, setTempoBpm] = useState<number>(120);
    const [isAudioClipLoading, setIsAudioClipLoading] = useState(false);
    const [audioClipWaveformBins, setAudioClipWaveformBins] = useState<Record<string, AudioWaveBin[] | null>>({});
    const audioClipActionIdRef = useRef<string | null>(null);
    const audioClipBaseBpmRef = useRef<number | null>(null);
    const audioClipBaseDurationRef = useRef<number | null>(null);
    const audioClipRateRef = useRef(1);
    const audioClipOffsetSecondsRef = useRef(0);
    const audioClipStartRef = useRef(0);
    const audioClipStartedRef = useRef(false);
    const [autoClipLoopById, setAutoClipLoopById] = useState<Record<string, number>>({});
    const isTrackLoaded = Boolean(audioClipActionIdRef.current);
    const waveformDisabled = false;
    const [timelineRenderKey, setTimelineRenderKey] = useState(0);
    const pendingTimelineRestoreRef = useRef<{ time: number; left: number; top: number } | null>(null);
    const beatsPerBar = 4;
    const tempoBpmSafe = Math.max(1, Math.min(400, Number(tempoBpm) || 120));
    const timelineScale = timelineMode === "tempo" ? (60 / tempoBpmSafe) * beatsPerBar : 1;
    const timelineScaleSplitCount = timelineMode === "tempo" ? beatsPerBar : 10;
    const timelineSnapSplitCount = 12;
    const timelineStartLeft = 20;
    const timelineScrollLeftRef = useRef(0);
    const timelineScrollTopRef = useRef(0);
    const pauseCenterTimeRef = useRef<number | null>(null);
    const scrubRafRef = useRef<number | null>(null);
    const pendingScrubTimeRef = useRef<number | null>(null);
    const timelineMoveBase = timelineMode === "tempo" ? timelineScale : 1;
    const timelineMoveStep = timelineMoveBase / timelineSnapSplitCount;
    const timelinePointDuration = Math.max(0.01, timelineMoveStep);
    const timelinePointThreshold = Math.max(0.02, timelineMoveStep * 1.1);
    const timelineMovePrecision = 1_000_000;
    const shiftHeldRef = useRef(false);
    const [selectedActionId, setSelectedActionId] = useState<string | null>(null);
    const [selectedActionIds, setSelectedActionIds] = useState<string[]>([]);
    const selectedActionIdsRef = useRef<string[]>([]);
    const timelineRowIdRef = useRef(3);
    const [draggingActionId, setDraggingActionId] = useState<string | null>(null);
    const dragRafRef = useRef<number | null>(null);
    const dragActionRef = useRef<{
        actionId: string;
        pointerId: number;
        startX: number;
        startTime: number;
        startRowIndex: number;
        selectedIds: string[];
        moveIds: string[];
        positions: Map<string, { start: number; end: number; rowIndex: number; action: TimelineAction }>;
        minStart: number;
        minRow: number;
        maxRow: number;
        currentDeltaTime: number;
        currentRowDelta: number;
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
    const timelinePanRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        startScrollLeft: number;
        startScrollTop: number;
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
    const renderStatsRef = useRef({ count: 0, lastLog: 0 });

    const clampByte = useCallback((value: number) => {
        const n = Math.round(Number(value));
        if (!Number.isFinite(n)) return 0;
        return Math.min(255, Math.max(0, n));
    }, []);

    const snapTimelineTime = useCallback((time: number, free: boolean) => {
        const clamped = Math.max(0, Number(time) || 0);
        const normalized = Math.round(clamped * timelineMovePrecision) / timelineMovePrecision;
        if (free) return normalized;
        const snapped = Math.round(normalized / timelineMoveStep) * timelineMoveStep;
        return Math.round(snapped * timelineMovePrecision) / timelineMovePrecision;
    }, [timelineMovePrecision, timelineMoveStep]);

    const isRecordPointEffect = useCallback(
        (effectId?: string | null) => effectId === recordPointEffectId || effectId === recordPointDotEffectId,
        [recordPointEffectId, recordPointDotEffectId],
    );

    const isAudioClipEffect = useCallback(
        (effectId?: string | null) => effectId === audioClipEffectId,
        [audioClipEffectId],
    );

    const applyPointEffect = useCallback((action: TimelineAction) => {
        if (action.effectId && !isRecordPointEffect(action.effectId)) return action;
        const duration = Math.max(0, action.end - action.start);
        const nextEffectId = duration <= timelinePointThreshold ? recordPointDotEffectId : recordPointEffectId;
        const nextFlexible = nextEffectId === recordPointDotEffectId ? false : true;
        if (action.effectId === nextEffectId && action.flexible === nextFlexible) return action;
        return { ...action, effectId: nextEffectId, flexible: nextFlexible };
    }, [isRecordPointEffect, recordPointDotEffectId, recordPointEffectId, timelinePointThreshold]);

    const isTimelineRecording = useCallback(() => timelineRecordingRef.current, []);

    const loadLightingAudio = useCallback(async (filePath: string) => {
        const api = (window as any).nevealdj;
        if (api?.lightingAudioLoad) {
            await api.lightingAudioLoad(filePath);
        }
    }, []);

    const playLightingAudio = useCallback(async (time: number) => {
        const api = (window as any).nevealdj;
        if (api?.lightingAudioPlay) {
            await api.lightingAudioPlay(time);
        }
    }, []);

    const pauseLightingAudio = useCallback(async () => {
        const api = (window as any).nevealdj;
        if (api?.lightingAudioPause) {
            await api.lightingAudioPause();
        }
    }, []);

    const seekLightingAudio = useCallback(async (time: number) => {
        const api = (window as any).nevealdj;
        if (api?.lightingAudioSeek) {
            await api.lightingAudioSeek(time);
        }
    }, []);

    const setLightingAudioRate = useCallback(async (rate: number) => {
        const api = (window as any).nevealdj;
        if (api?.lightingAudioSetRate) {
            await api.lightingAudioSetRate(rate);
        }
    }, []);

    const clearLightingAudio = useCallback(async () => {
        const api = (window as any).nevealdj;
        if (api?.lightingAudioClear) {
            await api.lightingAudioClear();
        }
    }, []);

    const deriveBeatOffsetSeconds = useCallback((bins: AudioWaveBin[], binDuration: number) => {
        if (!bins.length || !Number.isFinite(binDuration) || binDuration <= 0) return 0;
        const amplitudes = bins.map((b) => Math.max(Math.abs(b.min), Math.abs(b.max), b.rms));
        const maxAmp = Math.max(...amplitudes, 0);
        if (maxAmp <= 0) return 0;
        const threshold = maxAmp * 0.25;
        const idx = amplitudes.findIndex((a) => a >= threshold);
        if (idx < 0) return 0;
        return idx * binDuration;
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
        if (!audioClipActionIdRef.current) return;
        const baseBpm = audioClipBaseBpmRef.current;
        const nextRate =
            timelineMode === "tempo" && baseBpm && Number.isFinite(baseBpm) && baseBpm > 0
                ? Math.max(0.25, Math.min(4, tempoBpmSafe / baseBpm))
                : 1;
        audioClipRateRef.current = nextRate;
        void setLightingAudioRate(nextRate);
        if (timelinePlayingRef.current) {
            const clipStart = audioClipStartRef.current || 0;
            const time = timelineTimeRef.current || 0;
            const audioTime = Math.max(0, (time - clipStart) * nextRate);
            void seekLightingAudio(audioTime);
        }
        const baseDuration = audioClipBaseDurationRef.current;
        if (!baseDuration || !Number.isFinite(baseDuration) || baseDuration <= 0) return;
        const nextDuration = Math.max(0.01, baseDuration / nextRate);
        const clipId = audioClipActionIdRef.current;
        setTimelineEditorData((prev) =>
            prev.map((row) => ({
                ...row,
                actions: row.actions.map((action) => {
                    if (action.id !== clipId) return action;
                    const end = Math.max(action.start + 0.01, action.start + nextDuration);
                    if (Math.abs(end - action.end) < 1e-6) return action;
                    const clip = (action as any).clip ?? {};
                    return {
                        ...action,
                        end,
                        clip: {
                            ...clip,
                            durationSeconds: nextDuration,
                        },
                    };
                }),
            })),
        );
    }, [seekLightingAudio, setLightingAudioRate, setTimelineEditorData, tempoBpmSafe, timelineMode]);

    useEffect(() => {
        onTimelineRecordingChange?.(isRecording);
    }, [isRecording, onTimelineRecordingChange]);

    const buildActiveChannelMap = useCallback((actionIds: string[]) => {
        const idSet = new Set(actionIds);
        const map = new Map<string, Set<string>>();
        if (!idSet.size) return map;
        timelineRecordsRef.current.forEach((record) => {
            if (!idSet.has(record.actionId)) return;
            const deviceId = String(record.deviceId);
            const channelId = String(record.channelId);
            if (!deviceId || !channelId) return;
            const existing = map.get(deviceId) ?? new Set<string>();
            existing.add(channelId);
            map.set(deviceId, existing);
        });
        return map;
    }, []);

    useEffect(() => {
        if (!onTimelineActiveChannelsChange) return;
        const map = buildActiveChannelMap(selectedActionIdsRef.current);
        onTimelineActiveChannelsChange(map);
    }, [buildActiveChannelMap, onTimelineActiveChannelsChange, selectedActionIds]);

    useEffect(() => {
        selectedActionIdsRef.current = selectedActionIds;
    }, [selectedActionIds]);

    useEffect(() => {
        if (typeof window === "undefined" || typeof performance === "undefined") return;
        renderStatsRef.current.count += 1;
        if (!(window as typeof window & { __DMX_TIMELINE_DEBUG?: boolean }).__DMX_TIMELINE_DEBUG) return;
        const now = performance.now();
        if (now - renderStatsRef.current.lastLog >= 1000) {
            const count = renderStatsRef.current.count;
            renderStatsRef.current.count = 0;
            renderStatsRef.current.lastLog = now;
            // Debug-only render rate.
            console.debug(`[DMXTimeline] renders/sec: ${count}`);
        }
    });

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Shift") {
                shiftHeldRef.current = true;
            }
        };
        const handleKeyUp = (event: KeyboardEvent) => {
            if (event.key === "Shift") {
                shiftHeldRef.current = false;
            }
        };
        const handleBlur = () => {
            shiftHeldRef.current = false;
        };
        window.addEventListener("keydown", handleKeyDown);
        window.addEventListener("keyup", handleKeyUp);
        window.addEventListener("blur", handleBlur);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            window.removeEventListener("keyup", handleKeyUp);
            window.removeEventListener("blur", handleBlur);
        };
    }, []);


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

    const applyActionSelection = useCallback((data: TimelineRow[], actionIds: Set<string>) => {
        let changed = false;
        const next = data.map((row) => {
            let rowChanged = false;
            const actions = row.actions.map((action) => {
                const shouldSelect = actionIds.has(action.id);
                if (Boolean((action as any).selected) === shouldSelect) return action;
                rowChanged = true;
                return { ...action, selected: shouldSelect };
            });
            if (!rowChanged) return row;
            changed = true;
            return { ...row, actions };
        });
        return changed ? next : data;
    }, []);
    const findActionById = useCallback((id: string) => {
        for (const row of timelineEditorData) {
            const action = row.actions.find((item) => item.id === id);
            if (action) return action;
        }
        return null;
    }, [timelineEditorData]);
    const notifyAutoClipSelection = useCallback((ids: string[]) => {
        let selectedAction: TimelineAction | null = null;
        for (const id of ids) {
            const action = findActionById(id);
            if (action && isRecordPointEffect(action.effectId)) {
                selectedAction = action;
                break;
            }
        }
        if (!selectedAction) {
            window.dispatchEvent(
                new CustomEvent("nevealdj:lighting:select-autoclip", { detail: { selected: false } }),
            );
            return;
        }
        const points = timelineAutomationById[selectedAction.id] ?? [
            { id: `${selectedAction.id}-start`, x: 0, y: 1 },
            { id: `${selectedAction.id}-end`, x: 1, y: 1 },
        ];
        window.dispatchEvent(
            new CustomEvent("nevealdj:lighting:select-autoclip", {
                detail: { selected: true, actionId: selectedAction.id, points },
            }),
        );
    }, [findActionById, isRecordPointEffect, timelineAutomationById]);

    useEffect(() => {
        notifyAutoClipSelection(selectedActionIds);
    }, [notifyAutoClipSelection, selectedActionIds, timelineAutomationById]);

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
    const applyAutoClipLoops = useCallback((rows: TimelineRow[]) => {
        let changed = false;
        const nextRows = rows.map((row) => {
            const baseActions = row.actions.filter((action) => !(action as any).loopCloneOf);
            const expanded = [...baseActions];
            baseActions.forEach((action) => {
                if (action.effectId !== recordPointEffectId) return;
                const loopCount = Math.max(1, autoClipLoopById[action.id] ?? 1);
                const repeatCount = Math.max(0, loopCount - 1);
                if (!repeatCount) return;
                const duration = Math.max(0.001, action.end - action.start);
                for (let i = 1; i <= repeatCount; i += 1) {
                    expanded.push({
                        ...action,
                        id: `${action.id}-loop-${i}`,
                        start: action.start + duration * i,
                        end: action.end + duration * i,
                        movable: false,
                        flexible: false,
                        selected: false,
                        loopCloneOf: action.id,
                    } as TimelineAction & { loopCloneOf: string });
                }
            });
            const sorted = expanded.sort((a, b) => a.start - b.start);
            if (sorted.length !== row.actions.length) {
                changed = true;
            } else {
                for (let i = 0; i < sorted.length; i += 1) {
                    if (sorted[i].id !== row.actions[i].id) {
                        changed = true;
                        break;
                    }
                }
            }
            return { ...row, actions: sorted };
        });
        if (!changed) return rows;
        return ensureTrailingEmptyRow(nextRows);
    }, [autoClipLoopById, ensureTrailingEmptyRow, recordPointEffectId]);
    const resolveTimelineOverlaps = useCallback((rows: TimelineRow[]) => {
        const baseRows: TimelineRow[] = rows.map((row) => ({
            ...row,
            actions: [],
        }));
        const grouped = new Map<
            string,
            { actions: TimelineAction[]; anchorRow: number; minStart: number }
        >();
        rows.forEach((row, rowIndex) => {
            row.actions.forEach((action) => {
                const baseId = ((action as any)?.loopCloneOf as string | undefined) ?? action.id;
                const entry = grouped.get(baseId);
                if (!entry) {
                    grouped.set(baseId, {
                        actions: [{ ...action }],
                        anchorRow: rowIndex,
                        minStart: action.start,
                    });
                } else {
                    entry.actions.push({ ...action });
                    entry.anchorRow = Math.min(entry.anchorRow, rowIndex);
                    entry.minStart = Math.min(entry.minStart, action.start);
                }
            });
        });
        const ordered = Array.from(grouped.values()).sort(
            (a, b) => a.anchorRow - b.anchorRow || a.minStart - b.minStart,
        );
        const groupOverlaps = (rowActions: TimelineAction[], groupActions: TimelineAction[]) =>
            rowActions.some((existing) =>
                groupActions.some(
                    (action) => !(action.end <= existing.start || action.start >= existing.end),
                ),
            );
        const placeGroup = (groupActions: TimelineAction[], startRow: number) => {
            let rowIndex = Math.max(0, startRow);
            while (true) {
                if (!baseRows[rowIndex]) {
                    baseRows.push({ id: `record-${timelineRowIdRef.current++}`, actions: [] });
                }
                const row = baseRows[rowIndex];
                if (!groupOverlaps(row.actions, groupActions)) {
                    row.actions = [...row.actions, ...groupActions].sort((a, b) => a.start - b.start);
                    return;
                }
                rowIndex += 1;
            }
        };
        ordered.forEach(({ actions, anchorRow }) => placeGroup(actions, anchorRow));
        return ensureTrailingEmptyRow(baseRows);
    }, [ensureTrailingEmptyRow]);

    useEffect(() => {
        if (timelineEditorData.length >= 2) return;
        setTimelineEditorData((prev) => ensureTrailingEmptyRow(prev));
    }, [ensureTrailingEmptyRow, setTimelineEditorData, timelineEditorData.length]);

    const handleActionSelect = useCallback((actionId: string | null) => {
        let nextId = actionId;
        if (nextId) {
            const action = findActionById(nextId);
            const originalId = (action as any)?.loopCloneOf as string | undefined;
            if (originalId) {
                nextId = originalId;
            }
        }
        const ids = nextId ? [nextId] : [];
        try {
            timelineRootRef.current?.focus();
        } catch (err) {
            // ignore focus errors
        }
        setSelectedActionId(actionId);
        setSelectedActionIds(ids);
        setTimelineEditorData((prev) => applyActionSelection(prev, new Set(ids)));
        notifyAutoClipSelection(ids);
        if (ids.length) {
            window.dispatchEvent(new CustomEvent("nevealdj:lighting:clear-device-selection"));
        }
    }, [applyActionSelection, findActionById, notifyAutoClipSelection]);

    const setSelectionFromIds = useCallback((ids: string[]) => {
        const mapped = ids.map((id) => {
            const action = findActionById(id);
            return ((action as any)?.loopCloneOf as string | undefined) ?? id;
        });
        const unique = Array.from(new Set(mapped));
        setSelectedActionIds(unique);
        setSelectedActionId(unique[0] ?? null);
        setTimelineEditorData((prev) => applyActionSelection(prev, new Set(unique)));
        notifyAutoClipSelection(unique);
        if (unique.length) {
            window.dispatchEvent(new CustomEvent("nevealdj:lighting:clear-device-selection"));
        }
    }, [applyActionSelection, findActionById, notifyAutoClipSelection]);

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
        try {
            timelineRootRef.current?.focus();
        } catch (err) {
            // ignore focus errors
        }
        const action = findActionById(actionId);
        const baseActionId = (action as any)?.loopCloneOf ? (action as any).loopCloneOf : actionId;
        const currentSelection = selectedActionIdsRef.current;
        const hasSelection = currentSelection.includes(baseActionId);
        const baseIds = hasSelection ? currentSelection : [baseActionId];
        if (!hasSelection) {
            setSelectionFromIds([baseActionId]);
        }
        const baseIdSet = new Set(baseIds);
        const selectedIds: string[] = [];
        const moveIds: string[] = [];
        timelineEditorData.forEach((row) => {
            row.actions.forEach((item) => {
                const loopBaseId = ((item as any)?.loopCloneOf as string | undefined) ?? item.id;
                if (!baseIdSet.has(loopBaseId)) return;
                selectedIds.push(item.id);
                if (!(item as any)?.loopCloneOf) {
                    moveIds.push(item.id);
                }
            });
        });
        const moveSet = new Set(moveIds);
        const positions = new Map<string, { start: number; end: number; rowIndex: number; action: TimelineAction }>();
        let minStart = Number.POSITIVE_INFINITY;
        let minRow = Number.POSITIVE_INFINITY;
        let maxRow = Number.NEGATIVE_INFINITY;
        let anchorRowIndex = -1;
        let anchorStart = 0;
        timelineEditorData.forEach((row, rowIndex) => {
            row.actions.forEach((item) => {
                if (!moveSet.has(item.id)) return;
                positions.set(item.id, {
                    start: item.start,
                    end: item.end,
                    rowIndex,
                    action: { ...item },
                });
                minStart = Math.min(minStart, item.start);
                minRow = Math.min(minRow, rowIndex);
                maxRow = Math.max(maxRow, rowIndex);
                if (item.id === baseActionId) {
                    anchorRowIndex = rowIndex;
                    anchorStart = item.start;
                }
            });
        });
        if (!positions.size || anchorRowIndex < 0) return;
        if (event.currentTarget.setPointerCapture) {
            event.currentTarget.setPointerCapture(event.pointerId);
        }
        dragActionRef.current = {
            actionId: baseActionId,
            pointerId: event.pointerId,
            startX: event.clientX,
            startTime: anchorStart,
            startRowIndex: anchorRowIndex,
            selectedIds,
            moveIds,
            positions,
            minStart: Number.isFinite(minStart) ? minStart : 0,
            minRow: Number.isFinite(minRow) ? minRow : 0,
            maxRow: Number.isFinite(maxRow) ? maxRow : anchorRowIndex,
            currentDeltaTime: 0,
            currentRowDelta: 0,
        };
        setDraggingActionId(baseActionId);
    }, [findActionById, pushTimelineHistory, setSelectionFromIds, timelineEditorData]);

    const removeTimelineActions = useCallback((actionIds: string[]) => {
        if (!actionIds.length) return;
        pushTimelineHistory();
        const idSet = new Set<string>();
        actionIds.forEach((id) => {
            const action = findActionById(id);
            const baseId = (action as any)?.loopCloneOf as string | undefined;
            idSet.add(baseId ?? id);
        });
        setSelectedActionId(null);
        setSelectedActionIds([]);
        setTimelineEditorData((prev) => {
            const next = prev.map((row) => ({
                ...row,
                actions: row.actions.filter((action) => {
                    const baseId = (action as any)?.loopCloneOf as string | undefined;
                    return !idSet.has(action.id) && !idSet.has(baseId ?? "");
                }),
            }));
            const normalized = applyAutoClipLoops(resolveTimelineOverlaps(next));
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
        if (timelineLastActionIdRef.current && idSet.has(timelineLastActionIdRef.current)) {
            timelineLastActionIdRef.current = null;
            timelineLastMarkerTimeRef.current = null;
        }
    }, [applyActionSelection, applyAutoClipLoops, findActionById, pushTimelineHistory, resolveTimelineOverlaps]);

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
    }, [isRecordPointEffect, timelineAutomationById, timelineEditorData]);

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
                const rawStart = Math.max(0, Math.round((item.action.start + timeOffset) * 1000) / 1000);
                const rawEnd = Math.max(rawStart, Math.round((rawStart + duration) * 1000) / 1000);
                const shouldSnap = !isAudioClipEffect(item.action.effectId);
                const newStart = shouldSnap ? snapTimelineTime(rawStart, false) : rawStart;
                const snappedEnd = shouldSnap ? snapTimelineTime(rawEnd, false) : rawEnd;
                const newEnd = snappedEnd <= newStart
                    ? Math.max(newStart + timelinePointDuration, newStart + 0.001)
                    : snappedEnd;
                const targetRow = Math.max(0, Math.min(next.length - 1, item.rowIndex + rowOffset));
                const newAction: TimelineAction = applyPointEffect({
                    ...item.action,
                    id: newActionId,
                    start: newStart,
                    end: newEnd,
                });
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
            const normalized = applyAutoClipLoops(resolveTimelineOverlaps(next));
            return applyActionSelection(normalized, new Set(newActionIds));
        });
        setSelectedActionIds(newActionIds);
        setSelectedActionId(newActionIds[0] ?? null);
        setTimelineAutomationById((prev) => ({ ...prev, ...newAutomation }));
        timelineRecordsRef.current = [...timelineRecordsRef.current, ...newRecords].sort((a, b) => a.time - b.time);
    }, [
        applyActionSelection,
        applyAutoClipLoops,
        isAudioClipEffect,
        pushTimelineHistory,
        resolveTimelineOverlaps,
        snapTimelineTime,
        timelinePointDuration,
    ]);

    const renderTimelineAction = useCallback((action: TimelineAction) => {
        const isSelected = Boolean((action as any).selected);
        if ((action as any).loopCloneOf) {
            const originalId = (action as any).loopCloneOf as string;
            const points = timelineAutomationById[originalId] ?? [
                { id: `${originalId}-start`, x: 0, y: 1 },
                { id: `${originalId}-end`, x: 1, y: 1 },
            ];
            return (
                <div className="h-full w-full opacity-30">
                    <AutomationClipAction
                        actionId={action.id}
                        points={points}
                        snapStep={0.01}
                        gridDivisions={12}
                        onChangePoints={() => {}}
                        onGrab={() => {}}
                        onSelect={() => {}}
                    />
                </div>
            );
        }
        if (action.effectId === audioClipEffectId) {
            const clip = (action as any)?.clip as {
                title?: string | null;
                bpm?: number | null;
                waveformBins?: AudioWaveBin[] | null;
                binDurationSeconds?: number | null;
                beatOffsetSeconds?: number | null;
            } | null;
            return (
                <AudioWaveformClip
                    bins={audioClipWaveformBins[action.id] ?? clip?.waveformBins ?? null}
                    title={clip?.title ?? null}
                    bpm={clip?.bpm ?? null}
                    binDurationSeconds={clip?.binDurationSeconds ?? null}
                    beatOffsetSeconds={clip?.beatOffsetSeconds ?? null}
                />
            );
        }
        if (!isRecordPointEffect(action.effectId)) return null;
        if (action.effectId === recordPointDotEffectId) {
            return (
                <div
                    className={`timeline-record-point cursor-pointer relative -left-1/4`}
                    title="Double Click for expand"
                >
                    <span className={`timeline-record-point-diamond min-w-3 min-h-3 w-3 h-3 border-transparent ${isSelected ? "bg-transparent" : "bg-white"}`} />
                </div>
            );
        }
        const duration = Math.max(0, action.end - action.start);
        const stepTime = timelineScale / timelineScaleSplitCount;
        const snapStep = Math.min(1, stepTime / Math.max(duration, 0.001));
        const scaleUnits = Math.max(1, Math.ceil(duration / timelineScale));
        const gridDivisions = scaleUnits * timelineScaleSplitCount;
        const points = timelineAutomationById[action.id] ?? [
            { id: `${action.id}-start`, x: 0, y: 1 },
            { id: `${action.id}-end`, x: 1, y: 1 },
        ];
        return (
            <AutomationClipAction
                actionId={action.id}
                points={points}
                snapStep={snapStep}
                gridDivisions={gridDivisions}
                highlight={isSelected}
                onChangePoints={(actionId, next) => {
                    setTimelineAutomationById((prev) => ({ ...prev, [actionId]: next }));
                }}
                onGrab={handleGrabPointerDown}
                onSelect={handleActionSelect}
            />
        );
    }, [
        audioClipEffectId,
        audioClipWaveformBins,
        handleActionSelect,
        handleGrabPointerDown,
        isRecordPointEffect,
        recordPointDotEffectId,
        setTimelineAutomationById,
        timelineAutomationById,
        timelineScale,
        timelineScaleSplitCount,
    ]);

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
        (time: number, snapshot?: TimelineCueSnapshot | null, sourceCueId?: string) => {
            const heldCueId = heldCueIdRef.current;
            if (heldCueId && sourceCueId !== heldCueId) return;
            const records = snapshot?.records ?? timelineRecordsRef.current;
            if (!records.length) return;
            let actions: TimelineAction[];
            if (snapshot?.actions) {
                actions = snapshot.actions
                    .filter((action) => isRecordPointEffect(action.effectId))
                    .sort((a, b) => a.start - b.start);
            } else {
                const cachedActions = actionsCacheRef.current.get(timelineEditorData as object);
                if (cachedActions) {
                    actions = cachedActions;
                } else {
                    actions = timelineEditorData
                        .flatMap((row) => row.actions ?? [])
                        .filter((action) => isRecordPointEffect(action.effectId))
                        .sort((a, b) => a.start - b.start);
                    actionsCacheRef.current.set(timelineEditorData as object, actions);
                }
            }
            if (!actions.length) return;
            const automation = snapshot?.automation ?? timelineAutomationById;
            let cachedRecords = recordIndexCacheRef.current.get(records as object);
            if (!cachedRecords) {
                const recordsByActionId = new Map<string, typeof records>();
                const keys = new Map<string, { deviceId: string; channelId: string }>();
                records.forEach((record) => {
                    const key = `${record.deviceId}::${record.channelId}`;
                    keys.set(key, { deviceId: record.deviceId, channelId: record.channelId });
                    const list = recordsByActionId.get(record.actionId) ?? [];
                    list.push(record);
                    recordsByActionId.set(record.actionId, list);
                });
                cachedRecords = { recordsByActionId, keys };
                recordIndexCacheRef.current.set(records as object, cachedRecords);
            }
            const { recordsByActionId, keys } = cachedRecords;
            const values = new Map<string, number>();
            actions.forEach((action) => {
                if (time < action.start) return;
                const recordId = (action as any)?.loopCloneOf ?? action.id;
                const entries = recordsByActionId.get(recordId);
                if (!entries || !entries.length) return;
                const duration = Math.max(action.end - action.start, 1e-4);
                const progress = Math.min(1, Math.max(0, (time - action.start) / duration));
                const curvePoints = automation[recordId] ?? [
                    { id: `${recordId}-start`, x: 0, y: 1 },
                    { id: `${recordId}-end`, x: 1, y: 1 },
                ];
                const curveValue = evaluateAutomationAt(curvePoints, progress);
                entries.forEach((entry) => {
                    const key = `${entry.deviceId}::${entry.channelId}`;
                    const target = entry.value;
                    const nextValue = Math.round(target * curveValue);
                    const prevValue = values.get(key) ?? 0;
                    values.set(key, Math.max(prevValue, nextValue));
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
        [
            evaluateAutomationAt,
            isRecordPointEffect,
            resolveChannelTargets,
            setDmxValue,
            timelineAutomationById,
            timelineEditorData,
        ],
    );
    const lastApplyStateRef = useRef<{ time: number; at: number } | null>(null);
    const applyTimelineStateAtThrottled = useCallback(
        (time: number, snapshot?: TimelineCueSnapshot | null, sourceCueId?: string, force = false) => {
            if (force || typeof performance === "undefined") {
                applyTimelineStateAt(time, snapshot, sourceCueId);
                if (typeof performance !== "undefined") {
                    lastApplyStateRef.current = { time, at: performance.now() };
                }
                return;
            }
            const now = performance.now();
            const last = lastApplyStateRef.current;
            const minDelta = 1 / 30;
            const minIntervalMs = 33;
            if (last) {
                const delta = Math.abs(time - last.time);
                if (delta < minDelta && now - last.at < minIntervalMs) {
                    return;
                }
            }
            lastApplyStateRef.current = { time, at: now };
            applyTimelineStateAt(time, snapshot, sourceCueId);
        },
        [applyTimelineStateAt],
    );

    const handleTimelineSeek = useCallback(
        (time: number) => {
            if (timelinePlayingRef.current) {
                pauseCenterTimeRef.current = time;
                timelinePlaybackTimeRef.current = time;
                timelineTimeRef.current = time;
                timelineRef.current?.pause?.();
                timelinePlayingRef.current = false;
                audioClipStartedRef.current = false;
                setIsPlaying(false);
                void pauseLightingAudio();
            }
            timelinePlaybackTimeRef.current = time;
            timelineTimeRef.current = time;
            recordBatchRef.current.time = null;
            if (timelinePlayingRef.current) {
                if (audioClipActionIdRef.current) {
                    const clipStart = audioClipStartRef.current || 0;
                    const rate = audioClipRateRef.current || 1;
                    const audioTime = Math.max(0, (time - clipStart) * rate);
                    void seekLightingAudio(audioTime);
                }
                applyTimelineStateAt(time, null);
            }
        },
        [applyTimelineStateAt, pauseLightingAudio, seekLightingAudio],
    );

    const handleTimelineScrub = useCallback((time: number) => {
        if (timelinePlayingRef.current) {
            pauseCenterTimeRef.current = time;
            timelineRef.current?.pause?.();
            timelinePlayingRef.current = false;
            audioClipStartedRef.current = false;
            setIsPlaying(false);
            void pauseLightingAudio();
        }
        timelinePlaybackTimeRef.current = time;
        timelineTimeRef.current = time;
        recordBatchRef.current.time = null;
    }, [pauseLightingAudio]);

    useEffect(() => () => {
        if (scrubRafRef.current !== null) {
            window.cancelAnimationFrame(scrubRafRef.current);
        }
    }, []);

    const captureTimelineCueSnapshot = useCallback((): TimelineCueSnapshot | null => {
        const actions = timelineEditorData
            .flatMap((row) => row.actions ?? [])
            .filter((action) => isRecordPointEffect(action.effectId))
            .map<SceneCueTimelineAction>((action) => ({
                id: action.id,
                start: action.start,
                end: action.end,
                effectId: action.effectId ?? recordPointEffectId,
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
                if (heldCueIdRef.current === cueId) {
                    heldCueIdRef.current = null;
                }
                onCueProgress?.(cueId, 0, false);
                return;
            }
            if (state.raf !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(state.raf);
            }
            cuePlaybackRef.current.delete(cueId);
            if (heldCueIdRef.current === cueId) {
                heldCueIdRef.current = null;
            }
            onCueProgress?.(cueId, 0, false);
        },
        [onCueProgress],
    );

    const stopAllCuePlayback = useCallback(() => {
        const cueIds = Array.from(cuePlaybackRef.current.keys());
        cueIds.forEach((cueId) => stopCuePlayback(cueId));
        heldCueIdRef.current = null;
    }, [stopCuePlayback]);

    const loadCueSnapshot = useCallback(
        (snapshot: TimelineCueSnapshot) => {
            const rawActions = Array.isArray(snapshot?.actions) ? snapshot.actions : [];
            if (!rawActions.length) return;
            pushTimelineHistory();
            const existingIds = new Set<string>();
            let maxNumericId = -1;
            timelineEditorData.forEach((row) => {
                row.actions.forEach((action) => {
                    existingIds.add(action.id);
                    const match = /^rec-(\d+)$/.exec(action.id);
                    if (!match) return;
                    const numeric = Number(match[1]);
                    if (Number.isFinite(numeric)) {
                        maxNumericId = Math.max(maxNumericId, numeric);
                    }
                });
            });
            if (maxNumericId >= 0) {
                timelineActionIdRef.current = Math.max(timelineActionIdRef.current, maxNumericId + 1);
            }
            const actionIdMap = new Map<string, string>();
            const mapped = rawActions
                .map((action) => {
                    let nextId = `rec-${timelineActionIdRef.current++}`;
                    while (existingIds.has(nextId)) {
                        nextId = `rec-${timelineActionIdRef.current++}`;
                    }
                    existingIds.add(nextId);
                    actionIdMap.set(action.id, nextId);
                    const nextAction: TimelineAction = {
                        id: nextId,
                        start: action.start,
                        end: action.end,
                        effectId: action.effectId ?? recordPointEffectId,
                        movable: true,
                        flexible: true,
                        minStart: 0,
                    };
                    return {
                        sourceId: action.id,
                        action: applyPointEffect(nextAction),
                    };
                })
                .sort((a, b) => a.action.start - b.action.start);
            const nextAutomation: Record<string, AutomationPoint[]> = {};
            mapped.forEach(({ sourceId, action }) => {
                const points = snapshot?.automation?.[sourceId] ?? [
                    { id: `${action.id}-start`, x: 0, y: 1 },
                    { id: `${action.id}-end`, x: 1, y: 1 },
                ];
                nextAutomation[action.id] = points.map((pt) => ({ ...pt }));
            });
            setTimelineAutomationById((prev) => ({ ...prev, ...nextAutomation }));
            setTimelineEditorData((prev) => {
                const rows: TimelineRow[] = prev.map((row) => ({
                    ...row,
                    actions: row.actions.map((action) => ({ ...action })),
                }));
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
                    rows.push({ id: `record-${timelineRowIdRef.current++}`, actions: [action] });
                };
                mapped.forEach(({ action }) => placeAction(action));
                const normalized = ensureTrailingEmptyRow(rows);
                return applyActionSelection(normalized, new Set(selectedActionIdsRef.current));
            });
            const mappedRecords = (snapshot?.records ?? [])
                .map((record) => {
                    const mappedId = actionIdMap.get(record.actionId);
                    if (!mappedId) return null;
                    return { ...record, actionId: mappedId };
                })
                .filter((record): record is { time: number; deviceId: string; channelId: string; value: number; actionId: string } => Boolean(record));
            timelineRecordsRef.current = [...timelineRecordsRef.current, ...mappedRecords].sort((a, b) => a.time - b.time);
            const nextMarkerTimes = new Map(timelineMarkerTimeByIdRef.current);
            mapped.forEach(({ action }) => {
                nextMarkerTimes.set(action.id, Math.round(action.start * 1000) / 1000);
            });
            timelineMarkerTimeByIdRef.current = nextMarkerTimes;
            timelineLastActionIdRef.current = null;
            timelineLastMarkerTimeRef.current = null;
        },
        [applyActionSelection, applyPointEffect, ensureTrailingEmptyRow, pushTimelineHistory, timelineEditorData],
    );

    const cueKeyDown = useCallback(
        (cueId: string, snapshot: TimelineCueSnapshot) => {
            stopCuePlayback(cueId);
            heldCueIdRef.current = cueId;
            applyTimelineStateAt(0, snapshot, cueId);
            onCueProgress?.(cueId, 0, false);
        },
        [applyTimelineStateAt, onCueProgress, stopCuePlayback],
    );

    const cueKeyUp = useCallback(
        (cueId: string, snapshot: TimelineCueSnapshot) => {
            if (heldCueIdRef.current === cueId) {
                heldCueIdRef.current = null;
            }
            stopCuePlayback(cueId);
            const duration = Math.max(0, Number(snapshot.endTime) || 0);
            if (duration <= 0) {
                applyTimelineStateAt(0, snapshot, cueId);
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
                const loop = Boolean(state.snapshot.loop);
                if (!loop && elapsed >= duration) {
                    applyTimelineStateAt(duration, snapshot, cueId);
                    onCueProgress?.(cueId, 1, true);
                    stopCuePlayback(cueId);
                    return;
                }
                const nextTime = loop && duration > 0 ? elapsed % duration : Math.min(duration, elapsed);
                const progress = duration > 0 ? Math.min(1, nextTime / duration) : 1;
                applyTimelineStateAt(nextTime, snapshot, cueId);
                onCueProgress?.(cueId, progress, true);
                state.raf = requestAnimationFrame(step);
            };
            state.raf = requestAnimationFrame(step);
        },
        [applyTimelineStateAt, onCueProgress, stopCuePlayback],
    );

    const setCueLoop = useCallback((cueId: string, loop: boolean) => {
        const state = cuePlaybackRef.current.get(cueId);
        if (!state) return;
        state.snapshot = { ...state.snapshot, loop };
    }, []);

    const handleTimelineActionMoveStart = useCallback(
        ({ action }: { action: TimelineAction; row: TimelineRow }) => {
            if (!isRecordPointEffect(action.effectId)) return;
            pushTimelineHistory();
        },
        [isRecordPointEffect, pushTimelineHistory],
    );

    const handleTimelineActionMoveEnd = useCallback(
        ({ action, start }: { action: TimelineAction; row: TimelineRow; start: number; end: number }) => {
            if (!isRecordPointEffect(action.effectId)) return;
            const prevTime = timelineMarkerTimeByIdRef.current.get(action.id);
            if (prevTime === undefined) return;
            const free = shiftHeldRef.current;
            const nextTime = snapTimelineTime(start, free);
            const duration = Math.max(0, action.end - action.start);
            const nextEnd = nextTime + duration;
            setTimelineEditorData((prev) => {
                let changed = false;
                const next = prev.map((row) => {
                    let rowChanged = false;
                    const actions = row.actions.map((item) => {
                        if (item.id !== action.id) return item;
                        if (item.start === nextTime && item.end === nextEnd) return item;
                        rowChanged = true;
                        changed = true;
                        return applyPointEffect({ ...item, start: nextTime, end: nextEnd });
                    });
                    if (!rowChanged) return row;
                    return { ...row, actions: actions.sort((a, b) => a.start - b.start) };
                });
                if (!changed) return prev;
                const normalized = applyAutoClipLoops(resolveTimelineOverlaps(next));
                return applyActionSelection(normalized, new Set(selectedActionIdsRef.current));
            });
            timelineMarkerTimeByIdRef.current.set(action.id, nextTime);
            if (timelineLastActionIdRef.current === action.id) {
                timelineLastMarkerTimeRef.current = nextTime;
            }
            timelineRecordsRef.current = timelineRecordsRef.current
                .map((record) => (record.actionId === action.id ? { ...record, time: nextTime } : record))
                .sort((a, b) => a.time - b.time);
        },
        [applyActionSelection, applyAutoClipLoops, applyPointEffect, isRecordPointEffect, resolveTimelineOverlaps, snapTimelineTime],
    );

    const handleTimelineActionResizeStart = useCallback(
        ({ action }: { action: TimelineAction; row: TimelineRow; dir: "right" | "left" }) => {
            if (!isRecordPointEffect(action.effectId)) return;
            pushTimelineHistory();
        },
        [isRecordPointEffect, pushTimelineHistory],
    );

    const handleTimelineActionResizeEnd = useCallback(
        ({ action, start }: { action: TimelineAction; row: TimelineRow; start: number; end: number }) => {
            if (!isRecordPointEffect(action.effectId)) return;
            const prevTime = timelineMarkerTimeByIdRef.current.get(action.id);
            if (prevTime === undefined) return;
            const free = shiftHeldRef.current;
            const nextTime = snapTimelineTime(start, free);
            let nextEnd = action.end <= nextTime ? nextTime + 0.001 : action.end;
            const nextDuration = Math.max(0, nextEnd - nextTime);
            if (nextDuration <= timelinePointThreshold) {
                nextEnd = nextTime + timelinePointDuration;
            }
            setTimelineEditorData((prev) => {
                let changed = false;
                const next = prev.map((row) => {
                    let rowChanged = false;
                    const actions = row.actions.map((item) => {
                        if (item.id !== action.id) return item;
                        if (item.start === nextTime && item.end === nextEnd) return item;
                        rowChanged = true;
                        changed = true;
                        return applyPointEffect({ ...item, start: nextTime, end: nextEnd });
                    });
                    if (!rowChanged) return row;
                    return { ...row, actions: actions.sort((a, b) => a.start - b.start) };
                });
                if (!changed) return prev;
                const normalized = applyAutoClipLoops(resolveTimelineOverlaps(next));
                return applyActionSelection(normalized, new Set(selectedActionIdsRef.current));
            });
            if (nextTime === prevTime) return;
            timelineMarkerTimeByIdRef.current.set(action.id, nextTime);
            if (timelineLastActionIdRef.current === action.id) {
                timelineLastMarkerTimeRef.current = nextTime;
            }
            timelineRecordsRef.current = timelineRecordsRef.current
                .map((record) => (record.actionId === action.id ? { ...record, time: nextTime } : record))
                .sort((a, b) => a.time - b.time);
        },
        [
            applyActionSelection,
            applyAutoClipLoops,
            applyPointEffect,
            isRecordPointEffect,
            resolveTimelineOverlaps,
            snapTimelineTime,
            timelinePointDuration,
            timelinePointThreshold,
        ],
    );

    const handleTimelineDataChange = useCallback((nextData: TimelineRow[]) => {
        const normalized = resolveTimelineOverlaps(nextData);
        const prevActions = new Map<string, TimelineAction>();
        timelineEditorData.forEach((row) => {
            row.actions.forEach((action) => {
                prevActions.set(action.id, action);
            });
        });
        const snapped = shiftHeldRef.current
            ? normalized
            : normalized.map((row) => ({
                ...row,
                actions: row.actions.map((action) => {
                    const prev = prevActions.get(action.id);
                    if (isAudioClipEffect(action.effectId)) {
                        return prev ? { ...prev } : action;
                    }
                    let next = { ...action };
                    if (!prev) {
                        const start = snapTimelineTime(action.start, false);
                        const end = snapTimelineTime(action.end, false);
                        const duration = Math.max(0, end - start);
                        next.start = start;
                        next.end = duration <= timelinePointThreshold
                            ? start + timelinePointDuration
                            : Math.max(end, start + 0.001);
                        return applyPointEffect(next);
                    }
                    const prevDuration = prev.end - prev.start;
                    const nextDuration = action.end - action.start;
                    const moved = Math.abs(nextDuration - prevDuration) < 1e-6
                        && Math.abs(action.start - prev.start) > 1e-6
                        && Math.abs(action.end - prev.end) > 1e-6;
                    if (moved) {
                        const snappedStart = snapTimelineTime(action.start, false);
                        const duration = Math.max(0, prevDuration);
                        next.start = snappedStart;
                        next.end = duration <= timelinePointThreshold
                            ? snappedStart + timelinePointDuration
                            : Math.max(snappedStart + prevDuration, snappedStart + 0.001);
                        return applyPointEffect(next);
                    }
                    if (Math.abs(action.start - prev.start) > 1e-6) {
                        const snappedStart = snapTimelineTime(action.start, false);
                        next.start = snappedStart;
                    }
                    if (Math.abs(action.end - prev.end) > 1e-6) {
                        const snappedEnd = snapTimelineTime(action.end, false);
                        const duration = Math.max(0, snappedEnd - next.start);
                        next.end = duration <= timelinePointThreshold
                            ? next.start + timelinePointDuration
                            : Math.max(snappedEnd, next.start + 0.001);
                    }
                    return applyPointEffect(next);
                }),
            }));
        const existingIds = new Set<string>();
        snapped.forEach((row) => {
            row.actions.forEach((action) => existingIds.add(action.id));
        });
        const prevSelected = selectedActionIdsRef.current;
        const nextSelected = prevSelected.filter((id) => existingIds.has(id));
        if (nextSelected.length !== prevSelected.length) {
            setSelectedActionIds(nextSelected);
            setSelectedActionId(nextSelected[0] ?? null);
        }
        setTimelineEditorData(
            applyActionSelection(applyAutoClipLoops(resolveTimelineOverlaps(snapped)), new Set(nextSelected)),
        );
        const nextMap = new Map<string, number>();
        snapped.forEach((row) => {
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
    }, [
        applyActionSelection,
        applyAutoClipLoops,
        applyPointEffect,
        isAudioClipEffect,
        resolveTimelineOverlaps,
        snapTimelineTime,
        timelineEditorData,
        timelinePointDuration,
        timelinePointThreshold,
    ]);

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
            const normalized = applyAutoClipLoops(resolveTimelineOverlaps(next));
            return applyActionSelection(normalized, new Set(selectedActionIdsRef.current));
        });
    }, [applyActionSelection, applyAutoClipLoops, resolveTimelineOverlaps, selectedActionId]);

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
        const applyDragUpdate = () => {
            const drag = dragActionRef.current;
            if (!drag) return;
            setTimelineEditorData((prev) => {
                const selectedSet = new Set(drag.selectedIds);
                const next = prev.map((row) => ({
                    ...row,
                    actions: row.actions.filter((item) => !selectedSet.has(item.id)),
                }));
                const maxRowIndex = next.length - 1;
                drag.moveIds.forEach((id) => {
                    const info = drag.positions.get(id);
                    if (!info) return;
                    const duration = info.end - info.start;
                    const nextStart = Math.max(
                        0,
                        Math.round((info.start + drag.currentDeltaTime) * 1000) / 1000,
                    );
                    const nextEnd = nextStart + duration;
                    const targetRow = Math.max(0, Math.min(maxRowIndex, info.rowIndex + drag.currentRowDelta));
                    const updatedAction: TimelineAction = applyPointEffect({
                        ...info.action,
                        start: nextStart,
                        end: nextEnd,
                    });
                    next[targetRow].actions = [...next[targetRow].actions, updatedAction].sort((a, b) => a.start - b.start);
                });
                const normalized = applyAutoClipLoops(resolveTimelineOverlaps(next));
                return applyActionSelection(normalized, new Set(drag.moveIds));
            });
        };
        const handleMove = (event: PointerEvent) => {
            const drag = dragActionRef.current;
            if (!drag || event.pointerId !== drag.pointerId) return;
            const deltaX = event.clientX - drag.startX;
            const rawStart = drag.startTime + (deltaX / timelineScaleWidth) * timelineScale;
            const snappedStart = snapTimelineTime(rawStart, shiftHeldRef.current);
            let deltaTime = snappedStart - drag.startTime;
            if (drag.minStart + deltaTime < 0) {
                deltaTime = -drag.minStart;
            }
            let nextRowIndex = drag.startRowIndex;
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
            const maxIndex = timelineEditorData.length - 1;
            let rowDelta = nextRowIndex - drag.startRowIndex;
            if (drag.minRow + rowDelta < 0) {
                rowDelta = -drag.minRow;
            }
            if (drag.maxRow + rowDelta > maxIndex) {
                rowDelta = maxIndex - drag.maxRow;
            }
            if (deltaTime === drag.currentDeltaTime && rowDelta === drag.currentRowDelta) return;
            drag.currentDeltaTime = deltaTime;
            drag.currentRowDelta = rowDelta;
            if (dragRafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(dragRafRef.current);
            }
            if (typeof requestAnimationFrame !== "undefined") {
                dragRafRef.current = requestAnimationFrame(() => {
                    dragRafRef.current = null;
                    applyDragUpdate();
                });
            } else {
                applyDragUpdate();
            }
        };
        const handleUp = (event: PointerEvent) => {
            const drag = dragActionRef.current;
            if (!drag || event.pointerId !== drag.pointerId) return;
            if (dragRafRef.current !== null && typeof cancelAnimationFrame !== "undefined") {
                cancelAnimationFrame(dragRafRef.current);
                dragRafRef.current = null;
                applyDragUpdate();
            }
            const selectedSet = new Set(drag.moveIds);
            const updatedTimes = new Map<string, number>();
            drag.moveIds.forEach((id) => {
                const info = drag.positions.get(id);
                if (!info) return;
                const markerTime = Math.round((info.start + drag.currentDeltaTime) * 1000) / 1000;
                updatedTimes.set(id, markerTime);
                timelineMarkerTimeByIdRef.current.set(id, markerTime);
                if (timelineLastActionIdRef.current === id) {
                    timelineLastMarkerTimeRef.current = markerTime;
                }
            });
            timelineRecordsRef.current = timelineRecordsRef.current
                .map((record) => {
                    if (!selectedSet.has(record.actionId)) return record;
                    const markerTime = updatedTimes.get(record.actionId);
                    if (markerTime === undefined) return record;
                    return { ...record, time: markerTime };
                })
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
    }, [
        applyActionSelection,
        applyAutoClipLoops,
        applyPointEffect,
        draggingActionId,
        resolveTimelineOverlaps,
        snapTimelineTime,
        timelineEditorData.length,
        timelineRowHeight,
        timelineScale,
        timelineScaleWidth,
    ]);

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
        const editArea = timelineRef.current?.target?.querySelector(".timeline-editor-edit-area") as HTMLElement | null;
        const scrollTarget = timelineRef.current?.target as HTMLElement | null;
        if (!editArea || !scrollTarget) return;

        const handlePointerDown = (event: PointerEvent) => {
            if (event.button !== 0) return;
            if (event.altKey || event.metaKey) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest(".timeline-editor-action")) return;
            if (target?.closest(".timeline-editor-action-left-stretch")
                || target?.closest(".timeline-editor-action-right-stretch")) {
                return;
            }
            event.preventDefault();
            timelinePanRef.current = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                startScrollLeft: scrollTarget.scrollLeft,
                startScrollTop: scrollTarget.scrollTop,
            };
            if (editArea.setPointerCapture) {
                editArea.setPointerCapture(event.pointerId);
            }

            const handleMove = (moveEvent: PointerEvent) => {
                const pan = timelinePanRef.current;
                if (!pan || moveEvent.pointerId !== pan.pointerId) return;
                const dx = moveEvent.clientX - pan.startX;
                const dy = moveEvent.clientY - pan.startY;
                const nextLeft = Math.max(0, pan.startScrollLeft - dx);
                const nextTop = Math.max(0, pan.startScrollTop - dy);
                scrollTarget.scrollLeft = nextLeft;
                scrollTarget.scrollTop = nextTop;
                timelineScrollLeftRef.current = nextLeft;
                timelineScrollTopRef.current = nextTop;
            };

            const handleUp = (upEvent: PointerEvent) => {
                const pan = timelinePanRef.current;
                if (!pan || upEvent.pointerId !== pan.pointerId) return;
                timelinePanRef.current = null;
                window.removeEventListener("pointermove", handleMove);
                window.removeEventListener("pointerup", handleUp);
                window.removeEventListener("pointercancel", handleUp);
            };

            window.addEventListener("pointermove", handleMove);
            window.addEventListener("pointerup", handleUp);
            window.addEventListener("pointercancel", handleUp);
        };

        editArea.addEventListener("pointerdown", handlePointerDown);
        return () => {
            editArea.removeEventListener("pointerdown", handlePointerDown);
        };
    }, []);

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
            const hasAction = actionId ? timelineMarkerTimeByIdRef.current.has(actionId) : false;
            if (!hasAction) {
                actionId = null;
                timelineLastActionIdRef.current = null;
            }
            if (timelineLastMarkerTimeRef.current !== markerTime || !actionId) {
                actionId = `rec-${timelineActionIdRef.current++}`;
                timelineLastMarkerTimeRef.current = markerTime;
                timelineLastActionIdRef.current = actionId;
                const markerDuration = timelinePointDuration;
                const action: TimelineAction = applyPointEffect({
                    id: actionId,
                    start: markerTime,
                    end: markerTime + markerDuration,
                    effectId: recordPointDotEffectId,
                    movable: true,
                    flexible: false,
                    minStart: 0,
                });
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
                    const normalized = applyAutoClipLoops(resolveTimelineOverlaps(next));
                    return applyActionSelection(normalized, new Set(selectedActionIdsRef.current));
                });
            }
            const entry = { time: markerTime, deviceId: device, channelId: id, value, actionId };
            const filtered = timelineRecordsRef.current.filter(
                (record) =>
                    record.actionId !== actionId
                    || record.deviceId !== device
                    || record.channelId !== id,
            );
            timelineRecordsRef.current = [...filtered, entry].sort((a, b) => a.time - b.time);
            centerTimelineOnTime(markerTime);
            if (onTimelineActiveChannelsChange) {
                const map = buildActiveChannelMap([actionId]);
                onTimelineActiveChannelsChange(map);
            }
        },
        [
            applyActionSelection,
            applyAutoClipLoops,
            applyPointEffect,
            buildActiveChannelMap,
            centerTimelineOnTime,
            clampByte,
            onTimelineActiveChannelsChange,
            recordPointDotEffectId,
            resolveTimelineOverlaps,
            timelinePointDuration,
        ],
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
            setCueLoop,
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
        setCueLoop,
        stopAllCuePlayback,
        stopCuePlayback,
    ]);

    useEffect(() => {
        const handleClearSelection = () => {
            setSelectedActionId(null);
            setSelectedActionIds([]);
            setTimelineEditorData((prev) => applyActionSelection(prev, new Set()));
            notifyAutoClipSelection([]);
        };
        window.addEventListener("nevealdj:lighting:clear-timeline-selection", handleClearSelection as EventListener);
        return () => {
            window.removeEventListener("nevealdj:lighting:clear-timeline-selection", handleClearSelection as EventListener);
        };
    }, [applyActionSelection, notifyAutoClipSelection, setTimelineEditorData]);

    useEffect(() => {
        const handleUpdateAutoClip = (event: Event) => {
            const detail = (event as CustomEvent)?.detail;
            const actionId = typeof detail?.actionId === "string" ? detail.actionId : null;
            const points = Array.isArray(detail?.points) ? detail.points : null;
            if (!actionId || !points) return;
            setTimelineAutomationById((prev) => ({ ...prev, [actionId]: points }));
        };
        window.addEventListener("nevealdj:lighting:update-autoclip", handleUpdateAutoClip as EventListener);
        return () => {
            window.removeEventListener("nevealdj:lighting:update-autoclip", handleUpdateAutoClip as EventListener);
        };
    }, [setTimelineAutomationById]);

    useEffect(() => {
        const handleUpdateLoop = (event: Event) => {
            const detail = (event as CustomEvent)?.detail;
            const actionId = typeof detail?.actionId === "string" ? detail.actionId : null;
            const loopCount = Number.isFinite(Number(detail?.loopCount))
                ? Math.max(1, Math.min(16, Math.floor(Number(detail.loopCount))))
                : 1;
            if (!actionId) return;
            setAutoClipLoopById((prev) => ({ ...prev, [actionId]: loopCount }));
        };
        window.addEventListener("nevealdj:lighting:update-autoclip-loop", handleUpdateLoop as EventListener);
        return () => {
            window.removeEventListener("nevealdj:lighting:update-autoclip-loop", handleUpdateLoop as EventListener);
        };
    }, []);

    useEffect(() => {
        setTimelineEditorData((prev) => applyAutoClipLoops(prev));
    }, [applyAutoClipLoops, setTimelineEditorData]);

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

    const toggleTimelinePlayback = useCallback(async () => {
        const timeline = timelineRef.current;
        if (!timeline) return;
        if (timelineRecordingRef.current) {
            stopTimelineRecording();
        }
        if (timelinePlayingRef.current) {
            timeline.pause();
            setIsPlaying(false);
            audioClipStartedRef.current = false;
            void pauseLightingAudio();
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
        applyTimelineStateAtThrottled(effectiveStart, null, undefined, true);
        timelinePlaybackTimeRef.current = effectiveStart;
        timelineTimeRef.current = effectiveStart;
        timeline.setPlayRate?.(1);
        const startTimeline = () => {
            const started = timeline.play({ autoEnd: false });
            if (started) {
                timelinePlayingRef.current = true;
                setIsPlaying(true);
            }
        };
        if (audioClipActionIdRef.current) {
            const clipStart = audioClipStartRef.current || 0;
            const rate = audioClipRateRef.current || 1;
            if (effectiveStart >= clipStart) {
                const audioTime = Math.max(0, (effectiveStart - clipStart) * rate);
                audioClipStartedRef.current = true;
                startTimeline();
                void playLightingAudio(audioTime).then(() => {
                    if (!timelinePlayingRef.current) return;
                    const currentTime = Number(timelineRef.current?.getTime?.() ?? effectiveStart);
                    const syncTime = Math.max(0, (currentTime - clipStart) * rate);
                    void seekLightingAudio(syncTime);
                });
            } else {
                audioClipStartedRef.current = false;
                void pauseLightingAudio();
                startTimeline();
            }
            return;
        }
        startTimeline();
    }, [
        applyTimelineStateAtThrottled,
        pauseLightingAudio,
        playLightingAudio,
        seekLightingAudio,
        stopTimelineRecording,
        timelineEditorData,
    ]);

    useEffect(() => {
        let rafId: number | null = null;
        let attachedListener: TimelineState["listener"] | null = null;
        const handleTick = ({ time }: { time: number }) => {
            if (!timelinePlayingRef.current) return;
            if (audioClipActionIdRef.current) {
                const clipStart = audioClipStartRef.current || 0;
                const rate = audioClipRateRef.current || 1;
                if (!audioClipStartedRef.current && time >= clipStart) {
                    const audioTime = Math.max(0, (time - clipStart) * rate);
                    audioClipStartedRef.current = true;
                    void playLightingAudio(audioTime);
                } else if (audioClipStartedRef.current && time < clipStart) {
                    audioClipStartedRef.current = false;
                    void pauseLightingAudio();
                }
            }
            const lastTime = timelinePlaybackTimeRef.current;
            if (time === lastTime) return;
            if (!timelineRecordsRef.current.length) {
                timelinePlaybackTimeRef.current = time;
                timelineTimeRef.current = time;
                recordBatchRef.current.time = null;
                return;
            }
            if (time < lastTime) {
                timelinePlaybackTimeRef.current = time;
            }
            applyTimelineStateAtThrottled(time, null);
            timelinePlaybackTimeRef.current = time;
            timelineTimeRef.current = time;
            recordBatchRef.current.time = null;
        };
        const handleSetTime = ({ time }: { time: number }) => {
            timelinePlaybackTimeRef.current = time;
            timelineTimeRef.current = time;
            recordBatchRef.current.time = null;
            if (!timelinePlayingRef.current) return;
            if (audioClipActionIdRef.current) {
                const clipStart = audioClipStartRef.current || 0;
                const rate = audioClipRateRef.current || 1;
                if (time < clipStart) {
                    audioClipStartedRef.current = false;
                    void pauseLightingAudio();
                    return;
                }
                const audioTime = Math.max(0, (time - clipStart) * rate);
                if (!audioClipStartedRef.current) {
                    audioClipStartedRef.current = true;
                    void playLightingAudio(audioTime);
                    return;
                }
                void seekLightingAudio(audioTime);
            }
        };
        const handlePaused = () => {
            setIsPlaying(false);
            audioClipStartedRef.current = false;
            void pauseLightingAudio();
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
        const handleEnded = () => {
            setIsPlaying(false);
            audioClipStartedRef.current = false;
            void pauseLightingAudio();
        };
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
    }, [
        applyTimelineStateAtThrottled,
        pauseLightingAudio,
        seekLightingAudio,
        timelineScale,
        timelineScaleWidth,
        timelineStartLeft,
    ]);

    const formatTimelineTime = useCallback((seconds: number) => {
        const total = Math.max(0, Number(seconds) || 0);
        if (timelineMode === "tempo") {
            const barIndex = Math.max(0, Math.floor(total / Math.max(0.0001, timelineScale)));
            return String(barIndex + 1);
        }
        const whole = Math.floor(total);
        const mins = Math.floor(whole / 60);
        const secs = whole % 60;
        return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }, [timelineMode, timelineScale]);

    const resetTimelineContent = useCallback(() => {
        timelineRef.current?.pause?.();
        timelineRecordingRef.current = false;
        timelinePlayingRef.current = false;
        audioClipStartedRef.current = false;
        setIsPlaying(false);
        void clearLightingAudio();
        audioClipActionIdRef.current = null;
        audioClipBaseBpmRef.current = null;
        audioClipBaseDurationRef.current = null;
        audioClipRateRef.current = 1;
        audioClipStartRef.current = 0;
        timelineRecordsRef.current = [];
        timelineMarkerTimeByIdRef.current = new Map();
        timelineLastMarkerTimeRef.current = null;
        timelineLastActionIdRef.current = null;
        timelineActionIdRef.current = 0;
        timelineRowIdRef.current = 3;
        timelineHistoryRef.current = { past: [], future: [] };
        setSelectedActionId(null);
        setSelectedActionIds([]);
        setTimelineAutomationById({});
        setTimelineEditorData(() => ensureTrailingEmptyRow([]));
        setAudioClipWaveformBins({});
        audioClipBaseDurationRef.current = null;
        audioClipRateRef.current = 1;
        audioClipStartRef.current = 0;
        timelinePlaybackTimeRef.current = 0;
        timelineTimeRef.current = 0;
        timelineRef.current?.setTime?.(0);
    }, [
        clearLightingAudio,
        ensureTrailingEmptyRow,
        setAudioClipWaveformBins,
        setIsPlaying,
        setSelectedActionId,
        setSelectedActionIds,
        setTimelineAutomationById,
        setTimelineEditorData,
    ]);

    const clearTimelineForAudio = useCallback(() => {
        timelineRef.current?.pause?.();
        timelineRecordingRef.current = false;
        timelinePlayingRef.current = false;
        audioClipStartedRef.current = false;
        setIsPlaying(false);
        void clearLightingAudio();
        audioClipActionIdRef.current = null;
        audioClipBaseBpmRef.current = null;
        timelineRecordsRef.current = [];
        timelineMarkerTimeByIdRef.current = new Map();
        timelineLastMarkerTimeRef.current = null;
        timelineLastActionIdRef.current = null;
        timelineHistoryRef.current = { past: [], future: [] };
        setSelectedActionId(null);
        setSelectedActionIds([]);
        setTimelineAutomationById({});
        setAudioClipWaveformBins({});
        audioClipBaseDurationRef.current = null;
        audioClipRateRef.current = 1;
        setTimelineEditorData(() => ensureTrailingEmptyRow([]));
        timelinePlaybackTimeRef.current = 0;
        timelineTimeRef.current = 0;
        timelineRef.current?.setTime?.(0);
    }, [
        clearLightingAudio,
        ensureTrailingEmptyRow,
        setAudioClipWaveformBins,
        setIsPlaying,
        setSelectedActionId,
        setSelectedActionIds,
        setTimelineAutomationById,
        setTimelineEditorData,
    ]);

    const initialModeRef = useRef<"time" | "tempo">("time");
    const suppressModeResetRef = useRef(false);
    useEffect(() => {
        if (initialModeRef.current === timelineMode) return;
        initialModeRef.current = timelineMode;
        if (suppressModeResetRef.current) {
            suppressModeResetRef.current = false;
            return;
        }
        resetTimelineContent();
    }, [resetTimelineContent, timelineMode]);

    useEffect(() => {
        const handleLoadAudioClip = (event: Event) => {
            const detail = (event as CustomEvent)?.detail as AudioClipPayload | undefined;
            if (!detail?.path) return;
            const api = (window as any).nevealdj;
            const hasDetailWaveform =
                Array.isArray(detail.waveformBins) && detail.waveformBins.length > 0;
            const load = async () => {
                setIsAudioClipLoading(true);
                let clipId = "";
                let pendingPath = detail.path;
                let pendingDuration = detail.durationSeconds ?? null;
                let pendingBpm = detail.bpm ?? null;
                let pendingTitle = detail.title ?? null;
                const shouldGenerateWaveform = !waveformDisabled && !hasDetailWaveform && !!api?.generateTrackWaveform;
                try {
                    if (timelineMode !== "tempo") {
                        suppressModeResetRef.current = true;
                        setTimelineMode("tempo");
                    }
                    let metadata: any = null;
                    if (!waveformDisabled && (!hasDetailWaveform || !detail.durationSeconds || !detail.bpm)) {
                        if (api?.getTrackMetadata) {
                            const timeoutMs = 8000;
                            metadata = await Promise.race([
                                api.getTrackMetadata(detail.path),
                                new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs)),
                            ]);
                        }
                    }
                    const waveformBins = hasDetailWaveform ? detail.waveformBins : null;
                    const durationSeconds =
                        detail.durationSeconds ?? metadata?.durationSeconds ?? null;
                    const bpmValue =
                        detail.bpm ?? metadata?.bpm ?? null;
                    const title =
                        detail.title ??
                        metadata?.title ??
                        detail.path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") ??
                        "Audio";
                    pendingDuration = durationSeconds ?? pendingDuration;
                    pendingBpm = bpmValue ?? pendingBpm;
                    pendingTitle = title ?? pendingTitle;
                    if (typeof bpmValue === "number" && Number.isFinite(bpmValue) && bpmValue > 0) {
                        setTempoBpm(Math.max(1, Math.min(400, Math.round(bpmValue))));
                    }
                    audioClipBaseBpmRef.current =
                        typeof bpmValue === "number" && Number.isFinite(bpmValue) && bpmValue > 0
                            ? bpmValue
                            : tempoBpmSafe;
                    const duration = Math.max(1, Number(durationSeconds) || 1);
                    audioClipBaseDurationRef.current = pendingDuration ?? duration;
                    const clipAction: TimelineAction = {
                        id: `audio-${Date.now()}`,
                        start: 0,
                        end: duration,
                        effectId: audioClipEffectId,
                        movable: false,
                        flexible: false,
                        minStart: 0,
                    };
                    (clipAction as any).clip = {
                        path: detail.path,
                        title,
                        bpm: bpmValue,
                        durationSeconds: durationSeconds ?? duration,
                        waveformBins,
                        binDurationSeconds:
                            (detail as any)?.binDurationSeconds ??
                            (detail as any)?.bin_duration_seconds ??
                            null,
                        beatOffsetSeconds:
                            (detail as any)?.beatOffsetSeconds ??
                            (detail as any)?.beat_offset_seconds ??
                            null,
                    };
                    clipId = clipAction.id;
                    clearTimelineForAudio();
                    audioClipActionIdRef.current = clipAction.id;
                    audioClipOffsetSecondsRef.current = 0;
                    audioClipRateRef.current = 1;
                    audioClipStartRef.current = 0;
                    void loadLightingAudio(detail.path);
                    setAudioClipWaveformBins((prev) => ({
                        ...prev,
                        [clipAction.id]: waveformBins ?? null,
                    }));
                    setTimelineEditorData((prev) => {
                        const nextRow: TimelineRow = {
                            id: `audio-row-${timelineRowIdRef.current++}`,
                            actions: [clipAction],
                        };
                        return ensureTrailingEmptyRow([nextRow]);
                    });
                } catch (err) {
                    // ignore load errors for now
                } finally {
                    if (!shouldGenerateWaveform) {
                        setIsAudioClipLoading(false);
                    }
                }
                if (!clipId || !pendingPath) {
                    setIsAudioClipLoading(false);
                    return;
                }
                if (hasDetailWaveform) return;
                if (!api?.generateTrackWaveform) return;
                void (async () => {
                    try {
                        console.debug("[lighting] generating waveform", pendingPath);
                        let timeoutId: number | null = null;
                        timeoutId = window.setTimeout(() => {
                            console.warn("[lighting] waveform generation taking longer than expected", pendingPath);
                        }, 20000);
                        const waveform = await api.generateTrackWaveform(pendingPath);
                        if (timeoutId !== null) {
                            window.clearTimeout(timeoutId);
                        }
                        const nextBins = (waveform as any)?.bins ?? null;
                        const binDuration =
                            (waveform as any)?.binDurationSeconds ??
                            (waveform as any)?.bin_duration_seconds;
                        console.debug(
                            "[lighting] waveform meta",
                            Object.keys((waveform as any) ?? {}),
                            binDuration,
                        );
                        let offsetSeconds =
                            Array.isArray(nextBins) && Number.isFinite(binDuration)
                                ? deriveBeatOffsetSeconds(nextBins, Number(binDuration))
                                : 0;
                        if (timelineMode === "tempo") {
                            const bpmForSnap =
                                typeof pendingBpm === "number" && Number.isFinite(pendingBpm) && pendingBpm > 0
                                    ? pendingBpm
                                    : tempoBpmSafe;
                            const beatDuration = 60 / Math.max(1, bpmForSnap);
                            const barDuration = beatDuration * beatsPerBar;
                            if (Number.isFinite(barDuration) && barDuration > 0) {
                                offsetSeconds =
                                    Math.round(offsetSeconds / barDuration) * barDuration;
                            }
                        }
                        const bins = Array.isArray(nextBins) ? nextBins : null;
                        const derivedDuration =
                            Number.isFinite(binDuration) && Array.isArray(bins)
                                ? Math.max(1, Number(binDuration) * bins.length)
                                : null;
                        const rate = audioClipRateRef.current || 1;
                        const scaledDuration =
                            derivedDuration && Number.isFinite(derivedDuration)
                                ? Math.max(0.01, derivedDuration / rate)
                                : null;
                        console.debug(
                            "[lighting] waveform bins",
                            pendingPath,
                            Array.isArray(nextBins) ? nextBins.length : "none",
                        );
                        console.debug("[lighting] waveform duration", binDuration, derivedDuration);
                        if (!bins?.length) return;
                        audioClipOffsetSecondsRef.current = offsetSeconds;
                        if (derivedDuration) {
                            audioClipBaseDurationRef.current = derivedDuration;
                        }
                        const barDuration = Math.max(0.0001, timelineScale);
                        const targetBar = offsetSeconds <= 1e-3
                            ? 0
                            : Math.max(barDuration, Math.ceil(offsetSeconds / barDuration) * barDuration);
                        const clipStart = Math.max(0, targetBar - offsetSeconds);
                        audioClipStartRef.current = clipStart;
                        setAudioClipWaveformBins((prev) => ({
                            ...prev,
                            [clipId]: bins,
                        }));
                        setTimelineEditorData((prev) =>
                            prev.map((row) => ({
                                ...row,
                                actions: row.actions.map((action) => {
                                    if (action.id !== clipId) return action;
                                    const clip = (action as any).clip ?? {};
                                    const updated = {
                                        ...clip,
                                        waveformBins: bins,
                                        durationSeconds:
                                            scaledDuration ?? pendingDuration ?? clip.durationSeconds,
                                        beatOffsetSeconds: offsetSeconds,
                                        binDurationSeconds: Number.isFinite(binDuration)
                                            ? Number(binDuration)
                                            : clip.binDurationSeconds,
                                        bpm: pendingBpm ?? clip.bpm,
                                        title: pendingTitle ?? clip.title,
                                    };
                                    const nextStart = Math.max(0, clipStart);
                                    const nextEnd =
                                        scaledDuration && scaledDuration > 0
                                            ? Math.max(nextStart + 0.01, nextStart + scaledDuration)
                                            : action.end;
                                    if (nextStart !== action.start || nextEnd !== action.end) {
                                        return {
                                            ...action,
                                            start: nextStart,
                                            end: nextEnd,
                                            clip: updated,
                                        };
                                    }
                                    return { ...action, clip: updated };
                                }),
                            })),
                        );
                    } catch (err) {
                        console.error("[lighting] waveform generation failed", pendingPath, err);
                    } finally {
                        setIsAudioClipLoading(false);
                    }
                })();
            };
            load();
        };
        window.addEventListener("nevealdj:timeline:load-audio-clip", handleLoadAudioClip as EventListener);
        return () => {
            window.removeEventListener("nevealdj:timeline:load-audio-clip", handleLoadAudioClip as EventListener);
        };
    }, [
        audioClipEffectId,
        clearTimelineForAudio,
        ensureTrailingEmptyRow,
        isAudioClipEffect,
        loadLightingAudio,
        setTimelineEditorData,
        tempoBpmSafe,
        timelineScale,
    ]);

    useEffect(() => {
        const handlePause = () => {
            if (!timelinePlayingRef.current) return;
            timelineRef.current?.pause?.();
            timelinePlayingRef.current = false;
            setIsPlaying(false);
            void pauseLightingAudio();
        };
        window.addEventListener("nevealdj:timeline:pause", handlePause as EventListener);
        return () => {
            window.removeEventListener("nevealdj:timeline:pause", handlePause as EventListener);
        };
    }, [pauseLightingAudio]);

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

    const refreshTimelineLayout = useCallback(() => {
        pendingTimelineRestoreRef.current = {
            time: timelineTimeRef.current,
            left: timelineScrollLeftRef.current,
            top: timelineScrollTopRef.current,
        };
        setTimelineRenderKey((prev) => prev + 1);
    }, []);

    useEffect(() => {
        const pending = pendingTimelineRestoreRef.current;
        if (!pending) return;
        pendingTimelineRestoreRef.current = null;
        const restore = () => {
            timelineRef.current?.setTime?.(pending.time);
            timelineRef.current?.setScrollLeft?.(pending.left);
            timelineRef.current?.setScrollTop?.(pending.top);
        };
        if (typeof requestAnimationFrame !== "undefined") {
            requestAnimationFrame(() => requestAnimationFrame(restore));
        } else {
            restore();
        }
    }, [timelineRenderKey]);

    useEffect(() => {
        refreshTimelineLayout();
    }, [refreshTimelineLayout, tempoBpmSafe, timelineMode]);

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

    const handleTimelineBackgroundPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        const target = event.target as HTMLElement | null;
        if (!target) return;
        if (
            target.closest(".timeline-editor-action") ||
            target.closest(".timeline-scale-label") ||
            target.closest("button, input, textarea, select, [data-drag-ignore]")
        ) {
            return;
        }
        setSelectionFromIds([]);
        window.dispatchEvent(new CustomEvent("nevealdj:lighting:clear-device-selection"));
    }, [setSelectionFromIds]);

    const handleTimelineActionDoubleClick = useCallback((action: TimelineAction) => {
        if (action.effectId !== recordPointDotEffectId) return;
        const nextStart = action.start;
        const nextEnd = nextStart + Math.max(timelinePointDuration * 2, timelineMoveStep);
        setTimelineEditorData((prev) => {
            let changed = false;
            const next = prev.map((row) => {
                let rowChanged = false;
                const actions = row.actions.map((item) => {
                    if (item.id !== action.id) return item;
                    rowChanged = true;
                    changed = true;
                    return applyPointEffect({
                        ...item,
                        start: nextStart,
                        end: nextEnd,
                        flexible: true,
                    });
                });
                if (!rowChanged) return row;
                return { ...row, actions: actions.sort((a, b) => a.start - b.start) };
            });
            if (!changed) return prev;
            const normalized = resolveTimelineOverlaps(next);
            return applyActionSelection(normalized, new Set(selectedActionIdsRef.current));
        });
    }, [
        applyActionSelection,
        applyPointEffect,
        recordPointDotEffectId,
        resolveTimelineOverlaps,
        timelineMoveStep,
        timelinePointDuration,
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
                        disabled={isAudioClipLoading}
                    >
                        <i className={`pi ${isPlaying ? "pi-pause" : "pi-play"} text-[.8em]`}></i>
                    </button>
                </main>
                <div className="flex flex-row module-1 ">
                    <button
                        type="button"
                        className="module border-0 border-t-2 py-2 px-3 cursor-pointer border-transparent text-gray-500 hover:text-gray-300"
                        onClick={() => {
                            window.dispatchEvent(
                                new CustomEvent("nevealdj:lighting:run-generator", {
                                    detail: { id: "test" },
                                }),
                            );
                        }}
                        disabled={isAudioClipLoading}
                        title="Run test generator"
                    >
                        auto
                    </button>
                    <div className="module border-0 border-t-2 cursor-pointer border-transparent text-gray-500 hover:text-gray-300">
                        <select
                            value={timelineMode}
                            onChange={(event) => {
                                const next = event.target.value === "tempo" ? "tempo" : "time";
                                setTimelineMode(next);
                            }}
                            className="border-0 outline-0 bg-transparent appearance-none text-gray-400 font-bold text-xs cursor-pointer py-2 px-4 text-center"
                            aria-label="Timeline mode"
                            disabled={isAudioClipLoading}
                        >
                            <option value="time">Time</option>
                            <option value="tempo">Tempo</option>
                        </select>
                    </div>
                    {timelineMode === "tempo" ? (
                        <div className="module border-0 border-t-2 flex items-center px-4 cursor-pointer border-transparent text-gray-500 hover:text-gray-300">
                            <span className='text-xs'>BPM:</span>
                            <input
                                type="number"
                                min={1}
                                max={400}
                                step={1}
                                value={tempoBpm}
                                onChange={(event) => {
                                    if (isTrackLoaded) return;
                                    const next = Number(event.target.value);
                                    if (!Number.isFinite(next)) return;
                                    setTempoBpm(Math.max(1, Math.min(400, Math.round(next))));
                                }}
                                className="border-0 bg-transparent outline-0 ps-1 text-end"
                                disabled={isAudioClipLoading || isTrackLoaded}
                            />
                        </div>
                    ) : null}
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
                        disabled={isAudioClipLoading}
                    />
                    <button
                        type="button"
                        onClick={handleToggleTimelineCueRecording}
                        className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${isTimelineCueRecording
                            ? "border-amber-400 text-amber-200"
                            : "border-transparent text-gray-500 hover:text-gray-300"}`}
                        title={isTimelineCueRecording ? "Saving to cue" : "Save to cue"}
                        disabled={isAudioClipLoading}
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
            <div className="module-1 flex-1 min-h-0 overflow-hidden">
                <Suspense fallback={null}>
                    <div
                        ref={timelineRootRef}
                        className={`relative h-full w-full outline-none ${isAudioClipLoading ? "pointer-events-none opacity-60" : ""}`}
                        tabIndex={0}
                        data-timeline-root
                        onPointerDown={() => timelineRootRef.current?.focus()}
                        onPointerDownCapture={handleTimelineBackgroundPointerDown}
                        onKeyDown={handleTimelineKeyDown}
                    >
                        {isAudioClipLoading ? (
                            <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40 text-xs text-gray-200">
                                Loading audio clip...
                            </div>
                        ) : null}
                        <Timeline
                            key={timelineRenderKey}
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
                            onCursorDrag={handleTimelineScrub}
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
                                const originalId = (action as any)?.loopCloneOf as string | undefined;
                                handleActionSelect(originalId ?? action.id);
                            }}
                            onDoubleClickAction={(_, { action }) => {
                                handleTimelineActionDoubleClick(action);
                            }}
                            onClickTimeArea={(time, event) => {
                                if (actionClickGuardRef.current) {
                                    actionClickGuardRef.current = false;
                                    return true;
                                }
                                handleTimelineSeek(time);
                                if (!event.shiftKey) {
                                    setSelectionFromIds([]);
                                    window.dispatchEvent(
                                        new CustomEvent("nevealdj:lighting:clear-device-selection"),
                                    );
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
