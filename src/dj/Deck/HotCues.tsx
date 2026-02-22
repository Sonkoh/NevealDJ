import { invoke } from "@tauri-apps/api/core";
import { useNotify } from "@/notifications/NotificationsContext";
import { useDeckContext, type DeckData, type DeckHotCue } from "./Context";

const HOT_CUE_LABELS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;

function isLoopHotCue(hotCue: DeckHotCue | null | undefined) {
    if (!hotCue) return false;
    const loopIn = hotCue.loop_in_playback;
    const loopOut = hotCue.loop_out_playback;
    return (
        loopIn != null &&
        loopOut != null &&
        Number.isFinite(loopIn) &&
        Number.isFinite(loopOut) &&
        loopOut > loopIn
    );
}

export function DeckHotCues() {
    const notify = useNotify();
    const { data, setData } = useDeckContext();
    const hasTrack = Boolean(data.track);

    const onHotCueClick = async (slot: number) => {
        try {
            const res = await invoke<DeckData | null>("trigger_deck_hotcue", {
                deck: data.id,
                slot,
            });
            if (res) {
                setData(res);
            }
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            notify({ message, kind: "error" });
        }
    };

    return (
        <main className="flex flex-row">
            {HOT_CUE_LABELS.map((hotCue, index) => {
                const savedHotCue = data.hot_cues?.[index] ?? null;
                const isDefined = savedHotCue != null;
                const isLoop = isLoopHotCue(savedHotCue);
                const activeBg = isLoop ? "bg-amber-500/80" : "bg-emerald-500/80";
                const idleBg = "bg-transparent";
                const lineColor = isDefined
                    ? (isLoop ? "bg-amber-200/90" : "bg-emerald-200/90")
                    : "bg-white/40";

                return (
                    <button
                        key={hotCue}
                        className={`module-1 flex-1 px-1.5 pt-1.5 active:bg-[#0e1116]! text-left ${isDefined ? activeBg : idleBg} ${hasTrack ? "cursor-pointer" : "cursor-default"}`}
                        onClick={() => {
                            if (!hasTrack) return;
                            void onHotCueClick(index);
                        }}
                        disabled={!hasTrack}
                    >
                        <div className={`h-px w-full ${lineColor}`}></div>
                        <div className="py-0.5 text-[.7em]">{hotCue}</div>
                    </button>
                );
            })}
        </main>
    );
}
