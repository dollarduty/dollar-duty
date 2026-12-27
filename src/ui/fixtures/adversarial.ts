// Budgets made to break a screen: the demo budget with one more .ydiff on top, as if desktop had written it, so the real
// engine reads each case the way it reads any budget. Each set is a function of the sample's full file and this month, and
// gives the entities to add. The empty budget is the one Create New Budget makes (golden:create holds it to desktop's).
// Only stories import this (test/architecture.test.ts).
import { createDemoEnv, DEMO_BUDGET } from '../../adapters/browser/demo';
import { type Budgets, createBudgets } from '../../engine/budget/session';
import { dayAt, SPLIT, transferPartnerId, transferPayeeId } from '../../engine/budget/model';
import { HIDDEN_MASTER, hiddenCategoryName } from '../../engine/core/schema';
import type { BrowseIO } from '../../engine/sync';
import { type Device, ready } from './demo';

type Item = Record<string, unknown>;
interface Base {
  /** The sample's Budget.yfull, parsed. */
  full: { budgetMetaData: Item; masterCategories: (Item & { subCategories?: Item[] | null })[] };
  /** This month, "yyyy-mm". */
  month: string;
}
export type EntitySet = (base: Base) => Item[];

const DATA = `${DEMO_BUDGET}/data1~D830554C`;
const DEVICE = `${DATA}/ACD9E8B4-8F14-601D-3F15-9A4E22298986`;

const sub = (base: Base, id: string) => {
  for (const m of base.full.masterCategories) for (const s of m.subCategories ?? []) if (s.entityId === id) return s;
  throw new Error(`the sample has no category ${id}`);
};
const transaction = (
  id: string,
  accountId: string,
  categoryId: string,
  amount: number,
  date: string,
  payeeId: string | null = null,
): Item => ({
  entityType: 'transaction',
  entityId: id,
  accountId,
  categoryId,
  amount,
  payeeId,
  date,
  cleared: 'Uncleared',
  accepted: true,
});
const account = (id: string, accountName: string, sortableIndex: number, accountType = 'Checking'): Item => ({
  entityType: 'account',
  entityId: id,
  accountName,
  accountType,
  onBudget: true,
  sortableIndex,
});
const currency =
  (currencyLocale: string): EntitySet =>
  (base) => [{ ...base.full.budgetMetaData, currencyLocale, dateLocale: currencyLocale }];

