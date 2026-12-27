// An nYNAB budget shaped like the one whose import started the Ready to Assign walk: a card that started with debt, a
// payment bigger than what was set aside for it, credit card overspending, uncategorised interest, and an amount
// assigned in a later month. Ready to Assign and the category balances are YNAB's, worked out as YNAB works them:
//   November: 10,000 in, 2,500 assigned to Fuel now and 500 in December, so YNAB's screen shows 7,000 Ready to
//   Assign; its API gives 7,500, before December's 500 comes off. Fuel spent 2,600 on the card (100 credit overspending).
//   Of the 9,000 paid to the card, 2,500 was set aside (Fuel's funded spending), so the payment category is at -6,500.
//   The 1,150 of interest has no category.
//   December: November's -6,500 is cash overspending and comes off Ready to Assign (500 left); the 100 of credit
//   overspending became card debt; the payment category starts again at 0.
// Amounts in milliunits; INR, two decimals.
import type { NynabBudget } from '../../src/engine/import';

const cat = (id: string, group: string, name: string, more: Record<string, unknown> = {}) => ({
  id,
  category_group_id: group,
  name,
  hidden: false,
  deleted: false,
  budgeted: 0,
  balance: 0,
  ...more,
});
const tx = (id: string, account: string, date: string, amount: number, more: Record<string, unknown> = {}) => ({
  id,
  account_id: account,
  date,
  amount,
  cleared: 'cleared',
  approved: true,
  deleted: false,
  ...more,
});
const k = (n: number) => n * 1000;

export function cardMonths(): NynabBudget {
  return {
    id: 'cm',
    name: 'Card months',
    currency_format: { iso_code: 'INR', decimal_digits: 2 },
    date_format: { format: 'DD/MM/YYYY' },
    accounts: [
      {
        id: 'checking',
        name: 'Checking',
        type: 'checking',
        on_budget: true,
        closed: false,
        deleted: false,
        cleared_balance: k(2150),
        uncleared_balance: 0,
        balance: k(2150),
      },
      {
        id: 'card',
        name: 'Rewards Card',
        type: 'creditCard',
        on_budget: true,
        closed: false,
        deleted: false,
        cleared_balance: k(-2050),
        uncleared_balance: 0,
        balance: k(-2050),
      },
    ],
    payees: [
      { id: 'p-start', name: 'Starting Balance', deleted: false },
      { id: 'p-fuel', name: 'Fuel Station', deleted: false },
      { id: 'p-bank', name: 'Savings Interest', deleted: false },
      { id: 'p-t-card', name: 'Transfer : Rewards Card', transfer_account_id: 'card', deleted: false },
      { id: 'p-t-checking', name: 'Transfer : Checking', transfer_account_id: 'checking', deleted: false },
    ],
    category_groups: [
      { id: 'g-internal', name: 'Internal Master Category', hidden: false, deleted: false },
      { id: 'g-cc', name: 'Credit Card Payments', hidden: false, deleted: false },
      { id: 'g-needs', name: 'Needs', hidden: false, deleted: false },
    ],
    categories: [
      cat('c-rta', 'g-internal', 'Inflow: Ready to Assign'),
      cat('c-uncat', 'g-internal', 'Uncategorized'),
      cat('c-card', 'g-cc', 'Rewards Card'),
      cat('c-fuel', 'g-needs', 'Fuel'),
    ] as NynabBudget['categories'],
    months: [
      {
        month: '2026-11-01',
        to_be_budgeted: k(7500),
        categories: [
          cat('c-rta', 'g-internal', 'Inflow: Ready to Assign', { balance: k(7500) }),
          cat('c-uncat', 'g-internal', 'Uncategorized', { balance: k(1150) }),
          cat('c-card', 'g-cc', 'Rewards Card', { balance: k(-6500) }),
          cat('c-fuel', 'g-needs', 'Fuel', { budgeted: k(2500), balance: k(-100) }),
        ],
      },
      {
        month: '2026-12-01',
        to_be_budgeted: k(500),
        categories: [
          cat('c-rta', 'g-internal', 'Inflow: Ready to Assign', { balance: k(500) }),
          cat('c-uncat', 'g-internal', 'Uncategorized', { balance: k(1150) }),
          cat('c-card', 'g-cc', 'Rewards Card'),
          cat('c-fuel', 'g-needs', 'Fuel', { budgeted: k(500), balance: k(500) }),
        ],
      },
    ] as NynabBudget['months'],
    transactions: [
      tx('t1', 'checking', '2026-11-01', k(10000), { payee_id: 'p-start', category_id: 'c-rta' }),
      tx('t2', 'card', '2026-11-01', k(-8450), { payee_id: 'p-start' }),
      tx('t3', 'card', '2026-11-12', k(-2600), { payee_id: 'p-fuel', category_id: 'c-fuel' }),
      tx('t4a', 'checking', '2026-11-15', k(-9000), {
        payee_id: 'p-t-card',
        transfer_account_id: 'card',
        transfer_transaction_id: 't4b',
      }),
      tx('t4b', 'card', '2026-11-15', k(9000), {
        payee_id: 'p-t-checking',
        transfer_account_id: 'checking',
        transfer_transaction_id: 't4a',
      }),
      tx('t5', 'checking', '2026-11-16', k(1150), { payee_id: 'p-bank' }),
    ] as NynabBudget['transactions'],
    subtransactions: [],
    scheduled_transactions: [],
    scheduled_subtransactions: [],
  };
}
