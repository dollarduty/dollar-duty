// A small but complete budget on top of the sample one: three accounts (one tracking), four months of
// budgeting and spending with overspending handled both ways, a split and a deleted transaction.
import { DESKTOP, loadFixture } from './fixture';

export const GROCERIES = 'A16';
export const RENT = 'A8';
export const DINING = 'A19';

let v = 67;
const tx = (
  id: string,
  accountId: string,
  date: string,
  amount: number,
  categoryId: string | null,
  extra: object = {},
) => ({
  entityType: 'transaction',
  entityId: id,
  entityVersion: `A-${++v}`,
  accountId,
  date,
  amount,
  categoryId,
  accepted: true, // desktop writes it on every transaction; Dollar Duty re-publishes the whole entity on an edit
  ...extra,
});
const budget = (month: string, categoryId: string, budgeted: number, overspendingHandling: string | null = null) => ({
  entityType: 'monthlyCategoryBudget',
  entityId: `MCB/${month}/${categoryId}`,
  entityVersion: `A-${++v}`,
  parentMonthlyBudgetId: `MB/${month}`,
  categoryId,
  budgeted,
  overspendingHandling,
});

/**
 * The sample budget with three accounts and four months of budgeting and spending, as desktop published them.
 * November's row comes inside its month entity, as old Dollar Duty wrote it, unless `nested` is false.
 */
export function sampleBudget({ nested = true } = {}) {
  const io = loadFixture();
  const items = [
    {
      entityType: 'account',
      entityId: 'CHK',
      entityVersion: 'A-68',
      accountName: 'Checking',
      accountType: 'Checking',
      onBudget: true,
    },
    {
      entityType: 'account',
      entityId: 'VISA',
      entityVersion: 'A-69',
      accountName: 'Visa',
      accountType: 'CreditCard',
      onBudget: true,
    },
    {
      entityType: 'account',
      entityId: 'HOUSE',
      entityVersion: 'A-70',
      accountName: 'House',
      accountType: 'OtherAsset',
      onBudget: false,
    },
    ...(nested
      ? [
          {
            entityType: 'monthlyBudget',
            entityId: 'MB/2026-11',
            entityVersion: 'A-71',
            month: '2026-11-01',
            monthlySubCategoryBudgets: [budget('2026-11', DINING, 200)],
          },
        ]
      : [
          { entityType: 'monthlyBudget', entityId: 'MB/2026-11', entityVersion: 'A-71', month: '2026-11-01' },
          budget('2026-11', DINING, 200),
        ]),
    ...['2026-08', '2026-09', '2026-10'].map((m) => ({
      entityType: 'monthlyBudget',
      entityId: `MB/${m}`,
      entityVersion: `A-${++v}`,
      month: `${m}-01`,
    })),
    // August: paid 1000, budgeted 800, overspent groceries by 50 in cash.
    tx('T1', 'CHK', '2026-08-01', 1000, 'Category/__ImmediateIncome__'),
    budget('2026-08', GROCERIES, 300),
    budget('2026-08', RENT, 500),
    tx('T2', 'CHK', '2026-08-03', -350, GROCERIES),
    tx('T3', 'CHK', '2026-08-04', -500, RENT),
    // September: groceries overspent on the card; rent overspent but set to carry the overspending forward.
    budget('2026-09', GROCERIES, 100),
    budget('2026-09', RENT, 0, 'Confined'),
    tx('T4', 'VISA', '2026-09-05', -120, GROCERIES),
    tx('T5', 'CHK', '2026-09-06', -30, RENT),
    tx('T6', 'CHK', '2026-09-28', 500, 'Category/__DeferredIncome__'),
    tx('T7', 'HOUSE', '2026-09-10', -9999, null),
    // October: a split, with dining overspent by 5 in cash.
    budget('2026-10', GROCERIES, 50),
    tx('T8', 'CHK', '2026-10-02', -15, 'Category/__Split__', {
      subTransactions: [
        { entityType: 'subTransaction', entityId: 'S1', amount: -10, categoryId: GROCERIES },
        { entityType: 'subTransaction', entityId: 'S2', amount: -5, categoryId: DINING },
      ],
    }),
    tx('T9', 'CHK', '2026-10-03', -40, GROCERIES, { isTombstone: true }),
  ];
  io.files.set(
    `${DESKTOP}/A-67_A-${v}.ydiff`,
    JSON.stringify({ shortDeviceId: 'A', startVersion: 'A-67', endVersion: `A-${v}`, items }),
  );
  return io;
}

/** The newest version desktop stamped in the last sample budget made. */
export const desktopVersion = () => v;
