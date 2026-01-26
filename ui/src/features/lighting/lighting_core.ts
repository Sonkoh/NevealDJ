import type Device from "./workspace/devices/Device";
import type {
  SceneCueTimeline,
  SceneCueTimelineAction,
  SceneCueTimelinePoint,
  SceneCueTimelineRecord,
} from "./types";

export type ShowSection = {
  start: number;
  end: number;
  energy: number;
  label?: string;
  subsections?: ShowSection[];
};

export type ParseSectionOptions = {
  minSectionSeconds?: number;
  minSubsectionSeconds?: number;
  maxSections?: number;
  maxSubsections?: number;
};

export type DeviceGroupMap = Record<string, string[]>;

export type EqFrame = {
  time: number;
  low: number;
  mid: number;
  high: number;
  percentage: {
    low: number;
    mid: number;
    high: number;
  };
};

export type EqOptions = {
  frameSize?: number;
  hopSize?: number;
  lowCutoffHz?: number;
  highCutoffHz?: number;
};

const getAudioContext = () => {
  const ctor =
    (window as typeof window & { webkitAudioContext?: typeof AudioContext })
      .AudioContext || (window as any).webkitAudioContext;
  if (!ctor) {
    throw new Error("AudioContext not supported");
  }
  return new ctor();
};

const clampByte = (value: number) =>
  Math.max(0, Math.min(255, Math.round(value)));

const normalizeChannelId = (raw: unknown) => {
  const value = String(raw ?? "").trim();
  if (!value) return "";
  if (value.startsWith("CH_")) return value;
  const match = /ch_([a-z0-9]+)/i.exec(value);
  if (match) {
    return `CH_${match[1].toUpperCase()}`;
  }
  return value.toUpperCase();
};

const toMono = (buffer: AudioBuffer) => {
  const channels = buffer.numberOfChannels;
  if (channels === 1) return buffer.getChannelData(0);
  const length = buffer.length;
  const out = new Float32Array(length);
  for (let ch = 0; ch < channels; ch += 1) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i += 1) {
      out[i] += data[i] / channels;
    }
  }
  return out;
};

const computeRmsSeries = (
  samples: Float32Array,
  sampleRate: number,
  frameSize: number,
  hopSize: number,
) => {
  const times: number[] = [];
  const values: number[] = [];
  for (let i = 0; i + frameSize <= samples.length; i += hopSize) {
    let sum = 0;
    for (let j = 0; j < frameSize; j += 1) {
      const v = samples[i + j];
      sum += v * v;
    }
    const rms = Math.sqrt(sum / frameSize);
    const time = i / sampleRate;
    times.push(time);
    values.push(rms);
  }
  return { times, values };
};

const smoothSeries = (values: number[], windowSize: number) => {
  const out = new Array(values.length).fill(0);
  const window = Math.max(1, Math.floor(windowSize));
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
    if (i >= window) sum -= values[i - window];
    out[i] = sum / Math.min(window, i + 1);
  }
  return out;
};

const detectBoundaries = (
  times: number[],
  values: number[],
  minSpacingSeconds: number,
  maxCount: number,
) => {
  if (!times.length) return [];
  const diffs = values.map((v, i) => (i === 0 ? 0 : Math.abs(v - values[i - 1])));
  const mean =
    diffs.reduce((acc, v) => acc + v, 0) / Math.max(1, diffs.length);
  const variance =
    diffs.reduce((acc, v) => acc + (v - mean) ** 2, 0) /
    Math.max(1, diffs.length);
  const std = Math.sqrt(variance);
  const threshold = mean + std * 1.2;

  const boundaries: number[] = [];
  let lastTime = -Infinity;
  for (let i = 1; i < diffs.length; i += 1) {
    if (diffs[i] < threshold) continue;
    const time = times[i];
    if (time - lastTime < minSpacingSeconds) continue;
    boundaries.push(time);
    lastTime = time;
    if (boundaries.length >= maxCount) break;
  }
  return boundaries;
};

const buildSections = (
  boundaries: number[],
  duration: number,
  values: number[],
  times: number[],
  maxCount: number,
) => {
  const points = [0, ...boundaries, duration].filter(
    (value, index, list) => index === 0 || value > list[index - 1],
  );
  const sections: ShowSection[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    if (sections.length >= maxCount) break;
    const start = points[i];
    const end = points[i + 1];
    const energy = averageInWindow(times, values, start, end);
    sections.push({ start, end, energy });
  }
  return sections;
};

