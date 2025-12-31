import DMXChannel from "./DMXChannel";
import Fader from "../../../shared/components/Fader";
import { useLightingContext } from "../context/LightingContext";
import { useDmxValue } from "../context/dmxStore";
import { useI18n } from "../../../i18n";

type Props = {
  range: Array<number>;
  recording?: boolean;
  highlightedChannels?: Set<number>;
  onChannelChange?: (channel: number, value: number) => void;
};

function DmxChannelStrip({
  channel,
  onChange,
  recording,
  isChanged,
}: {
  channel: number;
  onChange: (channel: number, value: number) => void;
  recording?: boolean;
  isChanged?: boolean;
}) {
  const { t } = useI18n();
  const value = useDmxValue(channel);
  const highlight = Boolean(recording && isChanged);
  return (
    <main>
      <div className={`module p-1 cursor-grab active:cursor-grabbing ${highlight ? "ring-1 ring-amber-400/70" : ""}`}>
        <p className="text-sm text-center text-gray-400 font-bold text-[.8em]">
          {t("lighting.channel.prefix")}
          {channel.toString().padStart(3, "0").slice(-3)}
        </p>
      </div>
      <div className="module-1 h-full p-2 px-4 flex justify-center flex-col items-center">
        <DMXChannel value={value} />
        <Fader
          value={value}
          height={200}
          ticks={25}
          min={0}
          max={255}
          onChange={(next) => onChange(channel, next)}
          progressive={true}
        />
      </div>
    </main>
  );
}

function DMXView({ range, recording = false, highlightedChannels, onChannelChange }: Props) {
  const { setDmxValue } = useLightingContext();

  const handleChange = (channel: number, raw: number) => {
    setDmxValue(channel, raw);
    onChannelChange?.(channel, raw);
  };

  return (
    <main className="flex flex-row h-full max-w-[calc(100vw-301px)] overflow-x-scroll">
      {range.map((channel: number) => (
        <DmxChannelStrip
          key={channel}
          channel={channel}
          onChange={handleChange}
          recording={recording}
          isChanged={highlightedChannels?.has(channel)}
        />
      ))}
      <div className="module-1 w-full"></div>
    </main>
  );
}

export default DMXView;
