/* @refresh skip */
import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/dseg7-classic/400.css';
import './index.css';
import './shared/utils/tauriBridge';
import TopBar, { type ModeKey } from './shared/components/TopBar.tsx';
import { I18nProvider, useI18n } from './i18n';
import 'primereact/resources/primereact.min.css'
import 'primeicons/primeicons.css'
import { LightingProvider } from './features/lighting/context/LightingContext';
import BottomBar from './shared/components/BottomBar.tsx';
import ErrorBoundary from './shared/components/ErrorBoundary.tsx';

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
  const handleOpenScene = (bridge: any, filePath: string) => {
    if (typeof filePath !== "string" || !filePath.trim()) return;
    const pathValue = filePath.trim();
    setMode("lighting");
    bridge?.setActiveLightingScene?.(pathValue)?.catch?.((err: any) =>
      console.warn("lighting set active failed", err),
    );
    bridge?.setConfig?.({ lighting: { path: pathValue } })?.catch?.((err: any) => {
      console.warn("lighting config update failed", err);
    });
    window.dispatchEvent(
      new CustomEvent("nevealdj:open-scene", { detail: { path: pathValue } }),
    );
  };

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

  useEffect(() => {
    const bridge = (window as any).nevealdj;
    if (!bridge?.onOpenFile) return;
    const unsubscribe = bridge.onOpenFile((filePath: string) => {
      handleOpenScene(bridge, filePath);
    });
    if (bridge?.getPendingOpenScene) {
      bridge
        .getPendingOpenScene()
        .then((pending: string | null) => {
          if (pending) {
            handleOpenScene(bridge, pending);
          }
        })
        .catch((err: any) => console.warn("pending scene lookup failed", err));
    }
    return () => {
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, []);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      const nextMode = detail?.mode === "lighting" ? "lighting" : detail?.mode === "dj" ? "dj" : null;
      if (!nextMode) return;
      if (nextMode === "dj") {
        window.dispatchEvent(new CustomEvent("nevealdj:timeline:pause"));
      }
      setMode(nextMode);
    };
    window.addEventListener("nevealdj:switch-mode", handler as EventListener);
    return () => {
      window.removeEventListener("nevealdj:switch-mode", handler as EventListener);
    };
  }, []);

  if (isDeckOnlyView) {
    document.title = `${t('app.name')} - ${t('deck.label')} ${deckId}`;
  } else {
    document.title = t('app.name');
  }

  return isDeckOnlyView ? (
    <Suspense fallback={<div className="p-4 text-xs text-gray-400">{t("common.loading")}</div>}>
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
      <div className='h-[calc(100vh-27px)]'>
        <Suspense fallback={<div className="p-4 text-xs text-gray-400">{t("common.loading")}</div>}>
          <div className={mode === "lighting" ? "h-full w-full" : "hidden h-full w-full"}>
            <LightingProvider>
              <ErrorBoundary>
                <LightingMode />
              </ErrorBoundary>
            </LightingProvider>
          </div>
          <div className={mode === "lighting" ? "hidden h-full w-full" : "h-full w-full"}>
            <DJMode visible={visible} setVisible={setVisible} />
          </div>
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

if (import.meta.hot) {
  import.meta.hot.accept(() => {
    window.location.reload();
  });
  import.meta.hot.on("vite:beforeUpdate", () => {
    window.location.reload();
  });
}

// Global error hooks to capture uncaught errors and promise rejections
window.addEventListener('error', (ev) => {
  try {
    console.error('[GlobalError] uncaught error', ev.error ?? ev.message, ev);
    const bridge = (window as any).nevealdj;
    if (bridge?.logError) bridge.logError({ message: String(ev?.error?.message ?? ev?.message ?? 'unknown'), stack: String(ev?.error?.stack ?? ''), extra: { source: 'window.error' } });
  } catch (e) {
    // ignore
  }
});

window.addEventListener('unhandledrejection', (ev) => {
  try {
    console.error('[GlobalError] unhandled rejection', ev.reason);
    const bridge = (window as any).nevealdj;
    if (bridge?.logError) bridge.logError({ message: String(ev?.reason?.message ?? ev?.reason ?? 'unhandledrejection'), stack: String(ev?.reason?.stack ?? ''), extra: { source: 'unhandledrejection' } });
  } catch (e) {
    // ignore
  }
});