const averageInWindow = (
  times: number[],
  values: number[],
  start: number,
  end: number,
) => {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < times.length; i += 1) {
    const t = times[i];
    if (t < start) continue;
    if (t > end) break;
    sum += values[i];
    count += 1;
  }
  if (!count) return 0;
  return sum / count;
};

const extractSubsections = (
  section: ShowSection,
  times: number[],
  values: number[],
  minSeconds: number,
  maxCount: number,
) => {
  const windowTimes: number[] = [];
  const windowValues: number[] = [];
  for (let i = 0; i < times.length; i += 1) {
    const t = times[i];
    if (t < section.start) continue;
    if (t > section.end) break;
    windowTimes.push(t);
    windowValues.push(values[i]);
  }
  if (windowTimes.length < 2) return [];
  const boundaries = detectBoundaries(windowTimes, windowValues, minSeconds, maxCount);
  return buildSections(
    boundaries,
    section.end - section.start,
    windowValues,
    windowTimes.map((t) => t - section.start),
    maxCount,
  ).map((sub) => ({
    ...sub,
    start: sub.start + section.start,
    end: sub.end + section.start,
  }));
};

const parseShowSections = async (
  trackBytes: Uint8Array,
  options: ParseSectionOptions = {},
): Promise<ShowSection[]> => {
  const audioContext = getAudioContext();
  try {
    const buffer = await audioContext.decodeAudioData(
      trackBytes.buffer.slice(0),
    );
    const samples = toMono(buffer);
    const frameSize = 2048;
    const hopSize = 1024;
    const { times, values } = computeRmsSeries(
      samples,
      buffer.sampleRate,
      frameSize,
      hopSize,
    );
    const smoothed = smoothSeries(values, 8);
    const duration = buffer.duration;
    const minSectionSeconds = options.minSectionSeconds ?? 12;
    const minSubsectionSeconds = options.minSubsectionSeconds ?? 4;
    const maxSections = options.maxSections ?? 12;
    const maxSubsections = options.maxSubsections ?? 6;
    const boundaries = detectBoundaries(
      times,
      smoothed,
      minSectionSeconds,
      maxSections - 1,
    );
    const sections = buildSections(
      boundaries,
      duration,
      smoothed,
      times,
      maxSections,
    );
    sections.forEach((section) => {
      const subs = extractSubsections(
        section,
        times,
        smoothed,
        minSubsectionSeconds,
        maxSubsections,
      );
      if (subs.length) {
        section.subsections = subs;
      }
    });
    return sections;
  } finally {
    if (typeof audioContext.close === "function") {
      void audioContext.close();
    }
  }
};

const computeBandFrames = async (trackBytes: Uint8Array, options: EqOptions = {}) => {
  const audioContext = getAudioContext();
  try {
    const buffer = await audioContext.decodeAudioData(trackBytes.buffer.slice(0));
    const offline = new OfflineAudioContext(3, buffer.length, buffer.sampleRate);
    const source = offline.createBufferSource();
    source.buffer = buffer;

    const lowFilter = offline.createBiquadFilter();
    lowFilter.type = "lowpass";
    lowFilter.frequency.value = options.lowCutoffHz ?? 200;

    const midFilter = offline.createBiquadFilter();
    midFilter.type = "bandpass";
    midFilter.frequency.value = 700;
    midFilter.Q.value = 0.7;

    const highFilter = offline.createBiquadFilter();
    highFilter.type = "highpass";
    highFilter.frequency.value = options.highCutoffHz ?? 2000;

    const merger = offline.createChannelMerger(3);
    source.connect(lowFilter);
    source.connect(midFilter);
    source.connect(highFilter);
    lowFilter.connect(merger, 0, 0);
    midFilter.connect(merger, 0, 1);
    highFilter.connect(merger, 0, 2);
    merger.connect(offline.destination);

    source.start(0);
    const rendered = await offline.startRendering();
    const low = rendered.getChannelData(0);
    const mid = rendered.getChannelData(1);
    const high = rendered.getChannelData(2);

    const frameSize = Math.max(256, options.frameSize ?? 2048);
    const hopSize = Math.max(128, options.hopSize ?? 1024);
    const frames: Array<{ time: number; low: number; mid: number; high: number }> = [];

    let maxLow = 1e-6;
    let maxMid = 1e-6;
    let maxHigh = 1e-6;
    for (let i = 0; i + frameSize <= low.length; i += hopSize) {
      let sumLow = 0;
      let sumMid = 0;
      let sumHigh = 0;
      for (let j = 0; j < frameSize; j += 1) {
        const l = low[i + j];
        const m = mid[i + j];
        const h = high[i + j];
        sumLow += l * l;
        sumMid += m * m;
        sumHigh += h * h;
      }
      const rmsLow = Math.sqrt(sumLow / frameSize);
      const rmsMid = Math.sqrt(sumMid / frameSize);
      const rmsHigh = Math.sqrt(sumHigh / frameSize);
      maxLow = Math.max(maxLow, rmsLow);
      maxMid = Math.max(maxMid, rmsMid);
      maxHigh = Math.max(maxHigh, rmsHigh);
      frames.push({
        time: i / rendered.sampleRate,
        low: rmsLow,
        mid: rmsMid,
        high: rmsHigh,
      });
    }

    return { frames, maxLow, maxMid, maxHigh };
  } finally {
    if (typeof audioContext.close === "function") {
      void audioContext.close();
    }
  }
};

