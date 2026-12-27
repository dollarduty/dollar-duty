// @vitest-environment happy-dom
// Finding #8: the iPhone/iPad Home Screen app's install steps, shown once on Safari's landing page and kept findable in
// Settings, plus the README's add-first usage order.
import '../support/dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryKeyValue } from '../../src/engine/kv';
import { createSettings } from '../../src/engine/prefs';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { DeviceProvider } from '../../src/ui/context';
import {
  HomeScreenHint,
  installPlatform,
  isAndroidChrome,
  isIosSafari,
  needsHomeScreenHint,
} from '../../src/ui/sheets/settings/ios-install';
import { Connect } from '../../src/ui/shell/connect';
import { act, render } from '../support/render';
import { openSettings } from '../support/settings';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_SAFARI =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const realMatchMedia = globalThis.matchMedia;

/** Makes this test browser look like iPhone/iPad Safari, outside or inside the Home Screen app. */
function iPhoneSafari({ standalone = false, displayStandalone = false } = {}) {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: IPHONE_SAFARI });
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone });
  vi.stubGlobal('matchMedia', (query: string) => {
    if (/display-mode:\s*standalone/.test(query)) {
      return {
        matches: displayStandalone,
        addEventListener: () => {},
        removeEventListener: () => {},
      } as unknown as MediaQueryList;
    }
    return realMatchMedia(query);
  });
}

const DESKTOP_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function androidChrome({ standalone = false, displayStandalone = false } = {}) {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value:
      'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone });
  vi.stubGlobal('matchMedia', (query: string) => {
    if (/display-mode:\s*standalone/.test(query)) {
      return {
        matches: displayStandalone,
        addEventListener: () => {},
        removeEventListener: () => {},
      } as unknown as MediaQueryList;
    }
    return realMatchMedia(query);
  });
}

function desktopChrome() {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: DESKTOP_CHROME });
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 0 });
  vi.stubGlobal('matchMedia', realMatchMedia);
}

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ['userAgent', 'maxTouchPoints', 'standalone']) Reflect.deleteProperty(navigator, key);
});

describe('detecting iPhone/iPad Safari outside the installed app', () => {
  it('needs the hint on iPhone and iPad Safari, but not on a Mac, another iOS browser or Android', () => {
    const base = { standalone: false, displayStandalone: false };
    expect(needsHomeScreenHint({ ...base, userAgent: IPHONE_SAFARI, maxTouchPoints: 5 })).toBe(true);
    // iPadOS Safari reports a Mac user agent with touch points.
    expect(needsHomeScreenHint({ ...base, userAgent: IPAD_SAFARI, maxTouchPoints: 5 })).toBe(true);
    expect(needsHomeScreenHint({ ...base, userAgent: IPAD_SAFARI, maxTouchPoints: 0 })).toBe(false);
    expect(
      needsHomeScreenHint({
        ...base,
        userAgent: IPHONE_SAFARI.replace('Safari/604.1', 'CriOS/131.0'),
        maxTouchPoints: 5,
      }),
    ).toBe(false);
    expect(
      needsHomeScreenHint({
        ...base,
        userAgent: IPHONE_SAFARI.replace('Safari/604.1', 'FxiOS/131.0'),
        maxTouchPoints: 5,
      }),
    ).toBe(false);
    expect(
      needsHomeScreenHint({
        ...base,
        userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/131.0 Mobile Safari/537.36',
        maxTouchPoints: 5,
      }),
    ).toBe(false);
    expect(isIosSafari(IPHONE_SAFARI, 5)).toBe(true);
    expect(isIosSafari(IPAD_SAFARI, 5)).toBe(true);
  });

  it('is off inside the Home Screen app, by either standalone signal', () => {
    expect(
      needsHomeScreenHint({ userAgent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: true, displayStandalone: false }),
    ).toBe(false);
    expect(
      needsHomeScreenHint({ userAgent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: false, displayStandalone: true }),
    ).toBe(false);
  });
});

describe('detecting Android Chrome outside the installed app', () => {
  const android = {
    userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
    maxTouchPoints: 5,
  };

  it('recognizes Chrome on Android, but not other Android browsers or a desktop', () => {
    expect(isAndroidChrome(android.userAgent)).toBe(true);
    expect(isAndroidChrome(android.userAgent.replace('Chrome/131.0', 'EdgA/131.0'))).toBe(false);
    expect(isAndroidChrome(android.userAgent.replace('Chrome/131.0', 'OPR/131.0'))).toBe(false);
    expect(isAndroidChrome(android.userAgent.replace('Chrome/131.0', 'SamsungBrowser/131.0'))).toBe(false);
    expect(isAndroidChrome(android.userAgent.replace('Chrome/131.0', 'Firefox/131.0'))).toBe(false);
    expect(
      isAndroidChrome('Mozilla/5.0 (Linux; Android 15; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36'),
    ).toBe(false);
    expect(isAndroidChrome(IPHONE_SAFARI)).toBe(false);
    expect(isAndroidChrome(DESKTOP_CHROME)).toBe(false);
  });

  it('picks the phone’s install guide and hides it inside an installed app or on a desktop', () => {
    expect(installPlatform({ ...android, standalone: false, displayStandalone: false })).toBe('android');
    expect(
      installPlatform({ userAgent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: false, displayStandalone: false }),
    ).toBe('ios');
    expect(installPlatform({ ...android, standalone: true, displayStandalone: false })).toBeNull();
    expect(installPlatform({ ...android, standalone: false, displayStandalone: true })).toBeNull();
    expect(
      installPlatform({ userAgent: DESKTOP_CHROME, maxTouchPoints: 0, standalone: false, displayStandalone: false }),
    ).toBeNull();
  });
});

