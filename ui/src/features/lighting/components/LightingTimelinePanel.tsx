import React, { memo } from "react";
import DMXTimeline, { type TimelineCueApi } from "./DMXTimeline";

type LightingTimelinePanelProps = {
  recordingDeviceIds: Set<string>;
  selectedChannelIds: Set<string>;
  resolveChannelTargets: (channelId: string, deviceIds: Set<string>) => Set<number>;
  setDmxValue: (channel: number, value: number) => void;
  isCueRecording: boolean;
  stopCueRecording: (reset?: boolean) => void;
  isTimelineCueRecording: boolean;
  onToggleTimelineCueRecording: () => void;
  onTimelineRecordingChange?: (recording: boolean) => void;
  onTimelineActiveChannelsChange?: (channels: Map<string, Set<string>>) => void;
  onProvideRecorder: (fn: ((channelId: string, raw: number, deviceId?: string) => void) | null) => void;
  onProvideCueApi: (api: TimelineCueApi | null) => void;
  onCueProgress: (cueId: string, progress: number, playing: boolean) => void;
};

const LightingTimelinePanel = memo(function LightingTimelinePanel({
  recordingDeviceIds,
  selectedChannelIds,
  resolveChannelTargets,
  setDmxValue,
  isCueRecording,
  stopCueRecording,
  isTimelineCueRecording,
  onToggleTimelineCueRecording,
  onTimelineRecordingChange,
  onTimelineActiveChannelsChange,
  onProvideRecorder,
  onProvideCueApi,
  onCueProgress,
}: LightingTimelinePanelProps) {
  return (
    <main className="h-full">
      <div className="h-full module-1">
        <DMXTimeline
          recordingDeviceIds={recordingDeviceIds}
          selectedChannelIds={selectedChannelIds}
          resolveChannelTargets={resolveChannelTargets}
          setDmxValue={setDmxValue}
          isCueRecording={isCueRecording}
          stopCueRecording={stopCueRecording}
          isTimelineCueRecording={isTimelineCueRecording}
          onToggleTimelineCueRecording={onToggleTimelineCueRecording}
          onTimelineRecordingChange={onTimelineRecordingChange}
          onTimelineActiveChannelsChange={onTimelineActiveChannelsChange}
          onProvideRecorder={onProvideRecorder}
          onProvideCueApi={onProvideCueApi}
          onCueProgress={onCueProgress}
        />
      </div>
    </main>
  );
});

export default LightingTimelinePanel;