class Show {
  devices: Device[];
  trackBytes: Uint8Array;
  sections: ShowSection[];
  deviceGroups: DeviceGroupMap;
  skipAnalyze: boolean;
  keyframeActions: SceneCueTimelineAction[];
  keyframeRecords: SceneCueTimelineRecord[];
  keyframeAutomation: Record<string, SceneCueTimelinePoint[]>;
  keyframeByTime: Map<number, string>;
  areas: {
    first: (areas: string[], handler: (device: Device) => void) => void;
    all: (
      areas?: string[],
      handler?: (device: Device) => void,
    ) => Record<string, Device[]>;
  };
  constructor(devices: Device[], trackBytes: Uint8Array) {
    this.devices = devices;
    this.trackBytes = trackBytes;
    this.sections = [];
    this.deviceGroups = {};
    this.skipAnalyze = false;
    this.keyframeActions = [];
    this.keyframeRecords = [];
    this.keyframeAutomation = {};
    this.keyframeByTime = new Map();
    this.areas = {
      first: (areas: string[], handler: (device: Device) => void) => {
        if (!Array.isArray(areas) || !areas.length) return;
        const groups = this.getDeviceGroups();
        for (const area of areas) {
          const ids = groups[area] ?? [];
          if (!ids.length) continue;
          ids.forEach((id) => {
            const device = this.devices.find((item) => String(item.id) === id);
            if (device) handler(device);
          });
          break;
        }
      },
      all: (areas?: string[], handler?: (device: Device) => void) => {
        const groups = this.getDeviceGroups();
        const allAreas = Array.isArray(areas) && areas.length
          ? areas
          : Object.keys(groups);
        const map: Record<string, Device[]> = {};
        allAreas.forEach((area) => {
          const ids = groups[area] ?? [];
          const devicesForArea = ids
            .map((id) => this.devices.find((item) => String(item.id) === id))
            .filter((device): device is Device => Boolean(device));
          map[area] = devicesForArea;
        });
        if (handler && Array.isArray(areas) && areas.length) {
          const visited = new Set<string>();
          areas.forEach((area) => {
            const list = map[area] ?? [];
            list.forEach((device) => {
              const id = String(device.id ?? "");
              if (!id || visited.has(id)) return;
              visited.add(id);
              handler(device);
            });
          });
        }
        return map;
      },
    };
  }

