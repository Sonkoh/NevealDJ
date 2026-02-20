import { useDeckContext } from "./Context";

import { Waveform } from "../Waveform";

export function DeckWaveform() {
    const { data } = useDeckContext();
    const trackPath = data.track?.path ?? null;
    return (
        <div className="module-1 h-6 w-full relative">
            <Waveform trackPath={trackPath} detail="detailed" />
        </div>
    );
}