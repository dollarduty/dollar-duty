// @vitest-environment happy-dom
// The budget starts loading when the page does, so on a reload it can finish loading from this phone's copy after the
// app's first render but before the app listens. The app must still show what it loaded, not wait for the next change.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { expect, it, vi } from 'vitest';

const view = (loaded: boolean) => ({
  signedIn: true,
  path: '/B',
  loaded,
  status: { kind: 'ok', problem: null, lastSync: null },
});
let reads = 0;

vi.mock('../../src/adapters/browser', async () => {
  const { SITE } = await import('../../src/engine/prefs/site');
  // The shell reads whether amounts are hidden (ui/context/hide-amounts.ts) from the settings: nothing kept, so the defaults.
  // The launch screen follows the page's look (ui/shell/use-dark.ts); nothing here changes it.
  const appearance = { get: () => 'system', set: () => undefined, subscribe: () => () => undefined };
  const settings = {
    appearance,
    section: (_: string, defaults: object) => ({ get: () => defaults, set: () => undefined }),
  };
  return {
    createEnv: () => ({
      env: {},
      device: {
        settings,
        account: { signedIn: () => true, finishSignIn: async () => false, email: async () => '' },
        view: { get: () => 'phone', choose: () => undefined, offer: () => null },
        site: SITE,
      },
    }),
  };
});
vi.mock('../support/one-budget', async (original) => ({
  ...(await original<typeof import('../support/one-budget')>()),
  createBudget: () => {
    // Loading at the first read, loaded at every read after; nothing is ever announced.
    const open = {
      path: '/B',
      view: () => view(reads++ > 0),
      watch: () => () => undefined,
      undoOrRedo: () => undefined,
      change: () => undefined,
      sync: async () => undefined,
    };
    return { opened: () => open, watch: () => () => undefined };
  },
}));
vi.mock('../../src/ui/shell/screen', () => ({
  Main: ({ view }: { view: { loaded: boolean } }) =>
    createElement('p', { id: 'state' }, view.loaded ? 'loaded' : 'loading'),
}));

it('shows a budget that finished loading before the app began listening', async () => {
  const { App } = await import('../../src/ui/shell/app');
  const { appTree } = await import('../support/app');
  document.body.innerHTML = '<div id="app"></div>';
  await act(() => render(appTree(App), document.getElementById('app')!));
  expect(document.getElementById('state')?.textContent).toBe('loaded');
  // The whole app's first import takes well over the default 5s while the full suite and its Chromium projects run beside it.
}, 30000);
