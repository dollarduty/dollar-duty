// @vitest-environment happy-dom
// The desktop register as a person works it: its header, its columns and their sorts, the ticked rows, what it asks
// about, and its schedules. Drawn whole, over a budget made here.
import { act } from '../support/render';
import { click, closePage, key, openPage, settle } from '../support/desktop-page';
import { createElement, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountPage } from '../../src/desktop/accounts/AccountPage';

const tx = (entityId: string, date: string, amount: number, extra: object = {}) => ({
  entityType: 'transaction',
  entityId,
  accountId: 'CHK',
  date,
  amount,
  payeeId: 'P1',
  categoryId: 'C1',
  cleared: 'Uncleared',
  accepted: true,
  ...extra,
});
const schedule = (entityId: string, date: string) => ({
  entityType: 'scheduledTransaction',
  entityId,
  accountId: 'CHK',
  date,
  frequency: 'Monthly',
  amount: -5,
  payeeId: 'P1',
  categoryId: 'C1',
});
const BUDGET: Record<string, unknown>[] = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
    lastReconciledDate: '2026-10-19',
  },
  { entityType: 'masterCategory', entityId: 'M1', name: 'Bills', sortableIndex: 0 },
  { entityType: 'category', entityId: 'C1', masterCategoryId: 'M1', name: 'Rent', sortableIndex: 0 },
  { entityType: 'payee', entityId: 'P1', name: 'Landlord' },
];
const FEW = [
  ...BUDGET,
  tx('T1', '2026-10-01', -10, { accepted: false, source: 'Imported' }),
  tx('T2', '2026-10-02', -20.5),
  tx('T3', '2026-10-03', -5, { cleared: 'Cleared' }),
  tx('T4', '2026-10-04', -7),
];

let host: HTMLElement;
const open = async (entities: Record<string, unknown>[], prefs = {}) => {
  host = await openPage(
    entities,
    createElement(AccountPage, { accountId: 'CHK', loanChart: () => null, scheduleEditor: () => null }),
    prefs,
  );
};
afterEach(async () => {
  await closePage();
  vi.restoreAllMocks();
});

const row = (id: string) => host.querySelector<HTMLElement>(`tr[data-split-of="${id}"]`)!;
const ids = (selector = '') =>
  [...host.querySelectorAll<HTMLElement>(`tr[data-split-of]${selector}:not(.line)`)].map((r) => r.dataset.splitOf);
const box = (id: string) => row(id).querySelector<HTMLInputElement>('input[type="checkbox"]');
const head = (name: string) => [...host.querySelectorAll('thead th')].find((th) => th.textContent?.trim() === name);
const button = (words: RegExp) => [...host.querySelectorAll('button')].find((b) => words.test(b.textContent ?? ''));

describe('the header', () => {
  it('says when the account was reconciled under the name, not among the balances', async () => {
    await open(FEW);
    expect(host.querySelector('.dd-reg-head .dd-reg-meta')?.textContent).toMatch(/Reconciled/);
    expect(host.querySelector('.dd-balances')?.textContent).not.toMatch(/Reconciled/);
  });
  it('is the only place that says it: the reconcile popup does not say it again', async () => {
    await open(FEW);
    await click(button(/Reconcile$/));
    const ask = document.querySelector('[data-reconcile-ask]')!;
    expect(ask.textContent).toContain('Is your current balance');
    expect(ask.textContent).not.toMatch(/reconciled/i);
    await click([...ask.querySelectorAll('button')].find((b) => b.textContent === 'No'));
    const form = document.querySelector('[aria-label="Statement balance"]')!.closest('form')!;
    expect(form.textContent).not.toMatch(/reconciled/i);
  });
  it('adds up the ticked rows once there are two', async () => {
    await open(FEW);
    await click(box('T1'));
    expect(host.querySelector('.dd-balances')?.textContent).not.toContain('Selected Total');
    await click(box('T2'));
    expect(host.querySelector('.dd-balances .selected')?.textContent).toMatch(/Selected Total \(2\).*30\.50/);
  });
});

