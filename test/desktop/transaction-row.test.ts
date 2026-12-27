// @vitest-environment happy-dom
// A register row as a person works it: where the cursor goes from cell to cell, a split's lines held until they add
// up, what is asked before a reconciled transaction changes, the menu on the row and its lines, and which rows a
// change draws again.
import { act } from '../support/render';
import { click, closePage, key, openPage, settle } from '../support/desktop-page';
import { createElement, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useChange, useOpenBudget, useView } from '../../src/desktop/data/context';
import { editOpen } from '../../src/views/view-offer';

const { drawn } = vi.hoisted(() => {
  // Read once, as the row's module loads.
  Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
  return { drawn: [] as string[] };
});
// Each row draws one review mark: it says which rows were drawn.
vi.mock('../../src/desktop/accounts/ReviewMark', async (original) => {
  const real = await original<typeof import('../../src/desktop/accounts/ReviewMark')>();
  return {
    ...real,
    ReviewMark: (props: Parameters<typeof real.ReviewMark>[0]) => {
      drawn.push(props.t.id);
      return createElement(real.ReviewMark, props);
    },
  };
});
// And each memo drawn, a row's or a split line's, by its words.
vi.mock('../../src/desktop/accounts/MemoText', async (original) => {
  const real = await original<typeof import('../../src/desktop/accounts/MemoText')>();
  return {
    ...real,
    MemoText: (props: Parameters<typeof real.MemoText>[0]) => {
      if (props.memo) drawn.push(props.memo);
      return createElement(real.MemoText, props);
    },
  };
});
const { AccountPage } = await import('../../src/desktop/accounts/AccountPage');
const { TransactionRow } = await import('../../src/desktop/accounts/TransactionRow');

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
const split = (id: string) => ({
  categoryId: 'Category/__Split__',
  subTransactions: [
    { entityType: 'subTransaction', entityId: `${id}-1`, amount: -6, categoryId: 'C1' },
    { entityType: 'subTransaction', entityId: `${id}-2`, amount: -4, categoryId: 'C2' },
  ],
});
/** Newest first, as the register lists them: R2, R1, S1, T3, T2, T1. */
const BUDGET: Record<string, unknown>[] = [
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
  tx('T1', '2026-10-01'),
  tx('T2', '2026-10-02'),
  tx('T3', '2026-10-03'),
  tx('S1', '2026-10-04', split('S1')),
  tx('R1', '2026-10-05', { cleared: 'Reconciled' }),
  tx('R2', '2026-10-06', { cleared: 'Reconciled', ...split('R2') }),
];

let host: HTMLElement;
const open = async (accountId = 'CHK') => {
  // Wide enough for the Memo column.
  (window as unknown as { happyDOM: { setViewport(v: object): void } }).happyDOM.setViewport({ width: 1600 });
  host = await openPage(
    BUDGET,
    createElement(AccountPage, { accountId, loanChart: () => null, scheduleEditor: () => null }),
  );
};
afterEach(async () => {
  vi.unstubAllGlobals();
  drawn.length = 0;
  await closePage();
});

const row = (id: string) => host.querySelector<HTMLElement>(`tr[data-split-of="${id}"]`)!;
const cell = (id: string, field: string) => row(id).querySelector<HTMLElement>(`td[data-field="${field}"]`)!;
/** The lines drawn beneath a row, without the "Amount left" one. */
const lines = (id: string) => {
  const found: HTMLElement[] = [];
  for (let tr = row(id).nextElementSibling; tr?.classList.contains('line'); tr = tr.nextElementSibling)
    if (!tr.hasAttribute('data-split-error')) found.push(tr as HTMLElement);
  return found;
};
const amountLeft = () => host.querySelector<HTMLElement>('tr[data-split-error]');
/** The one field open, as "row or line: its name". */
const openField = () => {
  const fields = [...host.querySelectorAll<HTMLInputElement>('td.edit input')];
  expect(fields.length).toBeLessThanOrEqual(1);
  const input = fields[0];
  return input ? `${input.closest('tr')!.dataset.splitOf ?? 'line'}: ${input.getAttribute('aria-label')}` : null;
};
const input = () => host.querySelector<HTMLInputElement>('td.edit input')!;
const button = (words: RegExp) =>
  [...document.querySelectorAll<HTMLElement>('button')].find((b) => words.test(b.textContent?.trim() ?? ''));
