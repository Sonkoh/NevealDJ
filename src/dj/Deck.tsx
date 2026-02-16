import Fader from "@/components/Fader";
import { useI18n } from "@/i18n";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";

function DeckPitchFader({ deck }: { deck: number }) {
    return (
        <div className="module p-1 flex flex-col items-center">
            <div className="flex-1">
                <Fader />
            </div>
            <b className="text-[.6em]">TEMPO</b>
        </div>
    );
}

interface Track {
    title: string,
    artist: string,
    bpm: number,
    duration: number,
}

interface DeckData {
    id: number,
    playback: number,
    playing: boolean,
    track: Track|null
}

function Deck({ deck }: { deck: number }) {
    const { t } = useI18n();
    const [data, setData] = useState<DeckData | null>(null);
    const noTrack = useMemo(() => { return t("deck.noTrack") }, [t]);

    useEffect(() => {
        (async () => {
            const deckData = await invoke<DeckData>("get_deck", { id: deck });
            console.log(deckData)
            setData(deckData);
        })();
    }, [deck]);

    return (
        <main className={`flex h-full ${deck % 2 == 0 ? "flex-row-reverse" : ""}`}>
            <DeckPitchFader deck={deck} />
            <div className="flex-1">
                <main className="flex flex-row">
                    <div className="module-1 flex px-2 items-center">
                        <span className="text-[.8em]">{deck}</span>
                    </div>
                    <div className="flex-1 module-1 p-1">
                        <h1 className="text-[.8em] text-white/90">{data ? (data.track?.title ?? noTrack) : ""}</h1>
                        <div className="flex justify-between w-full">
                            <p className="text-white/70 text-[.6em]">{data ? data.track?.artist : ""} {data ? `${data.track?.bpm} BPM` : null}</p>
                            <p>
                                <span>{data ? `-adasd` : null}</span>
                                <span>00:00.00</span>
                            </p>
                        </div>
                    </div>
                </main>
            </div>
        </main>
    );
}

export default Deck;