export type FixedColorWheelStop = {
  name: string;
  color: string;
  value: number;
};

// Values match the fixed wheel slots used by the CH_COLOR helper in DMXChannelsView.
export const FIXED_COLOR_WHEEL: FixedColorWheelStop[] = [
  { name: "Open", color: "#ffffff", value: 0 },
  { name: "Red", color: "#ff3b30", value: 36 },
  { name: "Orange", color: "#ff9500", value: 73 },
  { name: "Yellow", color: "#ffd60a", value: 109 },
  { name: "Green", color: "#34c759", value: 146 },
  { name: "Cyan", color: "#32ade6", value: 182 },
  { name: "Blue", color: "#007aff", value: 219 },
  { name: "Magenta", color: "#af52de", value: 255 },
];

export const getNearestFixedColorWheelStop = (value: number) => {
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(255, Math.round(value))) : 0;
  return FIXED_COLOR_WHEEL.reduce((best, entry) => {
    if (!best) return entry;
    const bestDist = Math.abs(best.value - clamped);
    const nextDist = Math.abs(entry.value - clamped);
    return nextDist < bestDist ? entry : best;
  }, null as FixedColorWheelStop | null) ?? FIXED_COLOR_WHEEL[0];
};

