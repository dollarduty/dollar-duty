import './styles.css';
import { createRoot } from 'react-dom/client';
import { createEnv, missingBrowserFeatures, renderUnsupportedBrowser } from './adapters/browser';
import { installIos, installStatusBar } from './ui/kit';
import { startAppearance } from './ui/shell/appearance';
import { ErrorBoundary } from './ui/shell/error-boundary';
import { LandingOnly } from './ui/shell/landing-only';

// The dev server's landing page for the desktop (desktop/landing.html, at /desktop/landing.html). Signed in, or the
// demo, the app is at /budget; signed out, the landing page begins the sign-in, which Dropbox sends back to /, where a
// computer's sign-in is finished and handed on to /budget (site.ts SIGN_IN_RETURN, src/main.tsx).
const root = document.getElementById('app');
const missing = missingBrowserFeatures();
if (missing.length > 0) renderUnsupportedBrowser(root, missing);
else {
  const { device } = createEnv();
  installIos();
  startAppearance(device.settings, installStatusBar().set);
  const demo = new URLSearchParams(location.search).has('demo');
  if (device.account.signedIn() || demo) location.replace(`/budget${location.search}${location.hash}`);
  else if (root)
    createRoot(root).render(
      <ErrorBoundary>
        <LandingOnly device={device} />
      </ErrorBoundary>,
    );
}
