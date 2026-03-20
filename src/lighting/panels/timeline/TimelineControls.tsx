import Fader from "@/components/Fader";
import {
    MAX_BPM,
    MAX_ZOOM,
    MIN_BPM,
    MIN_ZOOM,
} from "./constants";
import { clamp, formatTransport, toSnapLabel } from "./utils";

type TimelineControlsProps = {
    isPlaying: boolean;
    loopEnabled: boolean;
    playheadDisplay: number;
    tempoBpm: number;
    zoom: number;
    gridStep: number;
    onTogglePlay: () => void;
    onStop: () => void;
    onToggleLoop: () => void;
    onTempoChange: (nextTempo: number) => void;
    onZoomChange: (nextZoom: number) => void;
};

export function TimelineControls({
    isPlaying,
    loopEnabled,
    playheadDisplay,
    tempoBpm,
    zoom,
    gridStep,
    onTogglePlay,
    onStop,
    onToggleLoop,
    onTempoChange,
    onZoomChange,
}: TimelineControlsProps) {
    return (
        <div className="flex h-6 shrink-0 items-center gap-px text-[11px]">
            <button
                type="button"
                className={`bg-module h-full px-2 cursor-pointer text-gray-300 active:bg-module-1 border-0 border-t-2 items-center flex ${isPlaying ? "border-emerald-300" : ""}`}
                onClick={onTogglePlay}
                title={isPlaying ? "Pause" : "Play"}
            >
                <span className="material-symbols-outlined filled text-[16px]!">
                    play_pause
                </span>
            </button>
            <button
                type="button"
                className="bg-module h-full px-2 cursor-pointer text-gray-300 active:bg-module-1 border-0 border-t-2 items-center flex active:border-red-400"
                onClick={onStop}
                title="Stop"
            >
                <span className="material-symbols-outlined filled text-[16px]!">
                    stop
                </span>
            </button>
            <button
                type="button"
                className={`bg-module h-full px-2 cursor-pointer text-gray-300 active:bg-module-1 border-0 border-t-2 items-center flex ${loopEnabled ? "border-emerald-300 text-emerald-300" : ""} active:bg-module-1`}
                onClick={onToggleLoop}
                title="Loop"
            >
                <span className="material-symbols-outlined text-[16px]!">
                    repeat
                </span>
            </button>
            <div className="bg-module flex h-full items-center px-2 font-mono text-gray-300">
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
                        onTempoChange(clamp(Math.round(parsed), MIN_BPM, MAX_BPM));
                    }}
                    className="bg-transparent text-right outline-none"
                />
            </label>
            <div className="module-1 flex-1 h-full"></div>
            <label className="bg-module flex h-full items-center gap-2 px-2 text-gray-300 w-48">
                <span className="font-semibold">Zoom</span>
                <span className="font-mono text-[10px] text-gray-500">{toSnapLabel(gridStep)}</span>
                <Fader
                    orientation="horizontal"
                    className="w-full! max-w-full!"
                    min={MIN_ZOOM}
                    max={MAX_ZOOM}
                    height="100%"
                    value={zoom}
                    onChange={(next) => {
                        const parsed = Number(next);
                        if (!Number.isFinite(parsed)) return;
                        onZoomChange(clamp(parsed, MIN_ZOOM, MAX_ZOOM));
                    }}
                />
            </label>
        </div>
    );
}
