// @vitest-environment happy-dom
// The demo's environment (src/adapters/browser/demo.ts): everything it holds is in memory. Nothing it does reaches this origin's
// localStorage (but the device's view and look), the network, or what a real sign-in keeps; each environment starts again from the sample budget.
import '../support/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The app reads whether it is the demo when its modules load, so the page is set to `?demo` before they are imported.
(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('http://localhost/?demo');
const { createEnv: createDemoEnv } = await import('../../src/adapters/browser');
const DEMO_BUDGET = '/YNAB/Demo Budget~D293CE43.ynab4';

const real = {
  'dollar-duty.settings': JSON.stringify({ haptics: false }),
  'dollar-duty.dropbox.token': '{"accessToken":"real"}',
};

describe('the demo environment', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    localStorage.clear();
    for (const [k, v] of Object.entries(real)) localStorage.setItem(k, v);
    fetchSpy = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchSpy);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('starts with the sample budget open', () => {
    expect(createDemoEnv().env.journal.getItem('open')).toBe(DEMO_BUDGET);
  });

  it('keeps its settings in memory, and never reads or writes this origin’s localStorage', () => {
    const { env, device } = createDemoEnv();
    expect(device.settings.prefs.get().haptics).toBe(true);
    device.settings.prefs.set({ haptics: false });
    env.journal.setItem('phone:x', '{}');
    expect(device.settings.prefs.get().haptics).toBe(false);
    expect(localStorage.getItem('dollar-duty.settings')).toBe(real['dollar-duty.settings']);
    expect(localStorage.getItem('dollar-duty.phone:x')).toBeNull();
  });

  it('keeps the look in the browser, as the device’s, so a reload keeps light or dark', () => {
    createDemoEnv().device.settings.appearance.set('light');
    expect(localStorage.getItem('dollar-duty.appearance')).toBe('light');
    expect(createDemoEnv().device.settings.appearance.get()).toBe('light');
  });

  it('starts again from its defaults in a new environment', () => {
    createDemoEnv().device.settings.prefs.set({ haptics: false });
    expect(createDemoEnv().device.settings.prefs.get().haptics).toBe(true);
  });

  it('is signed in from the start, reports its account as Demo, and signs in and out in memory', async () => {
    const { device } = createDemoEnv();
    expect(device.account.signedIn()).toBe(true);
    expect(await device.account.email()).toBe('Demo');
    device.account.signOut();
    expect(device.account.signedIn()).toBe(false);
    await device.account.signIn('key-123');
    expect(device.account.signedIn()).toBe(true);
    expect(device.settings.prefs.get().appKey).toBe('key-123');
  });

  it('never calls the network, and never touches the real sign-in token', async () => {
    const { device } = createDemoEnv();
    device.account.signOut();
    await device.account.signIn('key-123');
    await device.account.finishSignIn();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem('dollar-duty.dropbox.token')).toBe(real['dollar-duty.dropbox.token']);
  });

  it('gives no storage note, because the browser was never asked to keep anything', () => {
    expect(createDemoEnv().device.storageKept()).toBeNull();
  });

  it('keeps its cache in memory, per environment', async () => {
    const { env } = createDemoEnv();
    await env.snapshot.save('/x', []);
    expect(await env.snapshot.load('/x')).toEqual([]);
    expect(await createDemoEnv().env.snapshot.load('/x')).toBeNull();
  });

  it('reads the sample budget through its folder', async () => {
    const names = await createDemoEnv().env.folder.list('/YNAB/Demo Budget~D293CE43.ynab4');
    expect(names.length).toBeGreaterThan(0);
  });
});
