import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import {
    RULER_HEIGHT,
} from "./constants";

type TimelineRulerProps = {
    contentWidth: number;
    timelineWidth: number;
    pxPerBeat: number;
    barMarkers: Array<{ beat: number; label: string }>;
    loopEnabled: boolean;
    loopStartBeat: number;
    loopEndBeat: number;
    onBackgroundClick: (event: ReactMouseEvent<HTMLDivElement>) => void;
    onLoopEdgePointerDown: (event: ReactPointerEvent<HTMLDivElement>, edge: "start" | "end") => void;
};

export function TimelineRuler({
    contentWidth,
    timelineWidth,
    pxPerBeat,
    barMarkers,
    loopEnabled,
    loopStartBeat,
    loopEndBeat,
    onBackgroundClick,
    onLoopEdgePointerDown,
}: TimelineRulerProps) {
    return (
        <div
            className="sticky top-0 z-30 flex border-b border-gray-700/70 bg-[#131519]/95 backdrop-blur-[1px]"
            style={{ width: contentWidth, height: RULER_HEIGHT }}
            onClick={onBackgroundClick}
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
                            onPointerDown={(event) => onLoopEdgePointerDown(event, "start")}
                            onClick={(event) => event.stopPropagation()}
                            title="Resize loop start"
                        />
                        <div
                            className="absolute inset-y-0 right-0 w-2 translate-x-1/2 cursor-ew-resize bg-emerald-300/45"
                            onPointerDown={(event) => onLoopEdgePointerDown(event, "end")}
                            onClick={(event) => event.stopPropagation()}
                            title="Resize loop end"
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
