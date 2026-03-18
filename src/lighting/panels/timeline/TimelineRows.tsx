import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import type { VirtualItem } from "@tanstack/react-virtual";
import { AutomationClipCanvas } from "./AutomationClipCanvas";
import {
    CLIP_CANVAS_HEIGHT,
    CLIP_CANVAS_TOP,
    KEYFRAME_VERTICAL_VALUE,
} from "./constants";
import type {
    HoverPreview,
    TimelineTrack,
} from "./types";
import { formatTransport, makeSelectionKey, valueToY } from "./utils";

type TimelineRowsProps = {
    virtualRows: VirtualItem[];
    tracks: TimelineTrack[];
    contentWidth: number;
    timelineWidth: number;
    pxPerBeat: number;
    visibleStartBeat: number;
    visibleEndBeat: number;
    hoverPreview: HoverPreview | null;
    canCreateRecordedKeyframe: boolean;
    selectedKeyframeKeySet: Set<string>;
    onTrackClick: (event: ReactMouseEvent<HTMLDivElement>, trackId: string) => void;
    onTrackPointerDown: (event: ReactPointerEvent<HTMLDivElement>, trackId: string) => void;
    onTrackMouseMove: (event: ReactMouseEvent<HTMLDivElement>, trackId: string) => void;
    onTrackMouseLeave: (trackId: string) => void;
    onTrackContextMenu: (event: ReactMouseEvent<HTMLElement>, trackId: string | null, keyframeId: string | null) => void;
    onSelectKeyframe: (event: ReactMouseEvent<HTMLElement>, trackId: string, keyframeId: string) => void;
    onKeyframePointerDown: (event: ReactPointerEvent<HTMLElement>, trackId: string, keyframeId: string, isClip: boolean) => void;
    onClipBarPointerDown: (
        event: ReactPointerEvent<HTMLDivElement>,
        trackId: string,
        keyframeId: string,
    ) => void;
    onKeyframeDoubleClick: (event: ReactMouseEvent<HTMLElement>, trackId: string, keyframeId: string) => void;
    onClipResizePointerDown: (
        event: ReactPointerEvent<HTMLDivElement>,
        trackId: string,
        keyframeId: string,
        edge: "start" | "end",
    ) => void;
    onAddClipPoint: (trackId: string, keyframeId: string, position: number, amount: number) => void;
    onRemoveClipPoint: (trackId: string, keyframeId: string, pointId: string) => void;
    onMoveClipPoint: (trackId: string, keyframeId: string, pointId: string, position: number, amount: number) => void;
};

export function TimelineRows({
    virtualRows,
    tracks,
    contentWidth,
    timelineWidth,
    pxPerBeat,
    visibleStartBeat,
    visibleEndBeat,
    hoverPreview,
    canCreateRecordedKeyframe,
    selectedKeyframeKeySet,
    onTrackClick,
    onTrackPointerDown,
    onTrackMouseMove,
    onTrackMouseLeave,
    onTrackContextMenu,
    onSelectKeyframe,
    onKeyframePointerDown,
    onClipBarPointerDown,
    onKeyframeDoubleClick,
    onClipResizePointerDown,
    onAddClipPoint,
    onRemoveClipPoint,
    onMoveClipPoint,
}: TimelineRowsProps) {
    return (
        <>
            {virtualRows.map((virtualRow) => {
                const track = tracks[virtualRow.index];
                if (!track) return null;

                const keyframesInView = track.keyframes.filter((kf) => {
                    const endBeat = kf.beat + (kf.clip?.lengthBeats ?? 0);
                    return kf.beat <= visibleEndBeat && endBeat >= visibleStartBeat;
                });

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
                            className="relative h-full cursor-crosshair overflow-hidden"
                            style={{ width: timelineWidth }}
                            onPointerDown={(event) => onTrackPointerDown(event, track.id)}
                            onClick={(event) => onTrackClick(event, track.id)}
                            onMouseMove={(event) => onTrackMouseMove(event, track.id)}
                            onMouseLeave={() => onTrackMouseLeave(track.id)}
                            onContextMenu={(event) => onTrackContextMenu(event, track.id, null)}
                        >
                            <div className="pointer-events-none absolute left-0 right-0 top-1/2 h-px bg-gray-500/30" />
                            {canCreateRecordedKeyframe && hoverPreview?.trackId === track.id && (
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
                                if (keyframe.clip) {
                                    const clipWidth = Math.max(6, keyframe.clip.lengthBeats * pxPerBeat);
                                    return (
                                        <div
                                            key={keyframe.id}
                                            data-keyframe="true"
                                            className="absolute bg-module"
                                            style={{
                                                left: keyframe.beat * pxPerBeat,
                                                top: CLIP_CANVAS_TOP,
                                                width: clipWidth,
                                                height: CLIP_CANVAS_HEIGHT,
                                            }}
                                            onPointerDown={(event) => onKeyframePointerDown(event, track.id, keyframe.id, true)}
                                            onDoubleClick={(event) => event.stopPropagation()}
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                onSelectKeyframe(event, track.id, keyframe.id);
                                            }}
                                        >
                                            <div
                                                data-keyframe="true"
                                                className={`absolute -top-2 left-0 right-0 z-[60] h-2 cursor-grab active:cursor-grabbing ${selected ? "bg-white/60" : "bg-red-300/45"}`}
                                                onPointerDown={(event) => onClipBarPointerDown(event, track.id, keyframe.id)}
                                                onClick={(event) => event.stopPropagation()}
                                                title="Move clip"
                                            />
                                            <div
                                                data-keyframe="true"
                                                className={`absolute inset-y-0 left-0 z-[60] w-2 -translate-x-full cursor-ew-resize ${selected ? "bg-white/55" : "bg-red-200/45"}`}
                                                onPointerDown={(event) => onClipResizePointerDown(event, track.id, keyframe.id, "start")}
                                                onClick={(event) => event.stopPropagation()}
                                                title="Resize clip start"
                                            />
                                            <div
                                                data-keyframe="true"
                                                className={`absolute inset-y-0 right-0 z-[60] w-2 translate-x-full cursor-ew-resize ${selected ? "bg-white/55" : "bg-red-200/45"}`}
                                                onPointerDown={(event) => onClipResizePointerDown(event, track.id, keyframe.id, "end")}
                                                onClick={(event) => event.stopPropagation()}
                                                title="Resize clip end"
                                            />
                                            <AutomationClipCanvas
                                                clip={keyframe.clip}
                                                width={clipWidth}
                                                height={CLIP_CANVAS_HEIGHT}
                                                selected={selected}
                                                onAddPoint={(position, amount) => onAddClipPoint(track.id, keyframe.id, position, amount)}
                                                onRemovePoint={(pointId) => onRemoveClipPoint(track.id, keyframe.id, pointId)}
                                                onMovePoint={(pointId, position, amount) => onMoveClipPoint(track.id, keyframe.id, pointId, position, amount)}
                                            />
                                        </div>
                                    );
                                }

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
                                            onSelectKeyframe(event, track.id, keyframe.id);
                                        }}
                                        onPointerDown={(event) => onKeyframePointerDown(event, track.id, keyframe.id, false)}
                                        onDoubleClick={(event) => onKeyframeDoubleClick(event, track.id, keyframe.id)}
                                        onContextMenu={(event) => onTrackContextMenu(event, track.id, keyframe.id)}
                                        title={`${track.name} @ ${formatTransport(keyframe.beat)}`}
                                    />
                                );
                            })}
                        </div>
                    </div>
                );
            })}
        </>
    );
}
