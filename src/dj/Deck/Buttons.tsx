import { useNotify } from "@/notifications/NotificationsContext";
import { DeckData, useDeckContext } from "./Context";
import { invoke } from "@tauri-apps/api/core";

import { DeckLoadButton } from "./LoadButton";

function DeckButtonsPlayPause() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();

    const onClick = () => {
        (async () => {
            try {
                const res = await invoke<DeckData>(!data.playing ? "play_deck" : "pause_deck", { deck: data.id });
                setData((prev) => res ?? prev);
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
    }

    var BUTTON_STYLES = data.track ?
        (
            !data.playing ?
                "border-green-400/70 active:border-green cursor-pointer active:bg-[#020409]!"
                :
                "border-red-400/70 active:border-red-400 cursor-pointer active:bg-[#020409]!"
        )
        :
        "border-gray-600";

    var SPAN_STYLES = data.track ?
        (
            !data.playing ? "text-green-400" : "text-red-400"
        )
        :
        "text-gray-600"


    return (
        <main className="px-px pb-px">
            <button
                disabled={!data.track}
                className={`w-full module text-[.6em] flex items-center justify-center h-6 border-t-2 ${BUTTON_STYLES}`} onClick={onClick}>
                <span className={`material-symbols-outlined text-[2em]! ${SPAN_STYLES}`} style={{ fontVariationSettings: "'FILL' 1" }}>{data.playing ? "pause" : "play_arrow"}</span>
            </button>
        </main>
    );
}

function DeckButtonsCue() {
    return (
        <main className="px-px pb-px">
            <button className="w-full module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                CUE
            </button>
        </main>
    );
}

function DeckButtonsSync() {
    return (
        <main className="px-px pb-px">
            <button className="w-full module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                SYNC
            </button>
        </main>
    );
}

function DeckButtonsSlip() {
    return (
        <main className="px-px pb-px">
            <button className="w-full module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 border-white/70 active:border-white">
                SLIP
            </button>
        </main>
    );
}

export function DeckButtons() {
    return (
        <div className="flex flex-col gap-1 w-20 h-full">
            <DeckLoadButton />
            <DeckButtonsPlayPause />
            <DeckButtonsCue />
            <DeckButtonsSync />
            {/* <DeckButtonsSlip /> */}
        </div>
    );
}