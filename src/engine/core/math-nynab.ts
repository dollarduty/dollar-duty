// The budget numbers as new YNAB works them out, from the same YNAB 4 entities, for a budget made on new YNAB's
// rules. The rules were found by testing against YNAB's own month figures (its API):
//
// - A negative category balance never carries: next month it starts at 0. Cash overspending comes out of Ready to
//   Assign then; credit overspending doesn't (it stays as card debt).
// - Card spending is funded from what the category holds after the month's cash activity, whatever the dates. The
//   funded part moves into the card's payment category; the rest is credit overspending.
// - A card's payment category is its Pre-YNAB Debt category (desktop's own per-account category). It gains funded card
//   spending, loses card refunds and every payment into the card. Below zero it is cash overspending, like any category.
// - Money a card holds (its running balance above zero, in date order, purchases before payments on the same day) is
//   cash: spending out of it is cash activity in its category, never funded, and a transfer out of it into another card
//   is a payment into that card. A transfer out of a card's debt moves no payment money; neither does a cash advance.
// - Ready to Assign is the money in the budget's non-card accounts (and any a card holds) less what the categories hold, credit overspending
//   counted as 0. So money that only changes a card (an inflow to income on it, its starting debt, a balance moved
//   between cards) reaches Ready to Assign only through the categories it touches.
// - A line of credit on budget is a card in all of this: YNAB gives it a payment category too.
// - No red arrow, no Income for next month: every overspending is handled the one way, all income counts the month it
//   comes in.
//
// Integer minor units throughout, as math.ts.

import type { Entity } from './entity';
import type { ActivityTrace, BudgetNumbers, CategoryMonth, MonthNumbers } from './numbers';
import { addMonths } from './months';
import {
  categoryBudgetId,
  DEFERRED_INCOME,
  IMMEDIATE_INCOME,
  isCardType,
  preYnabDebtCategoryId,
  SPLIT,
  UNCATEGORIZED,
} from './schema';

const monthOf = (date: string) => date.slice(0, 7);

/** A month's money movements, in minor units, before the month is worked out. */
interface Moves {
  /** Category → activity from non-card accounts (negative when spent). */
  cash: Map<string, number>;
  /** Category → card → activity on that card (negative when spent). */
  card: Map<string, Map<string, number>>;
  /** Card → money that arrived on it from another account (positive). */
  paid: Map<string, number>;
  /** Income into non-card accounts. */
  income: number;
  /** Income on cards: it changes no Ready to Assign (see the top), but YNAB's breakdown lists it with the rest. */
  cardIncome: number;
}

const emptyMoves = (): Moves => ({ cash: new Map(), card: new Map(), paid: new Map(), income: 0, cardIncome: 0 });
const add = (map: Map<string, number>, key: string, v: number) => map.set(key, (map.get(key) ?? 0) + v);

/**
 * The same output as computeBudget, worked out by new YNAB's rules. `available` is Ready to Assign before what later
 * months have assigned (as YNAB's API gives each month); `laterAssigned` is what YNAB's screen takes from it
 * for them: never more than the month has, so its Ready to Assign stops at zero.
 */
