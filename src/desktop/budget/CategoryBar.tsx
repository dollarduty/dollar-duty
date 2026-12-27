// The progress bar under a category's name, and the caption beside it.
import { Fragment, type ReactNode } from 'react';
import {
  type BarParts,
  barParts,
  barWeeks,
  barWords,
  type RowCaption,
  captionChunks,
  rowCaption,
} from '../../engine/budget/plan';
import type { Bills, Currency, CategoryMonth, TargetProgress } from '../../engine/budget/model';
import { useView } from '../data/context';
import { monthName } from '../model/months';
import { useAmountsHidden } from '../ui/amounts';

/**
 * A row's caption (engine rowCaption, captionChunks) in whole pieces: a figure that leads it, the words of what matters,
 * then what adds to it. Each piece shows whole or not at all, so a short row shows the figure alone, or nothing, never a
 * cut word ("Oversp…" said less than the red bar and pill). Its tooltip and the bar's say it whole.
 */
function RowCaptionText({ caption, amount }: { caption: RowCaption | null; amount: (n: number) => ReactNode }) {
  if (!caption) return null;
  const [main, more] = captionChunks(caption);
  const lead = typeof main[0] === 'number' ? main[0] : null;
  const words = (lead === null ? main : main.slice(1)).map((p, i) =>
    i === 0 && typeof p === 'string' ? p.trimStart() : p,
  );
  const pieces = [lead === null ? [] : [lead], words, more].filter((p) => p.length);
  return (
    <span className={`dd-bar-caption${caption.kind === 'overspent' ? ' over' : ''}`}>
      {pieces.map((piece, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a caption's pieces are a fixed sentence; their place is who they are
        <span key={i} className="dd-bar-caption-piece">
          {piece.map((p, j) =>
            // biome-ignore lint/suspicious/noArrayIndexKey: as above
            typeof p === 'number' ? <Fragment key={j}>{amount(p)}</Fragment> : p,
          )}
        </span>
      ))}
    </span>
  );
}

/**
 * A category's name with its bar under it (engine barParts, cut as new YNAB's is): striped what was spent, solid what
 * is left to spend, red past what there was money for, an outlined stretch for what a target still asks of this month and
 * bare track for what it asks of later months; yellow while the target falls short, green once it doesn't. A weekly
 * target's weeks are marked off along it. The caption beside the name says the row's news in words; the bar says the
 * whole of it in its tooltip and to a screen reader.
 */
export function WithBar({
  cell,
  target,
  bills,
  debt,
  month,
  children,
}: {
  cell: CategoryMonth;
  target?: TargetProgress;
  bills?: Bills;
  debt: boolean;
  month?: string;
  children: ReactNode;
}) {
  const { currency } = useView();
  const amount = (n: number) => <span className="money">{currency.format(n)}</span>;
  return (
    <div style={{ flex: 1, minWidth: 0, padding: '6px 0', display: 'flex', flexDirection: 'column' }}>
      {/* One line, always, as YNAB's: the name takes its whole width first, trimming with "…" only when it alone is wider
          than the line, and the caption takes what is left, in whole pieces (without this, both were cut, "Dining / G…
          Oversp…"). The name's tooltip, the Available pill's and the inspector still say each whole. */}
      <div className="dd-name-line">
        <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flex: '0 1 auto', minWidth: '5em' }}>
          {children}
        </div>
        {/* What new YNAB's row says: overspent, what a target still needs and by when, funded or on track, what was spent. */}
        <RowCaptionText caption={rowCaption(cell, target, currency, debt, bills)} amount={amount} />
      </div>
      {/* Overspending owed on a card (new YNAB's rules) in the pill's amber, as YNAB draws it, not red. */}
      <CategoryBar
        parts={barParts(cell, target, currency)}
        target={target}
        credit={cell[3] === 'credit'}
        currency={currency}
        month={month}
      />
    </div>
  );
}

function CategoryBar({
  parts: b,
  target,
  credit,
  currency,
  month,
}: {
  parts: BarParts;
  target?: TargetProgress;
  credit: boolean;
  currency: Currency;
  month?: string;
}) {
  // Hide Amounts blurs every .money; the bar's tooltip and spoken words are text, so they drop the figures themselves.
  const hidden = useAmountsHidden();
  const said = barWords(b, target, currency, hidden ? () => '•••' : (n) => currency.format(n));
  const words = month ? `${monthName(month, currency.dates)}: ${said}` : said;
  const pieces = (['spent', 'available', 'over', 'needed', 'later'] as const).filter((k) => currency.sign(b[k]) > 0);
  return (
    <span className={`dd-bar t-${b.tone}${credit ? ' credit' : ''}`} role="img" aria-label={words} title={words}>
      {pieces.map((k) => (
        <span key={k} className={`dd-bar-${k}`} style={{ flexGrow: b[k] }} />
      ))}
      {barWeeks(b).map((at) => (
        <span key={at} className="dd-bar-tick" style={{ insetInlineStart: `${at * 100}%` }} />
      ))}
    </span>
  );
}