describe('the landing page hint', () => {
  let host: HTMLElement | null = null;
  afterEach(async () => {
    if (host) await act(() => render(null, host!));
    host?.remove();
    host = null;
  });

  const dialog = () => document.body.querySelector('.landing-install');
  const settings = () => createSettings(memoryKeyValue(), { prefix: 'test.', defaultAppKey: 'key' });

  async function mountHint(withSettings = settings()) {
    const device = { settings: withSettings } as unknown as Device;
    const onClose = vi.fn();
    const onContinue = vi.fn();
    const el = document.body.appendChild(document.createElement('div'));
    host = el;
    await act(() =>
      render(
        createElement(DeviceProvider, { value: device }, createElement(HomeScreenHint, { onClose, onContinue })),
        el,
      ),
    );
    return { settings: withSettings, host: el, onClose, onContinue };
  }

  async function mountConnect(withSettings = settings()) {
    const device = {
      settings: withSettings,
      builtInAppKey: true,
      view: { get: () => 'phone' },
      site: SITE,
    } as unknown as Device;
    const onSignIn = vi.fn();
    const el = document.body.appendChild(document.createElement('div'));
    host = el;
    await act(() => render(createElement(DeviceProvider, { value: device }, createElement(Connect, { onSignIn })), el));
    return { settings: withSettings, host: el, onSignIn };
  }

  const button = (name: string) =>
    [...(dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent === name)!;

  it('shows the share-sheet steps once and stays away after Got it', async () => {
    iPhoneSafari();
    const { settings: kept, host: el, onClose, onContinue } = await mountHint();
    expect(dialog()?.textContent).toContain('Add to Home Screen first');
    expect(dialog()?.textContent).toContain('Tap Share');
    expect(dialog()?.textContent).toContain('Add to Home Screen');
    expect(dialog()?.textContent).toContain('second sign-in and a second device');
    expect(button('Continue anyway')).toBeDefined();
    await act(() => button('Got it').click());
    expect(dialog()).toBeNull();
    expect(onClose).toHaveBeenCalledOnce();
    expect(onContinue).not.toHaveBeenCalled();
    expect(kept.section('home-screen-hint', { dismissed: false }).get().dismissed).toBe(true);

    await act(() => render(null, el));
    el.remove();
    host = null;
    const again = await mountHint(kept);
    expect(dialog()).toBeNull();
    expect(again.host.textContent).not.toContain('Add to Home Screen first');
  });

  it('lets people continue anyway, and marks it seen too', async () => {
    iPhoneSafari();
    const { settings: kept, onClose, onContinue } = await mountHint();
    await act(() => button('Continue anyway').click());
    expect(dialog()).toBeNull();
    expect(onContinue).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    expect(kept.section('home-screen-hint', { dismissed: false }).get().dismissed).toBe(true);
  });

  it('appears only after Open or create a budget, and only once on this device', async () => {
    iPhoneSafari();
    const { settings: kept, host: el, onSignIn } = await mountConnect();
    expect(dialog()).toBeNull();
    const open = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'Open or create a budget',
    )!;
    await act(() => open.click());
    expect(dialog()).not.toBeNull();
    expect(onSignIn).not.toHaveBeenCalled();
    await act(() => button('Continue anyway').click());
    expect(dialog()).toBeNull();
    expect(onSignIn).toHaveBeenCalledWith('key');
    expect(kept.section('home-screen-hint', { dismissed: false }).get().dismissed).toBe(true);

    await act(() => render(null, el));
    el.remove();
    host = null;
    const again = await mountConnect(kept);
    const openAgain = [...again.host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'Open or create a budget',
    )!;
    await act(() => openAgain.click());
    expect(dialog()).toBeNull();
    expect(again.onSignIn).toHaveBeenCalledWith('key');
  });

  it('opens directly inside an installed Home Screen app, with no warning', async () => {
    iPhoneSafari({ displayStandalone: true });
    const { host: el, onSignIn } = await mountConnect();
    const open = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'Open or create a budget',
    )!;
    await act(() => open.click());
    expect(dialog()).toBeNull();
    expect(onSignIn).toHaveBeenCalledWith('key');
  });

  it('shows in the phone view on Android and on a desktop browser too, not only iPhone Safari', async () => {
    androidChrome();
    await mountHint();
    expect(dialog()?.textContent).toContain('Add to Home Screen first');
    await act(() => render(null, host!));
    host?.remove();
    desktopChrome();
    await mountHint();
    expect(dialog()?.textContent).toContain('Add to Home Screen first');
    await act(() => render(null, host!));
    host?.remove();
  });

  it('does not show inside an installed app or a Home Screen app', async () => {
    iPhoneSafari({ displayStandalone: true });
    expect((await mountHint()).host.textContent).toBe('');
    expect(dialog()).toBeNull();
    await act(() => render(null, host!));
    host?.remove();
    iPhoneSafari({ standalone: true });
    expect((await mountHint()).host.textContent).toBe('');
    expect(dialog()).toBeNull();
    await act(() => render(null, host!));
    host?.remove();
    androidChrome({ displayStandalone: true });
    expect((await mountHint()).host.textContent).toBe('');
    expect(dialog()).toBeNull();
  });

  it('opens directly in the desktop view, with no warning', async () => {
    iPhoneSafari();
    const saved = settings();
    const device = {
      settings: saved,
      builtInAppKey: true,
      view: { get: () => 'desktop' },
      site: SITE,
    } as unknown as Device;
    const el = document.body.appendChild(document.createElement('div'));
    host = el;
    const onSignIn = vi.fn();
    await act(() => render(createElement(DeviceProvider, { value: device }, createElement(Connect, { onSignIn })), el));
    const open = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === 'Open or create a budget',
    )!;
    await act(() => open.click());
    expect(dialog()).toBeNull();
    expect(onSignIn).toHaveBeenCalledWith('key');
  });
});

