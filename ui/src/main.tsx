import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/dseg7-classic/400.css';
import './index.css';
import TopBar, { type ModeKey } from './shared/components/TopBar.tsx';
import { I18nProvider, useI18n } from './i18n';
import 'primereact/resources/primereact.min.css'
import 'primeicons/primeicons.css'
import { LightingProvider } from './features/lighting/context/LightingContext';
import BottomBar from './shared/components/BottomBar.tsx';

const Deck = lazy(() => import('./features/dj/components/Deck.tsx'));
const DJMode = lazy(() => import('./features/dj/DJMode.tsx'));
const LightingMode = lazy(() => import('./features/lighting/LightingMode.tsx'));

const searchParams = new URLSearchParams(window.location.search);
const view = searchParams.get('view');
const deckIdParam = searchParams.get('deckId') ?? undefined;

const isDeckOnlyView = view === 'deck';
const deckId = deckIdParam ?? 1;

const App = () => {
  const { t } = useI18n();
  const [visible, setVisible] = useState(2);
  const [mode, setMode] = useState<ModeKey>("dj");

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
    <Suspense fallback={<div className="p-4 text-xs text-gray-400">Loading...</div>}>
      <Deck id={deckId} disableExpand />
    </Suspense>
  ) : (
    <main>
      <TopBar
        visibleCount={visible}
        onChangeVisibleCount={setVisible}
        mode={mode}
        onChangeMode={setMode}
      />
      <div className='h-[calc(100vh-66px)]'>
        <Suspense fallback={<div className="p-4 text-xs text-gray-400">Loading...</div>}>
          {mode === "lighting" ? (
            <LightingProvider>
              <LightingMode />
            </LightingProvider>
          ) : (
            <DJMode visible={visible} setVisible={setVisible} />
          )}
        </Suspense>
      </div>
      <BottomBar />
    </main>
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
    <div className="opacity-40 pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_25%_20%,rgba(109,211,255,0.16),transparent_40%),radial-gradient(circle_at_70%_15%,rgba(246,211,79,0.12),transparent_45%),radial-gradient(circle_at_50%_50%,rgba(255,138,217,0.1),transparent_50%)]" />
  </StrictMode>,
);
