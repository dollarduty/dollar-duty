// A Dollar Duty plugin: what you pay for again and again, what it comes to in a year, and what went up in price.
// To use it, copy this file into ~/.dollar-duty/plugins and run: duty subscriptions
//
// A payment counts as a subscription when the same payee was paid at least three times, at even gaps (weekly, monthly,
// quarterly or yearly) and for about the same amount, and the next one isn't long overdue.

const EVERY = [
  { words: 'week', days: 7, slack: 1, perYear: 52 },
  { words: 'month', days: 30.4, slack: 4, perYear: 12 },
  { words: 'quarter', days: 91, slack: 8, perYear: 4 },
  { words: 'year', days: 365, slack: 15, perYear: 1 },
];
/** How far one payment may be from the usual one, as a part of it: a rise in price passes, a grocery bill doesn't. */
const SAME = 0.3;

const dayOf = (date) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;
const middle = (numbers) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

/** The subscription a payee's payments (oldest first) are, or null when they are none. */
function subscriptionIn(payments, today) {
  if (payments.length < 3) return null;
  const gaps = payments.slice(1).map((p, i) => dayOf(p.date) - dayOf(payments[i].date));
  const usual = middle(gaps);
  const every = EVERY.find((e) => Math.abs(usual - e.days) <= e.slack);
  if (!every || !gaps.every((g) => Math.abs(g - every.days) <= every.slack)) return null;
  const amounts = payments.map((p) => -p.amount);
  const typical = middle(amounts);
  if (!amounts.every((a) => Math.abs(a - typical) <= typical * SAME)) return null;
  const last = payments[payments.length - 1];
  if (dayOf(today) - dayOf(last.date) > every.days + every.slack * 2) return null;
  const amount = -last.amount;
  return {
    payee: last.payee,
    every: every.words,
    amount,
    perYear: amount * every.perYear,
    last: last.date,
    rose: amount > amounts[0] ? { from: amounts[0], since: payments.find((p) => -p.amount === amount).date } : null,
  };
}

export default {
  api: 1,
  name: 'subscriptions',
  commands: [
    {
      name: 'subscriptions',
      about: 'what you pay for again and again, its cost in a year, and what went up',
      inputs: { account: { from: 'option', option: 'account', shown: '--account <account>' } },
      run(budget, { account }) {
        const byPayee = new Map();
        for (const t of budget.ledger.transactions) {
          if (t.amount >= 0 || t.transferAccountId || !t.payee || (account && t.accountName !== account)) continue;
          byPayee.set(t.payee, [...(byPayee.get(t.payee) ?? []), t]);
        }
        const found = [...byPayee.values()]
          .map((payments) =>
            subscriptionIn(
              payments.sort((a, b) => a.date.localeCompare(b.date)),
              budget.today,
            ),
          )
          .filter(Boolean)
          .sort((a, b) => b.perYear - a.perYear);
        const perYear = found.reduce((sum, s) => sum + s.perYear, 0);
        const lines = found.map(
          (s) =>
            `  ${s.payee}: ${budget.money(s.amount)} a ${s.every}, ${budget.money(s.perYear)} a year${s.rose ? ` (was ${budget.money(s.rose.from)} until ${s.rose.since})` : ''}`,
        );
        return {
          summary: found.length
            ? [
                `${found.length} subscription${found.length === 1 ? '' : 's'}, ${budget.money(perYear)} a year:`,
                ...lines,
              ].join('\n')
            : 'No subscriptions found.',
          subscriptions: found,
          perYear,
        };
      },
    },
  ],
};
