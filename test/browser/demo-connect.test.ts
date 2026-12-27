// @vitest-environment happy-dom
// The dev-only connect demo (?demo=connect, src/adapters/browser/demo-connect.ts): a signed-out landing on a fresh tab,
// the mock Dropbox sign-in return (code, cancel, expired verifier, failed exchange) with the same errors as the real
// browser sign-in, and the in-memory Dropbox folder the mock page chooses.
import '../support/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const happy = (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM;
happy.setURL('http://localhost/?demo=connect');
const { createEnv } = await import('../../src/adapters/browser');
const { DEFAULT_APP_KEY } = await import('../../src/adapters/browser/config');
const { DEMO_CONNECT_ACCOUNT_KEY, DEMO_CONNECT_FILES_KEY, DEMO_CONNECT_MOCK_KEY, mockAuthorizeUrl } = await import(
  '../../src/adapters/browser/demo-connect'
);
const { StoreFailure } = await import('../../src/engine/sync');

const VERIFIER_KEY = 'dollar-duty.dropbox.verifier';
const mockOptions = (options: object) => sessionStorage.setItem(DEMO_CONNECT_MOCK_KEY, JSON.stringify(options));
const verifier = () => sessionStorage.setItem(VERIFIER_KEY, JSON.stringify({ verifier: 'v', appKey: 'key' }));

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  happy.setURL('http://localhost/?demo=connect');
});
afterEach(() => vi.restoreAllMocks());

describe('the connect demo account', () => {
  it('starts signed out on the landing page, in the phone view, with no budget open', () => {
    const { env, device } = createEnv();
    expect(device.account.signedIn()).toBe(false);
    expect(device.account.accessEnded()).toBe(false);
    expect(device.settings.prefs.get().appKey).toBe(DEFAULT_APP_KEY);
    expect(env.journal.getItem('open')).toBeNull();
    expect(device.view.get()).toBe('phone');
    expect(device.builtInAppKey).toBe(Boolean(DEFAULT_APP_KEY));
  });

  it('starts on the signed-out-by-Dropbox landing for ?ended=1 and remembers why', () => {
    happy.setURL('http://localhost/?demo=connect&ended=1');
    const { device } = createEnv();
    expect(device.account.signedIn()).toBe(false);
    expect(device.account.accessEnded()).toBe(true);
    expect(JSON.parse(sessionStorage.getItem(DEMO_CONNECT_ACCOUNT_KEY) ?? '{}')).toMatchObject({
      signedIn: false,
      accessEnded: true,
    });
  });

  it('builds the mock Dropbox sign-in address with the real PKCE and redirect parameters', async () => {
    const { url, verifier: challenge } = await mockAuthorizeUrl('key-1', 'http://localhost:5215/?demo=connect');
    const target = new URL(url);
    expect(target.pathname).toBe('/__demo/dropbox/authorize');
    expect(target.searchParams.get('client_id')).toBe('key-1');
    expect(target.searchParams.get('redirect_uri')).toBe('http://localhost:5215/?demo=connect');
    expect(target.searchParams.get('response_type')).toBe('code');
    expect(target.searchParams.get('code_challenge_method')).toBe('S256');
    expect(target.searchParams.get('code_challenge')).toBeTruthy();
    expect(target.searchParams.get('scope')).toContain('files.content.write');
    expect(challenge.length).toBeGreaterThan(20);
  });

  it('finishes a mock sign-in with a code, clears the return from the address and stays signed in on reload', async () => {
    happy.setURL('http://localhost/?demo=connect&code=mock-123&state=abc');
    verifier();
    mockOptions({ folder: 'empty', allow: 'ok', network: 'normal' });
    const { device } = createEnv();
    expect(await device.account.finishSignIn()).toBe(true);
    expect(location.search).toBe('?demo=connect');
    expect(sessionStorage.getItem(VERIFIER_KEY)).toBeNull();
    expect(device.account.signedIn()).toBe(true);
    expect(device.account.accessEnded()).toBe(false);
    expect(await device.account.email()).toBe('demo@example.com');

    const reloaded = createEnv();
    expect(reloaded.device.account.signedIn()).toBe(true);
  });

  it('cancels like Dropbox: error=access_denied shows as a failed sign-in and leaves the user signed out', async () => {
    happy.setURL('http://localhost/?demo=connect&error=access_denied');
    const { device } = createEnv();
    await expect(device.account.finishSignIn()).rejects.toThrow('Dropbox sign-in was cancelled. Try again to connect.');
    expect(device.account.signedIn()).toBe(false);
    expect(location.search).toBe('?demo=connect');
  });

  it('says the sign-in expired when the return has a code but no verifier', async () => {
    happy.setURL('http://localhost/?demo=connect&code=mock-123');
    mockOptions({ folder: 'empty', allow: 'expired', network: 'normal' });
    const { device } = createEnv();
    await expect(device.account.finishSignIn()).rejects.toThrow('Dropbox sign-in expired. Please try again.');
    expect(device.account.signedIn()).toBe(false);
  });

  it('fails the token exchange and uses up the mock choice, so the next sign-in starts from Signs in', async () => {
    happy.setURL('http://localhost/?demo=connect&code=mock-123');
    verifier();
    mockOptions({ folder: 'empty', allow: 'exchange-fails', network: 'normal' });
    const { device } = createEnv();
    await expect(device.account.finishSignIn()).rejects.toThrow(
      'Couldn’t finish signing in to Dropbox. Please try again.',
    );
    expect(device.account.signedIn()).toBe(false);
    expect(JSON.parse(sessionStorage.getItem(DEMO_CONNECT_MOCK_KEY) ?? '{}').allow).toBe('ok');
  });

  it('does not report a sign-in when the address carries no return', async () => {
    const { device } = createEnv();
    expect(await device.account.finishSignIn()).toBe(false);
  });
});

