// @vitest-environment happy-dom
// The Dropbox account as the shell holds it: the connect screen, finishing a sign-in that Dropbox sent the
// person back from, the email the screens show, and what a failed sign-in says. The budget never sees the account.
import { SITE } from '../../src/engine/prefs/site';
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBudget } from '../support/one-budget';
import type { Device } from '../../src/engine/prefs/device';
import { DeviceProvider, useAccountEmail } from '../../src/ui/context';
import { App } from '../../src/ui/shell/app';
import { installIos } from '../../src/ui/kit';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

installIos();

const hosts: HTMLElement[] = [];
afterEach(async () => {
  for (const host of hosts.splice(0)) {
    await act(() => render(null, host));
    host.remove();
  }
});

/** The app, as the shell mounts it, over one fake phone. */
async function mountApp(origin: Origin) {
  const budget = createBudget(origin.tab());
  const device: Device = {
    settings: origin.settings,
    builtInAppKey: false,
    storageKept: () => origin.kept,
    account: origin.account,
    bank: origin.bank,
    view: origin.view,
    site: SITE,
  };
  const host = document.body.appendChild(document.createElement('div'));
  hosts.push(host);
  await act(() => render(createElement(App, { budgets: budget, device }), host));
  return { host, budget };
}

describe('the connect screen', () => {
  it('is what a phone not signed in to Dropbox shows, and it signs in with the app key typed', async () => {
    const origin = new Origin(sampleBudget());
    origin.signedIn = false;
    origin.settings.prefs.set({ appKey: 'key-1' });
    const { host } = await mountApp(origin);
    expect(host.textContent).toContain('Open or create a budget');
    expect(
      [...host.querySelectorAll('a')].find((a) => a.textContent?.includes('Try the demo'))?.getAttribute('href'),
    ).toBe('/demo');
    await act(() =>
      [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Open or create a budget'))!.click(),
    );
    // The phone view warns once before leaving for Dropbox; Continue anyway carries on.
    const dialog = document.body.querySelector('.landing-install');
    expect(dialog?.textContent).toContain('Add to Home Screen first');
    await act(() =>
      [...(dialog?.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Continue anyway')!.click(),
    );
    expect(origin.signInWith).toEqual(['key-1']);
  });
});

describe('finishing a sign-in', () => {
  it('finishes one Dropbox sent the person back from, and then the budgets are shown', async () => {
    const origin = new Origin(sampleBudget());
    origin.signedIn = false;
    origin.returning = 'signed in';
    const { host } = await mountApp(origin);
    await vi.waitFor(() => expect(host.textContent).not.toContain('Open or create a budget'));
  });

  it('says why a sign-in that Dropbox refused failed, and lets it be closed', async () => {
    const origin = new Origin(sampleBudget());
    origin.signedIn = false;
    origin.returning = new Error('Dropbox sign-in was cancelled. Try again to connect.');
    const { host } = await mountApp(origin);
    await vi.waitFor(() =>
      expect(host.querySelector('.banner.error[role="alert"]')?.textContent).toBe(
        'Dropbox sign-in was cancelled. Try again to connect.',
      ),
    );
    const banner = host.querySelector<HTMLElement>('.banner.error')!;
    expect(banner.querySelector('.banner-icon')).not.toBeNull();
    await act(() => banner.querySelector<HTMLButtonElement>('.toast-close')!.click());
    expect(host.querySelector('.banner.error')).toBeNull();
  });
});

describe('the email', () => {
  /** A screen that shows the email the device gives it. */
  const Email = () => createElement('span', null, useAccountEmail());

  async function emailOf(origin: Origin) {
    const device: Device = {
      settings: origin.settings,
      builtInAppKey: false,
      storageKept: () => origin.kept,
      account: origin.account,
      bank: origin.bank,
      view: origin.view,
      site: SITE,
    };
    const host = document.body.appendChild(document.createElement('div'));
    hosts.push(host);
    await act(() => render(createElement(DeviceProvider, { value: device }, createElement(Email, null)), host));
    return host;
  }

  it('is read while signed in', async () => {
    const host = await emailOf(new Origin(sampleBudget()));
    await vi.waitFor(() => expect(host.textContent).toBe('sam@example.com'));
  });

  it('is not known offline before it has been read, and nothing breaks', async () => {
    const origin = new Origin(sampleBudget());
    origin.online = false;
    const host = await emailOf(origin);
    await new Promise((r) => setTimeout(r, 0));
    expect(host.textContent).toBe('');
  });
});
