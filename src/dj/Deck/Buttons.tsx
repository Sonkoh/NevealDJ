import { useNotify } from "@/notifications/NotificationsContext";
import { DeckData, useDeckContext } from "./context";
import { invoke } from "@tauri-apps/api/core";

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

    return (
        <main className="px-px pb-px">
            <button className={`w-full module text-[.6em] cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 ${!data.playing ? "border-green-400/70 active:border-green" : "border-red-400/70 active:border-red-400"}`} onClick={onClick}>
                <span className={`material-symbols-outlined text-[2em]! ${!data.playing ? "text-green-400" : "text-red-400"}`} style={{ fontVariationSettings: "'FILL' 1" }}>{data.playing ? "pause" : "play_arrow"}</span>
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
            <DeckButtonsPlayPause />
            <DeckButtonsCue />
            <DeckButtonsSync />
            <DeckButtonsSlip />
        </div>
    );
}