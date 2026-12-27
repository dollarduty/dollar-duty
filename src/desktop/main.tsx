import './theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createEnv, missingBrowserFeatures, renderUnsupportedBrowser } from '../adapters/browser';
import { createBudgets } from '../engine/budget/session';
import { keepWithBudget } from '../engine/prefs/with-budget';
import { startAppearance } from './app/appearance';
import { App } from './app/App';
import { ErrorBoundary } from './app/ErrorBoundary';
import { startOverlay, type WindowControlsOverlay } from './app/overlay';
import { DesktopProvider } from './data/context';
import { arrive } from './model/place';

// The desktop entry's composition root, as src/main.tsx is the phone's: the same browser Env, the same budgets, the same
// look setting. Only the screens differ. A browser missing a required API gets the static page before anything mounts.
const missing = missingBrowserFeatures();
if (missing.length > 0) {
  renderUnsupportedBrowser(document.getElementById('root'), missing);
} else {
  const { env, device } = createEnv();
  // A place the phone view sent (?at=…) becomes this view's own page and month (model/place.ts), before anything reads the route.
  arrive(window.location, (href) => history.replaceState(null, '', href));
  startAppearance(device.settings);
  startOverlay(
    document.documentElement,
    (navigator as { windowControlsOverlay?: WindowControlsOverlay }).windowControlsOverlay,
    () => window.innerWidth,
  );
  const budgets = createBudgets(env);
  keepWithBudget(device.settings, {
    settings: () => budgets.opened().settings(),
    keep: (changed, others) => budgets.opened().keepSettings(changed, others),
    watch: budgets.watch,
  });

  // The offline worker, at the site's root, keeps this view's files too (build/service-worker.ts), so the desktop view
  // opens with no signal after one visit, whichever page was visited.
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  // Signed out, the desktop (built, or on its dev server) goes back to the landing page at once (App's SignedOut does the same once drawn),
  // so it never draws first. A link with a query (Dropbox's sign-in return, ?demo) stays; the demo is always signed in.
  const toLanding = !location.search && !device.account.signedIn();
  if (toLanding) location.replace('/');

  if (!toLanding)
    // biome-ignore lint/style/noNonNullAssertion: desktop/index.html has #root
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <ErrorBoundary>
          <DesktopProvider budgets={budgets} device={device}>
            <App />
          </DesktopProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
}
