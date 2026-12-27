// @vitest-environment happy-dom
// The Dropbox app key a person types is kept on this phone before the browser is left for Dropbox, so coming back
// finds it. The screens no longer save it themselves: the browser's sign-in does.
import '../support/dom';
import { describe, expect, it, vi } from 'vitest';

const seenAtSignIn: (string | null)[] = [];
vi.mock('../../src/adapters/browser/dropbox', async (original) => ({
  ...(await original<typeof import('../../src/adapters/browser/dropbox')>()),
  startSignIn: async () => {
    seenAtSignIn.push(localStorage.getItem('dollar-duty.settings'));
  },
}));

describe('signing in', () => {
  it('keeps the app key on this phone before leaving for Dropbox', async () => {
    const { createBrowserEnv } = await import('../../src/adapters/browser');
    const { device } = createBrowserEnv();
    await device.account.signIn('key-123');
    expect(seenAtSignIn).toHaveLength(1);
    expect(JSON.parse(seenAtSignIn[0]!).appKey).toBe('key-123');
    expect(device.settings.prefs.get().appKey).toBe('key-123');
  }, 20_000); // Its first import loads the whole browser adapter, slow when the full suite runs alongside.
});
