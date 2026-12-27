// A month's card, at the top of the month's own panel in the Budget table's header (CategoryTable's monthHead): the
// month's date block, Available to Budget as a big coloured figure (a click opens what it is made of, with Move and Cover
// under it) and the tools: Quick Budget (or Auto-Assign) with the month's note under it, both icons. Every figure is the engine's. Nothing on the card opens downward, so
// the rows under it never move.
import type { Month } from '../../engine/budget/model';
import { useView } from '../data/context';
import { monthName, shortMonthName } from '../model/months';
import { FutureWarning, MonthNote, ToBudget } from './MonthSummary';
import { QuickBudget } from './QuickBudget';

/** `inspected`: the month the inspector reads, marked with an accent cap when more than one month is shown. `warning`: the future month below zero, when this card's Ready to Assign warns about it. */
export function MonthCard({
  month,
  inspected,
  warning,
  onShowMonth,
}: {
  month: Month;
  inspected: boolean;
  warning?: Month;
  onShowMonth?: (month: string) => void;
}) {
  const { currency } = useView();
  const named = monthName(month.month, currency.dates);
  return (
    <section
      className="dd-month-card"
      data-month={month.month}
      data-inspected={inspected || undefined}
      aria-label={named}
    >
      <div className="dd-month-card-top">
        {/* The date block: what the strip above says too, so a screen reader hears it once, from the card's name. */}
        <div className="dd-month-date" aria-hidden="true">
          <strong>{shortMonthName(month.month, currency.dates).toLocaleUpperCase(currency.dates)}</strong>
          <span>{month.month.slice(0, 4)}</span>
        </div>
        <div className="dd-month-hero">
          <ToBudget month={month} look="figure" />
        </div>
        <div className="dd-month-tools">
          <QuickBudget month={month} compact />
          <MonthNote month={month} />
        </div>
      </div>
      {warning && onShowMonth && (
        <div className="dd-future-warning-row">
          <FutureWarning month={warning} onShow={onShowMonth} />
        </div>
      )}
    </section>
  );
}
