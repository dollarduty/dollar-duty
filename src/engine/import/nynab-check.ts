// The check of a budget made from a new-YNAB one: YNAB 4's own calculation over what was made, against the source's figures.
// An import whose accounts, or whose own sums, don't come out is refused.
import { computeBudget } from '../core/math';
import type { NynabCategory, NynabMonth } from '../core/nynab-types';
import { ACCOUNT_TYPES, preYnabDebtCategoryId, UNCATEGORIZED } from '../core/schema';
import type { AccountCheck, ImportReport, ReadyToAssignWalk, WalkLine } from './nynab-report';
import { type Conversion, monthOf, plural, typeOf } from './nynab-source';

type Numbers = ReturnType<typeof computeBudget>;
type OurMonths = Map<string, Numbers['months'][number]>;

/** Each account's balances and number of transactions, the source's beside the budget's. */
function checkAccounts(w: Conversion, numbers: Numbers): AccountCheck[] {
  const { accounts, transactions, accountId, units, scale, app, problems } = w;
  const entities = w.replica.entities;
  const count = new Map<string, number>();
  for (const e of entities.values())
    if (e.entityType === 'transaction' && !e.isTombstone)
      count.set(String(e.accountId), (count.get(String(e.accountId)) ?? 0) + 1);
  const sourceCount = new Map<string, number>();
  for (const t of transactions) sourceCount.set(t.account_id, (sourceCount.get(t.account_id) ?? 0) + 1);
  const checks: AccountCheck[] = accounts.map((a) => {
    // biome-ignore lint/style/noNonNullAssertion: every account was given an id above
    const id = accountId.get(a.id)!;
    const n = numbers.accounts.get(id) ?? { cleared: 0, uncleared: 0 };
    const source = {
      cleared: units(a.cleared_balance),
      uncleared: units(a.uncleared_balance),
      transactions: sourceCount.get(a.id) ?? 0,
    };
    const ours = { cleared: n.cleared, uncleared: n.uncleared, transactions: count.get(id) ?? 0 };
    const ok =
      source.cleared === ours.cleared &&
      source.uncleared === ours.uncleared &&
      source.transactions === ours.transactions;
    return {
      name: String(entities.get(id)?.accountName ?? a.name),
      source: { ...source, cleared: source.cleared / scale, uncleared: source.uncleared / scale },
      ours: { ...ours, cleared: ours.cleared / scale, uncleared: ours.uncleared / scale },
      ok,
    };
  });
  const wrong = checks.filter((a) => !a.ok);
  if (wrong.length)
    problems.push(
      `${plural(wrong.length, 'account')} wouldn’t come out as ${app} has ${wrong.length === 1 ? 'it' : 'them'}: ${wrong.map((a) => a.name).join(', ')}.`,
    );
  return checks;
}

/** What the source's screen takes from a month for later ones: what they have assigned, up to what the month has
 * (math-nynab.ts, laterAssigned). Actual takes nothing. */
function takenForLater({ src, months, units }: Conversion, m: NynabMonth): number {
  if (src.from) return 0;
  const later = months
    .filter((x) => x.month > m.month)
    .reduce((n, x) => n + x.categories.reduce((t, k) => t + units(k.budgeted), 0), 0);
  return Math.min(later, Math.max(0, units(m.to_be_budgeted)));
}
/** The figure on the source's screen: YNAB's API gives Ready to Assign before later months' assignments come off. */
const onScreen = (w: Conversion, m: NynabMonth) => w.units(m.to_be_budgeted) - takenForLater(w, m);

