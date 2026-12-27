// New YNAB's inspector card for a card's (or line of credit's) payment category: how the shown month took what was owed
// to what is owed, what is set aside to pay it, what is still to assign, and Record payment.
import type { Month } from '../../engine/budget/model';
import { useOpenBudget, useView } from '../data/context';
import { cellOf } from '../model/budget-grid';
import { cardMonth, shortToPayOff } from '../model/card-month';
import { askPayment } from '../model/start-payment';
import { Button, Text } from '../kit';
import { Money } from '../ui/Money';
import { navigate } from '../ui/router';
import { CardTitle, Line } from './insp-parts';

export function CardPanel({ month, categoryId, cardId }: { month: Month; categoryId: string; cardId: string }) {
  const view = useView();
  const open = useOpenBudget();
  const card = view.accounts.find((a) => a.id === cardId);
  if (!card) return null;
  // The view lists an account's newest rows only; a month's balances need every one.
  const rows = card.more
    ? [...card.transactions, ...open.olderRows(card.id, null, Number.POSITIVE_INFINITY).rows]
    : card.transactions;
  const { prior, spending, payments, current } = cardMonth(
    rows,
    [...view.accounts, ...view.hiddenAccounts],
    month.month,
    view.currency.digits,
  );
  const [, , available] = cellOf(month, categoryId);
  const short = shortToPayOff(
    categoryId,
    month.categories[categoryId],
    month.targets?.[categoryId],
    view.accounts,
    month.month,
    view.today,
    view.currency,
  );
  return (
    <section className="dd-insp-card" aria-label="Payment">
      <CardTitle icon="card">Payment</CardTitle>
      <Line label="Prior balance" amount={prior} />
      <Line label="Spending" amount={spending} />
      <Line label="Payments" amount={payments} />
      <Line label="Current balance" amount={current} strong />
      <Line label="Available for payment" amount={available} />
      {short > 0 && (
        <Text className="dd-insp-names">
          You need to assign <Money amount={short} symbol /> more to pay off this balance
        </Text>
      )}
      <div className="dd-insp-actions">
        <Button
          onPress={() => {
            askPayment(cardId);
            navigate({ page: 'accounts', accountId: cardId });
          }}
        >
          Record payment
        </Button>
      </div>
    </section>
  );
}
