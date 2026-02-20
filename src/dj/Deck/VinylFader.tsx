import Fader from "@/components/Fader";

export function DeckVinylFader() {
    return (
        <Fader progressive ticks={8} max={255} min={0} value={0} onChange={() => { }} className="m-0! h-full! max-h-full!" />
    );
}