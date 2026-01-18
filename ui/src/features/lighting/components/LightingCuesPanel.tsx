import React, { memo } from "react";
import Fader from "../../../shared/components/Fader";
import type { TimelineCueSnapshot } from "./DMXTimeline";

type CueSlot = {
  id: string;
  name: string;
};

type LightingCuesPanelProps = {
  t: (key: string, fallback?: string) => string;
  cueSlots: CueSlot[];
  cueById: Map<string, any>;
  cueIsSet: (cue?: any | null, cueId?: string) => boolean;
  cuePage: number;
  cueMaxPage: number;
  onCuePagePrev: () => void;
  onCuePageNext: () => void;
  onResetCue: () => void;
  onCueClick: (cueId: string, event?: React.MouseEvent) => void;
  onCuePointerDown: (cueId: string, event: React.PointerEvent) => void;
  onCuePointerUp: (cueId: string, event: React.PointerEvent) => void;
  onCueLoopClick: (event: React.MouseEvent, cueId: string) => void;
  isCueRecording: boolean;
  isTimelineCueRecording: boolean;
  shiftHeld: boolean;
  timelineCueSnapshots: Record<string, TimelineCueSnapshot>;
  timelineCueSnapshotsRef: React.MutableRefObject<Record<string, TimelineCueSnapshot>>;
  timelineCueProgress: Record<string, { progress: number; playing: boolean }>;
  smoothDisplay: string;
  cueSmoothMs: number;
  onSmoothChange: (value: number) => void;
  cueGridRef?: React.RefObject<HTMLDivElement>;
};