export function computeNynab(
  entities: Iterable<Entity>,
  _digits: number,
  through: string | undefined,
  base: BudgetNumbers,
  paise: (x: unknown, where: string) => number,
  trace?: ActivityTrace,
): BudgetNumbers {
  const live = [...entities].filter((e) => !e.isTombstone);
  const byType = (t: string) => live.filter((e) => e.entityType === t);
  const accounts = new Map(byType('account').map((a) => [a.entityId, a]));
  const onBudget = (id: unknown) => !!accounts.get(String(id))?.onBudget;
  const isCard = (id: unknown) => isCardType(accounts.get(String(id))?.accountType) && onBudget(id);
  const cards = [...accounts.keys()].filter(isCard);
  const paymentOf = new Map(cards.map((a) => [a, preYnabDebtCategoryId(a)]));
  const payments = new Set(paymentOf.values());

  const masters = new Set(
    byType('masterCategory')
      .filter((m) => (m.type ?? 'OUTFLOW') === 'OUTFLOW')
      .map((m) => m.entityId),
  );
  const outflow = new Set(
    byType('category')
      .filter((c) => masters.has(String(c.masterCategoryId)) && c.type !== 'INFLOW')
      .map((c) => c.entityId),
  );
  // Every card has a payment row, made in the file or not, so its money is always counted somewhere.
  const rows = [...new Set([...outflow, ...payments, UNCATEGORIZED])];

  const mcb = new Map<string, Entity>();
  for (const e of byType('monthlyCategoryBudget')) mcb.set(String(e.entityId), e);
  const monthIds = byType('monthlyBudget')
    .map((m) => String(m.month ?? '').slice(0, 7))
    .filter(Boolean)
    .sort();
  if (!monthIds.length) return base;

  const moves = new Map<string, Moves>();
  const movesOf = (m: string) => moves.get(m) ?? (moves.set(m, emptyMoves()).get(m) as Moves);
  /** Money not in the budget's accounts (off-budget, or none) counts as leaving or entering the budget. */
  /** `cash`: the part of a card's outflow that came out of money the card held (see the top). */
  const line = (
    transaction: string,
    month: string,
    accountId: string,
    amount: number,
    categoryId: string | null,
    target: unknown,
    cash = 0,
  ) => {
    const mv = movesOf(month);
    const card = isCard(accountId);
    const transfer = target != null && onBudget(target);
    if (transfer) {
      // Between two of the budget's accounts: no category. Cash arriving on a card pays it: from a cash account, or
      // from money another card held (counted on that card's side).
      if (card && amount > 0 && !isCard(target)) {
        add(mv.paid, accountId, amount);
        trace?.(month, paymentOf.get(accountId) as string, { transaction, amount: -amount });
      }
      if (card && amount < 0 && isCard(target) && cash) {
        add(mv.paid, String(target), cash);
        trace?.(month, paymentOf.get(String(target)) as string, { transaction, amount: -cash });
      }
      return;
    }
    if (categoryId === IMMEDIATE_INCOME || categoryId === DEFERRED_INCOME) {
      if (!card) mv.income += amount;
      else mv.cardIncome += amount;
      return;
    }
    // A card's own debt (its starting balance in its Pre-YNAB Debt category) is outside the budget.
    if (card && categoryId === paymentOf.get(accountId)) return;
    const row = categoryId && rows.includes(categoryId) ? categoryId : amount === 0 ? null : UNCATEGORIZED;
    if (!row) return;
    // The whole line is the category's activity, whatever of it was cash and whatever card spending (funded or not).
    trace?.(month, row, { transaction, amount });
    if (!card) {
      add(mv.cash, row, amount);
      return;
    }
    if (cash) add(mv.cash, row, -cash);
    if (amount + cash) {
      const byCard = mv.card.get(row) ?? (mv.card.set(row, new Map()).get(row) as Map<string, number>);
      add(byCard, accountId, amount + cash);
    }
  };

  // Cash in the budget's non-card accounts, month by month. A card's lines wait to be walked in date order.
  const cashIn = new Map<string, number>();
  type Line = [amount: number, categoryId: string | null, target: unknown];
  const onCards: { id: string; date: string; accountId: string; amount: number; lines: Line[] }[] = [];
  for (const t of byType('transaction')) {
    const date = typeof t.date === 'string' ? t.date : null;
    if (!date || !onBudget(t.accountId)) continue;
    const amount = paise(t.amount, `transaction ${t.entityId}`);
    const accountId = String(t.accountId);
    const lines: Line[] =
      t.categoryId === SPLIT
        ? ((t.subTransactions as Entity[] | undefined) ?? [])
            .filter((s) => !s.isTombstone)
            .map((s) => [
              paise(s.amount, `sub-transaction ${s.entityId}`),
              s.categoryId == null ? null : String(s.categoryId),
              s.targetAccountId,
            ])
        : [[amount, t.categoryId == null ? null : String(t.categoryId), t.targetAccountId]];
    if (isCard(accountId)) {
      onCards.push({ id: t.entityId, date, accountId, amount, lines });
      continue;
    }
    add(cashIn, monthOf(date), amount);
    for (const [a, c, target] of lines) line(t.entityId, monthOf(date), accountId, a, c, target);
  }
  // Each card's running balance, by date, a day's purchases before its payments (as YNAB counts a same-day pair).
  onCards.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.amount - b.amount));
  const cardBalance = new Map<string, number>();
  /** Month → card → its net change that month, for the money cards hold at each month's end. */
  const cardNet = new Map<string, Map<string, number>>();
  for (const t of onCards) {
    const net =
      cardNet.get(monthOf(t.date)) ??
      (cardNet.set(monthOf(t.date), new Map()).get(monthOf(t.date)) as Map<string, number>);
    add(net, t.accountId, t.amount);
    for (const [a, c, target] of t.lines) {
      const before = cardBalance.get(t.accountId) ?? 0;
      cardBalance.set(t.accountId, before + a);
      line(t.id, monthOf(t.date), t.accountId, a, c, target, a < 0 ? Math.min(-a, Math.max(before, 0)) : 0);
    }
  }

  const first = monthIds[0];
  const last = through && through > monthIds[monthIds.length - 1] ? through : monthIds[monthIds.length - 1];
  const budgetedIn = (m: string, c: string) => {
    const row = mcb.get(categoryBudgetId(m, c));
    return row ? paise(row.budgeted, categoryBudgetId(m, c)) : 0;
  };
  // Cash before the first month counts in the first; so does what cards held then.
  let cash = [...cashIn].filter(([m]) => m < first).reduce((n, [, v]) => n + v, 0);
  const onCard = new Map<string, number>();
  for (const [m, net] of cardNet) if (m < first) for (const [card, v] of net) add(onCard, card, v);
  const months: MonthNumbers[] = [];
  let prev: MonthNumbers | null = null;
  for (let m = first; m <= last; m = addMonths(m, 1)) {
    const mv = moves.get(m) ?? emptyMoves();
    cash += cashIn.get(m) ?? 0;
    for (const [card, v] of cardNet.get(m) ?? []) add(onCard, card, v);
    // Money a card holds at the month's end is the budget's cash too.
    const cardCash = [...onCard.values()].reduce((n, v) => n + Math.max(v, 0), 0);
    const balance = new Map<string, number>();
    const carry = new Map<string, number>();
    const budgeted = new Map<string, number>();
    for (const c of rows) {
      const prior = prev?.categories.get(c)?.balance ?? 0;
      carry.set(c, Math.max(prior, 0));
      budgeted.set(c, budgetedIn(m, c));
      balance.set(c, Math.max(prior, 0) + budgetedIn(m, c) + (mv.cash.get(c) ?? 0));
    }
    for (const [card, amount] of mv.paid) add(balance, paymentOf.get(card) as string, -amount);
    // Card activity, category by category, after the month's cash: what the category holds funds it.
    const creditOverspent = new Map<string, number>();
    // The same, card by card (account id), in the order the cards came.
    const creditOn = new Map<string, Map<string, number>>();
    const cardFunded = new Map<string, number>();
    for (const [c, byCard] of mv.card) {
      for (const [card, net] of byCard) {
        const pay = paymentOf.get(card) as string;
        const held = balance.get(c) ?? 0;
        if (net >= 0) {
          // A refund on a card returns the money to the category and takes it back from the card's payment.
          balance.set(c, held + net);
          add(balance, pay, -net);
          add(cardFunded, pay, -net);
          add(cardFunded, c, -net);
          if (net) trace?.(m, pay, { from: c, amount: -net });
          continue;
        }
        const funded = Math.min(-net, Math.max(held, 0));
        balance.set(c, held + net);
        add(balance, pay, funded);
        add(cardFunded, pay, funded);
        add(cardFunded, c, funded);
        if (funded) trace?.(m, pay, { from: c, amount: funded });
        add(creditOverspent, c, -net - funded);
        if (-net - funded > 0)
          add(creditOn.get(c) ?? (creditOn.set(c, new Map()).get(c) as Map<string, number>), card, -net - funded);
      }
    }

    const categories = new Map<string, CategoryMonth>();
    let totalBudgeted = 0;
    let totalSpent = 0;
    let totalCategoryBalance = 0;
    let totalCarriedOverspending = 0;
    let creditPart = 0;
    for (const c of rows) {
      const b = balance.get(c) ?? 0;
      const priorBalance = carry.get(c) ?? 0;
      const bud = budgeted.get(c) ?? 0;
      const credit = Math.min(creditOverspent.get(c) ?? 0, Math.max(-b, 0));
      // What of the credit part is on each card: the cards in turn, as far as the credit part goes.
      let left = credit;
      const cards: Record<string, number> = {};
      for (const [card, n] of creditOn.get(c) ?? []) {
        const part = Math.min(n, left);
        if (part > 0) cards[card] = part;
        left -= part;
      }
      categories.set(c, {
        budgeted: bud,
        spent: priorBalance + bud - b,
        priorBalance,
        balance: b,
        handling: 'AffectsBuffer',
        ...(credit ? { creditOverspent: credit, creditCards: cards } : {}),
        ...(cardFunded.get(c) ? { cardFunded: cardFunded.get(c) } : {}),
      });
      totalBudgeted += bud;
      totalSpent += priorBalance + bud - b;
      totalCategoryBalance += b;
      creditPart += credit;
      // Only cash overspending comes out of next month's Ready to Assign.
      if (b < 0) totalCarriedOverspending += b + credit;
    }
    const available = cash + cardCash - totalCategoryBalance - creditPart;
    const month: MonthNumbers = {
      month: m,
      supplementalIncome: mv.income,
      deferredIncomeFromPreviousMonth: 0,
      deferredIncomeFromThisMonth: 0,
      // What makes Available to Budget add up as desktop's lines show it: start + income − budgeted.
      startingBuffer: available - mv.income + totalBudgeted,
      totalBudgeted,
      totalSpent,
      totalCategoryBalance,
      totalCarriedOverspending,
      available,
      endingBuffer: available + totalCarriedOverspending,
      categories,
      laterAssigned: 0,
      cardIncome: mv.cardIncome,
    };
    months.push(month);
    prev = month;
  }
  // What later months have assigned, which YNAB's screen takes from each month's Ready to Assign, down to zero and no
  // further. (DD Eval's November: 7,231.00 left, 10,556.00 assigned later; its breakdown takes 7,231.00 and shows 0.00.)
  let later = 0;
  for (let i = months.length - 1; i >= 0; i--) {
    months[i].laterAssigned = Math.min(later, Math.max(0, months[i].available));
    later += months[i].totalBudgeted;
  }
  return { ...base, months };
}