describe('the columns', () => {
  it('are as many as a full-width row spans', async () => {
    await open([...FEW, schedule('S1', '2026-12-01')]);
    const spans = (tr: Element) => [...tr.children].reduce((n, c) => n + (c as HTMLTableCellElement).colSpan, 0);
    const heads = host.querySelectorAll('thead th').length;
    const rows = [...host.querySelectorAll('tbody tr')];
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.map(spans)).toEqual(rows.map(() => heads));
  });
  it('head the flag and the cleared mark with a picture and a name for a screen reader', async () => {
    await open(FEW);
    expect(host.querySelector('thead .dd-flag-col svg')).not.toBeNull();
    expect(host.querySelector('thead .dd-flag-col')?.textContent).toBe('Flag');
    expect(host.querySelector('thead .dd-cleared')?.getAttribute('aria-label')).toBe('Cleared');
  });
  it('sort by a click, over every row of the register and not only the page read', async () => {
    // The end of the list, far below the view: nothing more is read on its own.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 1e6,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => '',
    });
    const many = Array.from({ length: 230 }, (_, i) => tx(`N${i}`, '2026-09-10', -10 - i));
    await open([...BUDGET, ...many, tx('OLD', '2020-01-01', -5000)]);
    expect(ids()).toHaveLength(50);
    expect(ids()).not.toContain('OLD');
    const outflow = head('Outflow')?.querySelector('button') ?? head('Outflow');
    await click(outflow);
    if (ids()[0] !== 'OLD') await click(outflow);
    expect(ids()[0]).toBe('OLD');
  });
  it('are read further by the button at the end', async () => {
    await open([...BUDGET, ...Array.from({ length: 130 }, (_, i) => tx(`N${i}`, '2026-09-10', -10 - i))]);
    for (let i = 0; i < 4 && button(/Show older/); i++) await click(button(/Show older/));
    expect(ids()).toHaveLength(130);
  });
});

describe('the ticked rows', () => {
  it('grow by Shift and an arrow, and by a Shift-click', async () => {
    await open(FEW);
    const cell = row('T3').querySelector<HTMLElement>('td[data-field]')!;
    await act(() => cell.focus());
    await key({ key: 'ArrowDown', shiftKey: true }, cell);
    expect(ids('.selected')).toEqual(['T3', 'T2']);
    await click(box('T4'));
    await click(box('T4'));
    await click(row('T1').querySelector('td[data-field]'), { shiftKey: true });
    expect(ids('.selected')).toEqual(['T4', 'T3', 'T2', 'T1']);
  });
  it('are let go when the filter changes', async () => {
    await open(FEW);
    await click(box('T2'));
    expect(ids('.selected')).toEqual(['T2']);
    await click(button(/Uncleared/));
    expect(ids()).toEqual(['T4', 'T2', 'T1']);
    expect(ids('.selected')).toEqual([]);
  });
});

describe('what can be done to them', () => {
  const items = () =>
    Object.fromEntries(
      [...document.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')].map((i) => [
        (i.querySelector('.k-menu-text') ?? i).textContent?.trim(),
        i.textContent?.trim(),
      ]),
    );
  const more = () => click(host.querySelector('button[aria-label="More actions"]'));
  it('is new YNAB’s menu, each with its key', async () => {
    await open(FEW);
    await click(box('T1'));
    await click(box('T2'));
    await more();
    const listed = items();
    for (const [name, k] of [
      ['Mark as Cleared', 'C'],
      ['Match', 'M'],
      ['Unmatch', '⇧U'],
      ['Duplicate', '⇧D'],
      ['Make recurring', '⇧T'],
    ])
      expect(listed[name], name).toBe(`${name}${k}`);
    expect(Object.keys(listed)).toEqual(expect.arrayContaining(['Memo…', 'Export 2 Transactions']));
  });
  it('turns round for cleared rows: one item, not two', async () => {
    await open(FEW);
    await click(box('T3'));
    await more();
    expect(Object.keys(items())).toContain('Mark as Uncleared');
    expect(Object.keys(items())).not.toContain('Mark as Cleared');
  });
  it('sets a flag, or none', async () => {
    await open(FEW);
    await click(box('T2'));
    await click([...host.querySelectorAll('.dd-selection button')].find((b) => b.textContent === 'Flag…'));
    expect(Object.keys(items())).toHaveLength(8);
    expect(Object.keys(items())).toContain('No flag');
    expect(Object.keys(items())).toContain('Edit flags…');
  });
  it('exports those rows alone', async () => {
    const saved: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      saved.push(b as Blob);
      return 'blob:x';
    });
    await open(FEW);
    await click(box('T2'));
    await more();
    await click(
      [...document.querySelectorAll('[role="menuitem"]')].find((i) =>
        /^Export 1 Transaction$/.test(i.textContent ?? ''),
      ),
    );
    expect(saved).toHaveLength(1);
    const lines = (await saved[0].text()).trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('20.50');
  });
});