  async analyze() {
    this.sections = await parseShowSections(this.trackBytes);
    return this.sections;
  }
  analyzeDevices() {
    const devices = this.devices ?? [];
    const groups: DeviceGroupMap = {};
    const add = (group: string, deviceId: string) => {
      if (!group || !deviceId) return;
      const list = groups[group] ?? [];
      if (!list.includes(deviceId)) {
        list.push(deviceId);
      }
      groups[group] = list;
    };

    const positions = devices
      .map((device) => ({
        id: String(device.id ?? ""),
        x: Number(device.position?.x ?? 0),
        y: Number(device.position?.y ?? 0),
        type: String(
          device.device_type_id ?? device.device_type ?? device.ID ?? device.name ?? "",
        ).toUpperCase(),
        name: String(device.name ?? "").toUpperCase(),
      }))
      .filter((device) => device.id);

    if (!positions.length) {
      this.deviceGroups = groups;
      return groups;
    }

    const xs = positions.map((p) => p.x);
    const ys = positions.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    const leftCut = minX + width * 0.33;
    const rightCut = minX + width * 0.66;
    const frontCut = minY + height * 0.33;
    const backCut = minY + height * 0.66;
    const topCut = minY + height * 0.25;
    const floorCut = minY + height * 0.75;

    const isWash = (type: string) => type.includes("WASH") || type.includes("PAR");
    const isSpot = (type: string) => type.includes("SPOT");
    const isBeam = (type: string) => type.includes("BEAM");
    const isStrobe = (type: string) => type.includes("STROBE");
    const isLaser = (type: string) => type.includes("LASER");
    const isFx = (type: string) =>
      isStrobe(type) || isLaser(type) || type.includes("BLINDER") || type.includes("FX");
    const isTruss = (type: string) => type.includes("TRUSS");
    const isStage = (type: string) => type.includes("STAGE");
    const isWing = (type: string, name: string) =>
      type.includes("WING") || name.includes("WING") || name.includes("TOWER");

    positions.forEach((device) => {
      const { id, x, y, type, name } = device;
      const isLeft = x <= leftCut;
      const isRight = x >= rightCut;
      const isCenterX = !isLeft && !isRight;
      const isFront = y <= frontCut;
      const isBack = y >= backCut;
      const isCenterY = !isFront && !isBack;
      const isTop = y <= topCut;
      const isFloor = y >= floorCut;

      if (isFront) add("FRONT", id);
      if (isBack) add("BACK", id);
      if (isLeft) add("SIDE_LEFT", id);
      if (isRight) add("SIDE_RIGHT", id);
      if (isLeft || isRight) add("SIDE", id);
      if (isTop) add("TOP", id);
      if (isFloor) add("FLOOR", id);

      if (isFront && isLeft) add("FRONT_LEFT", id);
      if (isFront && isRight) add("FRONT_RIGHT", id);
      if (isFront && isCenterX) add("FRONT_CENTER", id);
      if (isBack && isLeft) add("BACK_LEFT", id);
      if (isBack && isRight) add("BACK_RIGHT", id);
      if (isBack && isCenterX) add("BACK_CENTER", id);

      if (isTop && isFront) add("TOP_FRONT", id);
      if (isTop && isBack) add("TOP_BACK", id);
      if (isTop && isCenterX) add("TOP_CENTER", id);

      if (isFloor && isFront) add("FLOOR_FRONT", id);
      if (isFloor && isBack) add("FLOOR_BACK", id);
      if (isFloor && isLeft) add("FLOOR_LEFT", id);
      if (isFloor && isRight) add("FLOOR_RIGHT", id);

      if (isTruss(type)) {
        add("TRUSS_TOP", id);
        if (isFront) add("TRUSS_FRONT", id);
        if (isBack) add("TRUSS_BACK", id);
        if (isLeft) add("TRUSS_LEFT", id);
        if (isRight) add("TRUSS_RIGHT", id);
        if (isCenterX) add("TRUSS_CENTER", id);
        if (isFront && isLeft) add("TRUSS_FRONT_LEFT", id);
        if (isFront && isRight) add("TRUSS_FRONT_RIGHT", id);
        if (isBack && isLeft) add("TRUSS_BACK_LEFT", id);
        if (isBack && isRight) add("TRUSS_BACK_RIGHT", id);
      }

      if (isWing(type, name)) {
        if (isLeft) add("WING_LEFT", id);
        if (isRight) add("WING_RIGHT", id);
        if (isFront && isLeft) add("WING_FRONT_LEFT", id);
        if (isFront && isRight) add("WING_FRONT_RIGHT", id);
        if (isBack && isLeft) add("WING_BACK_LEFT", id);
        if (isBack && isRight) add("WING_BACK_RIGHT", id);
      }

      if (isWash(type)) {
        if (isFront) add("WASH_FRONT", id);
        if (isBack) add("WASH_BACK", id);
        if (isTop) add("WASH_TOP", id);
        if (isLeft || isRight) add("WASH_SIDE", id);
      }
      if (isSpot(type)) {
        if (isFront) add("SPOT_FRONT", id);
        if (isBack) add("SPOT_BACK", id);
        if (isTop) add("SPOT_TOP", id);
      }
      if (isBeam(type)) {
        if (isFront) add("BEAM_FRONT", id);
        if (isBack) add("BEAM_BACK", id);
        if (isTop) add("BEAM_TOP", id);
        if (isLeft || isRight) add("BEAM_SIDE", id);
      }
      if (isFx(type)) {
        if (isFront) add("FX_FRONT", id);
        if (isBack) add("FX_BACK", id);
        if (isTop) add("FX_TOP", id);
        if (isFloor) add("FX_FLOOR", id);
      }

      if (isStage(type)) {
        if (isFront) add("STAGE_FRONT", id);
        if (isBack) add("STAGE_BACK", id);
        if (isLeft) add("STAGE_LEFT", id);
        if (isRight) add("STAGE_RIGHT", id);
        if (isCenterX) add("STAGE_CENTER", id);
        if (isFloor) add("STAGE_FLOOR", id);
        if (isFront && (isLeft || isRight)) add("STAGE_EDGE", id);
        if (isFront && isLeft) add("STAGE_CORNER_LEFT", id);
        if (isFront && isRight) add("STAGE_CORNER_RIGHT", id);
      } else {
        if (isFront) add("STAGE_FRONT", id);
        if (isBack) add("STAGE_BACK", id);
        if (isCenterX) add("STAGE_CENTER", id);
        if (isLeft) add("STAGE_LEFT", id);
        if (isRight) add("STAGE_RIGHT", id);
        if (isFloor) add("STAGE_FLOOR", id);
        if (isFront && (isLeft || isRight)) add("STAGE_EDGE", id);
        if (isFront && isLeft) add("STAGE_CORNER_LEFT", id);
        if (isFront && isRight) add("STAGE_CORNER_RIGHT", id);
      }

      if (isFront && isCenterX) add("PRIMARY", id);
      if (isFront && (isLeft || isRight)) add("SECONDARY", id);
      if (isBack || isFx(type)) add("ACCENT", id);
      if (isFloor || isLeft || isRight) add("FILL", id);
      if (isFront && isCenterX) add("KEY", id);
      if (isBack || isTop) add("RIM", id);

      if (isFront && isCenterX) add("ARTIST_CENTER", id);
      if (isFront && isLeft) add("ARTIST_LEFT", id);
      if (isFront && isRight) add("ARTIST_RIGHT", id);
      if (isFront && isCenterX) add("ARTIST", id);
      if (isBack && isCenterX) add("DRUMS", id);
      if (isFront && isCenterX) add("VOCALS", id);
      if (isBack && isCenterX) add("DJ_BOOTH", id);

      if (isFront) add("CROWD", id);
      if (isFront) add("CROWD_FRONT", id);
      if (isFront && isCenterX) add("CROWD_CENTER", id);
      if (isFront && isLeft) add("CROWD_LEFT", id);
      if (isFront && isRight) add("CROWD_RIGHT", id);
      if (isLeft || isRight) add("CROWD_SWEEP", id);
      if (type.includes("BLINDER") || isStrobe(type)) add("CROWD_BLINDER", id);

      if (isTop || isTruss(type)) add("OVERHEAD", id);
      if (isTop) add("DOWNLIGHT", id);
      if (isFloor) add("UPLIGHT", id);
      if (isLeft || isRight) add("CROSS_LIGHT", id);
      if (isBack) add("SILHOUETTE", id);

      if (isSpot(type)) add("FOLLOW_SPOT_POSITION", id);
      if (isLaser(type)) add("LASER_POSITION", id);
      if (isStrobe(type)) add("STROBE_POSITION", id);
    });

    this.deviceGroups = groups;
    return groups;
  }

