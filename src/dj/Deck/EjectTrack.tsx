import { useNotify } from "@/notifications/NotificationsContext";
import { DeckData, useDeckContext } from "./Context";
import { invoke } from "@tauri-apps/api/core";

export function DeckEjectTrack() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();

    const handleEject = () => {
        (async () => {
            try {
                const res = await invoke<DeckData | null>("eject_deck", { deck: data.id });
                if (res) {
                    setData(res);
                }
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
        })();
    };

    return (
        <main className="p-px">
            <button className={`w-full module text-[.6em] flex items-center justify-center h-6 border-t-2 text-white/20 enabled:text-white/90 enabled:border-white/70 enabled:active:bg-[#020409]! enabled:active:border-white text-white cursor-pointer`}
                onClick={handleEject}
                disabled={!data.track}>
                <span className="material-symbols-outlined text-[18px]!" style={{ fontVariationSettings: "'FILL' 1" }}>
                    eject
                </span>
            </button>
        </main>
    );

}