const option = (words: RegExp) =>
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => words.test(o.textContent ?? ''));
const asked = () => /This transaction is reconciled/.test(document.body.textContent ?? '');
const menu = () => document.querySelector('[role="menu"]');
const selected = () =>
  [...host.querySelectorAll<HTMLElement>('tr[data-split-of].selected')].map((tr) => tr.dataset.splitOf).sort();
const press = (name: string, init: KeyboardEventInit = {}) => key({ key: name, ...init }, input());
/** Types over the open field's text, then ends it with a key. */
const type = async (text: string, end = 'Tab') => {
  input().value = text;
  await press(end);
};
const rightClick = async (el: Element) => {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });
  await act(() => el.dispatchEvent(event));
  await settle();
  return event;
};
const splitUp = async (id: string) => {
  await click(cell(id, 'category'));
  await click(option(/Split Transaction/));
};

describe('the cursor', () => {
  it('goes across the row by Tab and back by Shift+Tab, and leaves it past either end', async () => {
    await open();
    await click(cell('T2', 'date'));
    const across: (string | null)[] = [openField()];
    for (let i = 0; i < 6; i++) {
      await press('Tab');
      across.push(openField());
    }
    expect(across).toEqual(['T2: Date', 'T2: Payee', 'T2: Category', 'T2: Memo', 'T2: Outflow', 'T2: Inflow', null]);
    await click(cell('T2', 'payee'));
    await press('Tab', { shiftKey: true });
    expect(openField()).toBe('T2: Date');
    await press('Tab', { shiftKey: true });
    expect(openField()).toBeNull();
  });

  it('goes down a column by Enter and up by Shift+Enter, at once, with the edit saved', async () => {
    await open();
    await click(cell('T2', 'memo'));
    // The browser is busy: no frame comes.
    vi.stubGlobal('requestAnimationFrame', () => 0);
    input().value = 'late';
    await act(() => input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(openField()).toBe('T1: Memo');
    expect(row('T2').textContent).toContain('late');
    await act(() =>
      input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true })),
    );
    expect(openField()).toBe('T2: Memo');
  });

  it('stays in a cell whose text it can’t take, and Escape leaves the cell as it was', async () => {
    await open();
    const before = cell('T2', 'outflow').textContent;
    await click(cell('T2', 'outflow'));
    await type('abc');
    expect(openField()).toBe('T2: Outflow');
    expect(input().getAttribute('aria-invalid')).toBe('true');
    await press('Escape');
    expect(openField()).toBeNull();
    expect(cell('T2', 'outflow').textContent).toBe(before);
    await click(cell('T2', 'outflow'));
    expect(input().getAttribute('aria-invalid')).not.toBe('true');
  });

  it('leaves the amount alone past an empty cell in the other column', async () => {
    await open();
    const before = cell('T2', 'outflow').textContent;
    await click(cell('T2', 'inflow'));
    await press('Tab', { shiftKey: true });
    expect(openField()).toBe('T2: Outflow');
    await press('Escape');
    expect(cell('T2', 'outflow').textContent).toBe(before);
  });

  it('opens a cell from the keyboard by Enter or F2', async () => {
    await open();
    await key({ key: 'Enter' }, cell('T2', 'memo'));
    expect(openField()).toBe('T2: Memo');
    await press('Escape');
    await key({ key: 'F2' }, cell('T2', 'payee'));
    expect(openField()).toBe('T2: Payee');
  });
});

