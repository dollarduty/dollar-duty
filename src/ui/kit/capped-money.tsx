// A figure in a row that, at the largest text sizes, can be narrower than the figure: an account's balance, a
// transaction's amount. Rather than be cut ("$297."), it draws no larger than the room its row leaves it, worked out
// from its length in characters (src/styles/money.css, .money-cap). Below that it keeps the size the text setting gives.
import type { CSSProperties } from 'react';

export function CappedMoney({ text }: { text: string }) {
  return (
    <span className="money money-cap" style={{ '--chars': String(text.length) } as CSSProperties}>
      {text}
    </span>
  );
}
