// The showcase budget ("?demo&budget=showcase"): a made-up household for the landing page's pictures,
// with something of everything the Budget tab draws: money left (green), overspent (red), a target still short (amber),
// spent to zero (grey), savings built up over months, a card, cash and an account off budget. Four months ending this
// one, so reports and savings have a past. Like the demo it dates itself from today and nothing in it is real.
import { addMonths, IMMEDIATE_INCOME, transferPartnerId, transferPayeeId } from '../../engine/budget/model';

type Item = Record<string, unknown>;

/** A category: its budget and its spending each month, oldest first, and its target if it has one. */
interface Plan {
  id: string;
  name: string;
  budgeted: [number, number, number, number];
  /** Payee, amount and day of the month; one list for each month. */
  spent: [payee: string, amount: number, day: number, account?: string][][];
  target?: Item;
}
const monthly = (amount: number, day: number | null = null): Item => ({
  type: 'NEED',
  amount,
  cadence: 1,
  cadenceFrequency: 1,
  day,
  wholeAmount: false,
});
const every = (...spend: Plan['spent'][number]): Plan['spent'] => [spend, spend, spend, spend];

const CARD = 'SHOW-CARD';
const GROUPS: { name: string; categories: Plan[] }[] = [
  {
    name: 'Bills',
    categories: [
      {
        id: 'rent',
        name: '🏠 Rent',
        budgeted: [1450, 1450, 1450, 1450],
        spent: every(['Maple Street Homes', 1450, 1]),
        target: monthly(1450, 1),
      },
      {
        id: 'utilities',
        name: '⚡️ Utilities',
        budgeted: [130, 130, 130, 130],
        spent: [
          [['City Power', 118.2, 6]],
          [['City Power', 109.75, 6]],
          [['City Power', 121.4, 6]],
          [['City Power', 96.35, 6]],
        ],
      },
      {
        id: 'phone',
        name: '📱 Phone & internet',
        budgeted: [85, 85, 85, 40],
        spent: [[['Northline', 85, 20]], [['Northline', 85, 20]], [['Northline', 85, 20]], []],
        target: monthly(85, 20),
      },
      {
        id: 'streaming',
        name: '📺 Streaming',
        budgeted: [28, 28, 28, 28],
        spent: [
          [['Filmbox', 28, 3, CARD]],
          [['Filmbox', 28, 3, CARD]],
          [['Filmbox', 28, 3, CARD]],
          [['Filmbox', 33.5, 3, CARD]],
        ],
      },
    ],
  },
  {
    name: 'Everyday',
    categories: [
      {
        id: 'groceries',
        name: '🛒 Groceries',
        budgeted: [560, 560, 580, 580],
        spent: [
          [
            ['Green Basket', 212.4, 5, CARD],
            ['Corner Market', 148.15, 13, CARD],
            ['Green Basket', 176.9, 24, CARD],
          ],
          [
            ['Green Basket', 198.75, 4, CARD],
            ['Corner Market', 163.2, 15, CARD],
            ['Green Basket', 181.3, 26, CARD],
          ],
          [
            ['Green Basket', 224.1, 6, CARD],
            ['Corner Market', 139.65, 14, CARD],
            ['Green Basket', 190.45, 25, CARD],
          ],
          [
            ['Green Basket', 187.6, 4, CARD],
            ['Corner Market', 124.35, 12, CARD],
          ],
        ],
      },
      {
        id: 'eating-out',
        name: '🍜 Eating out',
        budgeted: [160, 160, 160, 160],
        spent: [
          [
            ['Noodle House', 64.2, 9, CARD],
            ['Sunny Side Café', 41.5, 21, CARD],
          ],
          [
            ['Noodle House', 58.9, 8, CARD],
            ['Taco Alley', 72.4, 19, CARD],
          ],
          [
            ['Pizzeria Nonna', 88.6, 11, CARD],
            ['Sunny Side Café', 96.7, 23, CARD],
          ],
          [
            ['Noodle House', 71.8, 6, CARD],
            ['Pizzeria Nonna', 119.25, 14, CARD],
          ],
        ],
      },
      {
        id: 'transport',
        name: '🚲 Getting around',
        budgeted: [90, 90, 90, 90],
        spent: every(['Metro Pass', 48, 2, CARD]),
      },
      {
        id: 'pets',
        name: '🐈 Cat',
        budgeted: [55, 55, 55, 30],
        spent: [
          [['Paws & Co', 47.2, 10, CARD]],
          [['Paws & Co', 52.8, 10, CARD]],
          [['Paws & Co', 49.95, 10, CARD]],
          [['Paws & Co', 21.4, 10, CARD]],
        ],
        target: monthly(55),
      },
    ],
  },
  {
    name: 'Saving for',
    categories: [
      {
        id: 'trip',
        name: '🏝️ Summer trip',
        budgeted: [250, 250, 300, 300],
        spent: every(),
        target: { type: 'TB', amount: 2000, cadence: 0, cadenceFrequency: 1, day: null, wholeAmount: true },
      },
      {
        id: 'emergency',
        name: '🛟 Emergency fund',
        budgeted: [400, 400, 400, 400],
        spent: every(),
        target: { type: 'MF', amount: 400, cadence: 1, cadenceFrequency: 1, day: null, wholeAmount: true },
      },
      {
        id: 'gifts',
        name: '🎁 Gifts',
        budgeted: [40, 40, 40, 20],
        spent: [[], [['Paper & Bow', 36.5, 17, CARD]], [], []],
        target: monthly(60),
      },
      {
        id: 'bike',
        name: '🔧 Bike repairs',
        budgeted: [25, 25, 25, 25],
        spent: [[], [], [['Spoke Works', 62, 18]], []],
      },
    ],
  },
  {
    name: 'Fun',
    categories: [
      {
        id: 'concerts',
        name: '🎟️ Concerts',
        budgeted: [60, 60, 60, 60],
        spent: [[['Blue Room', 45, 22, CARD]], [], [['Blue Room', 84, 16, CARD]], []],
      },
      {
        id: 'lessons',
        name: '🎸 Guitar lessons',
        budgeted: [80, 80, 80, 80],
        spent: every(['Six String Studio', 80, 7]),
      },
      {
        id: 'books',
        name: '📚 Books',
        budgeted: [30, 30, 30, 30],
        spent: [
          [['Page Turner', 24.6, 12, CARD]],
          [['Page Turner', 18.9, 12, CARD]],
          [],
          [['Page Turner', 16.75, 9, CARD]],
        ],
      },
    ],
  },
];

