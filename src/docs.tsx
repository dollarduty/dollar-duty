import './styles.css';
import { createRoot } from 'react-dom/client';
import { createEnv, missingBrowserFeatures, renderUnsupportedBrowser } from './adapters/browser';
import { installStatusBar } from './ui/kit';
import { startAppearance } from './ui/shell/appearance';
import { DocsSite } from './ui/shell/docs-site';
import { ErrorBoundary } from './ui/shell/error-boundary';

// The docs (docs.html, at /docs and /docs/<page>). No budget is opened here; only the look is this device's.
const root = document.getElementById('app');
const missing = missingBrowserFeatures();
if (missing.length > 0) renderUnsupportedBrowser(root, missing);
else {
  const { device } = createEnv();
  startAppearance(device.settings, installStatusBar().set);
  if (root)
    createRoot(root).render(
      <ErrorBoundary>
        <DocsSite settings={device.settings} />
      </ErrorBoundary>,
    );
}
