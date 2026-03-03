import { invoke } from "@/tauri/invoke";
import { listen } from "@tauri-apps/api/event";

import { useEffect, useState } from "react";

import { DeckContext, DeckData } from "./Context";

import { DeckVinylButtons } from "./VinylButtons";
import { DeckPitchFader } from "./PitchFader";
import { DeckBootConfig } from "./BootConfig";
import { DeckLoopPanel } from "./LoopPanel";
import { DeckJogWheel } from "./JogWheel";
import { DeckWaveform } from "./Waveform";
import { DeckButtons } from "./Buttons";
import { DeckHotCues } from "./HotCues";
import { DeckTopBar } from "./Topbar";

export function Deck({ deck }: { deck: number }) {
    const DEFAULT_DECK = {
        id: deck,
        playback: 0,
        playback_rate: 1,
        playing: false,
        vinyl: false,
        slip: false,
        cue_playback: null,
        cue_previewing: false,
        loop_in_playback: null,
        loop_out_playback: null,
        loop_active: false,
        loop_size_beats: 4,
        hot_cues: [null, null, null, null, null, null, null, null],
        track: null
    } as DeckData;

    const [data, setData] = useState<DeckData>(DEFAULT_DECK);
    const order = deck % 2 == 0 ? "flex-row-reverse" : "flex-row";
    const norder = deck % 2 == 1 ? "flex-row-reverse" : "flex-row";

    useEffect(() => {
        (async () => {
            const deckData = await invoke<DeckData | null>("get_deck", { id: deck });
            if (deckData) {
                setData(deckData);
            }
        })();
    }, [deck]);

    useEffect(() => {
        let cancelled = false;
        let unlisten: (() => void) | null = null;

        listen<DeckData>("deck_state_changed", (event) => {
            if (cancelled) return;
            const payload = event.payload;
            if (!payload || payload.id !== deck) return;
            setData(payload);
        }).then((stop) => {
            unlisten = stop;
        });

        return () => {
            cancelled = true;
            if (unlisten) unlisten();
        };
    }, [deck]);

    return (
        <DeckContext.Provider value={{ data, setData }}>
            <main className={`flex ${order}`}>
                <DeckPitchFader />
                <main className="flex-1 flex flex-col">
                    <DeckTopBar />
                    <DeckWaveform />
                    <div className="module-1">
                        <DeckHotCues />
                    </div>
                    <main className={`flex ${order}`}>
                        <main className={`flex-1 p-2 bg-module flex items-center gap-2 ${norder}`}>
                            <DeckButtons />
                            <DeckLoopPanel />
                            <DeckBootConfig />
                            <DeckVinylButtons />
                        </main>
                        <div className="bg-module p-2">
                            <DeckJogWheel />
                        </div>
                    </main>
                </main>
            </main>
        </DeckContext.Provider>
    );
}