  getDeviceGroups() {
    if (!Object.keys(this.deviceGroups).length) {
      this.analyzeDevices();
    }
    return this.deviceGroups;
  }

  addKeyframe(device: Device, channelName: string, value: number, time: number) {
    const channel = device.channels?.find((item) => item.name === channelName || item.id === channelName);
    if (!channel) return;
    const deviceId = String(device.id ?? "");
    const channelId = normalizeChannelId(channel.id ?? channel.name ?? channel.key ?? "");
    if (!deviceId || !channelId) return;
    const markerTime = Math.round(Math.max(0, Number(time) || 0) * 1000) / 1000;
    let actionId = this.keyframeByTime.get(markerTime);
    if (!actionId) {
      actionId = `kf-${markerTime.toFixed(3).replace(".", "_")}`;
      this.keyframeByTime.set(markerTime, actionId);
      const duration = 0.1;
      this.keyframeActions.push({
        id: actionId,
        start: markerTime,
        end: markerTime + duration,
        effectId: "record_point",
      });
      this.keyframeAutomation[actionId] = [
        { id: `${actionId}-start`, x: 0, y: 1 },
        { id: `${actionId}-end`, x: 1, y: 1 },
      ];
    }
    this.keyframeRecords.push({
      time: markerTime,
      deviceId,
      channelId,
      value: clampByte(value),
      actionId,
    });
  }

