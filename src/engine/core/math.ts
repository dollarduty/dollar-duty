// The budget numbers, computed from the replicated entities exactly as YNAB 4 desktop 4.3.855 does.
//
// Desktop rounds every figure it keeps to the currency's decimals, so for amounts in whole paise the
// whole computation is exact in integer paise, independent of evaluation order. That is what this
// module does: one pure pass over the months, in integers.
//
// Inputs that are not whole paise would make desktop's per-step rounding observable; `paise()`
// reports them instead of silently diverging.

import type { Entity } from './entity';
import { computeNynab } from './math-nynab';
import { addMonths } from './months';
import type {
  AccountNumbers,
  ActivityTrace,
  BudgetNumbers,
  CategoryMonth,
  Handling,
  MonthNumbers,
  Rules,
} from './numbers';
import { categoryBudgetId, DEFERRED_INCOME, IMMEDIATE_INCOME, SPLIT, UNCATEGORIZED } from './schema';

export { addMonths };
export type {
  AccountNumbers,
  ActivityPart,
  ActivityTrace,
  BudgetNumbers,
  CategoryMonth,
  Handling,
  MonthNumbers,
  Rules,
} from './numbers';

const monthOf = (date: string) => date.slice(0, 7);

/** The calendar day at `at` on the phone's clock, "yyyy-mm-dd". Pure: the time comes from Env.clock, never read here. */
export function dayAt(at: number | Date): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whether anything happened in a month: money came in, was budgeted or was spent. */
export const hasRealData = (m: MonthNumbers) =>
  m.deferredIncomeFromPreviousMonth !== 0 || m.supplementalIncome !== 0 || m.totalBudgeted !== 0 || m.totalSpent !== 0;

