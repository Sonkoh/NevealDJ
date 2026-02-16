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
            <b className="text-[.6em] text-gray-400">TEMPO</b>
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
    track: Track | null
}

function DeckTopBar({ deck, data }: { deck: number, data: DeckData | null }) {
    const { t } = useI18n();
    const noTrack = useMemo(() => { return t("deck.noTrack") }, [t]);
    return (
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
    );
}

function DeckHotCues({ deck }: { deck: number }) {
    return (
        <main className="flex flex-row">
            {["A", "B", "C", "D", "E", "F", "G", "H"].map((hotCue) => (
                <div key={hotCue} className="module-1 flex-1 cursor-pointer px-1.5 pt-1.5 active:bg-[#0e1116]!">
                    <div className="h-px w-full bg-white/40"></div>
                    <div className="py-0.5 text-[.7em]">{hotCue}</div>
                </div>
            ))}
        </main>
    );
}

function DeckJogWheel({ deck }: { deck: number }) {
    return (
        <div className="rounded-full module-1 shadow">
            <div className="col-start-1 row-start-1 size-[80px] rounded-full border-8 border-white mask-conic-from-95% mask-conic-to-95% cursor-grab active:cursor-grabbing">
            </div>
        </div>
    );
}

function DeckWaveform({ deck }: { deck: number }) {
    return (
        <div className="module-1 h-6 w-full"></div>
    );
}


function DeckButtons({ deck }: { deck: number }) {
    return (
        <main className="w-full grid grid-cols-3">
            <button className="module cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                <span className="material-symbols-outlined text-[1.2em]!" style={{ fontVariationSettings: "'FILL' 1" }}>play_pause</span>
                {/* <span className="material-symbols-outlined text-[.7em]!" style={{ fontVariationSettings: "'FILL' 1" }}>pause</span> */}
            </button>
            <button className="module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                CUE
            </button>
            <button className="module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                SYNC
            </button>
        </main>
    );
}

function DeckLoopPanel({ deck }: { deck: number }) {
    return (
        <main className="flex flex-col p-px w-20 h-full">
            <main className="grid grid-cols-2">
                <button className="module text-[.6em] py-0.5 cursor-pointer active:bg-[#020409]!">IN</button>
                <button className="module text-[.6em] py-0.5 cursor-pointer active:bg-[#020409]!">OUT</button>
            </main>
            <div className="module py-0.5 text-[.6em] text-center cursor-pointer active:bg-[#020409]!">
                RELOOP
            </div>
            <div className="module flex flex-1 cursor-pointer active:bg-[#020409]!">
                <b className="text-[.8em] m-auto">4</b>
            </div>
            <main className="grid grid-cols-2">
                <button className="module cursor-pointer active:bg-[#020409]! flex h-7">
                    <span className="material-symbols-outlined text-[1em]! m-auto">keyboard_arrow_left</span>
                </button>
                <button className="module cursor-pointer active:bg-[#020409]! flex h-7">
                    <span className="material-symbols-outlined text-[1em]! m-auto">keyboard_arrow_right</span>
                </button>
            </main>
        </main>
    );
}

function DeckLoadButton({ deck }: { deck: number }) {
    return (
        <button className="cursor-pointer module-1">Load</button>
    );
}


function Deck({ deck }: { deck: number }) {
    const [data, setData] = useState<DeckData | null>(null);
    const order = deck % 2 == 0 ? "flex-row-reverse" : "flex-row";

    useEffect(() => {
        (async () => {
            const deckData = await invoke<DeckData>("get_deck", { id: deck });
            console.log(deckData)
            setData(deckData);
        })();
    }, [deck]);

    return (
        <main className={`flex h-full ${order}`}>
            <DeckPitchFader deck={deck} />
            <main className="flex-1 flex flex-col">
                <DeckTopBar deck={deck} data={data} />
                <DeckWaveform deck={deck} />
                <div className="module-1">
                    <DeckHotCues deck={deck} />
                </div>
                <main className={`flex ${order}`}>
                    <main className="flex-1 p-2 module flex items-center">
                        <DeckLoadButton deck={deck} />
                        <DeckLoopPanel deck={deck} />
                    </main>
                    <main className="flex flex-col">
                        <div className="module p-2">
                            <DeckJogWheel deck={deck} />
                        </div>
                        <DeckButtons deck={deck} />
                    </main>
                </main>
            </main>
        </main>
    );
}

export default Deck;