const ACCOUNTS = [
  { entityId: 'SHOW-CHECKING', accountName: 'Checking', accountType: 'Checking', onBudget: true, start: 620 },
  { entityId: 'SHOW-SAVINGS', accountName: 'Savings', accountType: 'Savings', onBudget: true, start: 900 },
  { entityId: CARD, accountName: 'Travel Card', accountType: 'CreditCard', onBudget: true, start: 0 },
  { entityId: 'SHOW-CASH', accountName: 'Cash', accountType: 'Cash', onBudget: true, start: 60 },
  {
    entityId: 'SHOW-PENSION',
    accountName: 'Retirement',
    accountType: 'InvestmentAccount',
    onBudget: false,
    start: 18250,
  },
];
/** Each payday, the 1st and the 15th. */
const PAY = 1600;

const categoryId = (id: string) => `SHOW-C-${id}`;

/** The categories as YNAB 4's full file holds them: groups with their categories inside. `entityVersion`s are the caller's. */
export function showcaseGroups(): Item[] {
  return GROUPS.map((g, i) => ({
    entityType: 'masterCategory',
    entityId: `SHOW-G${i}`,
    name: g.name,
    type: 'OUTFLOW',
    expanded: true,
    deleteable: true,
    sortableIndex: (i + 1) * 1000,
    subCategories: g.categories.map((c, n) => ({
      entityType: 'category',
      entityId: categoryId(c.id),
      name: c.name,
      type: 'OUTFLOW',
      cachedBalance: 0,
      masterCategoryId: `SHOW-G${i}`,
      sortableIndex: (n + 1) * 1000,
    })),
  }));
}

