// States made through the engine's own changes, as a person makes them on the phone: a credit card added owing money
// (desktop's Pre-YNAB Debt category for it), flagged transactions, schedules. The engine writes every entity, so a story
// shows what the app would. Only stories import this (test/architecture.test.ts).
import { addMonths, FLAGS } from '../../engine/budget/model';
import type { BudgetView } from '../../engine/budget/session';
import type { Change } from '../../engine/budget/changes';
import { demoLoader, type Loaded } from './screen';

export type ChangeSet = (view: BudgetView) => Change[];

const day = (month: string, d: number) => `${month}-${String(d).padStart(2, '0')}`;

export const CHANGES = {
  /** A credit card added owing ₹1,250.40: its debt goes in a Pre-YNAB Debt category named for it. */
  creditCard: (v) => [
    { addAccount: { name: 'Visa Platinum', type: 'CreditCard', onBudget: true }, balance: -1250.4, date: v.today },
  ],
  /** One transaction in Checking for each of desktop's six flags. */
  flags: (v) =>
    FLAGS.map((flag, i) => ({
      add: {
        accountId: 'DEMO-A1',
        transferAccountId: null,
        date: v.today,
        amount: -(10 + i),
        payee: { id: null, name: `${flag} flag` },
        categoryId: 'A18',
        memo: '',
        cleared: false,
        flag,
      },
    })),
  /** Rent each month from next month, and a phone bill every 4 weeks, both from Checking. */
  scheduled: (v) => {
    const next = addMonths(v.today.slice(0, 7), 1);
    return [
      {
        addSchedule: {
          accountId: 'DEMO-A1',
          transferAccountId: null,
          date: day(next, 1),
          amount: -1200,
          payee: { id: null, name: 'Landlord' },
          categoryId: 'A8',
          memo: 'Rent',
          flag: null,
          frequency: 'Monthly',
        },
      },
      {
        addSchedule: {
          accountId: 'DEMO-A1',
          transferAccountId: null,
          date: day(next, 9),
          amount: -45.5,
          payee: { id: null, name: 'Phone company' },
          categoryId: 'A9',
          memo: '',
          flag: 'Blue',
          frequency: 'Every4Weeks',
        },
      },
    ];
  },
} satisfies Record<string, ChangeSet>;

/** The demo budget, synced, with `sets` made on it in order; a change the engine refuses fails the story. */
export const changedLoader =
  (...sets: ChangeSet[]) =>
  async (): Promise<Loaded> => {
    const loaded = await demoLoader();
    const budget = loaded.budgets.opened();
    if (!budget) throw new Error('no budget open');
    for (const set of sets)
      for (const c of set(budget.view())) {
        const saved = budget.change(c);
        if (!saved.saved) throw new Error(`the engine refused ${JSON.stringify(c)}: ${JSON.stringify(saved.problem)}`);
      }
    return loaded;
  };
