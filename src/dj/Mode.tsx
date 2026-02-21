import { config } from "@/config/ConfigContext";

import { BrowserProvider } from "./Browser/Context";

import { Deck } from "./Deck/Deck";
import { Mixer } from "./Mixer/Mixer";
import { Browser } from "./Browser/Browser";
import { StackedWaveform } from "./StackedWaveform";

export function DJMode() {
    var decks: number[] = Array.from({ length: config((config) => config.mixer.visibleDeckCount) }, (_, i) => i + 1);

    const evenDecks = decks.filter((deckId: number) => deckId % 2 == 1);
    const oddDecks = decks.filter((deckId: number) => deckId % 2 == 0);

    decks = [...evenDecks, ...oddDecks];

    return (
        <BrowserProvider>
            <main className="h-full flex flex-col">
                {[...evenDecks].reverse().map((deck) => (
                    <StackedWaveform key={`stacked-${deck}`} deck={deck} />
                ))}
                {oddDecks.map((deck) => (
                    <StackedWaveform key={`stacked-${deck}`} deck={deck} />
                ))}
                <main className="grid grid-cols-[1fr_auto_1fr]">
                    <main className="flex flex-col">
                        {evenDecks.map((deck) => (
                            <Deck key={`deck-left-${deck}`} deck={deck} />
                        ))}
                    </main>
                    <Mixer decks={decks} />
                    <main className="flex flex-col">
                        {oddDecks.map((deck) => (
                            <Deck key={`deck-right-${deck}`} deck={deck} />
                        ))}
                    </main>
                </main>
                <Browser />
            </main>
        </BrowserProvider>
    );
}
