
import { useMemo } from 'react';
import Mixer from './components/Mixer.tsx';
import SoundWave from './components/SoundWave.tsx';
import Deck from './components/Deck.tsx';
import Browser from './components/Browser.tsx';



function DJMode({ visible, setVisible }: { visible: number, setVisible: any }) {
    const decks = Array.from({ length: visible }, (_, i) => i + 1);
    const orderedDecks = useMemo(() => {
        return [...decks].sort((a, b) => {
            const aOdd = a % 2 !== 0;
            const bOdd = b % 2 !== 0;
            if (aOdd && bOdd) return b - a; // impares en descendente (3 antes que 1)
            if (!aOdd && !bOdd) return a - b; // pares en ascendente (2 antes que 4)
            return aOdd ? -1 : 1; // impares primero
        });
    }, [decks]);
    const oddDecks = useMemo(
        () => orderedDecks.filter((n) => n % 2 === 1),
        [orderedDecks],
    );
    const evenDecks = useMemo(
        () => orderedDecks.filter((n) => n % 2 === 0),
        [orderedDecks],
    );
    return (
        <main className="h-full flex flex-col min-h-0">
            {orderedDecks.map((id) => (
                <SoundWave key={id} deckId={id} />
            ))}
            <main className="grid grid-cols-[1fr_auto_1fr]">
                <main>
                    {oddDecks.reverse().map((id) => (
                        <Deck key={id} id={id} />
                    ))}
                </main>
                <Mixer
                    visibleDeckCount={visible}
                    onVisibleDeckCountChange={setVisible}
                />
                <main>
                    {evenDecks.map((id) => (
                        <Deck key={id} id={id} />
                    ))}
                </main>
            </main>
            <Browser />
        </main>
    );
}

export default DJMode;
