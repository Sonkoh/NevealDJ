export type SceneCueTimelinePoint = {
  id: string;
  x: number;
  y: number;
};

export type SceneCueTimelineAction = {
  id: string;
  start: number;
  end: number;
  effectId: string;
};

export type SceneCueTimelineRecord = {
  time: number;
  deviceId: string;
  channelId: string;
  value: number;
  actionId: string;
};

export type SceneCueTimeline = {
  actions: SceneCueTimelineAction[];
  records: SceneCueTimelineRecord[];
  automation: Record<string, SceneCueTimelinePoint[]>;
  endTime: number;
  loop?: boolean;
};
