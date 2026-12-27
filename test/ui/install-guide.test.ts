// @vitest-environment happy-dom
// The install guide's Steps sheet: what it says on an iPhone and on an Android phone, how Done closes it, and how the
// app bar's Install App row opens it from every tab while it is hidden once the app is installed.
import '../support/dom';
import { createElement, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installIos } from '../../src/ui/kit';
import { AppScreen, demoLoader, type Loaded } from '../../src/ui/fixtures/screen';
import { InstallGuideContent, InstallGuideSheet } from '../../src/ui/sheets/settings/install-guide';
import type { InstallPlatform } from '../../src/ui/sheets/settings/ios-install';
import { act, render } from '../support/render';

installIos();

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const realMatchMedia = globalThis.matchMedia;

function phoneEnvironment(
  userAgent: string,
  { standalone = false, displayStandalone = false, maxTouchPoints = 5 } = {},
) {
  Object.defineProperty(navigator, 'userAgent', { configurable: true, value: userAgent });
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: maxTouchPoints });
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone });
  vi.stubGlobal('matchMedia', (query: string) => {
    if (/display-mode:/.test(query))
      return {
        matches: displayStandalone && /display-mode:\s*standalone/.test(query),
        addEventListener() {},
        removeEventListener() {},
      } as unknown as MediaQueryList;
    return realMatchMedia(query);
  });
}

let host: HTMLElement | null = null;
const roots: HTMLElement[] = [];
afterEach(async () => {
  if (host) {
    await act(() => render(null, host!));
    host.remove();
    host = null;
  }
  for (const root of roots.splice(0)) await act(() => render(null, root));
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  for (const key of ['userAgent', 'maxTouchPoints', 'standalone']) Reflect.deleteProperty(navigator, key);
});

function SheetHost({ platform, onClosed }: { platform: InstallPlatform; onClosed?: () => void }) {
  const [open, setOpen] = useState(true);
  return open
    ? createElement(InstallGuideSheet, {
        platform,
        onClose: () => {
          setOpen(false);
          onClosed?.();
        },
      })
    : createElement('p', { role: 'status' }, 'Closed');
}

async function mountSheet(platform: InstallPlatform) {
  host = document.body.appendChild(document.createElement('div'));
  const closed = vi.fn();
  await act(() => render(createElement(SheetHost, { platform, onClosed: closed }), host!));
  return { closed };
}

describe('the Steps sheet', () => {
  it('shows the iPhone Safari guide over the budget and closes on Done', async () => {
    const { closed } = await mountSheet('ios');
    const sheet = host!.querySelector('ios-sheet')!;
    expect(sheet.getAttribute('label')).toBe('Install Dollar Duty');
    expect(sheet.querySelector('ios-page')?.getAttribute('heading')).toBe('Install Dollar Duty');
    expect(sheet.querySelector('.ios-install-hero')?.textContent).toContain('Dollar Duty');
    expect(sheet.querySelector('.ios-install-hero')?.textContent).toContain('Safari · Home Screen app');
    expect(sheet.querySelector('.ios-install-chip')?.textContent).toBe('iOS');
    expect(sheet.querySelector('.ios-install-section .ios-section-header')?.textContent).toBe('On this iPhone');
    const steps = [...sheet.querySelectorAll('.ios-install-step')];
    expect(steps).toHaveLength(3);
    expect(steps.map((s) => s.querySelector('strong')?.textContent)).toEqual([
      'Tap Share in Safari',
      'Tap Add to Home Screen',
      'Open from your Home Screen',
    ]);
    expect(steps.map((s) => s.querySelector('p')?.textContent)).toEqual([
      'With Dollar Duty open in Safari, tap the Share button in the toolbar.',
      'Scroll the share sheet and choose Add to Home Screen, then tap Add.',
      'Find the new Dollar Duty icon, open it and connect Dropbox there.',
    ]);
    expect(sheet.querySelector('.ios-install-section .ios-section-footer')?.textContent).toBe(
      'A Home Screen app keeps its own sign-in and saved copy. Add it before you connect in Safari to avoid a second sign-in and a second device.',
    );
    await act(() => [...sheet.querySelectorAll('button')].find((b) => b.textContent === 'Done')!.click());
    expect(closed).toHaveBeenCalledTimes(1);
    expect(host!.textContent).toContain('Closed');
    expect(host!.querySelector('ios-sheet')).toBeNull();
  });

  it('shows the Android Chrome guide with its own menu steps', async () => {
    const { closed } = await mountSheet('android');
    const sheet = host!.querySelector('ios-sheet')!;
    expect(sheet.querySelector('.ios-install-hero')?.textContent).toContain('Chrome · Installed app');
    expect(sheet.querySelector('.ios-install-chip')?.textContent).toBe('Android');
    expect(sheet.querySelector('.ios-install-section .ios-section-header')?.textContent).toBe('On this Android phone');
    const steps = [...sheet.querySelectorAll('.ios-install-step')];
    expect(steps.map((s) => s.querySelector('strong')?.textContent)).toEqual([
      'Open the Chrome menu',
      'Choose Install app',
      'Open from your Home Screen',
    ]);
    expect(steps.map((s) => s.querySelector('p')?.textContent)).toEqual([
      'With Dollar Duty open in Chrome, tap the ⋮ menu beside the address bar.',
      'Tap Install app (or Add to Home screen), then confirm with Install.',
      'Find the new Dollar Duty icon, open it and sign in to Dropbox.',
    ]);
    expect(sheet.querySelector('.ios-install-section .ios-section-footer')?.textContent).toContain(
      'The installed app keeps its own sign-in and saved copy.',
    );
    await act(() => [...sheet.querySelectorAll('button')].find((b) => b.textContent === 'Done')!.click());
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('renders the same guide content for the Settings page without a Done button', async () => {
    host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(InstallGuideContent, { platform: 'ios' }), host!));
    expect(host.querySelector('.ios-install-hero')?.textContent).toContain('Safari · Home Screen app');
    expect(host.querySelectorAll('.ios-install-step')).toHaveLength(3);
    expect(host.querySelector('.ios-install-done')).toBeNull();
  });
});

