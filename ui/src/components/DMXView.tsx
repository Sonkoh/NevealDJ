import { useEffect, useMemo, useState } from "react";
import DMXChannel from "./DMXChannel";
import Fader from "./Fader";

const clampByte = (value: number) => {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 0;
  return Math.min(255, Math.max(0, n));
};

type Props = {
  range: Array<number>;
};

function DMXView({ range }: Props) {
  const channels = useMemo(() => Array.from(range), [range]);
  const [values, setValues] = useState<Record<number, number>>({});

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const universe = await (window as any).nevealdj?.getDmxUniverse?.();
        if (!mounted) return;
        if (Array.isArray(universe)) {
          const next: Record<number, number> = {};
          channels.forEach((ch) => {
            const raw = universe[ch] ?? 0;
            next[ch] = clampByte(raw);
          });
          setValues(next);
        } else {
          const next: Record<number, number> = {};
          channels.forEach((ch) => {
            next[ch] = 0;
          });
          setValues(next);
        }
      } catch (err) {
        console.warn("[DMXView] failed to load DMX universe", err);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [channels]);

  useEffect(() => {
    setValues((prev) => {
      const next: Record<number, number> = {};
      channels.forEach((ch) => {
        next[ch] = prev[ch] ?? 0;
      });
      return next;
    });
  }, [channels]);

  const handleChange = (channel: number, raw: number) => {
    const value = clampByte(raw);
    setValues((prev) => ({ ...prev, [channel]: value }));
    try {
      (window as any).nevealdj?.setDmxValue?.(channel, value);
    } catch (err) {
      console.warn("[DMXView] failed to persist DMX value", err);
    }
  };

  const getValue = (channel: number) => values[channel] ?? 0;
  console.log(range)
  return (
    <main className="flex flex-row h-full max-w-[100vw] overflow-x-scroll">
      {range.map((channel: number) => (
        <main>
          <div className="module p-1 cursor-grab active:cursor-grabbing">
            <p className="text-sm text-center text-gray-400 font-bold text-[.8em]">CH{(channel + 1).toString().padStart(3, '0').slice(-3)}</p>
          </div>
          <div className="module-1 h-full p-2 px-4 flex justify-center flex-col items-center">
            <DMXChannel value={getValue(channel)} />
            <Fader value={getValue(channel)} height={200} ticks={25} min={0} max={255} onChange={(next) => handleChange(channel, next)} progressive={true} />
          </div>
        </main>
      ))}
      <div className="module-1 w-full"></div>
    </main>
  );
}

export default DMXView;