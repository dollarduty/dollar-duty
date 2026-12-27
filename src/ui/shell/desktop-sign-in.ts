// A computer's Dropbox sign-in, back at / (src/engine/prefs/site.ts SIGN_IN_RETURN): Dropbox sends every sign-in to the
// phone's app, the one redirect URI. A device that gets the desktop finishes it there without the phone's app drawing,
// so no budget is read or synced on the phone's page, then goes on to the desktop, signed in.
import type { Device } from '../../engine/prefs/device';
import { isSignInReturn } from '../../engine/prefs/site';

/**
 * Whether this page, at `search`, is a computer's sign-in coming back: then it is finished here, `go` takes the page
 * on to the desktop's app, and `failed` is told why it could not be. False leaves the page to the phone's app.
 */
export function handDesktopSignIn(
  device: Device,
  search: string,
  go: (to: string) => void,
  failed: (why: string) => void,
): boolean {
  if (!isSignInReturn(search) || device.view.get() !== 'desktop') return false;
  device.account.finishSignIn().then(
    () => go(device.site.desktop.app),
    (e) => failed(String((e as Error)?.message ?? e)),
  );
  return true;
}
