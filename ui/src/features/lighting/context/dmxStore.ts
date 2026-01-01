import { useSyncExternalStore } from "react";

type Listener = () => void;

const channelListeners = new Map<number, Set<Listener>>();
const dmxValues: Record<number, number> = {};
const universeListeners = new Set<Listener>();

const clampByte = (value: number) => {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 0;
  return Math.min(255, Math.max(0, n));
};

const notifyChannel = (channel: number) => {
  const listeners = channelListeners.get(channel);
  if (!listeners) return;
  listeners.forEach((listener) => listener());
};

const notifyUniverse = () => {
  universeListeners.forEach((listener) => listener());
};

const setCssVar = (channel: number, value: number) => {
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty(`--dmx-ch-${channel}`, String(value));
  document.documentElement.style.setProperty(
    `--dmx-ch-${channel}-nz`,
    value > 0 ? "1" : "0",
  );
};

export const getDmxValue = (channel: number) => dmxValues[channel] ?? 0;

export const setDmxValueInStore = (channel: number, raw: number) => {
  const idx = Math.floor(Number(channel));
  if (!Number.isFinite(idx) || idx < 0) return null;
  const value = clampByte(raw);
  if (dmxValues[idx] === value) {
    return { channel: idx, value, changed: false };
  }
  dmxValues[idx] = value;
  setCssVar(idx, value);
  notifyChannel(idx);
  notifyUniverse();
  return { channel: idx, value, changed: true };
};

export const setDmxUniverseInStore = (universe: ArrayLike<number>) => {
  const changedChannels: number[] = [];
  const len = universe.length ?? 0;
  for (let i = 0; i < len; i += 1) {
    const value = clampByte((universe as any)[i]);
    if (dmxValues[i] !== value) {
      dmxValues[i] = value;
      setCssVar(i, value);
      changedChannels.push(i);
    }
  }
  if (changedChannels.length) {
    changedChannels.forEach((channel) => notifyChannel(channel));
    notifyUniverse();
  }
};

const subscribeDmxChannel = (channel: number, listener: Listener) => {
  const idx = Math.floor(Number(channel));
  if (!Number.isFinite(idx) || idx < 0) {
    return () => {};
  }
  let listeners = channelListeners.get(idx);
  if (!listeners) {
    listeners = new Set();
    channelListeners.set(idx, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners?.delete(listener);
    if (listeners && listeners.size === 0) {
      channelListeners.delete(idx);
    }
  };
};

export const subscribeDmxChannels = (channels: number[], listener: Listener) => {
  if (!Array.isArray(channels) || channels.length === 0) {
    return () => {};
  }
  const unsubs = channels.map((channel) => subscribeDmxChannel(channel, listener));
  return () => {
    unsubs.forEach((unsub) => unsub());
  };
};

export const subscribeDmxUniverse = (listener: Listener) => {
  universeListeners.add(listener);
  return () => {
    universeListeners.delete(listener);
  };
};

export const useDmxValue = (channel: number) => {
  const getSnapshot = () => getDmxValue(channel);
  const subscribe = (listener: Listener) => subscribeDmxChannel(channel, listener);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
};

export { clampByte };
