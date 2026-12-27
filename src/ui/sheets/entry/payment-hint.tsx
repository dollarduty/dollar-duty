// Under a card payment's amount (Record Payment): what is set aside and what the card owes, each a tap away from being the
// amount, then what there is to know, as on desktop (desktop/accounts/PaymentHint.tsx).
import { CARD_PAYMENT_WORDS as WORDS, type CardPayment, paymentNote } from '../../../engine/budget/plan';
import type { Currency } from '../../../engine/budget/model';

export function PaymentHint({
  payment,
  amount,
  currency,
  onPick,
}: {
  payment: CardPayment;
  amount: number | null;
  currency: Currency;
  onPick: (amount: number) => void;
}) {
  const note = paymentNote(payment, amount, currency);
  // A figure of nothing is still said (it is why the amount is blank), but isn't one to tap.
  const figure = (label: string, n: number) => {
    const words = (
      <>
        {label} <bdi className="money">{currency.format(n)}</bdi>
      </>
    );
    return n > 0 ? (
      <button type="button" className="pay-pick" onClick={() => onPick(n)}>
        {words}
      </button>
    ) : (
      <span className="pay-pick">{words}</span>
    );
  };
  return (
    <div className="pay-hint">
      <div>
        {payment.setAside !== null && figure(WORDS.setAside, payment.setAside)}
        {figure(WORDS.owed, payment.owed)}
      </div>
      {note && <p role="status">{note}</p>}
    </div>
  );
}
