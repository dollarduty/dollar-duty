// @vitest-environment happy-dom
// The desktop register's right-click menu: the selection bar's actions, on the row right-clicked (which becomes the
// selection) or on the whole selection when that row is in it. Scheduled rows are not transactions and have none.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { AccountPage } from '../../src/desktop/accounts/AccountPage';
import { DesktopProvider } from '../../src/desktop/data/context';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { desktopBudget } from '../support/phone';

const tx = (entityId: string, date: string, extra: object = {}) => ({
  entityType: 'transaction',
  entityId,
  accountId: 'CHK',
  date,
  amount: -10,
  payeeId: 'P1',
  categoryId: 'C1',
  cleared: 'Uncleared',
  accepted: true,
  ...extra,
});

const ENTITIES: Record<string, unknown>[] = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C2', masterCategoryId: 'M1', name: 'Power', sortableIndex: 1 },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord' },
  tx('T1', '2026-10-01', { accepted: false, source: 'Imported' }),
  tx('T2', '2026-10-02'),
  tx('T3', '2026-10-03'),
  tx('T4', '2026-10-04', {
    categoryId: 'Category/__Split__',
    subTransactions: [
      { entityType: 'subTransaction', entityId: 'L1', amount: -6, categoryId: 'C1' },
      { entityType: 'subTransaction', entityId: 'L2', amount: -4, categoryId: 'C2' },
    ],
  }),
  {
    entityType: 'scheduledTransaction',
    entityId: 'S1',
    accountId: 'CHK',
    date: '2026-12-01',
    frequency: 'Monthly',
    amount: -1200,
    payeeId: 'P1',
    categoryId: 'C1',
  },
];

let host: HTMLElement | undefined;

afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  vi.useRealTimers();
});

const frame = () => act(() => new Promise((r) => setTimeout(r, 40)));

async function open() {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 20, 12) });
  const origin = new Origin(desktopBudget(ENTITIES));
  origin.now = new Date(2026, 9, 20, 12).getTime();
  const budget = createBudget(origin.tab());
  budget.open('/YNAB/Test~D293CE43.ynab4');
  await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
  const device = {
    settings: origin.settings,
    builtInAppKey: false,
    storageKept: () => origin.kept,
    account: origin.account,
    view: origin.view,
    site: SITE,
  } as unknown as Device;
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(
      createElement(DesktopProvider, {
        budgets: budget,
        device,
        children: createElement(AccountPage, { scheduleEditor: () => null, loanChart: () => null, accountId: 'CHK' }),
      }),
      host!,
    ),
  );
  await frame();
}

const row = (id: string) => document.querySelector<HTMLElement>(`tr[data-split-of="${id}"]`)!;
const selected = () =>
  [...document.querySelectorAll<HTMLElement>('tr[data-split-of].selected')].map((tr) => tr.dataset.splitOf).sort();
const menuItems = () =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((i) =>
    (i.querySelector('.k-menu-text') ?? i).textContent!.trim(),
  );
const barButtons = () => [...document.querySelectorAll<HTMLElement>('.dd-selection button')];

async function fire(el: Element, event: Event) {
  await act(() => {
    el.dispatchEvent(event);
  });
  await frame();
  return event;
}
const rightClick = (el: Element) =>
  fire(el, new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 20, clientY: 30 }));
const key = (el: Element, init: KeyboardEventInit) =>
  fire(el, new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
const pressEscape = () => key(document.activeElement ?? document.body, { key: 'Escape' });
const tick = async (id: string) => {
  await act(() => row(id).querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await frame();
};

describe("the register's right-click menu", () => {
  it('makes an unselected row the only selected one and opens over it', async () => {
    await open();
    await tick('T2');
    const event = await rightClick(row('T3').querySelector('td[data-field]')!);
    expect(event.defaultPrevented).toBe(true);
    expect(selected()).toEqual(['T3']);
    expect(menuItems()).toContain('Delete');
    await pressEscape();
    expect(menuItems()).toEqual([]);
    expect(row('T3').contains(document.activeElement)).toBe(true);
  });

  it('keeps the selection when the row is in it', async () => {
    await open();
    await tick('T2');
    await tick('T3');
    await rightClick(row('T2').querySelector('td[data-field]')!);
    expect(selected()).toEqual(['T2', 'T3']);
    expect(document.querySelector('[role="menu"]')!.getAttribute('aria-label')).toBe('Actions for 2 selected');
  });

  it("lists the selection bar's actions, More's in place", async () => {
    await open();
    await tick('T1');
    const bar = barButtons().map((b) => b.textContent!.trim());
    await act(() =>
      barButtons()
        .find((b) => /more/i.test(`${b.textContent} ${b.getAttribute('aria-label')}`))!
        .click(),
    );
    await frame();
    const more = menuItems();
    expect(more.length).toBeGreaterThan(0);
    await pressEscape();
    await rightClick(row('T1').querySelector('td[data-field]')!);
    const before = bar.slice(
      0,
      bar.findIndex((t) => /more/i.test(t) || t === ''),
    );
    expect(before).toContain('Approve');
    expect(menuItems()).toEqual([...before, ...more, 'Delete']);
  });

  it('opens by Shift+F10, and from a split line for the whole transaction', async () => {
    await open();
    await key(row('T3').querySelector('td[data-field]')!, { key: 'F10', shiftKey: true });
    expect(selected()).toEqual(['T3']);
    expect(menuItems()).toContain('Delete');
    await pressEscape();
    await rightClick(row('T4').parentElement!.querySelector('tr.line td')!);
    expect(selected()).toEqual(['T4']);
    expect(menuItems()).toContain('Delete');
  });

  it('is not offered on a scheduled row', async () => {
    await open();
    const event = await rightClick(document.querySelector('tr.dd-scheduled td')!);
    expect(event.defaultPrevented).toBe(false);
    expect(menuItems()).toEqual([]);
    expect(selected()).toEqual([]);
  });
});
