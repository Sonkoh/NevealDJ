import { createContext, Dispatch, SetStateAction, useContext } from "react";
import { Track } from "../shared";

interface DeckContextValue {
    data: DeckData;
    setData: Dispatch<SetStateAction<DeckData>>;
}

export interface DeckHotCue {
    playback: number,
    loop_in_playback: number | null,
    loop_out_playback: number | null,
}

export interface DeckData {
    id: number,
    playback: number,
    playback_rate: number,
    playing: boolean,
    vinyl: boolean,
    slip: boolean,
    cue_playback: number | null,
    cue_previewing: boolean,
    loop_in_playback: number | null,
    loop_out_playback: number | null,
    loop_active: boolean,
    loop_size_beats: number,
    hot_cues: Array<DeckHotCue | null>,
    track: Track | null
}

export const DeckContext = createContext<DeckContextValue | null>(null);

export function useDeckContext() {
    const ctx = useContext(DeckContext);
    if (!ctx) {
        throw new Error("useDeckContext debe usarse dentro de DeckContext.Provider");
    }
    return ctx;
}

export function formatTime(time: number) {
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);
    const centiseconds = Math.floor((time % 1) * 100);

    return (
        String(minutes).padStart(2, '0') + ':' +
        String(seconds).padStart(2, '0') + '.' +
        String(centiseconds).padStart(2, '0')
    );
}