/** Each category's target, by category id, as the targets file keeps them. `today` is "yyyy-mm-dd". */
export function showcaseTargets(today: string): Record<string, Item> {
  const created = `${addMonths(today.slice(0, 7), -3)}-01`;
  return Object.fromEntries(
    GROUPS.flatMap((g) =>
      g.categories.flatMap((c) =>
        c.target ? [[categoryId(c.id), { targetMonth: null, snoozed: null, ...c.target, created }]] : [],
      ),
    ),
  );
}

/** Accounts, payees, budgets and transactions, up to `today`. Items have no entityVersion: the caller stamps them. */
export function showcaseItems(today: string): Item[] {
  const items: Item[] = ACCOUNTS.map(({ start: _, ...a }, i) => ({
    entityType: 'account',
    ...a,
    sortableIndex: i,
    hidden: false,
  }));
  for (const a of ACCOUNTS)
    items.push({
      entityType: 'payee',
      entityId: transferPayeeId(a.entityId),
      name: `Transfer : ${a.accountName}`,
      enabled: true,
      targetAccountId: a.entityId,
    });
  const payees = new Map<string, string>();
  const payee = (name: string, category: string) => {
    const had = payees.get(name);
    if (had) return had;
    const id = `SHOW-P${payees.size}`;
    payees.set(name, id);
    items.push({ entityType: 'payee', entityId: id, name, enabled: true, autoFillCategoryId: category });
    return id;
  };
  let n = 0;
  const spend = (accountId: string, category: string | null, amount: number, payeeId: string, date: string) => {
    if (date > today) return;
    items.push({
      entityType: 'transaction',
      entityId: `SHOW-T${n++}`,
      accountId,
      categoryId: category,
      amount,
      payeeId,
      date,
      cleared: 'Cleared',
      accepted: true,
    });
  };
  // The card is paid in full on the 28th, so it owes only this month's spending.
  const payCard = (month: string) => {
    const owed = items.reduce(
      (sum, t) =>
        t.entityType === 'transaction' && t.accountId === CARD && String(t.date).startsWith(month)
          ? sum + (t.amount as number)
          : sum,
      0,
    );
    const out = `SHOW-T${n++}`;
    const into = transferPartnerId(out);
    const side = (id: string, accountId: string, other: string, partner: string, amount: number) =>
      items.push({
        entityType: 'transaction',
        entityId: id,
        accountId,
        targetAccountId: other,
        transferTransactionId: partner,
        categoryId: null,
        payeeId: transferPayeeId(other),
        amount: Math.round(amount * 100) / 100,
        date: `${month}-28`,
        cleared: 'Cleared',
        accepted: true,
      });
    side(out, 'SHOW-CHECKING', CARD, into, owed);
    side(into, CARD, 'SHOW-CHECKING', out, -owed);
  };
  const months = [-3, -2, -1, 0].map((o) => addMonths(today.slice(0, 7), o));
  for (const a of ACCOUNTS)
    if (a.start)
      spend(
        a.entityId,
        a.onBudget ? IMMEDIATE_INCOME : null,
        a.start,
        payee('Starting Balance', IMMEDIATE_INCOME),
        `${months[0]}-01`,
      );
  for (const [m, month] of months.entries()) {
    items.push({ entityType: 'monthlyBudget', entityId: `MB/${month}`, month: `${month}-01` });
    for (const day of ['01', '15'])
      spend('SHOW-CHECKING', IMMEDIATE_INCOME, PAY, payee('Brightside Studio', IMMEDIATE_INCOME), `${month}-${day}`);
    for (const c of GROUPS.flatMap((g) => g.categories)) {
      const id = categoryId(c.id);
      items.push({
        entityType: 'monthlyCategoryBudget',
        entityId: `MCB/${month}/${id}`,
        parentMonthlyBudgetId: `MB/${month}`,
        categoryId: id,
        budgeted: c.budgeted[m],
        overspendingHandling: null,
      });
      for (const [name, amount, day, account] of c.spent[m])
        spend(account ?? 'SHOW-CHECKING', id, -amount, payee(name, id), `${month}-${String(day).padStart(2, '0')}`);
    }
    if (`${month}-28` <= today) payCard(month);
  }
  return items;
}