/** The months and the categories whose figures differ from the source's; on new YNAB's rules any difference refuses the import. */
function checkMonths(
  w: Conversion,
  ours: OurMonths,
  last: NynabMonth | undefined,
): Pick<ImportReport, 'months' | 'categories'> {
  const { months, categoryId, paymentCategory, categoryName, rules, units, scale, problems } = w;
  const monthDiffs = months.flatMap((m) => {
    const mine = ours.get(monthOf(m.month));
    // New YNAB's rules are checked against the API's own figure, which `available` is too.
    const s = rules === 'nynab' ? units(m.to_be_budgeted) : onScreen(w, m);
    return mine && mine.available !== s
      ? [{ month: monthOf(m.month), source: s / scale, ours: mine.available / scale }]
      : [];
  });
  const diffsIn = (m: NynabMonth) =>
    m.categories.flatMap((k: NynabCategory) => {
      const id = categoryId.get(k.id) ?? paymentCategory.get(k.id);
      const mine = id && ours.get(monthOf(m.month))?.categories.get(id);
      const s = units(k.balance);
      return mine && mine.balance !== s
        ? [
            {
              month: monthOf(m.month),
              name: categoryName.get(k.id) ?? k.name,
              source: s / scale,
              ours: mine.balance / scale,
            },
          ]
        : [];
    });
  // YNAB 4's rules: the month shown. New YNAB's: every month, which must all match.
  const categoryDiffs = rules === 'nynab' ? months.flatMap(diffsIn) : last ? diffsIn(last) : [];
  if (rules === 'nynab' && (monthDiffs.length || categoryDiffs.length)) {
    const wrongMonths = new Set([...monthDiffs, ...categoryDiffs].map((d) => d.month));
    problems.push(
      `The budget’s numbers wouldn’t come out as YNAB has them in ${plural(wrongMonths.size, 'month')} (${[...wrongMonths].sort().join(', ')}).`,
    );
  }
  return { months: monthDiffs, categories: categoryDiffs };
}

/**
 * Whether what was budgeted is there: the checks of figures are of the months both have, so a month the budget lacks, or
 * another app's budget with no months worked out, would pass them unseen.
 */
function checkBudgeted(w: Conversion, ours: OurMonths): void {
  const { src, months, categoryId, paymentCategory, units, problems } = w;
  if (src.from && !months.length) problems.push(`None of the budget’s months would come out of ${src.from.app}.`);
  const lost = months.filter((m) => {
    const mine = ours.get(monthOf(m.month));
    return (
      !mine ||
      m.categories.some((k) => {
        const id = categoryId.get(k.id) ?? paymentCategory.get(k.id);
        return !!id && units(k.budgeted) !== (mine.categories.get(id)?.budgeted ?? 0);
      })
    );
  });
  if (lost.length)
    problems.push(
      `What was budgeted wouldn’t come across in ${plural(lost.length, 'month')} (${lost.map((m) => monthOf(m.month)).join(', ')}).`,
    );
}

/** One month walked. `gap`: what the budget's own figures leave unaccounted for; `unlike`: another app's figures aren't this budget's. */
type Walked = { walk: ReadyToAssignWalk; gap: number; unlike: boolean };

/**
 * Ready to Assign walked to Available to Budget. The budget's own figures must add up to its accounts' money as the
 * source has it (Available to Budget plus every category's money is what the budget accounts hold, in YNAB 4's
 * calculation); a month where they don't is refused. YNAB's own figures, against the same money, give what it keeps
 * out of Ready to Assign: its card debt.
 */
