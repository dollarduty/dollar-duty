// Under a card's payment (Record payment): what is set aside and what the card owes, each a press away from being the
// amount, and one line more only when there is something to know (paymentNote).
import { CARD_PAYMENT_WORDS as WORDS, type CardPayment, paymentNote } from '../../engine/budget/plan';
import { useView } from '../data/context';
import { Button } from '../kit';
import { Money } from '../ui/Money';

export function PaymentHint({
  payment,
  amount,
  onPick,
}: {
  payment: CardPayment;
  amount: number | null;
  onPick: (amount: number) => void;
}) {
  const { currency } = useView();
  const note = paymentNote(payment, amount, currency);
  // A figure of nothing is still said (it is why the amount is blank), but isn't one to press.
  const figure = (label: string, n: number) => {
    const words = (
      <>
        {label} <Money amount={n} symbol />
      </>
    );
    return n > 0 ? (
      <Button variant="bare" className="dd-pay-pick" onPress={() => onPick(n)}>
        {words}
      </Button>
    ) : (
      <span>{words}</span>
    );
  };
  return (
    <div className="dd-pay-hint">
      {payment.setAside !== null && figure(WORDS.setAside, payment.setAside)}
      {figure(WORDS.owed, payment.owed)}
      {note && <span role="status">{note}</span>}
    </div>
  );
}
