// @vitest-environment happy-dom
// The phone's non-Budget tabs know when numbers are old, and say why when the first read stops, instead of leaving
// fresh-looking numbers or an endless loading skeleton.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Status } from '../../src/engine/budget/session';
import { installIos } from '../../src/ui/kit';
import { SYNC_STATES } from '../../src/ui/fixtures/demo';
import { AppScreen, firstReadLoader, type Loaded, statusLoader } from '../../src/ui/fixtures/screen';

installIos();

const TABS = ['Activity', 'Accounts', 'Reports'] as const;

let open: { root: HTMLElement }[] = [];

async function mount(loaded: Loaded) {
  const root = document.body.appendChild(document.createElement('div'));
  await act(async () => render(createElement(AppScreen, { loaded }), root));
  open.push({ root });
  return root;
}

async function openTab(root: HTMLElement, name: string) {
  const button = [...root.querySelectorAll<HTMLButtonElement>('.tabbar button')].find((b) =>
    b.textContent?.trim().startsWith(name),
  );
  if (!button) throw new Error(`no ${name} tab`);
  await act(async () => button.click());
}

const syncLine = (root: HTMLElement) => root.querySelector('ios-nav-stack .nav-caption .sync-status');

afterEach(async () => {
  for (const { root } of open) {
    await act(async () => render(null, root));
    root.remove();
  }
  open = [];
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('every phone tab shows the sync line', () => {
  it('says Offline on Activity, Accounts and Reports', async () => {
    const loaded = await statusLoader(SYNC_STATES.offline)();
    const root = await mount(loaded);
    for (const name of TABS) {
      await openTab(root, name);
      const line = syncLine(root);
      expect(line, name).not.toBeNull();
      expect(line?.textContent, name).toMatch(/Offline/);
    }
  });

  it('says how old the numbers are on Activity, Accounts and Reports when the last sync is stale', async () => {
    const stale: Status = { kind: 'ok', problem: null, lastSync: Date.now() - 60 * 60_000 };
    const loaded = await statusLoader(stale)();
    const root = await mount(loaded);
    for (const name of TABS) {
      await openTab(root, name);
      const line = syncLine(root);
      expect(line, name).not.toBeNull();
      expect(line?.classList.contains('stale'), name).toBe(true);
      expect(line?.textContent, name).toMatch(/^Synced .+ ago$/);
    }
  });

  it('shows the line as plain text, not a button, on every phone tab', async () => {
    const loaded = await statusLoader(SYNC_STATES.offline)();
    const root = await mount(loaded);
    for (const name of TABS) {
      await openTab(root, name);
      const line = syncLine(root);
      expect(line, name).not.toBeNull();
      expect(line?.tagName, name).toBe('SPAN');
      expect(line?.closest('button'), name).toBeNull();
    }
  });
});

describe('a stopped first read on every phone tab', () => {
  it('shows the Budget tab’s load error instead of an endless skeleton', async () => {
    const loaded = await firstReadLoader(SYNC_STATES.failed)();
    const root = await mount(loaded);
    for (const name of TABS) {
      await openTab(root, name);
      expect(root.textContent, name).toContain('Could not load your budget yet.');
      expect(root.textContent, name).toContain('Failed to fetch');
      expect(root.querySelector('.pending-skeleton'), name).toBeNull();
      expect(root.querySelector('.pending-said'), name).toBeNull();
    }
  });

  it('uses the first-read offline words instead of a skeleton', async () => {
    const loaded = await firstReadLoader(SYNC_STATES.offline)();
    const root = await mount(loaded);
    for (const name of TABS) {
      await openTab(root, name);
      expect(root.textContent, name).toContain('Can’t reach Dropbox. Your budget will open when you’re back online.');
      expect(root.querySelector('.pending-skeleton'), name).toBeNull();
    }
  });
});
