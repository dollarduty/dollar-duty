// Years of made-up history for the demo budget ("?demo&rows=100000"), so a long register can be felt on a phone and
// measured. Seeded, so the same count always gives the same budget. The rows are shaped as
// desktop writes them: transfers in pairs, splits with their lines, older ones reconciled, a few uncleared ones left
// behind long ago as people do.
import { SPLIT, transferPartnerId, transferPayeeId } from '../../engine/budget/model';

/** mulberry32: a small seeded generator. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ACCOUNTS: [name: string, type: string, onBudget: boolean][] = [
  ['HDFC Savings', 'Savings', true],
  ['ICICI Checking', 'Checking', true],
  ['Amex', 'CreditCard', true],
  ['HDFC Regalia', 'CreditCard', true],
  ['Axis Ace', 'CreditCard', true],
  ['Wallet', 'Cash', true],
  ['Paytm', 'Cash', true],
  ['Mutual Funds', 'InvestmentAccount', false],
];

/** The days the history spans: about six transactions a day, at least two months and at most fifteen years. */
const spanDays = (rows: number) => Math.min(15 * 365, Math.max(60, Math.round(rows / 6)));

/**
 * `rows` transactions (a transfer counts both its sides) ending `today` ("yyyy-mm-dd"), in accounts and payees of their
 * own, spending in `categories`, with `income` for inflows. Items have no entityVersion: the caller stamps them.
 */
export function demoHistory(
  rows: number,
  today: string,
  categories: string[],
  income: string,
): Record<string, unknown>[] {
  const r = rng(rows);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const money = (max: number) => -Math.round((1 + r() * r() * max) * 100) / 100;
  const accounts = ACCOUNTS.map(([accountName, accountType, onBudget], i) => ({
    entityType: 'account',
    entityId: `HIST-A${i}`,
    accountName,
    accountType,
    onBudget,
    sortableIndex: 10 + i,
    hidden: false,
  }));
  const payees = Array.from({ length: 400 }, (_, i) => ({
    entityType: 'payee',
    entityId: `HIST-P${i}`,
    name: `Shop ${i + 1}`,
    enabled: true,
    autoFillCategoryId: pick(categories),
  }));
  const transferPayees = accounts.map((a) => ({
    entityType: 'payee',
    entityId: transferPayeeId(a.entityId),
    name: `Transfer : ${a.accountName}`,
    enabled: true,
    targetAccountId: a.entityId,
  }));
  const onBudget = accounts.filter((a) => a.onBudget);
  const span = spanDays(rows);
  const end = Date.parse(`${today}T00:00:00Z`);
  const items: Record<string, unknown>[] = [...accounts, ...payees, ...transferPayees];
  let n = 0;
  for (let made = 0; made < rows; ) {
    // Days spread evenly back from today; within a day the order is whatever desktop's index makes of the ids.
    const ago = Math.floor(((rows - made) / rows) * span);
    const date = new Date(end - ago * 86_400_000).toISOString().slice(0, 10);
    // Recent rows mostly uncleared, older ones reconciled; one in two hundred older ones left uncleared and forgotten.
    const cleared =
      ago < 3
        ? r() < 0.7
          ? 'Uncleared'
          : 'Cleared'
        : ago < 45
          ? r() < 0.1
            ? 'Uncleared'
            : 'Cleared'
          : r() < 0.005
            ? 'Uncleared'
            : 'Reconciled';
    const base = {
      entityType: 'transaction',
      date,
      cleared,
      accepted: true,
      memo: r() < 0.2 ? `note ${n}` : null,
      flag: r() < 0.03 ? pick(['Red', 'Orange', 'Green']) : null,
      checkNumber: null,
      isTombstone: false,
    };
    const id = `HIST-T${n++}`;
    const kind = r();
    if (kind < 0.05 && made + 2 <= rows) {
      const [from, to] = [pick(onBudget), pick(accounts)];
      if (from === to) continue;
      const amount = money(50_000);
      items.push({
        ...base,
        entityId: id,
        accountId: from.entityId,
        amount,
        payeeId: transferPayeeId(to.entityId),
        categoryId: to.onBudget ? null : pick(categories),
        targetAccountId: to.entityId,
        transferTransactionId: transferPartnerId(id),
      });
      items.push({
        ...base,
        entityId: transferPartnerId(id),
        accountId: to.entityId,
        amount: -amount,
        payeeId: transferPayeeId(from.entityId),
        categoryId: null,
        targetAccountId: from.entityId,
        transferTransactionId: id,
        memo: null,
        flag: null,
      });
      made += 2;
    } else if (kind < 0.08) {
      const lines = Array.from({ length: 2 + Math.floor(r() * 3) }, (_, i) => ({
        entityType: 'subTransaction',
        entityId: `${id}/${i}`,
        parentTransactionId: id,
        amount: money(3000),
        categoryId: pick(categories),
        memo: null,
        targetAccountId: null,
        transferTransactionId: null,
        checkNumber: null,
        isTombstone: false,
      }));
      const amount = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
      items.push({
        ...base,
        entityId: id,
        accountId: pick(onBudget).entityId,
        amount,
        payeeId: pick(payees).entityId,
        categoryId: SPLIT,
        targetAccountId: null,
        transferTransactionId: null,
        subTransactions: lines,
      });
      made++;
    } else if (kind < 0.12) {
      items.push({
        ...base,
        entityId: id,
        accountId: accounts[0].entityId,
        amount: -money(200_000),
        payeeId: pick(payees).entityId,
        categoryId: income,
        targetAccountId: null,
        transferTransactionId: null,
      });
      made++;
    } else {
      items.push({
        ...base,
        entityId: id,
        accountId: pick(onBudget).entityId,
        amount: money(4000),
        payeeId: pick(payees).entityId,
        categoryId: pick(categories),
        targetAccountId: null,
        transferTransactionId: null,
      });
      made++;
    }
  }
  return items;
}
