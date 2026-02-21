import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { useEffect, useState } from "react";

import { DeckContext, DeckData } from "./Context";

import { DeckPitchFader } from "./PitchFader";
import { DeckLoadButton } from "./LoadButton";
import { DeckVinylFader } from "./VinylFader";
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
                        <main className={`flex-1 p-2 module flex items-center gap-2 ${norder}`}>
                            <DeckButtons />
                            <DeckLoopPanel />
                            <div className="flex flex-col gap-1 w-15 h-full items-center">
                                <main className="px-px pb-px w-full">
                                    <DeckLoadButton />
                                </main>
                                <div className="flex-1 flex flex-col gap-1">
                                    <b className="text-[.6em] text-gray-400 flex">VINYL</b>
                                    <div className="flex-1">
                                        <DeckVinylFader />
                                    </div>
                                </div>
                            </div>
                        </main>
                        <div className="module p-2">
                            <DeckJogWheel />
                        </div>
                    </main>
                </main>
            </main>
        </DeckContext.Provider>
    );
}
