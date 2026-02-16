import { config } from "@/config/ConfigContext";
import Deck from "./Deck";
import Mixer from "./Mixer";
import Browser from "./Browser";

function StackedWaveform({ deck }: { deck: number }) {
    return (
        <></>
    );
}

function DJMode() {
    var decks: number[] = Array.from({ length: config((config) => config.mixer.visibleDeckCount) }, (_, i) => i + 1);

    const evenDecks = decks.filter((deckId: number) => deckId % 2 == 1);
    const oddDecks = decks.filter((deckId: number) => deckId % 2 == 0);

    decks = [...evenDecks, ...oddDecks];

    return (
        <main className="h-full flex flex-col">
            {decks.map((deck) => (
                <StackedWaveform deck={deck} />
            ))}
            <main className="grid grid-cols-[1fr_auto_1fr]">
                <main className="flex flex-col">
                    {evenDecks.map((deck) => (
                        <Deck deck={deck} />
                    ))}
                </main>
                <Mixer decks={decks} />
                <main className="flex flex-col">
                    {oddDecks.map((deck) => (
                        <Deck deck={deck} />
                    ))}
                </main>
            </main>
            <Browser />
        </main>
    );
}

export default DJMode;