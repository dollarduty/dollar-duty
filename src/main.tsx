import './styles.css';
import { createRoot } from 'react-dom/client';
import { createBudgets } from './engine/budget/session';
import { createEnv, missingBrowserFeatures, renderUnsupportedBrowser } from './adapters/browser';
import { installIos, installStatusBar } from './ui/kit';
import { startAppearance } from './ui/shell/appearance';
import { App } from './ui/shell/app';
import { ErrorBoundary } from './ui/shell/error-boundary';
import { dropStill } from './ui/shell/launch/drop-still';
import { LandingOnly } from './ui/shell/landing-only';
import { handDesktopSignIn } from './ui/shell/desktop-sign-in';
import { followForReports } from './feedback/trail';
import { keepWithBudget } from './engine/prefs/with-budget';
import { takePlace } from './engine/prefs/place';

// The composition root: the one place the browser is wired to the app. Before any of it mounts, a browser missing a
// required API gets a plain static page saying what is missing instead of a blank screen.
const missing = missingBrowserFeatures();
if (missing.length > 0) {
  dropStill();
  renderUnsupportedBrowser(document.getElementById('app'), missing);
} else {
  const { env, device } = createEnv();
  // Where the desktop view was, when the person came from it (?at=…, engine/prefs/place.ts): taken off the address at once.
  const arrived = takePlace(location.search);
  if (arrived.search !== location.search)
    history.replaceState(null, '', `${location.pathname}${arrived.search}${location.hash}`);
  installIos();
  startAppearance(device.settings, installStatusBar().set);
  // biome-ignore lint/style/noNonNullAssertion: index.html has #app
  const root = createRoot(document.getElementById('app')!);

  // Dropbox sends every sign-in back here (site.ts SIGN_IN_RETURN): a computer's is finished without drawing the phone's
  // app and goes on to the desktop; one that failed stays on the landing page, saying why.
  const handed = handDesktopSignIn(
    device,
    location.search,
    (to) => location.replace(to),
    (why) =>
      root.render(
        <ErrorBoundary>
          <LandingOnly device={device} failure={why} />
        </ErrorBoundary>,
      ),
  );
  if (!handed) {
    // Signed out, the app draws the landing page (Connect); a signed-in device that gets the desktop was moved on to
    // /budget by index.html's inline script before this ran (src/engine/prefs/site.ts).
    // No StrictMode here yet: its doubled effects in development must first be checked not to start a second sync or save.
    const budgets = createBudgets(env);
    keepWithBudget(device.settings, {
      settings: () => budgets.opened().settings(),
      keep: (changed, others) => budgets.opened().keepSettings(changed, others),
      watch: budgets.watch,
    });
    followForReports('phone', budgets);
    root.render(
      <ErrorBoundary>
        <App budgets={budgets} device={device} arrival={arrived.place} />
      </ErrorBoundary>,
    );
  }

  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
  }
}
