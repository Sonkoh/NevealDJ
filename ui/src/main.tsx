import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import './index.css';
import Browser from './components/Browser.tsx';
import TopBar from './components/TopBar.tsx';
import Deck from './components/Deck.tsx';
import { I18nProvider, useI18n } from './i18n';
import Mixer from './components/Mixer.tsx';
import SoundWave from './components/SoundWave.tsx';
import 'primereact/resources/primereact.min.css'
import 'primeicons/primeicons.css'

const searchParams = new URLSearchParams(window.location.search);
const view = searchParams.get('view');
const deckIdParam = searchParams.get('deckId') ?? undefined;

const isDeckOnlyView = view === 'deck';
const deckId = deckIdParam ?? 1;

const App = () => {
  const { t } = useI18n();
  const [visible, setVisible] = useState(0);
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

  useEffect(() => {
    (async () => {
      try {
        const cfg = await (window as any).nevealdj?.getConfig?.();
        const count = Number(cfg?.mixer?.visibleDeckCount);
        if (Number.isFinite(count) && count > 0) {
          setVisible(Math.min(6, Math.floor(count)));
        }
      } catch (err) {
        console.warn("Decks: config load failed", err);
      }
    })();
  }, []);

  if (isDeckOnlyView) {
    document.title = `${t('app.name')} - ${t('deck.label')} ${deckId}`;
  } else {
    document.title = t('app.name');
  }

  return isDeckOnlyView ? (
    <Deck id={deckId} disableExpand />
  ) : (
    <>
      <TopBar />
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
          <Mixer />
          <main>
            {evenDecks.map((id) => (
              <Deck key={id} id={id} />
            ))}
          </main>
        </main>
        <Browser />
      </main>
    </>
  );
};

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
