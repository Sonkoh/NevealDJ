import { useInspectorView, useLighting, type RekordboxDeckTime } from "@/lighting/Context";
import { DeviceInspector } from "./devices/DeviceInspector";

function formatTime(secondsRaw: number) {
    const seconds = Math.max(0, Math.floor(Number(secondsRaw) || 0));
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function DeckTimeRow({ deckState }: { deckState: RekordboxDeckTime }) {
    const title = deckState.trackTitle?.trim() || "No track";

    return (
        <main className="flex h-7 min-w-0">
            <div className="bg-module px-2 flex items-center text-[.8em] w-8 justify-center shrink-0 gap-1">
                {deckState.deck}
            </div>
            <div className="bg-module-1 px-2 flex items-center text-[.8em] w-8 justify-center shrink-0 gap-1">
                <button>
                    <span className="material-symbols-outlined filled text-[.9em]! relative top-0.5 cursor-pointer text-white/60 hover:text-white">
                        lightbulb
                    </span>
                </button>
            </div>
            <div className="bg-module-1 flex-1 min-w-0 px-2 flex items-center gap-2">
                <span
                    className="text-[11px] text-gray-300 flex-1 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"
                    title={title}
                >
                    {title}
                </span>
                <span className="text-[11px] text-gray-300 font-mono shrink-0">
                    {formatTime(deckState.elapsedSeconds)}
                </span>
            </div>
        </main>
    );
}

export function InspectorPanel() {
    const view = useInspectorView();
    const { rekordboxVersion, rekordboxDeckTimes } = useLighting();

    return (
        <main className="flex flex-col gap-px h-full">
            <main className="h-6 flex">
                <div className="bg-module flex-1 flex px-1 items-center text-sm text-gray-300 font-semibold">Inspector</div>
            </main>
            <div className="flex-1 module-1" id="lighting_inspector">
                {view.type === "device" ? <DeviceInspector device={view.device} /> : null}
            </div>
            {rekordboxVersion ? (
                <main className="flex flex-col">
                    <div className="bg-module flex-1 flex px-1 items-center text-sm text-gray-300 font-semibold py-1 gap-1">
                        <img src="./rekordbox.png" className="size-5" />
                        <span className="text-[.7em] relative">REKORDBOX {rekordboxVersion}</span>
                    </div>
                    {rekordboxDeckTimes.map((deckState) => (
                        <DeckTimeRow key={`rekordbox-deck-${deckState.deck}`} deckState={deckState} />
                    ))}
                </main>
            ) : null}
        </main>
    );
}
