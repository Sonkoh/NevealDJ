import { useEffect, useMemo, useRef, useState } from "react";

import {
    WheelPicker,
    WheelPickerWrapper,
    type WheelPickerOption
} from "@/components/ui/wheel-picker"
import { useDeckContext } from "./Context";
import { getTrackTempo, setTrackTempo } from "../shared";
import { useNotify } from "@/notifications/NotificationsContext";

const TEMPO_COMMIT_DELAY_MS = 10;

function Wheel() {
    return (
        <div className="col-start-1 row-start-1 size-[110px] rounded-full border-11 border-white mask-conic-from-95% mask-conic-to-95% cursor-grab active:cursor-grabbing">
        </div>
    );
}

function Data({ trackPath }: { trackPath: string }) {
    const notify = useNotify();
    const [integerValue, setIntegerValue] = useState<number>(128);
    const [decimalsValue, setDecimalsValue] = useState<number>(0);
    const userTouchedRef = useRef(false);
    const commitTimerRef = useRef<number | null>(null);
    const lastCommittedRef = useRef<number | null>(null);
    const commitInFlightRef = useRef(false);
    const queuedCommitRef = useRef<number | null>(null);
    const activeTrackRef = useRef(trackPath);

    const integer = useMemo<WheelPickerOption[]>(
        () =>
            Array.from({ length: 500 }, (_, i) => ({
                label: String(i),
                value: i
            } as WheelPickerOption)).reverse(),
        []
    );

    const decimals = useMemo<WheelPickerOption[]>(
        () =>
            Array.from({ length: 100 }, (_, i) => ({
                label: String(i).padStart(2, "0"),
                value: i
            } as WheelPickerOption)).reverse(),
        []
    );

    useEffect(() => {
        activeTrackRef.current = trackPath;
        userTouchedRef.current = false;
        queuedCommitRef.current = null;
        let cancelled = false;
        (async () => {
            const tempo = await getTrackTempo(trackPath).catch(() => null);
            if (cancelled || userTouchedRef.current) return;
            if (!tempo || !Number.isFinite(tempo) || tempo <= 0) return;
            const clamped = Math.max(0, Math.min(499.99, tempo));
            const int = Math.floor(clamped);
            const dec = Math.round((clamped - int) * 100) % 100;
            setIntegerValue(int);
            setDecimalsValue(dec);
            lastCommittedRef.current = Number(clamped.toFixed(2));
        })();

        return () => {
            cancelled = true;
        };
    }, [trackPath]);

    useEffect(() => {
        return () => {
            if (commitTimerRef.current != null) {
                window.clearTimeout(commitTimerRef.current);
            }
            queuedCommitRef.current = null;
        };
    }, []);

    const flushTempoCommit = async (nextBpm: number) => {
        const rounded = Number(nextBpm.toFixed(2));
        if (lastCommittedRef.current != null && Math.abs(lastCommittedRef.current - rounded) < 0.001) {
            return;
        }

        if (commitInFlightRef.current) {
            queuedCommitRef.current = rounded;
            return;
        }

        commitInFlightRef.current = true;
        try {
            await setTrackTempo(activeTrackRef.current, rounded);
            lastCommittedRef.current = rounded;
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            notify({ message, kind: "error" });
        } finally {
            commitInFlightRef.current = false;
            const queued = queuedCommitRef.current;
            queuedCommitRef.current = null;
            if (queued != null && Math.abs(queued - rounded) >= 0.001) {
                void flushTempoCommit(queued);
            }
        }
    };

    const scheduleCommit = (nextInteger: number, nextDecimals: number) => {
        if (commitTimerRef.current != null) {
            window.clearTimeout(commitTimerRef.current);
        }
        commitTimerRef.current = window.setTimeout(() => {
            const bpm = Math.max(0, Math.min(499.99, nextInteger + nextDecimals / 100));
            void flushTempoCommit(bpm);
        }, TEMPO_COMMIT_DELAY_MS);
    };

    const onIntegerChange = (value: number) => {
        userTouchedRef.current = true;
        setIntegerValue(value);
        scheduleCommit(value, decimalsValue);
    };

    const onDecimalsChange = (value: number) => {
        userTouchedRef.current = true;
        setDecimalsValue(value);
        scheduleCommit(integerValue, value);
    };

    return (
        <div className="w-full h-full flex items-center justify-center px-4">
            <WheelPickerWrapper className="flex items-end">
                <div className="bpm-l w-full">
                    <WheelPicker options={integer} value={integerValue} onValueChange={onIntegerChange} visibleCount={6} dragSensitivity={100} scrollSensitivity={10} />
                </div>
                <div className="px-px relative top-2.25 text-[#ccc]">.</div>
                <div className="bpm-r w-full">
                    <WheelPicker options={decimals} value={decimalsValue} onValueChange={onDecimalsChange} infinite visibleCount={6} dragSensitivity={100} scrollSensitivity={10} />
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
                {data.track ? <Data trackPath={data.track.path} /> : null}
            </div>
            <div className="absolute size-[110px]">
                <Wheel />
            </div>
        </div>
    )
}
