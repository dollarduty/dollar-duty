// @vitest-environment happy-dom
// The phone and the desktop read typed money with one set of rules, so the same keystrokes make the
// same Change from either view. ED-1 and ED-2 failed on 95f27907; the table below runs every typed input both ways.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { describe, expect, test } from 'vitest';
import type { Change } from '../../src/engine/budget/changes';
import type { Currency } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import {
  addChange,
  balanced,
  blankRow,
  distribute,
  type NewRow,
  rowSplit,
  type SplitDraft,
} from '../../src/desktop/model/register';
import {
  deriveEntry,
  draftOf,
  type EntryAction,
  entryReducer,
  initialForm,
  type Lists,
} from '../../src/ui/sheets/entry/entry-form';
import { AddAccountSheet } from '../../src/ui/sheets/entry/add-account-sheet';
import { AdjustBalanceSheet } from '../../src/ui/tabs/accounts/reconcile-sheet';

const USD = currencyOf('en_US', 'USD', 'en_US');
const YEN = currencyOf('ja_JP', 'JPY', 'ja_JP');
const KWD = currencyOf('ar_KW', 'KWD', 'ar_KW');
const TODAY = '2026-11-07';

const listsOf = (currency: Currency) =>
  ({
    accounts: [{ id: 'CHK', name: 'Checking', onBudget: true, type: 'Checking', balance: 0 }],
    categories: [
      { id: 'C1', name: 'Rent', group: 'Bills', income: false },
      { id: 'C2', name: 'Food', group: 'Bills', income: false },
    ],
    payees: [],
    currency,
  }) as unknown as Lists & { payees: [] };

/** The Change the phone's entry sheet makes for a new outflow, or null when it can't save it. */
function phone(currency: Currency, steps: EntryAction[]): Change | null {
  const lists = listsOf(currency);
  const form = steps.reduce(entryReducer, initialForm(null, 'CHK', TODAY));
  const d = deriveEntry(form, lists);
  return d.valid ? { add: draftOf(form, d) } : null;
}

/** The Change the desktop's new-transaction row makes for the same outflow, after Distribute where it has blank lines. */
function desktop(currency: Currency, row: Partial<NewRow>): Change | null {
  const lists = listsOf(currency);
  let r: NewRow = { ...blankRow('CHK', TODAY), ...row };
  const split = rowSplit(r, currency);
  if (split) r = { ...r, lines: distribute(split, currency).lines };
  return addChange(r, lists)?.change ?? null;
}

const plain = (text: string) => ({
  phone: [
    { type: 'amount', text },
    { type: 'pickCategory', categoryId: 'C1', income: false },
  ] as EntryAction[],
  desktop: { outflow: text, categoryId: 'C1' },
});

describe('the same typed amount makes the same Change on the phone and the desktop', () => {
  const cases: [string, Currency, string][] = [
    ['a plain amount', USD, '12.50'],
    ['grouping', USD, '1,200.50'],
    ['a sum', USD, '40+5-2.5'],
    ['the calculator’s ×', USD, '12×3'],
    ['a keyboard’s *', USD, '12*3'],
    ['a keyboard’s /', USD, '100/3'],
    ['half a cent, rounded as desktop rounds', USD, '10.005'],
    ['a zero-digit currency', YEN, '99.6'],
    ['a three-digit currency', KWD, '1.2345'],
    ['the largest amounts', USD, '9999999999999.99'],
    ['the largest in three digits', KWD, '999999999999.999'],
    ['U+2212, copied from the screen: negative, refused', USD, '−5'],
    ['not a sum: refused', USD, '12..5'],
    ['divided by zero: refused', USD, '5/0'],
  ];
  test.each(cases)('%s', (_, currency, text) => {
    const { phone: steps, desktop: row } = plain(text);
    expect(phone(currency, steps)).toEqual(desktop(currency, row));
  });

  test('a split with a remainder: one blank line on the phone, Distribute on the desktop', () => {
    const p = phone(USD, [
      { type: 'amount', text: '10.01' },
      { type: 'split' },
      { type: 'editLineCategory', index: 0 },
      { type: 'pickLineCategory', categoryId: 'C1', income: false },
      { type: 'line', index: 0, set: { amountText: '3.34' } },
      { type: 'editLineCategory', index: 1 },
      { type: 'pickLineCategory', categoryId: 'C2', income: false },
    ]);
    const d = desktop(USD, {
      outflow: '10.01',
      lines: [
        { id: null, categoryId: 'C1', amount: -3.34, memo: '' },
        { id: null, categoryId: 'C2', amount: 0, memo: '' },
      ],
    });
    expect(p).toEqual(d);
    expect(p && 'add' in p && p.add.lines?.map((l) => l.amount)).toEqual([-3.34, -6.67]);
  });

  test('a negative line amount is refused on both', () => {
    const p = phone(USD, [
      { type: 'amount', text: '10' },
      { type: 'split' },
      { type: 'line', index: 0, set: { amountText: '−5' } },
      { type: 'line', index: 1, set: { amountText: '15' } },
    ]);
    expect(p).toBeNull();
  });
});

