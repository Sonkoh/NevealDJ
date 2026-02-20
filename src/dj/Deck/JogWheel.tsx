import { useState } from "react";

import {
    WheelPicker,
    WheelPickerWrapper,
    type WheelPickerOption
} from "@/components/ui/wheel-picker"
import { useDeckContext } from "./Context";

function Wheel() {
    return (
        <div className="col-start-1 row-start-1 size-[110px] rounded-full border-11 border-white mask-conic-from-95% mask-conic-to-95% cursor-grab active:cursor-grabbing">
        </div>
    );
}

function Data() {
    const [integerValue, setIntegerValue] = useState<number>(128);
    const [decimalsValue, setDecimalsValue] = useState<number>(0);

    const integer: WheelPickerOption[] = Array.from({ length: 500 }, (_, i) => ({
        label: String(i),
        value: i
    } as WheelPickerOption)).reverse()

    const decimals: WheelPickerOption[] = Array.from({ length: 100 }, (_, i) => ({
        label: String(i).padStart(2, "0"),
        value: i
    } as WheelPickerOption)).reverse()
    return (
        <div className="w-full h-full flex items-center justify-center px-4">
            <WheelPickerWrapper className="flex items-end">
                <div className="bpm-l w-full">
                    <WheelPicker options={integer} value={integerValue} onValueChange={setIntegerValue} visibleCount={6} dragSensitivity={100} scrollSensitivity={10} />
                </div>
                <div className="px-px relative top-2.25 text-[#ccc]">.</div>
                <div className="bpm-r w-full">
                    <WheelPicker options={decimals} value={decimalsValue} onValueChange={setDecimalsValue} infinite visibleCount={6} dragSensitivity={100} scrollSensitivity={10} />
                </div>
            </WheelPickerWrapper>
        </div>
    );
}

export function DeckJogWheel() {
    const { data } = useDeckContext();
    return (
        <div className="rounded-full module-1 shadow size-[110px] relative">
            <div className="absolute size-[110px] z-20">
                {data.track ? <Data /> : null}
            </div>
            <div className="absolute size-[110px]">
                <Wheel />
            </div>
        </div>
    )
}