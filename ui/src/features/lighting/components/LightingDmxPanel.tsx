import React, { memo } from "react";
import DMXView from "./DMXView";
import DMXChannelsView from "./DMXChannelsView";

type LightingDmxPanelProps = {
  t: (key: string, fallback?: string) => string;
  activeBottomTab: "dmx" | "channels";
  windowWidth: number;
  dmxPage: number;
  dmxMaxPage: number;
  channelsPage: number;
  channelsMaxPage: number;
  onTabDmx: () => void;
  onTabChannels: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  isCueRecording: boolean;
  onToggleCueRecording: () => void;
  changedDmxChannels: Set<number>;
  highlightedChannelIds: Set<string>;
  timelineRecording?: boolean;
  timelineHighlightedChannelIds?: Set<string>;
  onDmxChannelChange: (channel: number, value: number) => void;
  onDmxChannelToggle: (channel: number, value: number) => void;
  onChannelIdChange: (id: string, value: number, deviceId?: string) => void;
  onChannelIdToggle: (id: string, deviceId?: string) => void;
  pageSize: number;
  onChannelsTotalChange: (total: number) => void;
};

const LightingDmxPanel = memo(function LightingDmxPanel({
  t,
  activeBottomTab,
  windowWidth,
  dmxPage,
  dmxMaxPage,
  channelsPage,
  channelsMaxPage,
  onTabDmx,
  onTabChannels,
  onPrevPage,
  onNextPage,
  isCueRecording,
  onToggleCueRecording,
  changedDmxChannels,
  highlightedChannelIds,
  timelineRecording,
  timelineHighlightedChannelIds,
  onDmxChannelChange,
  onDmxChannelToggle,
  onChannelIdChange,
  onChannelIdToggle,
  pageSize,
  onChannelsTotalChange,
}: LightingDmxPanelProps) {
  return (
    <main className="overflow-hidden h-full">
      <main className="flex flex-row module-1 justify-between min-h-[30px]">
        <main className="flex flex-row module-1">
          <button
            type="button"
            onClick={onTabChannels}
            className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${
              activeBottomTab === "channels"
                ? "border-emerald-400 text-emerald-200"
                : "border-transparent text-gray-500 hover:text-gray-300"
            }`}
          >
            {windowWidth >= 1200 ? <span>{t("lighting.tab.channels")}</span> : <i className="pi pi-sliders-v" />}
          </button>
          <button
            type="button"
            onClick={onTabDmx}
            className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${
              activeBottomTab === "dmx"
                ? "border-emerald-400 text-emerald-200"
                : "border-transparent text-gray-500 hover:text-gray-300"
            }`}
          >
            {t("lighting.tab.dmx")}
          </button>
        </main>
        <main className="flex flex-row module-1">
          <button
            type="button"
            onClick={onPrevPage}
            disabled={activeBottomTab === "dmx" ? dmxPage === 0 : channelsPage === 0}
            className="module cursor-pointer border-transparent text-gray-500 hover:text-gray-300 disabled:opacity-40 disabled:cursor-not-allowed"
            title={t("common.prev", "Prev")}
          >
            <i className="pi pi-angle-left"></i>
          </button>
          <button
            type="button"
            onClick={onNextPage}
            disabled={activeBottomTab === "dmx" ? dmxPage >= dmxMaxPage : channelsPage >= channelsMaxPage}
            className="module cursor-pointer border-transparent text-gray-500 hover:text-gray-300 disabled:opacity-40 disabled:cursor-not-allowed"
            title={t("common.next", "Next")}
          >
            <i className="pi pi-angle-right"></i>
          </button>
          <button
            type="button"
            onClick={onToggleCueRecording}
            className={`module border-0 border-t-2 py-2 px-4 cursor-pointer ${
              isCueRecording
                ? "border-red-400 text-red-200"
                : "border-transparent text-gray-500 hover:text-gray-300"
            }`}
            title={isCueRecording ? t("lighting.cues.recording") : t("lighting.cues.record")}
          >
            <i className={`pi ${isCueRecording ? "pi-stop" : "pi-circle-fill"} text-red-400`}></i>
            {windowWidth >= 1150 ? (
              <span className="ml-2">
                {isCueRecording ? t("lighting.cues.recording") : t("lighting.cues.record")}
              </span>
            ) : null}
          </button>
        </main>
      </main>
      {activeBottomTab === "dmx" ? (
        <DMXView
          range={Array.from({ length: pageSize }, (_, idx) => dmxPage * pageSize + idx)}
          recording={isCueRecording}
          highlightedChannels={changedDmxChannels}
          onChannelChange={onDmxChannelChange}
          onChannelToggle={onDmxChannelToggle}
        />
      ) : (
        <DMXChannelsView
          recording={isCueRecording}
          highlightedChannelIds={highlightedChannelIds}
          timelineRecording={timelineRecording}
          timelineHighlightedChannelIds={timelineHighlightedChannelIds}
          onChannelChange={onChannelIdChange}
          onChannelToggle={onChannelIdToggle}
          page={channelsPage}
          pageSize={pageSize}
          onTotalChange={onChannelsTotalChange}
        />
      )}
    </main>
  );
});

export default LightingDmxPanel;