async function mountApp(userAgent: string, options = {}) {
  phoneEnvironment(userAgent, options);
  const loaded: Loaded = await demoLoader();
  const root = document.body.appendChild(document.createElement('div'));
  roots.push(root);
  await act(async () => render(createElement(AppScreen, { loaded }), root));
  return root;
}

const moreButton = (root: HTMLElement) => {
  const button = root.querySelector<HTMLButtonElement>('button[aria-label="More"]');
  if (!button) throw new Error('no More button');
  return button;
};
const installMenuItem = () =>
  [...document.querySelectorAll<HTMLButtonElement>('.bar-menu-item')].find((b) =>
    b.textContent?.includes('Install App'),
  );

describe('the app bar Install App row', () => {
  it('opens the iPhone guide from the Budget tab menu and hides it after Done', async () => {
    const root = await mountApp(IPHONE_SAFARI);
    expect(root.textContent).toContain('Available to Budget');
    await act(() => moreButton(root).click());
    const item = await vi.waitFor(() => {
      const found = installMenuItem();
      if (!found) throw new Error('no Install App row');
      return found;
    });
    expect(item.textContent).toContain('Add to your Home Screen');
    await act(() => item.click());
    const sheet = await vi.waitFor(() => {
      const found = root.querySelector('ios-sheet[label="Install Dollar Duty"]');
      if (!found) throw new Error('no install sheet');
      return found;
    });
    expect(sheet.textContent).toContain('On this iPhone');
    expect(sheet.textContent).toContain('Safari · Home Screen app');
    await act(() => [...sheet.querySelectorAll('button')].find((b) => b.textContent === 'Done')!.click());
    await vi.waitFor(() => expect(root.querySelector('ios-sheet')).toBeNull());
  });

  it('is in the menu of every tab on Android Chrome', async () => {
    const root = await mountApp(ANDROID_CHROME);
    expect(root.textContent).toContain('Available to Budget');
    for (const name of ['Budget', 'Activity', 'Accounts', 'Reports']) {
      if (name !== 'Budget') {
        const tab = [...root.querySelectorAll<HTMLButtonElement>('.tabbar button')].find((b) =>
          b.textContent?.trim().startsWith(name),
        );
        if (!tab) throw new Error(`no ${name} tab`);
        await act(() => tab.click());
        await vi.waitFor(() => expect(tab.classList.contains('on')).toBe(true));
      }
      await act(() => moreButton(root).click());
      const item = await vi.waitFor(() => {
        const found = installMenuItem();
        if (!found) throw new Error(`no Install App row on ${name}`);
        return found;
      });
      expect(item.textContent, name).toContain('Install on this phone');
      await act(() => document.querySelector<HTMLElement>('.bar-menu-backdrop')!.click());
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(document.querySelector('.bar-menu'), name).toBeNull();
    }
  });

  it('does not appear in the menu once the app is installed or on a desktop', async () => {
    const standalone = await mountApp(IPHONE_SAFARI, { displayStandalone: true });
    expect(standalone.textContent).toContain('Available to Budget');
    await act(() => moreButton(standalone).click());
    await vi.waitFor(() => expect(document.body.querySelector('.bar-menu')).not.toBeNull());
    expect(installMenuItem()).toBeUndefined();
    await act(() => render(null, standalone));
    standalone.remove();
    roots.splice(roots.indexOf(standalone), 1);

    const desktop = await mountApp(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      { maxTouchPoints: 0 },
    );
    expect(desktop.textContent).toContain('Available to Budget');
    await act(() => moreButton(desktop).click());
    await vi.waitFor(() => expect(document.body.querySelector('.bar-menu')).not.toBeNull());
    expect(installMenuItem()).toBeUndefined();
  });
});
