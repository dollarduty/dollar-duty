// A small nYNAB budget with one of everything the import has to get right. Amounts in milliunits.
import type { NynabBudget } from '../../src/engine/import';

const acct = (
  id: string,
  name: string,
  type: string,
  on_budget: boolean,
  cleared: number,
  uncleared: number,
  closed = false,
) => ({
  id,
  name,
  type,
  on_budget,
  closed,
  deleted: false,
  cleared_balance: cleared,
  uncleared_balance: uncleared,
  balance: cleared + uncleared,
});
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
  cleared: 'uncleared',
  approved: true,
  deleted: false,
  ...more,
});

/** A small budget with one of everything the import has to get right. Amounts in milliunits. */
export function budget(): NynabBudget {
  return {
    id: 'b',
    name: 'Household',
    currency_format: { iso_code: 'USD', decimal_digits: 2 },
    date_format: { format: 'MM/DD/YYYY' },
    accounts: [
      // 1,000 in, 500 rent (reconciled), 100 to the card, a 150 split (100 of it to the wallet), 10 to a transfer whose side is gone.
      acct('checking', 'Checking', 'checking', true, 500000, -260000),
      // 200 owed at the start, 100 paid from checking (cleared there), an 80 split (50 of it to the house), 20 at the shop.
      acct('card', 'Card', 'creditCard', true, -100000, -100000),
      acct('house', 'House', 'otherAsset', false, 0, 50000),
      acct('wallet', 'Wallet', 'cash', true, 100000, 0, true),
      acct('gone', 'Old', 'checking', true, 0, 0),
    ].map((a, i) => (i === 4 ? { ...a, deleted: true } : a)) as NynabBudget['accounts'],
    payees: [
      { id: 'p-start', name: 'Starting Balance', deleted: false },
      { id: 'p-landlord', name: 'Landlord', deleted: false },
      { id: 'p-shop', name: 'Shop', deleted: false },
      { id: 'p-shop2', name: 'shop', deleted: false },
      { id: 'p-t-card', name: 'Transfer : Card', transfer_account_id: 'card', deleted: false },
      { id: 'p-t-checking', name: 'Transfer : Checking', transfer_account_id: 'checking', deleted: false },
    ],
    payee_locations: [{ id: 'loc', deleted: false }],
    category_groups: [
      { id: 'g-internal', name: 'Internal Master Category', hidden: false, deleted: false },
      { id: 'g-cc', name: 'Credit Card Payments', hidden: false, deleted: false },
      { id: 'g-bills', name: 'Bills: Monthly', hidden: false, deleted: false },
      { id: 'g-fun', name: 'Fun', hidden: true, deleted: false },
    ],
    categories: [
      cat('c-rta', 'g-internal', 'Inflow: Ready to Assign'),
      cat('c-uncat', 'g-internal', 'Uncategorized'),
      cat('c-card', 'g-cc', 'Card'),
      cat('c-rent', 'g-bills', 'Rent', { goal_type: 'NEED' }),
      cat('c-phone', 'g-bills', 'Phone', { hidden: true }),
      cat('c-games', 'g-fun', 'Games'),
      cat('c-old', 'g-bills', 'Old', { deleted: true }),
    ] as NynabBudget['categories'],
    months: [
      {
        month: '2026-01-01',
        note: 'First month',
        to_be_budgeted: 0,
        categories: [
          cat('c-rent', 'g-bills', 'Rent', { budgeted: 550000, balance: 0 }),
          cat('c-card', 'g-cc', 'Card', { budgeted: 100000 }),
        ] as NynabBudget['categories'],
      },
    ],
    transactions: [
      tx('t1', 'checking', '2026-01-01', 1000000, { payee_id: 'p-start', category_id: 'c-rta', cleared: 'cleared' }),
      tx('t2', 'card', '2026-01-01', -200000, { payee_id: 'p-start', cleared: 'cleared' }),
      tx('t3', 'checking', '2026-01-05', -500000, {
        payee_id: 'p-landlord',
        category_id: 'c-rent',
        cleared: 'reconciled',
        memo: 'Jan',
      }),
      tx('t4a', 'checking', '2026-01-06', -100000, {
        payee_id: 'p-t-card',
        transfer_account_id: 'card',
        transfer_transaction_id: 't4b',
        memo: 'pay card',
      }),
      tx('t4b', 'card', '2026-01-06', 100000, {
        payee_id: 'p-t-checking',
        transfer_account_id: 'checking',
        transfer_transaction_id: 't4a',
        cleared: 'cleared',
        memo: 'payment',
      }),
      tx('t5', 'checking', '2026-01-10', -150000, { payee_id: 'p-shop', category_id: null }),
      tx('t6', 'wallet', '2026-01-10', 100000, {
        transfer_account_id: 'checking',
        transfer_transaction_id: 's5b',
        cleared: 'cleared',
      }),
      tx('t7', 'card', '2026-01-11', -80000, { payee_id: 'p-shop2' }),
      tx('t8', 'house', '2026-01-11', 50000, { transfer_account_id: 'card', memo: 'deck' }),
      tx('t9', 'checking', '2026-01-12', -10000, { transfer_account_id: 'house', transfer_transaction_id: 'missing' }),
      tx('t10', 'card', '2026-01-12', -20000, {
        payee_id: 'p-shop',
        category_id: 'c-games',
        flag_color: 'red',
        flag_name: 'Treat',
        approved: false,
        import_id: 'YNAB:-20000:2026-01-12:1',
        import_payee_name_original: 'SHOP 123',
      }),
      tx('t11', 'checking', '2026-01-13', -999000, { deleted: true }),
    ] as NynabBudget['transactions'],
    subtransactions: [
      { id: 's5a', transaction_id: 't5', amount: -50000, category_id: 'c-rent', deleted: false },
      {
        id: 's5b',
        transaction_id: 't5',
        amount: -100000,
        transfer_account_id: 'wallet',
        transfer_transaction_id: 't6',
        deleted: false,
      },
      {
        id: 's7a',
        transaction_id: 't7',
        amount: -30000,
        category_id: 'c-phone',
        payee_id: 'p-landlord',
        deleted: false,
      },
      { id: 's7b', transaction_id: 't7', amount: -50000, transfer_account_id: 'house', memo: 'deck', deleted: false },
    ],
    scheduled_transactions: [
      {
        id: 'sch1',
        date_first: '2026-01-05',
        date_next: '2026-03-05',
        frequency: 'monthly',
        amount: -500000,
        account_id: 'checking',
        payee_id: 'p-landlord',
        category_id: 'c-rent',
        deleted: false,
      },
      {
        id: 'sch2',
        date_first: '2026-01-20',
        date_next: '2026-02-20',
        frequency: 'twiceAMonth',
        amount: -100000,
        account_id: 'checking',
        transfer_account_id: 'card',
        deleted: false,
      },
    ],
    scheduled_subtransactions: [],
  };
}