describe('what it asks about', () => {
  it('is counted on the button that finds it', async () => {
    await open(FEW);
    const ask = button(/to approve/);
    expect(ask?.querySelector('.k-chip-count')?.textContent).toBe('1');
    await click(ask);
    expect(ids()).toEqual(['T1']);
  });
});

describe('the filters', () => {
  const view = () => click(button(/^\s*View\s*$/));
  const chips = (group: string) => [
    ...document.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${group}"] button`),
  ];
  const panel = () => document.querySelector('[role="dialog"][aria-label="View"]');

  it('are chosen in View: each state saying how many it finds, and each flag, on and off', async () => {
    await open(FEW.map((e) => (e.entityId === 'T2' ? { ...e, flag: 'Red' } : e)));
    await view();
    expect(chips('Show only').map((c) => c.textContent)).toEqual([
      'Uncleared3',
      'Cleared1',
      'Reconciled0',
      'To approve1',
      'Needs a category0',
    ]);
    await click(chips('Show only')[1]);
    expect(ids()).toEqual(['T3']);
    expect(chips('Show only')[1].getAttribute('aria-pressed')).toBe('true');
    await click(chips('Show only')[1]);
    expect(ids()).toHaveLength(4);
    await click(chips('Flag').find((c) => c.textContent?.startsWith('Red')));
    expect(ids()).toEqual(['T2']);
  });

  it('open View from the date’s chip, to change the dates there', async () => {
    host = await openPage(
      FEW,
      createElement(AccountPage, {
        accountId: 'CHK',
        months: { from: '2026-10', to: '2026-10' },
        loanChart: () => null,
        scheduleEditor: () => null,
      }),
    );
    expect(panel()).toBeNull();
    await click(host.querySelector('button[title^="Change the filter: Date"]'));
    expect(panel()).not.toBeNull();
    // Its From and To.
    expect(panel()?.querySelectorAll('.k-select')).toHaveLength(2);
  });

  it('are still on after another screen, while a link shows only what it asks for', async () => {
    let go: (to: { search?: string } | null) => void = () => {};
    function Screens() {
      const [at, setAt] = useState<{ search?: string } | null>({});
      go = setAt;
      return (
        at &&
        createElement(AccountPage, {
          key: at.search ?? '',
          accountId: 'CHK',
          search: at.search,
          loanChart: () => null,
          scheduleEditor: () => null,
        })
      );
    }
    const goTo = async (to: { search?: string } | null) => {
      await act(() => go(to));
      await settle();
    };
    host = await openPage(FEW, createElement(Screens));
    await click(button(/to approve/));
    expect(ids()).toEqual(['T1']);
    await goTo(null);
    expect(ids()).toEqual([]);
    await goTo({});
    expect(ids()).toEqual(['T1']);
    await goTo({ search: 'Is:Cleared' });
    expect(ids()).toEqual(['T3']);
  });
});

