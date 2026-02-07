
import { useMemo } from 'react';
import Mixer from './components/Mixer.tsx';
import SoundWave from './components/SoundWave.tsx';
import Deck from './components/Deck.tsx';
import Browser from './components/Browser.tsx';



function DJMode({ visible, setVisible }: { visible: number, setVisible: any }) {
    const decksIds: number[] = Array.from({ length: visible }, (_, i) => i + 1);

    const evenDecks = decksIds.filter((deckId: number) => deckId % 2 == 1);
    const oddDecks = decksIds.filter((deckId: number) => deckId % 2 == 0);

    return (
        <main className="h-full flex flex-col">
            {evenDecks.map((id) => (
                <SoundWave key={id} deckId={id} />
            ))}
            {oddDecks.map((id) => (
                <SoundWave key={id} deckId={id} />
            ))}
            <main className="grid grid-cols-[1fr_auto_1fr]">
                <main>
                    {evenDecks.map((id) => (
                        <Deck key={id} id={id} />
                    ))}
                </main>
                <Mixer decksIds={decksIds} />
                <main>
                    {oddDecks.map((id) => (
                        <Deck key={id} id={id} />
                    ))}
                </main>
            </main>
            <Browser />
        </main>
    );
}

export default DJMode;
