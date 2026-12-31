// The text of `upcoming` keeps scheduled transactions apart from the yearly bills guessed from past years, and
// --scheduled leaves the guesses out. Made-up payees and figures on a temp copy of the Two fixture.
import { describe, expect, it } from 'vitest';
import { upcoming } from '../../src/engine/agent/reports';
import { addTransactions } from '../../src/engine/agent/transactions-write';
import type { AgentContext } from '../../src/engine/agent';
import { setUpAgent } from './helpers';

const SCHEDULED = /^Scheduled transactions, \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}: (\d+)$/;
const GUESSED = 'Not scheduled, only guessed from the same month in past years: 1';

/** A bill paid in the same month of each of the last two years, so it looks yearly. */
async function paidInPastYears(ctx: AgentContext) {
  const today = ctx.budget.view().today;
  const month = String((Number(today.slice(5, 7)) % 12) + 1).padStart(2, '0');
  const rows = [2, 1].map((ago) => ({
    date: `${Number(today.slice(0, 4)) - ago}-${month}-10`,
    amount: -75,
    payee: 'Orchard Insurance',
    category: 'Groceries',
    account: 'Wallet',
  }));
  await addTransactions(ctx, { rows });
}

function scheduleOne(ctx: AgentContext) {
  const view = ctx.budget.view();
  const account = view.accounts.find((a) => a.name === 'Wallet')!;
  ctx.budget.change({
    addSchedule: {
      accountId: account.id,
      transferAccountId: null,
      date: view.today,
      frequency: 'Monthly',
      amount: -20,
      payee: { id: null, name: 'Maple Gym' },
      categoryId: 'A16',
      memo: '',
      flag: null,
    },
  });
}

/** The summary's lines under each heading. */
function sections(summary: string) {
  const lines = summary.split('\n');
  const at = lines.indexOf(GUESSED);
  return {
    heading: lines[0],
    scheduled: lines.slice(1, at < 0 ? undefined : at),
    guessed: at < 0 ? null : lines.slice(at + 1),
  };
}

describe('upcoming and its guesses', () => {
  it('lists a scheduled and a guessed bill each under its own heading', async () => {
    const { ctx } = await setUpAgent();
    scheduleOne(ctx);
    await paidInPastYears(ctx);
    const result = upcoming(ctx);
    const { heading, scheduled, guessed } = sections(result.summary);
    expect(heading.match(SCHEDULED)?.[1]).toBe('1');
    expect(scheduled).toEqual([expect.stringMatching(/Maple Gym .* monthly ×\d+ \[Groceries\]/)]);
    expect(guessed).toEqual([expect.stringMatching(/Orchard Insurance .* looks yearly \[Groceries\]/)]);
    expect(result.items.map((i) => i.kind)).toEqual(['scheduled', 'yearly-looking']);
  });

  it('shows none as scheduled when there are only guesses', async () => {
    const { ctx } = await setUpAgent();
    await paidInPastYears(ctx);
    const { heading, scheduled, guessed } = sections(upcoming(ctx).summary);
    expect(heading.match(SCHEDULED)?.[1]).toBe('0');
    expect(scheduled).toEqual(['  none']);
    expect(guessed).toHaveLength(1);
  });

  it('has no second heading when nothing is guessed', async () => {
    const { ctx } = await setUpAgent();
    scheduleOne(ctx);
    const { summary } = upcoming(ctx);
    expect(summary.split('\n')[0].match(SCHEDULED)?.[1]).toBe('1');
    expect(summary).not.toContain('Not scheduled');
  });

  it('leaves the guesses out of the text and the JSON with --scheduled', async () => {
    const { ctx } = await setUpAgent();
    scheduleOne(ctx);
    await paidInPastYears(ctx);
    const result = upcoming(ctx, { scheduled: true });
    expect(result.summary).toContain('Maple Gym');
    expect(result.summary).not.toContain('Orchard Insurance');
    expect(result.summary).not.toContain('Not scheduled');
    expect(result.items.map((i) => i.payee)).toEqual(['Maple Gym']);
    expect(result.scheduled).toEqual(result.items);
    expect(result.yearlyLooking).toEqual([]);
  });
});