const LightingCuesPanel = memo(function LightingCuesPanel({
  t,
  cueSlots,
  cueById,
  cueIsSet,
  cuePage,
  cueMaxPage,
  onCuePagePrev,
  onCuePageNext,
  onResetCue,
  onCueClick,
  onCuePointerDown,
  onCuePointerUp,
  onCueLoopClick,
  isCueRecording,
  isTimelineCueRecording,
  shiftHeld,
  timelineCueSnapshots,
  timelineCueSnapshotsRef,
  timelineCueProgress,
  smoothDisplay,
  cueSmoothMs,
  onSmoothChange,
  cueGridRef,
}: LightingCuesPanelProps) {
  return (
    <main className="flex-row w-full h-full">
      <main className="w-full">
        <div className="module flex justify-between items-center px-1 min-h-7">
          <p className="text-sm text-gray-400 font-bold">{t("lighting.cues.title")}</p>
          <div className="flex gap-1 items-center">
            <div className="border-gray-700 border-solid border rounded flex bg-gray-800 h-5">
              <button
                className={`border-0 rounded h-full w-4 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer ${
                  cuePage === 0 ? "opacity-40 cursor-not-allowed hover:bg-gray-800" : ""
                }`}
                onClick={onCuePagePrev}
                disabled={cuePage === 0}
              >
                <i className="pi pi-angle-left text-gray-500 text-[.8em]"></i>
              </button>
              <button
                className={`border-0 rounded h-full w-4 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer ${
                  cuePage >= cueMaxPage ? "opacity-40 cursor-not-allowed hover:bg-gray-800" : ""
                }`}
                onClick={onCuePageNext}
                disabled={cuePage >= cueMaxPage}
              >
                <i className="pi pi-angle-right text-gray-500 text-[.8em]"></i>
              </button>
            </div>
            <button className="border-gray-700 border-solid border rounded size-5 flex items-center justify-center bg-gray-800 hover:bg-gray-700 cursor-pointer">
              <i className="pi pi-window-maximize text-gray-500 text-[.8em]"></i>
            </button>
          </div>
        </div>
        <div className="module-1 h-full">
          <main ref={cueGridRef} className="grid grid-cols-3 h-full">
            <div
              className="module-1 flex-1 cursor-pointer px-2 pt-2 bg-red-500/10 active:bg-[#0e1116]"
              onClick={onResetCue}
              title="RESET"
            >
              <div className="h-px w-full bg-red-300/80"></div>
              <div className="flex justify-between py-1 text-[.8em] items-center">
                <i className="pi pi-refresh text-[.8em] text-red-300"></i>
                <div>{t("lighting.cues.reset")}</div>
              </div>
            </div>
            {cueSlots.map((slot) => {
              const cue = cueById.get(slot.id) ?? null;
              const isSet = cueIsSet(cue, slot.id);
              const cueId = String(slot.id);
              const timelineSnapshot =
                timelineCueSnapshots[cueId]
                ?? timelineCueSnapshotsRef.current[cueId]
                ?? cue?.timeline;
              const hasTimelineCue = Boolean(timelineSnapshot);
              const isLoopEnabled = Boolean(timelineSnapshot?.loop);
              const progressEntry = timelineCueProgress[slot.id];
              const isTimelineCuePlaying = Boolean(progressEntry?.playing);
              const progressValue = Math.max(0, Math.min(1, progressEntry?.progress ?? 0));
              const highlight = (isCueRecording || isTimelineCueRecording) && !isSet;
              const canDelete = shiftHeld && isSet;
              const label = cue?.name ?? slot.name;
              const cellClass = `module-1 flex-1 cursor-pointer px-2 pt-2 active:bg-[#0e1116] ${
                isTimelineCuePlaying
                  ? "bg-gray-500/20"
                  : isSet
                  ? canDelete
                    ? "bg-red-500/15"
                    : "bg-emerald-500/10"
                  : highlight
                    ? "bg-emerald-500/10"
                    : ""
              }`;
              const lineClass = isSet
                ? canDelete
                  ? "bg-red-300/80"
                  : "bg-emerald-300/80"
                : highlight
                  ? "bg-amber-300/80 cue-blink-bg"
                  : "bg-white/40";
              const iconClass = isSet
                ? canDelete
                  ? "text-red-300"
                  : "text-emerald-300"
                : highlight
                  ? "text-amber-300 cue-blink-text"
                  : "text-gray-400";
              const loopIconClass = isLoopEnabled ? iconClass : "text-gray-500";
              return (
                <div
                  className={cellClass}
                  key={slot.id}
                  onClick={(event) => onCueClick(slot.id, event)}
                  onPointerDown={(event) => onCuePointerDown(slot.id, event)}
                  onPointerUp={(event) => onCuePointerUp(slot.id, event)}
                  onPointerCancel={(event) => onCuePointerUp(slot.id, event)}
                  title={t("lighting.cues.resetHint")}
                >
                  {hasTimelineCue && isTimelineCuePlaying ? (
                    <div className="h-px w-full bg-white/30 relative overflow-hidden">
                      <div className={`h-full ${lineClass}`} style={{ width: `${progressValue * 100}%` }}></div>
                    </div>
                  ) : (
                    <div className={`h-px w-full ${lineClass}`}></div>
                  )}
                  <div className="flex justify-between py-1 text-[.8em] items-center">
                    <div className="flex items-center gap-1">
                      <i
                        className={`pi ${hasTimelineCue ? "pi-wave-pulse" : "pi-play"} text-[.8em] ${iconClass}`}
                      ></i>
                      {hasTimelineCue ? (
                        <button
                          type="button"
                          onClick={(event) => onCueLoopClick(event, slot.id)}
                          onPointerDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                          }}
                          onPointerUp={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                          }}
                          className="border-0 bg-transparent p-0 m-0 cursor-pointer"
                          title={isLoopEnabled ? t("lighting.cues.loopOn") : t("lighting.cues.loopOff")}
                        >
                          <i className={`pi pi-replay text-[.7em] ${loopIconClass}`}></i>
                        </button>
                      ) : null}
                    </div>
                    <div>{label}</div>
                  </div>
                </div>
              );
            })}
          </main>
        </div>
      </main>
      <main>
        <div className="module flex items-center justify-center min-h-7">
          <p className="text-sm text-gray-400 font-bold">{t("lighting.cues.smooth")}</p>
        </div>
        <div className="module-1 h-full py-2 flex flex-col">
          <span className="inline-flex items-center rounded-sm bg-gray-400/10 px-1 py-0.5 text-xs font-medium text-gray-400 m-2 mt-0">
            <input
              type="text"
              value={smoothDisplay}
              readOnly
              tabIndex={-1}
              className="border-0 bg-transparent w-[5.3ch] sevenseg appearance-none outline-none text-[.8em] text-gray-300 text-center pointer-events-none select-none"
            />
          </span>
          <Fader
            value={cueSmoothMs}
            min={0}
            max={1000}
            style={{ height: "100%", maxHeight: "100%", margin: "0" }}
            ticks={10}
            onChange={onSmoothChange}
            progressive={true}
            className="m-auto flex w-full"
          />
        </div>
      </main>
    </main>
  );
});

export default LightingCuesPanel;
