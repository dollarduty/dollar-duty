// An amount as the budget's currency writes it (Currency.plain or .format), in tabular figures: Actual's CellValue
// type="financial". The engine rounds; this only draws. `colored` draws a negative amount red, as Actual's tables do.
import { type CSSProperties, memo } from 'react';
import { useCurrency } from '../data/context';

export const Money = memo(function Money({
  amount,
  style,
  colored,
  symbol,
  zero,
}: {
  amount: number;
  style?: CSSProperties;
  colored?: boolean;
  symbol?: boolean;
  zero?: 'subdued';
}) {
  const currency = useCurrency();
  const sign = currency.sign(amount);
  const faded = zero === 'subdued' && sign === 0;
  const red = colored && sign < 0;
  const color = red ? 'var(--d-neg-text)' : faded ? 'var(--d-zero-text)' : undefined;
  return (
    // .neg: in dark a red figure sits on the red pill's fill (budget.css), so it never reads as the coral accent.
    <span
      className={red ? 'money neg' : 'money'}
      style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', ...(color && { color }), ...style }}
    >
      {/* A subdued zero is faded in colour only, at the figures' own weight, as YNAB draws its zeros. */}
      {/* Zero as the currency rounds it is drawn unsigned: negating 0 must not show "-0.00". */}
      {symbol ? currency.format(sign === 0 ? 0 : amount) : currency.plain(sign === 0 ? 0 : amount)}
    </span>
  );
});