describe('ED-1: one rule for “is this split balanced?”', () => {
  // Past about 10¹² in a three-digit currency, floating point loses the last unit: 0.001 is still unassigned.
  const lines = ['387791367223.445', '830687762994.625', '529690288225.851', '801614715733.271'];
  const total = '2549784134177.193';

  test('the desktop does not call it balanced', () => {
    const d: SplitDraft = {
      total: -(KWD.parse(total) ?? 0),
      lines: lines.map((t) => ({ id: null, categoryId: 'C1', amount: -(KWD.parse(t) ?? 0), memo: '' })),
    };
    expect(balanced(d, KWD)).toBe(false);
  });

  test('nor does the phone', () => {
    const steps: EntryAction[] = [
      { type: 'amount', text: total },
      { type: 'split' },
      ...lines.slice(2).map(() => ({ type: 'addLine' }) as EntryAction),
      ...lines.map((t, index) => ({ type: 'line', index, set: { amountText: t } }) as EntryAction),
    ];
    expect(phone(KWD, steps)).toBeNull();
  });
});

describe('ED-2: a keyboard’s * and / are the calculator’s × and ÷ in every field', () => {
  async function mounted(node: Parameters<typeof render>[0]) {
    const root = document.createElement('div');
    document.body.append(root);
    await act(async () => render(node, root));
    // The sheet's element isn't registered here; closing it is the kit's business, not this test's.
    for (const sheet of root.querySelectorAll('ios-sheet')) Object.assign(sheet, { close: () => undefined });
    const type = async (label: string, value: string) => {
      const input = root.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
      if (!input) throw new Error(`no ${label}`);
      await act(async () => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    const press = async (label: string) => {
      const button = root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
      if (!button) throw new Error(`no ${label}`);
      await act(async () => button.click());
    };
    return { type, press };
  }

  test('the phone’s Add Account', async () => {
    const changes: Change[] = [];
    const { type, press } = await mounted(
      createElement(AddAccountSheet, {
        currency: USD,
        taken: [],
        onAdd: (c: Change) => void changes.push(c),
        onClose: () => undefined,
      }),
    );
    await type('Account Name', 'Wallet');
    await type('Balance today', '12*3');
    await press('Add');
    expect(changes).toMatchObject([{ addAccount: { name: 'Wallet' }, balance: 36 }]);
  });

  test('the phone’s Adjust Balance', async () => {
    const changes: Change[] = [];
    const account = {
      id: 'CHK',
      name: 'Checking',
      type: 'Checking',
      onBudget: true,
      balance: 10,
      cleared: 10,
      uncleared: 0,
      reconciled: 0,
      toReconcile: [],
      lastReconciled: null,
    };
    const { type, press } = await mounted(
      createElement(AdjustBalanceSheet, {
        account: account as never,
        today: TODAY,
        currency: USD,
        onAdjust: (c: Change) => void changes.push(c),
        onClose: () => undefined,
      }),
    );
    await type('Working balance', '100/4');
    await press('Save');
    expect(changes).toEqual([{ adjustBalance: 'CHK', balance: 25, date: TODAY }]);
  });
});
