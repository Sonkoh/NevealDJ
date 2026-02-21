import { useState } from "react";

import { useNotify } from "@/notifications/NotificationsContext";
import { DeckData, useDeckContext } from "./Context";
import { useBrowser } from "../Browser/Context";
import { invoke } from "@tauri-apps/api/core";
import { useI18n } from "@/i18n";

export function DeckLoadButton() {
    const [loading, setLoading] = useState<boolean>(false);
    const { selectedTrack } = useBrowser();
    const { data, setData } = useDeckContext();
    const { t } = useI18n();
    const notify = useNotify();
    const onClick = () => {
        if (!selectedTrack) return;
        setLoading(true);
        (async () => {
            try {
                const res = await invoke<DeckData>("load_deck", { deck: data.id, path: selectedTrack.path });
                setData((prev) => res ?? prev)
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                notify({ message, kind: "error" });
            }
            setLoading(false);
        })();
    }

    return (
        <main className="p-px">
            <button className={`w-full module text-[.6em] flex items-center justify-center h-6 border-t-2 ${(!loading && !!selectedTrack) ? "border-white/70 active:bg-[#020409]! active:border-white text-white cursor-pointer" : "border-white/20 text-white/70"}`}
                onClick={onClick}
                disabled={loading || !selectedTrack}>
                {loading ? t("deck.loadingTrack") : t("deck.load")}
            </button>
        </main>
    );
}