import { useI18n } from "@/i18n"
import { formatTime, useDeckContext } from "./Context";

export function DeckTopBar() {
    const { t } = useI18n();
    const { data } = useDeckContext();
    const noTrack = t("deck.noTrack");
    return (
        <main className="flex flex-row">
            <div className="module-1 flex px-2 items-center">
                <span className="text-[.8em]">{data.id}</span>
            </div>
            <div className="flex-1 module-1 p-1">
                <h1 className="text-[.8em] text-white/90">{data.track?.title ?? noTrack}</h1>
                <div className="flex justify-between w-full">
                    <p className="text-white/70 text-[.6em]">{data.track?.artist ?? ""} {data.track ? `${data.track.bpm} BPM` : null}</p>
                    <p className="flex gap-1.5 items-end">
                        <span className="text-white/50 text-sm">-00:00.00</span>
                        <span>{formatTime(data.track ? data.track.duration : 0)}</span>
                    </p>
                </div>
            </div>
        </main>
    );
}