describe('a split', () => {
  it('begun from the category list goes on in its first line’s amount, and is held until it adds up', async () => {
    await open();
    await splitUp('T2');
    expect(openField()).toBe('line: Line outflow');
    expect(input().closest('tr')).toBe(lines('T2')[0]);
    await type('4', 'Enter');
    expect(lines('T2')).toHaveLength(2);
    expect(amountLeft()?.textContent).toContain('6.00');
    await press('Escape');
    // Nothing is being typed, yet the other view would lose these lines.
    expect(openField()).toBeNull();
    expect(editOpen(document)).toBe(true);
    await click(lines('T2')[1].querySelector('[data-field="outflow"]'));
    await type('6');
    expect(amountLeft()).toBeNull();
    expect(editOpen(document)).toBe(false);
    expect(lines('T2')).toHaveLength(2);
  });

  it('is dropped by Discard', async () => {
    await open();
    await splitUp('T2');
    await type('4', 'Enter');
    await press('Escape');
    await click(button(/^Discard$/));
    expect(lines('T2')).toEqual([]);
    expect(amountLeft()).toBeNull();
    expect(editOpen(document)).toBe(false);
    expect(cell('T2', 'category').textContent).toBe('Bills: Rent');
  });

  it('whose amount changes holds its lines until they come to it: Add Split, then Distribute', async () => {
    await open();
    await click(cell('S1', 'outflow'));
    await type('16');
    expect(openField()).toBe('S1: Inflow');
    await press('Escape');
    expect(cell('S1', 'outflow').textContent).toContain('16.00');
    expect(amountLeft()?.textContent).toContain('6.00');
    await click(button(/^Add Split$/));
    expect(lines('S1')).toHaveLength(3);
    await press('Escape');
    await click(button(/^Distribute$/));
    expect(amountLeft()).toBeNull();
    expect(editOpen(document)).toBe(false);
    expect(cell('S1', 'outflow').textContent).toContain('16.00');
  });
});

describe('a reconciled transaction', () => {
  it('asks before its amount changes: Cancel keeps it, going on changes it', async () => {
    await open();
    await click(cell('R1', 'outflow'));
    await type('25');
    expect(asked()).toBe(true);
    expect(openField()).toBeNull();
    await click(button(/^Cancel$/));
    expect(asked()).toBe(false);
    expect(cell('R1', 'outflow').textContent).toContain('10.00');
    await click(cell('R1', 'outflow'));
    await type('25');
    await click(confirmButton());
    expect(asked()).toBe(false);
    expect(cell('R1', 'outflow').textContent).toContain('25.00');
  });

  it('that is a split asks once its lines add up to another amount, and holds them until answered', async () => {
    await open();
    await click(cell('R2', 'outflow'));
    await type('16');
    await press('Escape');
    expect(asked()).toBe(false);
    await click(button(/^Add Split$/));
    await press('Escape');
    await click(button(/^Distribute$/));
    expect(asked()).toBe(true);
    expect(editOpen(document)).toBe(true);
    await click(confirmButton());
    expect(asked()).toBe(false);
    expect(editOpen(document)).toBe(false);
    expect(cell('R2', 'outflow').textContent).toContain('16.00');
  });
});
/** The question's other button. */
const confirmButton = () => {
  const cancel = button(/^Cancel$/);
  return [...(cancel?.parentElement?.querySelectorAll('button') ?? [])].find((b) => b !== cancel);
};