  addKeyframeRgb(
    device: Device,
    rgb: { r: number; g: number; b: number },
    time: number,
    dimmerValue = 255,
  ) {
    this.addKeyframe(device, "CH_RED", rgb.r, time);
    this.addKeyframe(device, "CH_GREEN", rgb.g, time);
    this.addKeyframe(device, "CH_BLUE", rgb.b, time);
    this.addKeyframe(device, "CH_DIMMER", dimmerValue, time);
  }

  parseShowSections = parseShowSections;

  eq(handler: (frame: EqFrame) => void, options: EqOptions = {}) {
    void (async () => {
      const { frames, maxLow, maxMid, maxHigh } = await computeBandFrames(
        this.trackBytes,
        options,
      );
      frames.forEach((frame) => {
        const lowDb = 20 * Math.log10(frame.low + 1e-6);
        const midDb = 20 * Math.log10(frame.mid + 1e-6);
        const highDb = 20 * Math.log10(frame.high + 1e-6);
        handler({
          time: frame.time,
          low: lowDb,
          mid: midDb,
          high: highDb,
          percentage: {
            low: frame.low / maxLow,
            mid: frame.mid / maxMid,
            high: frame.high / maxHigh,
          },
        });
      });
    })();
  }

  export(options: { includeSections?: boolean } = {}) {
    const actions: SceneCueTimelineAction[] = [];
    const records: SceneCueTimelineRecord[] = [];
    const automation: Record<string, SceneCueTimelinePoint[]> = {};
    const devices = this.devices ?? [];

    const makeRecords = (time: number, value: number, actionId: string) => {
      devices.forEach((device) => {
        const deviceId = String(device.id ?? "");
        if (!deviceId) return;
        device.channels?.forEach((channel) => {
          const channelId = String(channel.key ?? "");
          if (!channelId) return;
          records.push({
            time,
            deviceId,
            channelId,
            value,
            actionId,
          });
        });
      });
    };

    const addAction = (start: number, end: number, energy: number, id: string) => {
      const actionId = id;
      actions.push({
        id: actionId,
        start,
        end,
        effectId: "record_point",
      });
      automation[actionId] = [
        { id: `${actionId}-start`, x: 0, y: 1 },
        { id: `${actionId}-end`, x: 1, y: 1 },
      ];
      const intensity = clampByte((energy || 0) * 255);
      const markerTime = Math.round(start * 1000) / 1000;
      makeRecords(markerTime, intensity, actionId);
    };

    let maxEnd = 0;
    if (options.includeSections) {
      this.sections.forEach((section, index) => {
        addAction(section.start, section.end, section.energy, `section-${index}`);
        maxEnd = Math.max(maxEnd, section.end);
        section.subsections?.forEach((sub, subIndex) => {
          addAction(sub.start, sub.end, sub.energy, `section-${index}-sub-${subIndex}`);
          maxEnd = Math.max(maxEnd, sub.end);
        });
      });
    }
    if (this.keyframeActions.length) {
      actions.push(...this.keyframeActions);
    }
    if (this.keyframeRecords.length) {
      records.push(...this.keyframeRecords);
    }
    Object.assign(automation, this.keyframeAutomation);
    this.keyframeActions.forEach((action) => {
      maxEnd = Math.max(maxEnd, action.end);
    });

    const timeline: SceneCueTimeline = {
      actions,
      records: records.sort((a, b) => a.time - b.time),
      automation,
      endTime: maxEnd,
      loop: false,
    };

    return timeline;
  }
}

export default Show;
