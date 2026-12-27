// YNAB 4's split editor adds a blank line when the last line's new amount still leaves some of the transaction to
// assign (SubTransactionListEditor.handleSubTransactionsCollectionChange), so typing a split runs line after line.
import { describe, expect, test } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { lineEdit, type SplitDraft } from '../../src/desktop/model/register';

const currency = currencyOf('en_US', 'USD', 'en_US');
const draft = (total: number, amounts: number[]): SplitDraft => ({
  total,
  lines: amounts.map((amount, i) => ({ id: null, categoryId: `C${i}`, amount, memo: '' })),
});

describe('a split typed in the register', () => {
  test('an amount on the last line that leaves some to assign adds a blank line', () => {
    const d = lineEdit(draft(-30, [0]), 0, { amount: -10 }, currency);
    expect(d.lines.map((l) => l.amount)).toEqual([-10, 0]);
    expect(d.lines[1]).toEqual({ id: null, categoryId: null, amount: 0, memo: '' });
  });

  test('an amount that makes the lines add up adds none', () => {
    expect(lineEdit(draft(-30, [-10, 0]), 1, { amount: -20 }, currency).lines).toHaveLength(2);
  });

  test('an amount on a line above the last adds none', () => {
    expect(lineEdit(draft(-30, [0, 0]), 0, { amount: -10 }, currency).lines).toHaveLength(2);
  });

  test('a category or memo on the last line adds none', () => {
    expect(lineEdit(draft(-30, [-10]), 0, { categoryId: 'C9' }, currency).lines).toHaveLength(1);
    expect(lineEdit(draft(-30, [-10]), 0, { memo: 'x' }, currency).lines).toHaveLength(1);
  });

  test('the same amount again adds none', () => {
    expect(lineEdit(draft(-30, [-10]), 0, { amount: -10 }, currency).lines).toHaveLength(1);
  });

  test('more than the amount still leaves a line for the difference, as YNAB4 does', () => {
    expect(lineEdit(draft(-30, [0]), 0, { amount: -40 }, currency).lines).toHaveLength(2);
  });
});