/** `through` carries the months on past the budget's last one, to that month: desktop shows a month before it writes one. */
export function computeBudget(
  entities: Iterable<Entity>,
  digits = 2,
  through?: string,
  rules: Rules = 'ynab4',
  trace?: ActivityTrace,
): BudgetNumbers {
  const scale = 10 ** digits;
  const irregular: string[] = [];
  const paise = (x: unknown, where: string): number => {
    const n = typeof x === 'number' ? x : x == null ? 0 : Number(x);
    // Not a number: it is reported, not counted as 0 (the screens warn about irregular amounts).
    if (!Number.isFinite(n)) {
      irregular.push(`${where}: ${String(x)}`);
      return 0;
    }
    const r = Math.round(n * scale);
    if (Math.abs(n * scale - r) > 1e-6) irregular.push(`${where}: ${n}`);
    return r;
  };

  const live = [...entities].filter((e) => !e.isTombstone);
  const byType = (t: string) => live.filter((e) => e.entityType === t);

  const accounts = new Map(byType('account').map((a) => [a.entityId, a]));
  const onBudget = (id: unknown) => !!accounts.get(String(id))?.onBudget;

  // Outflow categories that get a monthly row: live sub-categories of live outflow master categories.
  const masters = new Map(
    byType('masterCategory')
      .filter((m) => (m.type ?? 'OUTFLOW') === 'OUTFLOW')
      .map((m) => [m.entityId, m]),
  );
  const subCategories = byType('category').filter(
    (c) => masters.has(String(c.masterCategoryId)) && c.type !== 'INFLOW',
  );
  const outflow = new Set(subCategories.map((c) => c.entityId));
  const rows = [...outflow, UNCATEGORIZED];

  // Budgeted amounts and explicit overspending handling, by month and category.
  const mcb = new Map<string, Entity>();
  for (const e of byType('monthlyCategoryBudget')) mcb.set(String(e.entityId), e);
  const monthIds = byType('monthlyBudget')
    .map((m) => String(m.month ?? '').slice(0, 7))
    .filter(Boolean)
    .sort();

  // Money movements.
  const spent = new Map<string, number>(); // `${month}/${category}` → outflow (positive)
  const income = new Map<string, number>(); // `${month}/${incomeCategory}`
  const addTo = (map: Map<string, number>, key: string, v: number) => map.set(key, (map.get(key) ?? 0) + v);
  const accountNumbers = new Map<string, AccountNumbers>();
  for (const id of accounts.keys()) accountNumbers.set(id, { cleared: 0, uncleared: 0, reconciled: 0, working: 0 });

  const isUncategorised = (categoryId: unknown, amount: number, targetAccountId: unknown, accountOnBudget: boolean) => {
    if (!accountOnBudget || amount === 0) return false;
    if (
      categoryId != null &&
      categoryId !== '' &&
      (outflow.has(String(categoryId)) ||
        String(categoryId) === IMMEDIATE_INCOME ||
        String(categoryId) === DEFERRED_INCOME ||
        String(categoryId) === SPLIT)
    )
      return false;
    const target = targetAccountId == null ? null : accounts.get(String(targetAccountId));
    return !target?.onBudget;
  };

  /** A transaction's line in a category: an outflow of -amount (a line on YNAB 4's rules; new YNAB's trace their own). */
  const spend = (month: string, categoryId: string, transaction: string, amount: number) => {
    addTo(spent, `${month}/${categoryId}`, -amount);
    if (rules === 'ynab4') trace?.(month, categoryId, { transaction, amount });
  };

  for (const t of byType('transaction')) {
    const date = typeof t.date === 'string' ? t.date : null;
    const amount = paise(t.amount, `transaction ${t.entityId}`);
    const acct = accountNumbers.get(String(t.accountId));
    if (acct) {
      if (t.cleared === 'Reconciled') {
        acct.reconciled += amount;
        acct.cleared += amount;
      } else if (t.cleared === 'Cleared') acct.cleared += amount;
      else acct.uncleared += amount;
    }
    if (!date || !onBudget(t.accountId)) continue;
    const month = monthOf(date);
    const cat = t.categoryId == null ? null : String(t.categoryId);
    if (cat === SPLIT) {
      for (const s of ((t.subTransactions as Entity[] | undefined) ?? []).filter((s) => !s.isTombstone)) {
        const sa = paise(s.amount, `sub-transaction ${s.entityId}`);
        const sc = s.categoryId == null ? null : String(s.categoryId);
        if (sc === IMMEDIATE_INCOME || sc === DEFERRED_INCOME) addTo(income, `${month}/${sc}`, sa);
        else if (sc && outflow.has(sc)) spend(month, sc, t.entityId, sa);
        else if (isUncategorised(sc, sa, s.targetAccountId, true)) spend(month, UNCATEGORIZED, t.entityId, sa);
      }
      continue;
    }
    if (cat === IMMEDIATE_INCOME || cat === DEFERRED_INCOME) addTo(income, `${month}/${cat}`, amount);
    else if (cat && outflow.has(cat)) spend(month, cat, t.entityId, amount);
    else if (isUncategorised(cat, amount, t.targetAccountId, true)) spend(month, UNCATEGORIZED, t.entityId, amount);
  }
  for (const a of accountNumbers.values()) a.working = a.cleared + a.uncleared;
  if (!monthIds.length) return { months: [], accounts: accountNumbers, irregular };
  if (rules === 'nynab') {
    const numbers = computeNynab(
      live,
      digits,
      through,
      { months: [], accounts: accountNumbers, irregular },
      paise,
      trace,
    );
    return { ...numbers, irregular: [...new Set(irregular)] };
  }

  // Months, in order. Desktop links each month to the calendar month before it.
  const first = monthIds[0];
  const last = through && through > monthIds[monthIds.length - 1] ? through : monthIds[monthIds.length - 1];
  const months: MonthNumbers[] = [];
  let prev: MonthNumbers | null = null;
  for (let m = first; m <= last; m = addMonths(m, 1)) {
    const categories = new Map<string, CategoryMonth>();
    let totalBudgeted = 0;
    let totalSpent = 0;
    let totalCategoryBalance = 0;
    let totalCarriedOverspending = 0;
    for (const c of rows) {
      const row = mcb.get(categoryBudgetId(m, c));
      const budgeted = row ? paise(row.budgeted, categoryBudgetId(m, c)) : 0;
      const explicit = (row?.overspendingHandling as Handling | null | undefined) ?? null;
      const before = prev?.categories.get(c);
      const handling: Handling = explicit ?? before?.handling ?? 'AffectsBuffer';
      const priorBalance = before && (before.balance >= 0 || before.handling === 'Confined') ? before.balance : 0;
      const s = spent.get(`${m}/${c}`) ?? 0;
      const balance = priorBalance + budgeted - s;
      categories.set(c, { budgeted, spent: s, priorBalance, balance, handling });
      totalBudgeted += budgeted;
      totalSpent += s;
      totalCategoryBalance += balance;
      if (balance < 0 && handling === 'AffectsBuffer') totalCarriedOverspending += balance;
    }
    const supplementalIncome = income.get(`${m}/${IMMEDIATE_INCOME}`) ?? 0;
    const deferredIncomeFromPreviousMonth = income.get(`${addMonths(m, -1)}/${DEFERRED_INCOME}`) ?? 0;
    const deferredIncomeFromThisMonth = income.get(`${m}/${DEFERRED_INCOME}`) ?? 0;
    const startingBuffer = prev
      ? deferredIncomeFromPreviousMonth + prev.available + prev.totalCarriedOverspending
      : deferredIncomeFromPreviousMonth;
    const available = startingBuffer + supplementalIncome - totalBudgeted;
    const month: MonthNumbers = {
      month: m,
      supplementalIncome,
      deferredIncomeFromPreviousMonth,
      deferredIncomeFromThisMonth,
      startingBuffer,
      totalBudgeted,
      totalSpent,
      totalCategoryBalance,
      totalCarriedOverspending,
      available,
      endingBuffer: available + deferredIncomeFromThisMonth + totalCarriedOverspending,
      categories,
    };
    months.push(month);
    prev = month;
  }
  return { months, accounts: accountNumbers, irregular };
}
