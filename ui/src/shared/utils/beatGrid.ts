export type BeatGridLine = {
    time: number;
    isBar: boolean;
    index: number;
};

export const BEATS_PER_BAR = 4;

export const buildBeatGrid = ({
    bpm,
    startOffsetSeconds = 0,
    startTime = 0,
    endTime = 0,
    beatsPerBar = BEATS_PER_BAR,
}: {
    bpm: number;
    startOffsetSeconds?: number;
    startTime?: number;
    endTime?: number;
    beatsPerBar?: number;
}): BeatGridLine[] => {
    if (!Number.isFinite(bpm) || bpm <= 0) {
        return [];
    }
    const secondsPerBeat = 60 / bpm;
    const offset = Number.isFinite(startOffsetSeconds) ? startOffsetSeconds : 0;
    const rangeStart = Number.isFinite(startTime) ? startTime : 0;
    const rangeEnd = Number.isFinite(endTime) ? endTime : rangeStart;

    const beatsToZero = Math.max(0, Math.ceil(-offset / secondsPerBeat));
    const firstBarIndex = Math.ceil(beatsToZero / beatsPerBar) * beatsPerBar;
    const startIndex = Math.max(beatsToZero, Math.ceil((rangeStart - offset) / secondsPerBeat));
    const lines: BeatGridLine[] = [];

    let idx = startIndex;
    let time = offset + idx * secondsPerBeat;
    while (time <= rangeEnd) {
        const isBar = (idx - firstBarIndex) % beatsPerBar === 0;
        lines.push({ time, isBar, index: idx });
        idx += 1;
        time = offset + idx * secondsPerBeat;
    }
    return lines;
};
