import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import './index.css';
import Browser from './components/Browser.tsx';
import TopBar from './components/TopBar.tsx';
import System from './components/System.tsx';
import Deck from './components/Deck.tsx';
import { I18nProvider, useI18n } from './i18n';

const searchParams = new URLSearchParams(window.location.search);
const view = searchParams.get('view');
const deckIdParam = searchParams.get('deckId') ?? undefined;

const isDeckOnlyView = view === 'deck';
const deckId = deckIdParam ?? 1;

const App = () => {
  const { t } = useI18n();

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
        <System />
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