describe('the row’s menu', () => {
  it('gives focus back to the cell it was opened from', async () => {
    await open();
    cell('T2', 'memo').focus();
    await key({ key: 'ContextMenu' }, cell('T2', 'memo'));
    expect(menu()).not.toBeNull();
    await key({ key: 'Escape' }, document.activeElement ?? document.body);
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(cell('T2', 'memo'));
  });

  it('leaves a field being typed in to the browser’s', async () => {
    await open();
    await click(cell('T2', 'memo'));
    expect((await rightClick(input())).defaultPrevented).toBe(false);
    expect(menu()).toBeNull();
    expect(selected()).toEqual([]);
  });

  it('opens from the lines of a split just begun, not from its "Amount left" row', async () => {
    await open();
    await splitUp('T2');
    await type('4', 'Enter');
    await press('Escape');
    expect((await rightClick(amountLeft()!.firstElementChild!)).defaultPrevented).toBe(false);
    expect(menu()).toBeNull();
    await rightClick(lines('T2')[1].firstElementChild!);
    expect(menu()).not.toBeNull();
    expect(selected()).toEqual(['T2']);
  });

  it('from a line keeps the rows ticked since the line was drawn', async () => {
    await open();
    await click(row('S1').querySelector('input[type="checkbox"]'));
    await click(row('T3').querySelector('input[type="checkbox"]'));
    await rightClick(lines('S1')[0].firstElementChild!);
    expect(selected()).toEqual(['S1', 'T3']);
    expect(menu()?.getAttribute('aria-label')).toBe('Actions for 2 selected');
  });

  it('is what a Mac’s Ctrl-click opens: the click ticks nothing and opens no cell, where ⌘-click ticks', async () => {
    await open();
    await click(cell('T2', 'memo'), { ctrlKey: true });
    expect(selected()).toEqual([]);
    expect(openField()).toBeNull();
    await click(cell('T2', 'memo'), { metaKey: true });
    expect(selected()).toEqual(['T2']);
    expect(openField()).toBeNull();
  });
});

it('a row is drawn again for its own tick or edit, not for its neighbour’s', async () => {
  const nothing = () => {};
  const keep = () => true;
  let tick: (id: string) => void = nothing;
  function Rows() {
    const [ticked, setTicked] = useState('');
    tick = setTicked;
    const rows = (useView().accounts.find((a) => a.id === 'CHK')?.transactions ?? []).filter(
      (t) => t.id === 'T2' || t.id === 'T3',
    );
    return createElement(
      'table',
      null,
      createElement(
        'tbody',
        null,
        rows.map((t) =>
          createElement(TransactionRow, {
            key: t.id,
            t,
            all: false,
            keep,
            selected: ticked === t.id,
            onSelect: nothing,
            onOnly: nothing,
          }),
        ),
      ),
    );
  }
  host = await openPage(BUDGET, createElement(Rows));
  expect(new Set(drawn)).toEqual(new Set(['T2', 'T3']));
  drawn.length = 0;
  await act(() => tick('T2'));
  expect(selected()).toEqual(['T2']);
  expect(new Set(drawn)).toEqual(new Set(['T2']));
  drawn.length = 0;
  await click(cell('T3', 'date'));
  expect(new Set(drawn)).toEqual(new Set(['T3']));
});

describe('ticking a row on the register’s page', () => {
  // As the page is opened: with the columns as they start, with every optional one on, and over every account.
  it.each([
    ['an account', 'CHK', {}],
    ['an account with Running Balance on', 'CHK', { balance: true, check: true }],
    ['All accounts', 'all', {}],
  ])('draws that row again and no other: %s', async (_, accountId, columns) => {
    localStorage.setItem('dd.desktop.registerColumns', JSON.stringify({ [accountId]: columns }));
    await open(accountId);
    expect(new Set(drawn)).toEqual(new Set(['R2', 'R1', 'S1', 'T3', 'T2', 'T1']));
    drawn.length = 0;
    await click(row('T2').querySelector('input[type="checkbox"]'));
    expect(selected()).toEqual(['T2']);
    expect(new Set(drawn)).toEqual(new Set(['T2']));
    drawn.length = 0;
    // A second tick, with the first row still ticked.
    await click(row('T3').querySelector('input[type="checkbox"]'));
    expect(selected()).toEqual(['T2', 'T3']);
    expect(new Set(drawn)).toEqual(new Set(['T3']));
  });
});

