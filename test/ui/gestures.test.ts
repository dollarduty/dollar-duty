// @vitest-environment happy-dom
// The app screen attaches listeners to the document, the window and the Budget scroller, and pull to refresh adds a
// spinner to the page. The real app runs on its sample budget (?demo); whatever order its tabs are opened in, when the
// screen leaves every listener it added is removed and no spinner is left behind.
import { runs } from '../support/runs';
import '../support/dom';
import fc from 'fast-check';
import { act, render } from '../support/render';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ListenerWatch, watchListeners } from '../support/listeners';

let watch: ListenerWatch;
beforeEach(() => {
  document.body.innerHTML = '';
  watch = watchListeners();
});
afterEach(() => watch.stop());
const live = () => watch.live();

// The app reads whether it is the demo when its modules load.
(window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('http://localhost/?demo');
const { App } = await import('../../src/ui/shell/app');
const { appTree } = await import('../support/app');

const TABS = ['Budget', 'Activity', 'Accounts'] as const;
const host = () => document.getElementById('app')!;
const tabButton = (name: (typeof TABS)[number]) =>
  [...document.querySelectorAll<HTMLButtonElement>('.tabbar button')].find((b) => b.textContent?.startsWith(name))!;

/**
 * Mounts the app and waits for the sample budget to show. Into the same host each time in a test: React 19 listens on
 * its root's container for good (one listener per event it handles), so a new host would be new listeners every round.
 */
async function mount() {
  if (!document.getElementById('app')) document.body.innerHTML = '<div id="app"></div>';
  await act(() => render(appTree(App), host()));
  await vi.waitFor(() => expect(document.querySelector('.tab-scroller')).not.toBeNull(), {
    timeout: 30_000,
    interval: 20,
  });
}
const unmount = () => act(() => render(null, host()));

describe('listeners added by the screen', () => {
  it('the harness really observes listeners', async () => {
    await mount();
    expect(watch.adds()).toBeGreaterThan(0);
    await unmount();
    expect(watch.removes()).toBeGreaterThan(0);
  });

  it('are all removed when the screen goes away, whatever tabs were opened, and no spinner is left', async () => {
    // What the app keeps for good (its budget listens to the window) is whatever is left after one round.
    await mount();
    await unmount();
    const kept = live();
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom(...TABS), { minLength: 1, maxLength: 8 }), async (steps) => {
        await mount();
        for (const tab of steps) await act(() => tabButton(tab).click());
        await unmount();
        expect(live()).toEqual(kept);
        expect(document.querySelectorAll('.ios-refresh')).toHaveLength(0);
      }),
      { numRuns: runs(10) },
    );
  }, 120_000);

  it('are not piling up while the screen stays: at most the listeners of one tab at a time', async () => {
    await mount();
    const first = live().length;
    expect(first).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++) {
      await act(() => tabButton('Accounts').click());
      await act(() => tabButton('Budget').click());
    }
    expect(live().length).toBe(first);
    expect(document.querySelectorAll('.ios-refresh')).toHaveLength(1);
    await unmount();
  }, 60_000);
});