describe('the connect demo folder', () => {
  it('is empty for a new account and holds the sample budget for an existing one', async () => {
    mockOptions({ folder: 'empty', allow: 'ok', network: 'normal' });
    expect(await createEnv().env.folder.entries('/YNAB')).toEqual([]);

    sessionStorage.clear();
    mockOptions({ folder: 'existing', allow: 'ok', network: 'normal' });
    const names = (await createEnv().env.folder.entries('/YNAB')).map((e) => e.name);
    expect(names).toContain('Demo Budget~D293CE43.ynab4');
  });

  it('keeps files it writes across a reload in the same tab', async () => {
    mockOptions({ folder: 'empty', allow: 'ok', network: 'normal' });
    const first = createEnv();
    await first.env.folder.create('/YNAB/Kept.ynab4/file', 'hello');
    expect(sessionStorage.getItem(DEMO_CONNECT_FILES_KEY)).toContain('Kept.ynab4');
    const second = createEnv();
    expect(await second.env.folder.read('/YNAB/Kept.ynab4/file')).toBe('hello');
  });

  it('is offline or errors like Dropbox when the mock page asks for it', async () => {
    mockOptions({ folder: 'empty', allow: 'ok', network: 'offline' });
    const offline = createEnv();
    expect(offline.env.network.online()).toBe(false);
    await expect(offline.env.folder.entries('/YNAB')).rejects.toThrow('Failed to fetch');

    sessionStorage.clear();
    mockOptions({ folder: 'empty', allow: 'ok', network: 'error' });
    const failing = createEnv();
    expect(failing.env.network.online()).toBe(true);
    await expect(failing.env.folder.entries('/YNAB')).rejects.toBeInstanceOf(StoreFailure);
  });

  it('signs out and forgets the tab’s app settings but keeps the mock Dropbox folder and options', async () => {
    mockOptions({ folder: 'existing', allow: 'ok', network: 'normal' });
    const { env, device } = createEnv();
    await env.folder.entries('/YNAB');
    device.settings.prefs.set({ haptics: false });
    device.account.signOut();
    await device.account.forgetBrowser();
    expect(device.account.signedIn()).toBe(false);
    expect(device.settings.prefs.get().haptics).toBe(true);
    expect(sessionStorage.getItem(DEMO_CONNECT_MOCK_KEY)).not.toBeNull();
    expect(sessionStorage.getItem(DEMO_CONNECT_FILES_KEY)).not.toBeNull();
  });

  it('starts over with ?reset=1', () => {
    sessionStorage.setItem(
      DEMO_CONNECT_ACCOUNT_KEY,
      JSON.stringify({ signedIn: true, accessEnded: false, email: 'demo@example.com' }),
    );
    mockOptions({ folder: 'existing', allow: 'ok', network: 'normal' });
    happy.setURL('http://localhost/?demo=connect&reset=1');
    const { device } = createEnv();
    expect(device.account.signedIn()).toBe(false);
    expect(location.search).toBe('?demo=connect');
    expect(JSON.parse(sessionStorage.getItem(DEMO_CONNECT_MOCK_KEY) ?? '{}').folder).toBeUndefined();
  });
});
