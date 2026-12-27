// The likely causes `duty reconcile` lists: uncleared rows only, groups of any size, and the two mistakes a row can be.
import { describe, expect, it } from 'vitest';
import { reconcile } from '../../src/engine/agent/reconcile';
import { addTransactions } from '../../src/engine/agent/transactions-write';
import { setUpAgent } from './helpers';

const DATE = '2025-11-30';
/** Wallet holds 250.50 cleared; these rows are added to it. */
async function causes(rows: { amount: string; cleared?: boolean }[], balance: string) {
  const { ctx } = await setUpAgent();
  await addTransactions(ctx, {
    rows: rows.map((r, i) => ({ account: 'Wallet', date: '2025-11-20', payee: `P${i}`, cleared: false, ...r })),
  });
  const result = await reconcile(ctx, { account: 'Wallet', balance, date: DATE, dryRun: true });
  return result.causes.filter((c) => c.kind !== 'wrong-account').map((c) => c.kind);
}

describe('likely causes of a reconcile difference', () => {
  it('finds a group of three uncleared rows', async () => {
    expect(await causes([{ amount: '-1.11' }, { amount: '-2.23' }, { amount: '-4.47' }], '242.69')).toEqual(['group']);
  });

  it('never offers a row already cleared as the missing one', async () => {
    // Cleared balance 243.27; the statement is another 7.23 lower.
    expect(await causes([{ amount: '-7.23', cleared: true }], '236.04')).toEqual([]);
  });

  it('tells a row cleared by mistake from one entered backwards', async () => {
    expect(await causes([{ amount: '-7.23', cleared: true }], '250.50')).toEqual(['cleared-by-mistake']);
    expect(await causes([{ amount: '-7.23', cleared: true }], '257.73')).toEqual(['sign-flip']);
    expect(await causes([{ amount: '-7.23' }], '257.73')).toEqual(['sign-flip']);
  });
});