describe('Settings → Install App', () => {
  let settings: Awaited<ReturnType<typeof openSettings>> | null = null;
  afterEach(async () => {
    await settings?.close();
    settings = null;
  });

  it('keeps the guide findable on iPhone Safari', async () => {
    iPhoneSafari();
    settings = await openSettings();
    const row = [...settings.host.querySelectorAll('button.ios-row')].find((r) =>
      r.textContent?.includes('Install App'),
    );
    expect(row).not.toBeNull();
    await settings.tap('Install App');
    const page = settings.page();
    expect(page.getAttribute('heading')).toBe('Install Dollar Duty');
    expect(page.querySelector('.ios-install-hero')?.textContent).toContain('Safari · Home Screen app');
    expect(page.textContent).toContain('On this iPhone');
    const steps = [...page.querySelectorAll('.ios-install-step')].map((li) => li.textContent);
    expect(steps).toHaveLength(3);
    expect(steps[0]).toContain('Tap Share in Safari');
    expect(steps[1]).toContain('Add to Home Screen');
    expect(steps[2]).toContain('connect Dropbox');
    expect(page.textContent).toContain('second device');
  });

  it('shows the Android steps on Android Chrome', async () => {
    androidChrome();
    settings = await openSettings();
    const row = [...settings.host.querySelectorAll('button.ios-row')].find((r) =>
      r.textContent?.includes('Install App'),
    );
    expect(row).not.toBeNull();
    await settings.tap('Install App');
    const page = settings.page();
    expect(page.getAttribute('heading')).toBe('Install Dollar Duty');
    expect(page.querySelector('.ios-install-hero')?.textContent).toContain('Chrome · Installed app');
    expect(page.textContent).toContain('On this Android phone');
    const steps = [...page.querySelectorAll('.ios-install-step')].map((li) => li.textContent);
    expect(steps).toHaveLength(3);
    expect(steps[0]).toContain('Open the Chrome menu');
    expect(steps[1]).toContain('Install app');
    expect(steps[2]).toContain('sign in to Dropbox');
    expect(page.textContent).toContain('The installed app keeps its own sign-in');
  });

  it('is absent inside an installed app, on a desktop and in another browser', async () => {
    iPhoneSafari({ displayStandalone: true });
    settings = await openSettings();
    expect(settings.host.textContent).not.toContain('Install App');
    await settings.close();
    settings = null;
    androidChrome({ displayStandalone: true });
    settings = await openSettings();
    expect(settings.host.textContent).not.toContain('Install App');
    await settings.close();
    settings = null;
    desktopChrome();
    settings = await openSettings();
    expect(settings.host.textContent).not.toContain('Install App');
  });
});

describe('README usage', () => {
  it('adds to Home Screen before signing in and does not describe picking a budget folder', () => {
    const readme = readFileSync(resolve(process.cwd(), 'README.md'), 'utf8');
    const usage = readme.slice(readme.indexOf('## Usage'), readme.indexOf('## Before using'));
    expect(usage).toMatch(/^1\. /m);
    expect(usage.indexOf('Add to Home Screen')).toBeGreaterThan(-1);
    expect(usage.indexOf('Add to Home Screen')).toBeLessThan(usage.indexOf('Open or create a budget'));
    expect(usage).not.toContain('pick your budget folder');
  });
});
