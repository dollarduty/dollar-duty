// What `duty edit` makes of the fields it is given (src/engine/agent/transaction-fields.ts): which mistake is told when
// there are several, and what becomes of a split. Dry runs and writes on temp copies of the Two fixture only.
import { describe, expect, it } from 'vitest';
import type { AgentContext } from '../../src/engine/agent';
import { addTransactions, type EditFields, editTransaction } from '../../src/engine/agent/transactions-write';
import { setUpAgent } from './helpers';

/** The fixture with one split of two lines. */
async function withSplit() {
  const { ctx } = await setUpAgent();
  const splits = [
    { category: 'Groceries', amount: '-10', memo: 'bread' },
    { category: 'Fuel', amount: '-20' },
  ];
  const { added } = await addTransactions(ctx, {
    rows: [{ account: 'Savings', date: '2025-11-10', payee: 'Tea House', amount: '-30', splits }],
  });
  return { ctx, id: added[0].id ?? '' };
}
const refusal = (ctx: AgentContext, id: string, fields: EditFields) =>
  editTransaction(ctx, { id, fields, dryRun: true }).then(
    () => 'taken',
    (e: Error) => e.message,
  );

describe('the fields of an edit', () => {
  it('are read in one order, whatever order they were given in, and the first mistake is told', async () => {
    const { ctx, id } = await withSplit();
    const wrong: [keyof EditFields, EditFields[keyof EditFields], string][] = [
      ['account', 'Nowhere', 'Account not found: Nowhere'],
      ['date', 'soon', 'Invalid date: soon (use YYYY-MM-DD)'],
      ['amount', 'much', 'Invalid amount: much'],
      ['category', 'Nothing', 'Category not found: Nothing'],
      ['splits', [{ category: 'Nil', amount: '1' }], 'Category not found: Nil'],
      ['transferTo', 'Elsewhere', 'Account not found: Elsewhere'],
    ];
    for (let i = 0; i < wrong.length; i++) {
      const rest = wrong.slice(i);
      const fields = Object.fromEntries(rest.map(([field, value]) => [field, value]).reverse()) as EditFields;
      expect(await refusal(ctx, id, fields)).toBe(rest[0][2]);
    }
  });

  it('tell a split line’s category and account before its amount', async () => {
    const { ctx, id } = await withSplit();
    const line = { category: 'Nil', transferTo: 'Elsewhere', amount: 'much' };
    expect(await refusal(ctx, id, { splits: [line] })).toBe('Category not found: Nil');
    expect(await refusal(ctx, id, { splits: [{ ...line, category: '' }] })).toBe('Account not found: Elsewhere');
    expect(await refusal(ctx, id, { splits: [{ amount: 'much' }] })).toBe('Invalid split line 1 amount: much');
  });
});

describe('an edited split', () => {
  it('keeps its lines when they aren’t named, and each line’s id when they are', async () => {
    const { ctx, id } = await withSplit();
    const lines = () => ctx.budget.ledger().transaction(id)?.lines ?? [];
    const before = lines();
    await editTransaction(ctx, { id, fields: { memo: 'weekly' } });
    expect(lines()).toEqual(before);
    await editTransaction(ctx, {
      id,
      fields: {
        splits: [
          { category: 'Groceries', amount: '-12' },
          { category: 'Fuel', amount: '-18' },
        ],
      },
    });
    expect(lines().map((l) => [l.id, l.amount])).toEqual([
      [before[0].id, -12],
      [before[1].id, -18],
    ]);
  });

  it.each<[string, EditFields, string]>([
    ['a category', { category: 'Fuel' }, 'Fuel'],
    ['no lines', { splits: [] }, ''],
  ])('given %s becomes a plain transaction', async (_, fields, category) => {
    const { ctx, id } = await withSplit();
    await editTransaction(ctx, { id, fields });
    expect(ctx.budget.ledger().transaction(id)).toMatchObject({ split: false, lines: [], amount: -30, category });
  });
});