/** The sets, by what they break. */
export const SETS = {
  /** Groceries spent far past what it has this month, and Fuel past it last month: red pills, a negative carry. */
  overspent: ({ month }) => [
    transaction('ADV-OVER-1', 'DEMO-A2', 'A16', -912.34, `${month}-12`, 'DEMO-P0'),
    transaction('ADV-OVER-2', 'DEMO-A1', 'A17', -310, `${month}-03`, 'DEMO-P1'),
  ],
  /** The largest amount desktop takes, 9,999,999,999.99, coming in and going out: the widest every money label gets. */
  huge: ({ month }) => [
    transaction('ADV-HUGE-IN', 'DEMO-A1', 'Category/__ImmediateIncome__', 9_999_999_999.99, `${month}-01`, 'DEMO-P5'),
    transaction('ADV-HUGE-OUT', 'DEMO-A1', 'A18', -9_999_999_999.99, `${month}-02`),
  ],
  /** One cent, in and out: the narrowest amount, and a sign that must still show. */
  cent: ({ month }) => [
    transaction('ADV-CENT-OUT', 'DEMO-A1', 'A18', -0.01, `${month}-14`),
    transaction('ADV-CENT-IN', 'DEMO-A1', 'Category/__ImmediateIncome__', 0.01, `${month}-14`),
  ],
  /** Kuwaiti dinar: three decimals, written right to left in its own locale. */
  kwd: currency('ar_KW'),
  /** Japanese yen: no decimals at all. */
  jpy: currency('ja_JP'),
  /** Indian rupees: lakh and crore grouping (12,34,567.00). */
  inr: currency('hi_IN'),
  /** Names past 80 characters on an account, a payee and a category, where every list truncates. */
  longNames: (base) => [
    account(
      'ADV-LONG-A',
      'Joint Everyday Checking Account at the Very Long Named Cooperative Credit Union of Kerala',
      2,
    ),
    {
      entityType: 'payee',
      entityId: 'ADV-LONG-P',
      name: 'The Extraordinarily Long-Named Neighbourhood Organic Grocery and Bakery Cooperative Ltd.',
      enabled: true,
    },
    { ...sub(base, 'A16'), name: 'Groceries, household supplies, toiletries and everything else from the weekly shop' },
    transaction('ADV-LONG-T', 'ADV-LONG-A', 'A16', -42.5, `${base.month}-13`, 'ADV-LONG-P'),
  ],
  /** Forty accounts: the Accounts list and every account picker scroll. */
  manyAccounts: () =>
    Array.from({ length: 40 }, (_, i) =>
      account(
        `ADV-ACC-${i}`,
        `Account ${String(i + 1).padStart(2, '0')}`,
        10 + i,
        i % 4 === 3 ? 'CreditCard' : 'Checking',
      ),
    ),
  /** Ninety coffees, one a day back from the 1st: past two of Activity's 40-transaction pages and a register's. */
  manyTransactions: ({ month }) =>
    Array.from({ length: 90 }, (_, i) => {
      const d = new Date(`${month}-01T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - i);
      return transaction(`ADV-MANY-${i}`, 'DEMO-A1', 'A18', -(3 + (i % 5)), d.toISOString().slice(0, 10), 'DEMO-P0');
    }),
  /** Ten lakh budgeted to Spending Money this month, far more than there is: Available to Budget goes negative (Overbudgeted). */
  overbudget: ({ month }) => [
    {
      entityType: 'monthlyCategoryBudget',
      entityId: `MCB/${month}/A18`,
      parentMonthlyBudgetId: `MB/${month}`,
      categoryId: 'A18',
      budgeted: 1_000_000,
      note: null,
      overspendingHandling: null,
    },
  ],
  /** Five hundred spent with no category: desktop's Uncategorized row, which the month's totals include. */
  uncategorized: ({ month }) => [
    {
      ...transaction('ADV-UNC-1', 'DEMO-A1', 'A16', -500, `${month}-07`, 'DEMO-P0'),
      categoryId: null,
      cleared: 'Cleared',
    },
  ],
  /** Vacation hidden (moved under Hidden Categories as desktop does) after money went through it this month. */
  hidden: (base) => [
    {
      ...sub(base, 'A34'),
      masterCategoryId: HIDDEN_MASTER,
      sortableIndex: 0,
      name: hiddenCategoryName('Wants', String(sub(base, 'A34').name), 'A23'),
    },
    {
      entityType: 'monthlyCategoryBudget',
      entityId: `MCB/${base.month}/A34`,
      parentMonthlyBudgetId: `MB/${base.month}`,
      categoryId: 'A34',
      budgeted: 120,
      note: null,
      overspendingHandling: null,
    },
    transaction('ADV-HID-1', 'DEMO-A1', 'A34', -75.25, `${base.month}-09`, 'DEMO-P1'),
  ],
  /** A split over two categories and a transfer from Checking to Visa: rows whose category is not one category. */
  split: ({ month }) => [
    {
      entityType: 'payee',
      entityId: transferPayeeId('DEMO-A1'),
      name: 'Transfer : Checking',
      enabled: true,
      targetAccountId: 'DEMO-A1',
    },
    {
      entityType: 'payee',
      entityId: transferPayeeId('DEMO-A2'),
      name: 'Transfer : Visa',
      enabled: true,
      targetAccountId: 'DEMO-A2',
    },
    {
      ...transaction('ADV-SPLIT-1', 'DEMO-A1', SPLIT, -150.75, `${month}-10`, 'DEMO-P0'),
      subTransactions: [
        {
          entityType: 'subTransaction',
          entityId: 'ADV-SPLIT-1/0',
          parentTransactionId: 'ADV-SPLIT-1',
          categoryId: 'A16',
          amount: -100.5,
          memo: null,
          isTombstone: false,
        },
        {
          entityType: 'subTransaction',
          entityId: 'ADV-SPLIT-1/1',
          parentTransactionId: 'ADV-SPLIT-1',
          categoryId: 'A18',
          amount: -50.25,
          memo: null,
          isTombstone: false,
        },
      ],
    },
    {
      ...transaction('ADV-XFER-1', 'DEMO-A1', '', -200, `${month}-11`, transferPayeeId('DEMO-A2')),
      categoryId: null,
      targetAccountId: 'DEMO-A2',
      transferTransactionId: transferPartnerId('ADV-XFER-1'),
    },
    {
      ...transaction(transferPartnerId('ADV-XFER-1'), 'DEMO-A2', '', 200, `${month}-11`, transferPayeeId('DEMO-A1')),
      categoryId: null,
      targetAccountId: 'DEMO-A1',
      transferTransactionId: 'ADV-XFER-1',
    },
  ],
} satisfies Record<string, EntitySet>;

/**
 * The sample's folder with one more .ydiff from desktop's device A, holding `items` stamped with the next versions. It is
 * written before anything reads the folder, so the first sync finds it as it would find a file desktop wrote.
 */
function withDiff(folder: BrowseIO, sets: EntitySet[]): BrowseIO {
  let added: Promise<void> | null = null;
  const add = () =>
    (added ??= (async () => {
      const full = JSON.parse(await folder.read(`${DEVICE}/Budget.yfull`)) as Base['full'];
      const items = sets.flatMap((set) => set({ full, month: dayAt(Date.now()).slice(0, 7) }));
      const last = Math.max(...(await folder.list(DEVICE)).map((n) => Number(/_A-(\d+)\.ydiff$/.exec(n)?.[1] ?? 0)));
      const end = last + items.length;
      const stamped = items.map((item, i) => ({ ...item, entityVersion: `A-${last + 1 + i}`, isTombstone: false }));
      await folder.create(
        `${DEVICE}/A-${last}_A-${end}.ydiff`,
        JSON.stringify({
          shortDeviceId: 'A',
          dataVersion: '4.2',
          startVersion: `A-${last}`,
          endVersion: `A-${end}`,
          items: stamped,
        }),
      );
    })());
  const after =
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>) =>
    (...a: A) =>
      add().then(() => fn(...a));
  return {
    list: after(folder.list),
    entries: after(folder.entries),
    read: after(folder.read),
    write: after(folder.write),
    create: after(folder.create),
    readBytes: after(folder.readBytes),
    createBytes: after(folder.createBytes),
    remove: after(folder.remove),
    moveFolder: after(folder.moveFolder),
    removeFolder: after(folder.removeFolder),
  };
}

/** The demo budget with the given sets on top, synced and ready to draw. */
export async function adversarialPhone(...sets: EntitySet[]): Promise<{ budgets: Budgets; device: Device }> {
  const phone = createDemoEnv();
  const env = { ...phone.env, folder: withDiff(phone.env.folder, sets) };
  return { budgets: await ready(createBudgets(env)), device: phone.device };
}

/** A budget just made by Create New Budget (Personal, US dollars), open and synced: no accounts, no money, no history. */
export async function emptyPhone(): Promise<{ budgets: Budgets; device: Device }> {
  const phone = createDemoEnv();
  const budgets = createBudgets(phone.env);
  await ready(budgets);
  const path = await budgets.create({
    name: 'Fresh Start',
    type: 'Personal',
    currencyLocale: 'en_US',
    dateLocale: 'en_US',
  });
  await budgets.open(path);
  return { budgets: await ready(budgets), device: phone.device };
}
