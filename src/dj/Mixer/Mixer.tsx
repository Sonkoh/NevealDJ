import { useState } from "react";
import { Knob } from "primereact/knob";
import { useI18n } from "@/i18n";
import Fader from "@/components/Fader";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function MixerLevelMeter({ channel, size = "1" }: { channel: number, size?: string }) {
    const colors = [
        "#22c55e", "#22c55e",
        "#16a34a", "#16a34a",
        "#a3e635", "#eab308",
        "#f97316", "#f97316",
        "#facc15", "#f97316",
        "#b91c1c", "#7f1d1d",
    ];

    return (
        <div className="flex items-center">
            <div className="flex flex-col justify-end rounded-sm bg-gray-900/80 gap-0.5 px-0.5 py-[3px] transform-[rotate(180deg)]">
                {Array.from({ length: colors.length }, (_, idx) => {
                    const filled = idx < colors.length;
                    const color = colors[idx] ?? "#22c55e";
                    return (
                        <div
                            key={idx}
                            className={`w-0.75 h-${size} last:mb-0 rounded-[1px]`}
                            style={{
                                backgroundColor: filled ? color : "#1f2937",
                                opacity: filled ? 1 : 0.35,
                            }}
                        />
                    );
                })}
            </div>
        </div>
    );
}

function MixerKnob({ text = "top", size = 18, title, value, onChange }: { text?: string, size?: number, title: string, value: number, onChange: (value: number) => void }) {
    const [knobValue, setKnobValue] = useState<number>(value);

    return (
        <div className="grid gap-0.5">
            {text == "top" ? <p className="text-center text-gray-500 text-[8px] font-bold leading-[.8em]">{title}</p> : <></>}
            <Knob
                value={knobValue}
                onChange={(e) => {
                    const next = clamp(e.value, -1, 1);
                    setKnobValue(next);
                    onChange(next)
                }}

                min={-1}
                max={1}

                showValue={false}
                size={size}
                strokeWidth={12}
                valueColor="#fff"
                rangeColor="var(--color-gray-700)"
                className="cursor-grab active:cursor-grabbing flex justify-center"
            />
            {text == "bottom" ? <p className="text-center text-gray-500 text-[8px] font-bold leading-[.8em]">{title}</p> : <></>}
        </div>
    );
}

function MixerEqualizatorKnobs({ channel }: { channel: number }) {
    const { t } = useI18n();

    const EQ_KNOBS = [
        {
            title: t("mixer.eq.high"),
            frequence: "HIGH"
        },
        {
            title: t("mixer.eq.mid"),
            frequence: "MID"
        },
        {
            title: t("mixer.eq.low"),
            frequence: "LOW"
        }
    ];

    return (
        <div className="flex flex-col justify-center gap-2 pe-2.75">
            {EQ_KNOBS.map((eqKnob) => (
                <MixerKnob
                    key={eqKnob.frequence}
                    text="bottom"
                    title={eqKnob.title}
                    value={0}
                    onChange={() => { }}
                />
            ))}
        </div>
    );
}

function MixerEqualizator({ channel }: { channel: number }) {
    const [isolator, setIsolator] = useState(false);
    const { t } = useI18n();

    return (
        <div className="grid gap-1">
            <MixerTrimKnob channel={channel} />
            <button onClick={() => setIsolator(!isolator)} className={`bg-module w-full py-px text-center border-0 cursor-pointer font-semibold text-[.5em] ${isolator ? "text-blue-500/90" : "text-white/50"}`} title={t("mixer.eq.isolator")}>{t("mixer.eq.isolator.short")}</button>
            <div className="flex gap-0.75">
                <MixerLevelMeter channel={channel} />
                <MixerEqualizatorKnobs channel={channel} />
            </div>
        </div>
    );
}

function MixerLevelFader({ channel }: { channel: number }) {
    return (
        <Fader
            value={1}
            onChange={() => { }}
            min={0}
            max={1}
            height={50}
            title={`100%`}
        />
    );
}

function MixerTrimKnob({ channel }: { channel: number }) {
    const { t } = useI18n();
    return (
        <MixerKnob size={20} title={t("mixer.trim")} value={0} onChange={() => { }} />
    );
}

function MixerColorEffectKnob({ channel }: { channel: number }) {
    const { t } = useI18n();
    return (
        <MixerKnob size={24} title={t("mixer.fx")} value={0} onChange={() => { }} />
    );
}

function MixerSeparator() {
    return (
        <div className="px-4 w-full">
            <div className="w-full h-px bg-white/10" />
        </div>
    );
}

function MixerFXButton({ channel }: { channel: number }) {
    const [fx, setFx] = useState(false);
    const { t } = useI18n();

    return (
        <button onClick={() => setFx(!fx)} className={`rounded-xs w-full py-0.5 text-center border-0 cursor-pointer font-semibold text-[7px] ${fx ? "bg-blue-500/90" : "bg-blue-300/20"}`} title={t("mixer.fx")}>{t("mixer.fx")}</button>
    );
}

function MixerCueButton({ channel }: { channel: number }) {
    const [cue, setCue] = useState(false);
    const { t } = useI18n();

    return (
        <button onClick={() => setCue(!cue)} className={`rounded-xs w-full py-0.5 text-center border-0 cursor-pointer font-semibold text-[7px] ${cue ? "bg-amber-500/90" : "bg-amber-300/20"}`} title={t("mixer.cue")}>{t("mixer.cue")}</button>
    );
}

function MixerChannel({ channel }: { channel: number }) {
    return (
        <div className="flex flex-col items-center gap-1 w-12">
            <MixerEqualizator channel={channel} />
            <MixerColorEffectKnob channel={channel} />
            <MixerSeparator />
            <div className="w-full grid grid-cols-2 px-1 gap-px">
                <MixerFXButton channel={channel} />
                <MixerCueButton channel={channel} />
            </div>
            <MixerLevelFader channel={channel} />
        </div>
    );
}

export function Mixer({ decks }: { decks: number[] }) {
    return (
        <main className="module-1 h-full px-px gap-px grid grid-flow-col py-2">
            {decks.map((deck: number) => (
                <MixerChannel key={deck} channel={deck} />
            ))}
        </main>
    );
}
