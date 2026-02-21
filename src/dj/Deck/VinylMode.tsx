import { invoke } from "@tauri-apps/api/core";
import { useNotify } from "@/notifications/NotificationsContext";
import { DeckData, useDeckContext } from "./Context";

function VinylButton() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();

    const onClick = () => {
        (async () => {
            try {
                const res = await invoke<DeckData | null>("set_deck_vinyl", {
                    deck: data.id,
                    vinyl: !data.vinyl,
                });
                if (res) {
                    setData(res);
                }
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
    };

    const activeStyles = "border-rose-400/70 text-rose-300 active:border-green-300";
    const inactiveStyles = "border-blue-400/70 text-blue-300 active:border-white/70";

    return (
        <main className="px-px pb-px w-15">
            <button
                className={`w-full module text-[.6em] font-semibold cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 ${data.vinyl ? activeStyles : inactiveStyles
                    }`}
                onClick={onClick}
            >
                {data.vinyl ? "VINYL" : "DECK"}
            </button>
        </main>
    );
}

function SlipButton() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();

    const onClick = () => {
        (async () => {
            try {
                const res = await invoke<DeckData | null>("set_deck_slip", {
                    deck: data.id,
                    slip: !data.slip,
                });
                if (res) {
                    setData(res);
                }
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
    };

    const activeStyles = data.vinyl ?
        "border-rose-400/70 text-rose-300 active:border-green-300"
        :
        "border-blue-400/70 text-blue-300 active:border-white/70";
    const inactiveStyles = "border-white/20 text-white/30 active:border-white/70";

    return (
        <main className="px-px pb-px w-15">
            <button
                className={`w-full module text-[.6em] font-semibold cursor-pointer active:bg-[#020409]! flex items-center justify-center h-6 border-t-2 ${data.slip ? activeStyles : inactiveStyles
                    }`}
                onClick={onClick}
            >
                SLIP
            </button>
        </main>
    );
}

export function DeckVinylMode() {
    return (
        <div className="flex flex-col">
            <div className="flex gap-1 transition-colors duration-200">
                <VinylButton />
                <SlipButton />
            </div>
        </div>
    );
}
