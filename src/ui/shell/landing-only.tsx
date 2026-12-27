import { useEffect, useState } from 'react';
import type { Device } from '../../engine/prefs/device';
import { DeviceProvider } from '../context';
import { Connect } from './connect';
import { ErrorBanner } from './error-banner';

/**
 * The dev server's landing page for the desktop (desktop/landing.html, src/landing-dev.tsx): the landing page and
 * nothing else. It begins the sign-in, which Dropbox sends back to the desktop app at /budget to finish, so no budget is
 * made, read or synced here. On the site, the phone's app at / draws the same Connect screen while signed out; this
 * draws it there when a computer's sign-in came back failed (src/main.tsx), with `failure` saying why.
 */
export function LandingOnly({ device, failure: first = '' }: { device: Device; failure?: string }) {
  const [failure, setFailure] = useState(first);
  const [bannerClosed, setBannerClosed] = useState('');
  const signIn = (appKey: string) =>
    void device.account.signIn(appKey).catch((e) => setFailure(String((e as Error)?.message ?? e)));
  useEffect(() => {
    setBannerClosed('');
  }, [failure]);
  return (
    <DeviceProvider value={device}>
      <div className="app app-landing">
        {failure && bannerClosed !== failure && (
          <ErrorBanner onDismiss={() => setBannerClosed(failure)}>{failure}</ErrorBanner>
        )}
        <Connect onSignIn={signIn} />
      </div>
    </DeviceProvider>
  );
}
