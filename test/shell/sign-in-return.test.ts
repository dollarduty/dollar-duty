// Where a Dropbox sign-in comes back to (src/engine/prefs/site.ts): one address, /, whichever view the device gets, so
// the Dropbox app allows one redirect URI per origin. A computer's sign-in is finished there and handed on to /budget
// (src/main.tsx).
import { describe, expect, it, vi } from 'vitest';
import type { Device } from '../../src/engine/prefs/device';
import { isSignInReturn, SIGN_IN_RETURN, SITE } from '../../src/engine/prefs/site';
import { handDesktopSignIn } from '../../src/ui/shell/desktop-sign-in';

describe('the sign-in return', () => {
  it('is the phone’s app at /, for every device', () => {
    expect(SIGN_IN_RETURN).toBe('/');
    expect(SIGN_IN_RETURN).toBe(SITE.phone.app);
  });

  it('reads Dropbox coming back, with a code or with why it failed, and nothing else', () => {
    for (const q of ['?code=abc&state=x', '?code=abc', '?error=access_denied', '?error_description=The+user+said+no'])
      expect(isSignInReturn(q), q).toBe(true);
    for (const q of ['', '?demo', '?demo=local', '?rows=100', '?view=phone', '?codes=1'])
      expect(isSignInReturn(q), q).toBe(false);
  });
});

describe('a computer’s sign-in, back at /', () => {
  const device = (view: 'phone' | 'desktop', finish: () => Promise<boolean>) =>
    ({ view: { get: () => view }, site: SITE, account: { finishSignIn: vi.fn(finish) } }) as unknown as Device;

  it('is finished here and goes on to the desktop, without the phone’s app', async () => {
    const d = device('desktop', async () => true);
    const go = vi.fn();
    const failed = vi.fn();
    expect(handDesktopSignIn(d, '?code=abc', go, failed)).toBe(true);
    await vi.waitFor(() => expect(go).toHaveBeenCalledWith('/budget'));
    expect(d.account.finishSignIn).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
  });

  it('stays on the landing page, saying why, when Dropbox refused it', async () => {
    const d = device('desktop', async () => {
      throw new Error('Dropbox sign-in failed: access_denied');
    });
    const go = vi.fn();
    const failed = vi.fn();
    expect(handDesktopSignIn(d, '?error=access_denied', go, failed)).toBe(true);
    await vi.waitFor(() => expect(failed).toHaveBeenCalledWith('Dropbox sign-in failed: access_denied'));
    expect(go).not.toHaveBeenCalled();
  });

  it('leaves a phone’s sign-in, and a page that is no sign-in, to the phone’s app', () => {
    const go = vi.fn();
    for (const [view, search] of [
      ['phone', '?code=abc'],
      ['desktop', ''],
      ['desktop', '?demo'],
    ] as const) {
      const d = device(view, async () => true);
      expect(handDesktopSignIn(d, search, go, vi.fn()), `${view} ${search}`).toBe(false);
      expect(d.account.finishSignIn).not.toHaveBeenCalled();
    }
    expect(go).not.toHaveBeenCalled();
  });
});
