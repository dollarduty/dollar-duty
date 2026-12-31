import { useState } from 'react';
import type { Site } from '../../engine/prefs/site';
import { starterOf } from '../../engine/prefs/starter';
import type { View } from '../../engine/prefs/view';
import { useDevice } from '../context';
import { Landing } from '../landing/landing';
import { landingFeedback } from '../sheets/settings/feedback-page';
import { HomeScreenHint, homeScreenHintPending } from '../sheets/settings/ios-install';
import { ServerSignIn } from './server-sign-in';
import { useDark } from './use-dark';

/**
 * The demo budget is a separate page (under `/demo`, or `?demo`; see src/adapters/browser/config.ts): the same app on
 * an in-memory sample, in this device's view, so a computer tries the desktop. The dev server serves the phone alone,
 * so there it stays.
 */
export const demoHref = (view: View, site: Site, desktopServed: boolean) =>
  view === 'desktop' && desktopServed ? site.desktop.demo : site.phone.demo;

/**
 * The first screen, with no budget open: the landing page, with Dropbox sign-in and the demo budget. `onSignIn` leaves
 * for Dropbox's sign-in page with the app key; a build without a built-in key asks for one first.
 */
export function Connect({ onSignIn }: { onSignIn: (appKey: string) => void }) {
  const { account } = useDevice();
  // A self-hosted server's own page: whoever reaches it has the app already, and needs only its password.
  return account?.byPassword ? <ServerSignIn account={account} /> : <DropboxConnect onSignIn={onSignIn} />;
}

function DropboxConnect({ onSignIn }: { onSignIn: (appKey: string) => void }) {
  const device = useDevice();
  const [appKey, setAppKey] = useState(device.settings.prefs.get().appKey);
  const [hintOpen, setHintOpen] = useState(false);
  const [dark, toggleTheme] = useDark(device.settings);
  const phone = device.view.get() === 'phone';
  const openBudget = () => {
    // What makes a starter budget for someone who has none: they asked for one (engine/prefs/starter.ts).
    starterOf(device.settings).ask(true);
    onSignIn(appKey);
  };
  const keyField = !device.builtInAppKey && (
    <label className="key-field">
      <span>Dropbox app key</span>
      <input
        value={appKey}
        onInput={(e) => setAppKey(e.currentTarget.value.trim())}
        placeholder="From dropbox.com/developers"
        autoCapitalize="off"
        autoCorrect="off"
      />
    </label>
  );
  return (
    <Landing
      onOpen={() => {
        // The Home Screen warning is raised only after Open or create a budget, and once per device.
        if (phone && homeScreenHintPending(device.settings)) {
          setHintOpen(true);
          return;
        }
        openBudget();
      }}
      onReconnect={() => {
        starterOf(device.settings).ask(false);
        onSignIn(appKey);
      }}
      canConnect={!!appKey}
      keyField={keyField || undefined}
      homeScreenHint={
        hintOpen && phone ? (
          <HomeScreenHint
            onClose={() => setHintOpen(false)}
            onContinue={() => {
              setHintOpen(false);
              openBudget();
            }}
          />
        ) : undefined
      }
      signedOutByDropbox={device.account?.accessEnded?.() === true}
      demoHref={demoHref(device.view.get(), device.site, import.meta.env.PROD)}
      dark={dark}
      onToggleTheme={toggleTheme}
      feedback={landingFeedback}
    />
  );
}