describe('its schedules', () => {
  it('follow the date’s sort', async () => {
    await open([...FEW, schedule('S1', '2026-11-01'), schedule('S2', '2026-12-01')]);
    const dates = () =>
      [...host.querySelectorAll('tbody tr')]
        .filter((r) => !r.hasAttribute('data-split-of'))
        .map((r) => r.textContent?.match(/\d+\/\d+\/\d+/)?.[0])
        .filter(Boolean);
    const latestFirst = dates();
    expect(latestFirst).toHaveLength(2);
    await click(head('Date')?.querySelector('button') ?? head('Date'));
    await settle();
    expect(dates()).toEqual([...latestFirst].reverse());
  });
});

describe('a new transaction', () => {
  // A tracking account's needs no category, so nothing is asked.
  const TRACKING = BUDGET.map((e) =>
    e.entityType === 'account' ? { ...e, onBudget: false, accountType: 'OtherAsset' } : e,
  );
  const addByEnter = async (prefs: object) => {
    await open(TRACKING, prefs);
    await click(button(/Add Transaction/));
    const cells = [...host.querySelectorAll('[data-new-row] > td')];
    await click(cells.at(-3));
    const field = host.querySelector<HTMLInputElement>('input[aria-label="Outflow"]')!;
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '12');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await key({ key: 'Enter' }, field);
    expect(ids()).toHaveLength(1);
  };
  it('is added by Enter, which opens a fresh row', async () => {
    await addByEnter({ saveOnEnter: false });
    expect(host.querySelector('[data-new-row]')).not.toBeNull();
  });
  it('is added by Enter, which closes the row with Save transaction on Enter on', async () => {
    await addByEnter({ saveOnEnter: true });
    expect(host.querySelector('[data-new-row]')).toBeNull();
  });
});

describe('a change to the ticked rows', () => {
  it.each([false, true])('lets go of them after a save only with that setting on: %s', async (deselectOnSave) => {
    await open(FEW, { deselectOnSave });
    await click(box('T2'));
    await key({ key: 'c' });
    expect(row('T2').querySelector('.dd-cleared')?.getAttribute('aria-label')).toMatch(/^Cleared/);
    expect(ids('.selected')).toEqual(deselectOnSave ? [] : ['T2']);
  });
});

describe('Import, View and the account’s menu', () => {
  const menuItems = () =>
    [...document.querySelectorAll('[role="menuitem"]')].map((i) =>
      (i.querySelector('.k-menu-text') ?? i).textContent?.trim(),
    );
  const accountMenu = () => host.querySelector('button[aria-label="Account menu"]');
  const importButton = () => button(/^\s*Import\s*$/);
  const view = () => click(button(/^\s*View\s*$/));
  const quick = (name: string) =>
    [...document.querySelectorAll('.dd-preset-chips label')]
      .find((l) => l.textContent?.trim() === name)
      ?.querySelector('input');
  const reconciled = () =>
    [...document.querySelectorAll('.dd-view-check')]
      .find((l) => l.textContent?.trim() === 'Show reconciled transactions')!
      .querySelector('input')!;

  it('brings transactions in from a button of its own', async () => {
    await open(FEW);
    await click(importButton());
    expect(menuItems()).toEqual(['Import transactions…', 'Import from bank…']);
  });
  it('leaves the account’s menu to the account alone', async () => {
    await open(FEW);
    await click(accountMenu());
    expect(menuItems()).toEqual(['Edit account']);
  });
  it('has no account menu in All accounts, only View', async () => {
    host = await openPage(
      FEW,
      createElement(AccountPage, { accountId: 'all', loanChart: () => null, scheduleEditor: () => null }),
    );
    expect(accountMenu()).toBeNull();
    expect(host.querySelector('button[aria-label="Register menu"]')).toBeNull();
    expect(importButton()).toBeDefined();
    expect(button(/^\s*View\s*$/)).toBeDefined();
  });
  it('offers a closed account View and no Import', async () => {
    await open(FEW.map((e) => (e.entityType === 'account' ? { ...e, hidden: true } : e)));
    expect(importButton()).toBeUndefined();
    expect(button(/^\s*View\s*$/)).toBeDefined();
  });
  it('shows the dates chosen in View at once, with nothing to apply', async () => {
    await open([...FEW, tx('OLD', '2025-03-10', -1)]);
    await view();
    expect(quick('All Dates')?.checked).toBe(true);
    await click(quick('This Month'));
    expect(ids()).toEqual(['T4', 'T3', 'T2', 'T1']);
    expect(quick('This Month')?.checked).toBe(true);
    await click(quick('All Dates'));
    expect(ids()).toContain('OLD');
  });
  it('hides reconciled transactions from View, and cannot while dates are chosen', async () => {
    await open([...FEW, tx('R1', '2026-10-05', -1, { cleared: 'Reconciled' })]);
    await view();
    await click(reconciled());
    expect(ids()).not.toContain('R1');
    await click(quick('This Month'));
    expect(ids()).toContain('R1');
    expect(reconciled().disabled).toBe(true);
    expect(reconciled().checked).toBe(true);
  });
});