function walker(w: Conversion, ours: OurMonths): (m: NynabMonth) => Walked | null {
  const {
    src,
    accounts,
    transactions,
    internal,
    creditCards,
    readyToAssign,
    onBudget,
    categoryId,
    categoryName,
    units,
    scale,
  } = w;
  const entities = w.replica.entities;
  const uncategorizedSource = new Set(
    src.categories.filter((k) => k.category_group_id === internal?.id && k.name === 'Uncategorized').map((k) => k.id),
  );
  const debtAccounts = accounts.filter((a) => a.on_budget && !ACCOUNT_TYPES[typeOf(a)]?.asset);
  const sourceMoney = (month: string) =>
    transactions.reduce(
      (n, t) => (onBudget.get(t.account_id) && monthOf(t.date) <= month ? n + units(t.amount) : n),
      0,
    );
  const nameOfOurs = new Map([...categoryId].map(([k, id]) => [id, categoryName.get(k) ?? id]));
  return (m) => {
    const month = monthOf(m.month);
    const mine = ours.get(month);
    if (!mine) return null;
    const lines: (WalkLine & { units: number })[] = [];
    const add = (kind: WalkLine['kind'], n: number, name?: string) =>
      n && lines.push({ kind, units: n, amount: 0, ...(name && { name }) });
    let sourceTotal = 0;
    let cards = 0;
    let uncategorized = 0;
    const listed = new Set<string>();
    for (const k of m.categories) {
      if (readyToAssign.has(k.id)) continue;
      const s = units(k.balance);
      sourceTotal += s;
      const id = categoryId.get(k.id);
      if (id) listed.add(id);
      if (id) add('category', s - (mine.categories.get(id)?.balance ?? 0), categoryName.get(k.id) ?? k.name);
      else if (k.category_group_id === creditCards?.id) cards += s;
      else if (uncategorizedSource.has(k.id)) uncategorized += s;
      else add('source-only', s, k.name);
    }
    let preYnab = 0;
    for (const [id, c] of mine.categories) {
      if (id.startsWith(preYnabDebtCategoryId(''))) preYnab += c.balance;
      // A category of the budget's that YNAB's month doesn't list, holding money.
      else if (id !== UNCATEGORIZED && !listed.has(id))
        add('category', -c.balance, nameOfOurs.get(id) ?? String(entities.get(id)?.name ?? id));
    }
    add('card-payments', cards);
    add(
      'uncategorized',
      uncategorized + units(src.from?.uncategorized[month] ?? 0) - (mine.categories.get(UNCATEGORIZED)?.balance ?? 0),
    );
    add('held', units(src.from?.held[month] ?? 0));
    add('pre-ynab-debt', -preYnab);
    add('later-months', takenForLater(w, m));
    const money = sourceMoney(month);
    const keptOut = units(m.to_be_budgeted) + sourceTotal - money;
    // Actual doesn't keep card debt out of its To Budget.
    if (!src.from) add(debtAccounts.length ? 'card-debt' : 'source-gap', -keptOut);
    // What the budget's own figures leave unaccounted for: nothing, in YNAB 4's calculation over the source's money.
    // Income for next month is in neither figure until then.
    let unlike = false;
    const gap = mine.available + mine.totalCategoryBalance + mine.deferredIncomeFromThisMonth - money;
    // Another app's figures, but for what the lines name, must be this budget's.
    if (src.from) {
      const explained = lines.reduce((n, l) => n + l.units, 0);
      if (lines.some((l) => l.kind === 'category') || mine.available - units(m.to_be_budgeted) !== explained)
        unlike = true;
    }
    return {
      walk: {
        month,
        source: onScreen(w, m) / scale,
        ours: mine.available / scale,
        lines: lines.map(({ units: n, ...l }) => ({ ...l, amount: n / scale })),
      },
      gap,
      unlike,
    };
  };
}

/** The walks shown: the month shown and the next. Every month's sums must add up, or the import is refused. */
function checkWalks(w: Conversion, ours: OurMonths, last: NynabMonth | undefined): ReadyToAssignWalk[] {
  const { src, months, rules, app, problems } = w;
  // The walk explains YNAB 4's figures against YNAB's; under new YNAB's rules the figures are YNAB's own.
  const walked = rules === 'nynab' ? [] : months.map(walker(w, ours)).filter((x) => x !== null);
  const unbalanced = walked.filter((x) => x.gap !== 0);
  if (unbalanced.length)
    problems.push(
      `The budget’s figures don’t add up to the money in its accounts in ${plural(unbalanced.length, 'month')} (${unbalanced.map((x) => x.walk.month).join(', ')}).`,
    );
  const unlike = walked.filter((x) => x.unlike).map((x) => x.walk.month);
  if (unlike.length)
    problems.push(
      `The budget’s numbers wouldn’t come out as ${app} has them in ${plural(unlike.length, 'month')} (${unlike.sort().join(', ')}).`,
    );
  const shownFrom = src.from?.tracking ? -1 : last ? walked.findIndex((x) => x.walk.month === monthOf(last.month)) : -1;
  return shownFrom < 0 ? [] : walked.slice(shownFrom, shownFrom + 2).map((x) => x.walk);
}

export function checkConversion(w: Conversion): Pick<ImportReport, 'accounts' | 'months' | 'categories' | 'walks'> {
  const { src, months, digits, thisMonth, problems } = w;
  const numbers = computeBudget(w.replica.entities.values(), digits, thisMonth, w.rules);
  if (numbers.irregular.length)
    problems.push(
      `${plural(numbers.irregular.length, 'amount')} can’t be written in the currency's ${plural(digits, 'decimal place')}.`,
    );
  const accounts = checkAccounts(w, numbers);
  const ours: OurMonths = new Map(numbers.months.map((m) => [m.month, m]));
  const last = [...months].reverse().find((m) => monthOf(m.month) <= thisMonth);
  checkBudgeted(w, ours);
  const differ = checkMonths(w, ours, last);
  const walks = checkWalks(w, ours, last);
  // A tracking budget has no such figures to set beside these.
  return { accounts, ...(src.from?.tracking ? { months: [], categories: [] } : differ), walks };
}