describe('an edit on the register’s page', () => {
  const settings = (accountId: string, columns: object) =>
    localStorage.setItem('dd.desktop.registerColumns', JSON.stringify({ [accountId]: columns }));
  const clear = (id: string) => click(row(id).querySelector('button.dd-cleared'));
  /** The rows drawn since last asked. */
  const redrawn = () => [...new Set(drawn.splice(0))].sort();

  it.each([
    ['an account', 'CHK', {}],
    ['an account with Running Balance on', 'CHK', { balance: true, check: true }],
    ['All accounts', 'all', {}],
  ])('draws that row again and no other: %s', async (_, accountId, columns) => {
    settings(accountId, columns);
    await open(accountId);
    redrawn();
    await clear('T2');
    expect(row('T2').querySelector('.dd-cleared')?.getAttribute('aria-pressed')).toBe('true');
    expect(redrawn()).toEqual(['T2']);
    // T2 waits to sync, and is still not drawn for its neighbour's edit.
    await clear('T3');
    expect(redrawn()).toEqual(['T3']);
    // A second edit to a row that already waits is shown.
    await clear('T2');
    expect(row('T2').querySelector('.dd-cleared')?.getAttribute('aria-pressed')).toBe('false');
    expect(redrawn()).toEqual(['T2']);
  });

  it('draws again the rows whose running balance it moves', async () => {
    settings('CHK', { balance: true });
    await open();
    redrawn();
    const balance = (id: string) => row(id).querySelector('td:nth-last-child(2)')?.textContent;
    expect(['T1', 'T2', 'T3'].map(balance)).toEqual(['−$10.00', '−$20.00', '−$30.00']);
    await click(cell('T2', 'outflow'));
    await type('15');
    expect(['T1', 'T2', 'T3'].map(balance)).toEqual(['−$10.00', '−$25.00', '−$35.00']);
    expect(redrawn()).toEqual(['R1', 'R2', 'S1', 'T2', 'T3']);
  });

  it('leaves a split’s lines as they are', async () => {
    const lines = split('L1');
    lines.subTransactions = lines.subTransactions.map((l, i) => ({ ...l, memo: `line ${i + 1}` }));
    BUDGET.push(tx('L1', '2026-10-07', lines));
    try {
      await open();
      expect(redrawn()).toEqual(expect.arrayContaining(['L1', 'line 1', 'line 2']));
      await clear('T2');
      expect(redrawn()).toEqual(['T2']);
    } finally {
      BUDGET.pop();
    }
  });
});

it('a name changed elsewhere shows at once in the rows and split lines that have it', async () => {
  let change: ReturnType<typeof useChange> = () => ({ saved: true }) as never;
  function Page() {
    change = useChange();
    return createElement(AccountPage, { accountId: 'CHK', loanChart: () => null, scheduleEditor: () => null });
  }
  (window as unknown as { happyDOM: { setViewport(v: object): void } }).happyDOM.setViewport({ width: 1600 });
  host = await openPage(BUDGET, createElement(Page));
  // The group's name too: no transaction holds it, so only the view says it changed.
  await act(() => {
    change({ editCategory: 'C1', set: { name: 'Home' } });
    change({ editGroup: 'M1', set: { name: 'House' } });
  });
  await settle();
  expect(cell('T1', 'category').textContent).toBe('House: Home');
  expect(row('S1').nextElementSibling?.textContent).toContain('House: Home');
  expect(row('S1').nextElementSibling?.textContent).not.toContain('Rent');
});

it('a sync draws again only the rows it sent or changed', async () => {
  let sync: () => Promise<unknown> = async () => undefined;
  function Page() {
    const budget = useOpenBudget();
    sync = () => budget.sync();
    return createElement(AccountPage, { accountId: 'CHK', loanChart: () => null, scheduleEditor: () => null });
  }
  host = await openPage(BUDGET, createElement(Page));
  await click(row('T2').querySelector('button.dd-cleared'));
  expect(row('T2').classList.contains('waiting')).toBe(true);
  drawn.length = 0;
  await act(async () => void (await sync()));
  await settle();
  expect(row('T2').classList.contains('waiting')).toBe(false);
  expect(new Set(drawn)).toEqual(new Set(['T2']));
});
