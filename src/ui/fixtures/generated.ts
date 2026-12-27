// Budgets fast-check makes, on top of the demo budget, for the stories to draw: every one goes through the money audit
// (money-audit.ts), so a generated figure the screen draws wrong, or a group that stops adding up, fails `npm test`.
// Each is drawn from a fixed seed, so a failure is the same budget every run; change SEED to explore others. Only
// stories and their fixture tests import this (test/architecture.test.ts).
import fc from 'fast-check';
import type { EntitySet } from './adversarial';

export const SEED = 20261106;

/** One value from `arb`, the same every run. */
const one = <T>(arb: fc.Arbitrary<T>, seed = SEED): T => fc.sample(arb, { seed, numRuns: 1 })[0] as T;

/** The demo budget's spending categories and its two on-budget accounts. */
const CATEGORIES = ['A5', 'A6', 'A8', 'A9', 'A10', 'A16', 'A17', 'A18', 'A19', 'A20', 'A24', 'A30', 'A34'];
const ACCOUNTS = ['DEMO-A1', 'DEMO-A2'];

const transaction = (id: string, accountId: string, categoryId: string, amount: number, date: string) => ({
  entityType: 'transaction',
  entityId: id,
  accountId,
  categoryId,
  amount,
  payeeId: 'DEMO-P0',
  date,
  cleared: 'Uncleared',
  accepted: true,
});

const day = (month: string, d: number) => `${month}-${String(d).padStart(2, '0')}`;

/** Transactions in `month`, each amount from `amount`. */
const spending = (prefix: string, month: string, amount: fc.Arbitrary<number>, count: number, seed = SEED) =>
  one(
    fc.array(
      fc.tuple(fc.constantFrom(...ACCOUNTS), fc.constantFrom(...CATEGORIES), amount, fc.integer({ min: 1, max: 28 })),
      { minLength: count, maxLength: count },
    ),
    seed,
  ).map(([account, category, n, d], i) => transaction(`${prefix}-${i}`, account, category, n, day(month, d)));

const WORDS = [
  'Household',
  'quarterly',
  'insurance',
  'premium',
  'for',
  'the',
  'family',
  'car',
  'and',
  'everything',
  'else',
  'that',
  'comes',
  'with',
  'it',
  'Kerala',
  'cooperative',
  'savings',
  'reserve',
  'fund',
];
/** A name 80 to 160 characters long, of words. */
const longName = fc.array(fc.constantFrom(...WORDS), { minLength: 30, maxLength: 40 }).map((w) =>
  w
    .join(' ')
    .slice(0, 80 + (w.length % 81))
    .trim(),
);

export const GENERATED = {
  /** Amounts up to desktop's largest, 9,999,999,999.99, either way, and single cents: the widest and narrowest figures. */
  limits: ({ month }) =>
    spending(
      'GEN-LIM',
      month,
      fc.oneof(
        fc.constantFrom(9_999_999_999.99, -9_999_999_999.99, 0.01, -0.01),
        fc.integer({ min: -999_999_999_999, max: 999_999_999_999 }).map((c) => c / 100),
      ),
      16,
    ),
  /** Amounts a tenth of a cent off a cent, x.xx5 either way: where rounding each figure and rounding their sum can part. */
  halfCents: ({ month }) =>
    spending(
      'GEN-HALF',
      month,
      fc.integer({ min: -99_999, max: 99_999 }).map((n) => (n * 10 + Math.sign(n || 1) * 5) / 1000),
      24,
      SEED + 1,
    ),
  /** Ten categories, a payee and an account named past 80 characters, with money in each category. */
  longNames: ({ month }) => {
    const names = one(fc.array(longName, { minLength: 12, maxLength: 12 }), SEED + 2);
    return [
      {
        entityType: 'masterCategory',
        entityId: 'GEN-LONG-M',
        name: names[0],
        type: 'OUTFLOW',
        expanded: true,
        deleteable: true,
        sortableIndex: 1_900_000_000,
      },
      ...names.slice(1, 11).map((name, i) => ({
        entityType: 'category',
        entityId: `GEN-LONG-${i}`,
        name,
        type: 'OUTFLOW',
        masterCategoryId: 'GEN-LONG-M',
        sortableIndex: i,
      })),
      { entityType: 'payee', entityId: 'GEN-LONG-P', name: names[11], enabled: true },
      ...names.slice(1, 11).map((_, i) => ({
        ...transaction(`GEN-LONG-T-${i}`, 'DEMO-A1', `GEN-LONG-${i}`, -(i + 1) * 11.11, day(month, i + 1)),
        payeeId: 'GEN-LONG-P',
      })),
    ];
  },
  /** 26 groups of 20 categories, 520 in all, some with money budgeted or spent this month. */
  manyCategories: ({ month }) => {
    const touched = one(
      fc.array(fc.tuple(fc.integer({ min: 0, max: 519 }), fc.integer({ min: -50_000, max: 50_000 })), {
        minLength: 60,
        maxLength: 60,
      }),
      SEED + 3,
    );
    return [
      ...Array.from({ length: 26 }, (_, g) => ({
        entityType: 'masterCategory',
        entityId: `GEN-MANY-M${g}`,
        name: `Group ${String.fromCharCode(65 + g)}`,
        type: 'OUTFLOW',
        expanded: true,
        deleteable: true,
        sortableIndex: 2_000_000_000 + g,
      })),
      ...Array.from({ length: 520 }, (_, i) => ({
        entityType: 'category',
        entityId: `GEN-MANY-${i}`,
        name: `Category ${i + 1}`,
        type: 'OUTFLOW',
        masterCategoryId: `GEN-MANY-M${Math.floor(i / 20)}`,
        sortableIndex: i % 20,
      })),
      ...touched.map(([i, cents], k) =>
        k % 2
          ? transaction(`GEN-MANY-T${k}`, 'DEMO-A1', `GEN-MANY-${i}`, -Math.abs(cents) / 100, day(month, 1 + (k % 28)))
          : {
              entityType: 'monthlyCategoryBudget',
              entityId: `MCB/${month}/GEN-MANY-${i}`,
              parentMonthlyBudgetId: `MB/${month}`,
              categoryId: `GEN-MANY-${i}`,
              budgeted: Math.abs(cents) / 100,
              note: null,
              overspendingHandling: null,
            },
      ),
    ];
  },
  /** Money budgeted and spent in December and January either side of the last new year: a range that crosses a year. */
  yearBoundary: ({ month }) => {
    const year = Number(month.slice(0, 4)) - (month.slice(5) === '12' ? 0 : 1);
    const [dec, jan] = [`${year}-12`, `${year + 1}-01`];
    const amount = fc.integer({ min: -200_000, max: -1 }).map((c) => c / 100);
    return [
      ...spending('GEN-DEC', dec, amount, 8, SEED + 4),
      ...spending('GEN-JAN', jan, amount, 8, SEED + 5),
      ...['A16', 'A18'].flatMap((c) =>
        [dec, jan].map((m) => ({
          entityType: 'monthlyCategoryBudget',
          entityId: `MCB/${m}/${c}`,
          parentMonthlyBudgetId: `MB/${m}`,
          categoryId: c,
          budgeted: 750,
          note: null,
          overspendingHandling: null,
        })),
      ),
    ];
  },
} satisfies Record<string, EntitySet>;
