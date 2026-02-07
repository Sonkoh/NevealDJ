import { useState } from "react";
import { useI18n } from "../../../i18n";
import { Knob } from "primereact/knob";
import Fader from "../../../shared/components/Fader";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function MixerLevelMeter({ channel, size="1" }: { channel: number, size?: string }) {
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
            {EQ_KNOBS.map(eqKnob => <MixerKnob text="bottom" title={eqKnob.title} value={0} onChange={() => { }} />)}
        </div>
    );
}

function MixerEqualizator({ channel }: { channel: number }) {
    const [isolator, setIsolator] = useState(false);
    const { t } = useI18n();

    return (
        <div className="grid gap-1">
            <MixerTrimKnob channel={channel} />
            <button onClick={() => setIsolator(!isolator)} className={`module w-full py-px text-center border-0 cursor-pointer font-semibold text-[.5em] ${isolator ? "text-blue-500/90" : "text-white/50"}`} title={t("mixer.eq.isolator")}>ISO</button>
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
    return (
        <MixerKnob size={20} title={"TRIM"} value={0} onChange={() => { }} />
    );
}

function MixerColorEffectKnob({ channel }: { channel: number }) {
    return (
        <MixerKnob size={24} title={"FX"} value={0} onChange={() => { }} />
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

    return (
        <button onClick={() => setFx(!fx)} className={`rounded-xs w-full py-0.5 text-center border-0 cursor-pointer font-semibold text-[7px] ${fx ? "bg-blue-500/90" : "bg-blue-300/20"}`} title={"FX"}>FX</button>
    );
}

function MixerCueButton({ channel }: { channel: number }) {
    const [cue, setCue] = useState(false);

    return (
        <button onClick={() => setCue(!cue)} className={`rounded-xs w-full py-0.5 text-center border-0 cursor-pointer font-semibold text-[7px] ${cue ? "bg-amber-500/90" : "bg-amber-300/20"}`} title={"CUE"}>CUE</button>
    );
}

function MixerMasterKnob() {
    return (
        <MixerKnob text="bottom" size={22} title={"MASTER"} value={0} onChange={() => { }} />
    );
}

function MixerHeadphonesKnob() {
    return (
        <MixerKnob text="bottom" size={20} title={"PHONES"} value={0} onChange={() => { }} />
    );
}

function MixerLevelMaster() {
    return (
        <div className="flex gap-2 justify-center py-1">
            <div className="text-[8px]">
                <MixerLevelMeter size={"2"} channel={100} />
                <b>L</b>
            </div>
            <div className="text-[8px]">
                <MixerLevelMeter size={"2"} channel={101} />
                <b>R</b>
            </div>
        </div>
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

function Mixer({ decksIds }: { decksIds: number[] }) {
    return (
        <main className="grid grid-flow-col gap-px">
            <div className="module-1 h-full py-2 w-10 flex flex-col items-center gap-1">
                <MixerMasterKnob />
                <MixerLevelMaster />
                <MixerSeparator />
                <MixerHeadphonesKnob />
                <MixerSeparator />

            </div>
            <main className="module-1 h-full px-px gap-px grid grid-flow-col py-2">
                {decksIds.map((deckId: number) => (<MixerChannel channel={deckId} />))}
            </main>
            <div className="module-1 w-12 h-full"></div>
        </main>
    );
}

export default Mixer;
