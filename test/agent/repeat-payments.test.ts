// add-transactions flags a payment that looks made or entered before, from whichever account, and still adds it.
import { describe, expect, it } from 'vitest';
import type { AgentContext } from '../../src/engine/agent';
import { addAccount } from '../../src/engine/agent/accounts-write';
import { accounts, transactions } from '../../src/engine/agent/read';
import { type AddTransactionRow, addTransactions } from '../../src/engine/agent/transactions-write';
import { setUpAgent } from './helpers';

/** A card payment of 456.70 made from Savings, already in the budget. */
const PAID: AddTransactionRow = { account: 'Savings', date: '2025-11-01', amount: '-456.70', transferTo: 'Test Card' };

/** A bill paid from Savings, already in the budget. */
const BILL: AddTransactionRow = { account: 'Savings', date: '2025-11-01', amount: '-789.10', payee: 'Acme Broadband' };

/** The fixture with a credit card, PAID and BILL; returns the ids of the rows added. */
async function setUpPayments() {
  const { ctx } = await setUpAgent();
  await addAccount(ctx, { name: 'Test Card', type: 'CreditCard', balance: '0', date: '2025-10-01' });
  const { added } = await addTransactions(ctx, { rows: [PAID, BILL] });
  return { ctx, paid: added[0].id ?? '', bill: added[1].id ?? '' };
}

/** What a dry run of one row flags. */
async function flagged(ctx: AgentContext, row: AddTransactionRow) {
  return (await addTransactions(ctx, { rows: [row], dryRun: true })).possibleDuplicates;
}

/** The id of the side of PAID that is in the card. */
function cardSide(ctx: AgentContext): string {
  return transactions(ctx, { account: 'Test Card', from: '2025-11-01', to: '2025-11-01' }).transactions[0].id;
}

describe('add-transactions repeat payments', () => {
  it('flags a transfer to the same card from another account 15 days later, in the dry run and the real run', async () => {
    const { ctx, paid } = await setUpPayments();
    const row = { account: 'Wallet', date: '2025-11-16', amount: '-456.70', transferTo: 'Test Card' };
    const dry = await addTransactions(ctx, { rows: [row], dryRun: true });
    expect(dry.possibleDuplicates).toHaveLength(1);
    expect(dry.possibleDuplicates[0].matches.map((m) => m.id)).toEqual([paid]);
    expect(dry.possibleDuplicates[0].reason).toBe(
      `same amount, same receiving account and date within 25 days of transaction ${paid} (not skipped)`,
    );
    expect(dry.summary).toContain('flag 1 possible duplicate.');

    const real = await addTransactions(ctx, { rows: [row] });
    expect(real.added).toHaveLength(1);
    expect(real.possibleDuplicates[0].matches.map((m) => m.id)).toEqual([paid]);
    expect(real.summary).toContain(`[${paid}] — same amount, same receiving account`);
    expect(real.summary).not.toContain('hand-entered');
    expect(transactions(ctx, { account: 'Wallet', from: '2025-11-16', to: '2025-11-16' }).count).toBe(1);
  });

  it('flags it when entered from the card’s side, once, on the card’s side of the earlier transfer', async () => {
    const { ctx } = await setUpPayments();
    const found = await flagged(ctx, {
      account: 'Test Card',
      date: '2025-11-16',
      amount: '456.70',
      transferTo: 'Wallet',
    });
    expect(found[0]?.matches.map((m) => m.id)).toEqual([cardSide(ctx)]);
  });

  it('lists a transaction both rules match only once, under the hand-entered rule', async () => {
    const { ctx, paid } = await setUpPayments();
    const found = await flagged(ctx, { ...PAID, date: '2025-11-02' });
    expect(found[0].matches.map((m) => m.id)).toEqual([paid]);
    expect(found[0].reason).toBe(
      `same account, amount and date within 3 days of hand-entered transaction ${paid} (not skipped)`,
    );
  });

  it('flags the same payee and amount from another account, the name in any case', async () => {
    const { ctx, bill } = await setUpPayments();
    const found = await flagged(ctx, { ...BILL, account: 'Wallet', date: '2025-11-16', payee: 'ACME broadband' });
    expect(found[0]?.matches.map((m) => m.id)).toEqual([bill]);
    expect(found[0].reason).toBe(
      `same amount, same payee and date within 25 days of transaction ${bill} (not skipped)`,
    );
  });

  it('flags a repeat of a transaction read from a bank’s file', async () => {
    const { ctx } = await setUpPayments();
    const accountId = accounts(ctx).accounts.find((a) => a.name === 'Savings')?.id ?? '';
    const read = {
      date: '2025-11-03',
      amount: -234.5,
      payee: 'Acme Water',
      memo: null,
      checkNumber: null,
      category: null,
      lines: null,
      fitId: 'MADE-UP-1',
      ynabId: 'YNAB:-234500:2025-11-03:1',
    };
    ctx.budget.change({ import: { accountId, rows: [read], ofx: true, includeBeforeStart: false } });
    const found = await flagged(ctx, {
      account: 'Wallet',
      date: '2025-11-20',
      amount: '-234.50',
      payee: 'Acme Water',
    });
    expect(found[0]?.matches).toMatchObject([{ date: '2025-11-03', payee: 'Acme Water' }]);
  });

  it('flags nothing 28 days apart, for another amount, destination or payee, or with no payee', async () => {
    const { ctx } = await setUpPayments();
    await addTransactions(ctx, { rows: [{ account: 'Savings', date: '2025-11-01', amount: '-321.00' }] });
    const rows: AddTransactionRow[] = [
      { ...PAID, account: 'Wallet', date: '2025-11-29' },
      { ...BILL, account: 'Wallet', date: '2025-11-29' },
      { ...PAID, account: 'Wallet', date: '2025-11-16', amount: '-456.71' },
      { ...PAID, account: 'Wallet', date: '2025-11-16', transferTo: 'Test Account' },
      { ...BILL, account: 'Wallet', date: '2025-11-16', payee: 'Acme Power' },
      { account: 'Wallet', date: '2025-11-16', amount: '-321.00' },
    ];
    expect((await addTransactions(ctx, { rows, dryRun: true })).possibleDuplicates).toEqual([]);
  });
});