describe('the register’s View columns', () => {
  const SAVINGS = [
    { ...BUDGET[0], entityId: 'SAV', accountName: 'Savings', sortableIndex: 1 },
    tx('V1', '2026-10-05', -3, { accountId: 'SAV', checkNumber: '77' }),
  ];
  let show: (accountId: string) => void;
  /** One page kept while its register changes, so nothing is read afresh by a new page. */
  function Registers() {
    const [accountId, setAccountId] = useState('CHK');
    show = setAccountId;
    return createElement(AccountPage, { accountId, loanChart: () => null, scheduleEditor: () => null });
  }
  const openBoth = async () => {
    host = await openPage([...FEW, ...SAVINGS], createElement(Registers));
  };
  const goTo = async (accountId: string) => {
    await act(() => show(accountId));
    await settle();
  };
  /** The View panel's columns are ticked boxes, and "Use these columns in every account" a button in it. */
  const choose = async (words: string) => {
    await click(button(/^\s*View\s*$/));
    const column = /^(?:Show|Hide) (.+) column$/.exec(words)?.[1];
    if (column) {
      const label = [...document.querySelectorAll('.dd-view-check')].find((l) => l.textContent?.trim() === column);
      await click(label?.querySelector('input'));
    } else {
      await click([...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === words));
    }
  };
  /** The width of the table in columns, in its head and in each of its rows. */
  const widths = () => [...host.querySelectorAll('thead tr, tr[data-split-of]')].map((tr) => tr.children.length);

  it('come and go at once, in the head and in every row', async () => {
    await openBoth();
    const before = widths();
    await choose('Show Running Balance column');
    expect(head('Balance') ?? head('Running Balance')).toBeDefined();
    expect(widths()).toEqual(before.map((n) => n + 1));
    expect(row('T4').textContent).toContain('42.50');
    await choose('Hide Running Balance column');
    await choose('Hide Flag column');
    expect(widths()).toEqual(before.map((n) => n - 1));
  });

  it('are each register’s own when the page goes from one to another', async () => {
    await openBoth();
    const before = widths()[0];
    await choose('Hide Flag column');
    await goTo('SAV');
    expect(ids()).toEqual(['V1']);
    expect(widths()).toEqual([before, before]);
    await goTo('CHK');
    expect(widths()).toEqual(Array(5).fill(before - 1));
  });

  it('are given to every account at once', async () => {
    await openBoth();
    // Savings has a choice of its own, which the other account's takes the place of.
    await goTo('SAV');
    await choose('Hide Cleared column');
    await goTo('CHK');
    await choose('Show Check Number column');
    const chosen = widths()[0];
    await choose('Use these columns in every account');
    expect(widths()).toEqual(Array(5).fill(chosen));
    await goTo('SAV');
    expect(widths()).toEqual([chosen, chosen]);
    expect(row('V1').textContent).toContain('77');
    expect(row('V1').querySelector('.dd-cleared')).not.toBeNull();
  });
});
