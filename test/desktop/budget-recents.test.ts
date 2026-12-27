// @vitest-environment happy-dom
// The title bar budget menu's quick switch: recently opened budgets kept on this device in localStorage, most recent
// first, deduped by path and capped. The menu leaves out the open budget, skips recents a loaded budget list says are
// gone, and shows a folder beside a name only when two shown recents share it.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BudgetName } from '../../src/desktop/app/BudgetMenu';
import { quickRecents, RECENTS_KEY, RECENTS_MAX, recordRecent, storedRecents } from '../../src/desktop/data/recents';

const home = '/YNAB/Home~11111111.ynab4';
const work = '/YNAB/Work~22222222.ynab4';
const other = '/YNAB/Other~33333333.ynab4';
const clientsHome = '/Clients/Home~44444444.ynab4';

let host: HTMLElement | undefined;
beforeEach(() => {
  localStorage.clear();
});
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  for (const el of document.querySelectorAll('.k-popover, [role="menu"]')) el.remove();
});

describe('the recents store', () => {
  it('keeps the most recently opened budget first', () => {
    recordRecent(home, 'Home');
    recordRecent(work, 'Work');
    expect(storedRecents()).toEqual([
      { path: work, name: 'Work' },
      { path: home, name: 'Home' },
    ]);
    expect(JSON.parse(localStorage.getItem(RECENTS_KEY) ?? '[]')).toHaveLength(2);
  });

  it('drops duplicates by path and moves the reopened budget to the front', () => {
    recordRecent(home, 'Home');
    recordRecent(work, 'Work');
    recordRecent(other, 'Other');
    recordRecent(work, 'Work');
    expect(storedRecents()).toEqual([
      { path: work, name: 'Work' },
      { path: other, name: 'Other' },
      { path: home, name: 'Home' },
    ]);
    recordRecent(work, 'Work renamed');
    expect(storedRecents()[0]).toEqual({ path: work, name: 'Work renamed' });
    expect(storedRecents()).toHaveLength(3);
  });

  it('caps the list, dropping the oldest entries', () => {
    for (let i = 0; i < RECENTS_MAX + 2; i++) recordRecent(`/YNAB/Budget ${i}~0000000${i}.ynab4`, `Budget ${i}`);
    const recents = storedRecents();
    expect(recents).toHaveLength(RECENTS_MAX);
    expect(recents[0].name).toBe(`Budget ${RECENTS_MAX + 1}`);
    expect(recents.at(-1)?.name).toBe('Budget 2');
  });

  it('leaves out the open budget and offers only the three most recent others, in order', () => {
    recordRecent(other, 'Other');
    recordRecent(work, 'Work');
    recordRecent(clientsHome, 'Home');
    recordRecent(home, 'Home');
    expect(quickRecents(storedRecents(), home).map((r) => r.name)).toEqual(['Home', 'Work', 'Other']);
    recordRecent('/YNAB/Fourth~55555555.ynab4', 'Fourth');
    expect(quickRecents(storedRecents(), home).map((r) => r.name)).toEqual(['Fourth', 'Home', 'Work']);
  });

  it('skips a recent whose budget the loaded list says is gone', () => {
    recordRecent(home, 'Home');
    recordRecent(work, 'Work');
    const gone = quickRecents(storedRecents(), home, (path) => path === work);
    expect(gone).toEqual([]);
  });

  it('shows the folder only when two shown recents share a name', () => {
    recordRecent(home, 'Home');
    recordRecent(clientsHome, 'Home');
    recordRecent(work, 'Work');
    expect(quickRecents(storedRecents(), other)).toEqual([
      { path: work, name: 'Work' },
      { path: clientsHome, name: 'Home', folder: 'Clients' },
      { path: home, name: 'Home', folder: 'YNAB' },
    ]);
    // The open budget is left out first, so a name shared only with it needs no folder.
    localStorage.setItem(
      RECENTS_KEY,
      JSON.stringify([
        { path: other, name: 'Home' },
        { path: work, name: 'Work' },
      ]),
    );
    expect(quickRecents(storedRecents(), other)).toEqual([{ path: work, name: 'Work' }]);
  });

  it('ignores malformed or duplicate stored entries', () => {
    localStorage.setItem(
      RECENTS_KEY,
      JSON.stringify([{ path: home, name: 'Home' }, { path: home, name: 'Home again' }, { path: 4 }, null]),
    );
    expect(storedRecents()).toEqual([{ path: home, name: 'Home' }]);
    localStorage.setItem(RECENTS_KEY, 'not json');
    expect(storedRecents()).toEqual([]);
  });
});

describe('the title bar budget menu’s quick switch', () => {
  it('shows only the budget’s name, keeps its path in the title and label, and opens a recent directly', async () => {
    recordRecent(home, 'Home');
    recordRecent(clientsHome, 'Home');
    recordRecent(work, 'Work');
    const onOpen = vi.fn();
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(
        createElement(BudgetName, {
          name: 'Demo',
          path: other,
          onSwitch: () => {},
          onImport: () => {},
          onNew: () => {},
          onOpen,
        }),
        host!,
      ),
    );
    const trigger = host.querySelector<HTMLButtonElement>('.dd-budget-name')!;
    expect(trigger.textContent?.trim()).toBe('Demo');
    expect(trigger.querySelector('.dd-budget-folder')).toBeNull();
    expect(trigger.getAttribute('aria-label')).toBe('YNAB / Demo menu');
    expect(trigger.querySelector('.dd-budget-path')?.getAttribute('title')).toBe(other);

    await act(() => trigger.click());
    await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
    const items = [...document.querySelectorAll<HTMLElement>('.k-menu-item')].map((m) => m.textContent?.trim());
    // The open budget is left out; the two other Homes show their folders, and the recent list comes before Switch budget.
    expect(items.slice(0, 4)).toEqual(['Work', 'Home Clients', 'Home YNAB', 'Switch budget…']);
    await act(() => document.querySelector<HTMLElement>('.k-menu-item')!.click());
    expect(onOpen).toHaveBeenCalledWith(work);
  });
});
