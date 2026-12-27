// Mounts the real desktop app in a story: the desktop's own React tree (DesktopProvider + App, as main.tsx does), in
// StrictMode as main.tsx has it. Every figure is the engine's: the story only picks the budget, the page and the window.
import '../theme.css';
import { type ReactElement, type ReactNode, StrictMode, useState } from 'react';
import type { Budgets } from '../../engine/budget/session';
import { App } from '../app/App';
import { DesktopProvider } from '../data/context';
import type { Device } from '../../ui/fixtures/demo';

export interface DesktopLoaded {
  app: { budgets: Budgets; device: Device };
}

export interface Place {
  /** The page, as the address bar's hash: "#/budget", "#/accounts/DEMO-A1". */
  hash: string;
  /** The most months the budget page shows, 1–3 (dd.desktop.budgetMonths); as many as fit, up to 3, when not given. */
  months?: number;
}

function Host({ app, place }: { app: DesktopLoaded['app']; place: Place }) {
  // Before the app's first render, which reads them: the months the budget shows and the page in the address.
  useState(() => {
    if (place.months) localStorage.setItem('dd.desktop.budgetMonths', String(place.months));
    else localStorage.removeItem('dd.desktop.budgetMonths');
    if (location.hash !== place.hash) history.replaceState(null, '', place.hash);
  });
  return (
    <div id="root" style={{ height: '100vh' }}>
      <StrictMode>
        <DesktopProvider budgets={app.budgets} device={app.device}>
          <App />
        </DesktopProvider>
      </StrictMode>
    </div>
  );
}

/** A story's render: the desktop at `place`, over the budget its loader made. */
export const desktopAt =
  (place: Place) =>
  (_args: unknown, { loaded }: { loaded: Record<string, unknown> }): ReactElement => (
    <Host app={(loaded as unknown as DesktopLoaded).app} place={place} />
  );

/** A story's render of a few desktop components drawn in the desktop's data, over the budget its loader made (no page chrome). */
export const boardAt =
  (node: () => ReactNode) =>
  (_args: unknown, { loaded }: { loaded: Record<string, unknown> }): ReactElement => {
    const { app } = loaded as unknown as DesktopLoaded;
    return (
      <div id="root" style={{ minHeight: '100vh' }}>
        <StrictMode>
          <DesktopProvider budgets={app.budgets} device={app.device}>
            {node()}
          </DesktopProvider>
        </StrictMode>
      </div>
    );
  };

/** A story's render of a React node drawn alone, with no budget: one component's design, not the whole app. */
export const reactArgs = (node: () => ReactNode) => (): ReactElement => <StrictMode>{node()}</StrictMode>;
