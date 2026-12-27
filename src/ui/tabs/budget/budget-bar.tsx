// The Budget tab's bar: Edit and the filter, the month in the middle over the budget's name, and the "…" menu.
import type { ReactNode, Ref } from 'react';
import type { BudgetView } from '../../../engine/budget/session';
import type { Month } from '../../../engine/budget/model';
import { menuIcon as icon } from '../../kit';
import { FilterButton } from './budget-chrome';
import { MonthPicker } from './month-picker';
import { SyncStatus } from './sync-status';

export function BudgetBar({
  ref,
  view,
  month,
  months,
  dates,
  filtered,
  onEdit,
  onFilter,
  onMonth,
  actions,
}: {
  ref: Ref<HTMLElement>;
  view: BudgetView;
  /** The month on show, and the ones it can be changed to: none while the budget is first read. */
  month: string;
  months: Month[];
  dates: BudgetView['currency']['dates'];
  /** A filter other than All is on. */
  filtered: boolean;
  onEdit: () => void;
  onFilter: () => void;
  onMonth: (month: string) => void;
  actions: ReactNode;
}) {
  return (
    <header className="appbar budget-bar" ref={ref}>
      <div className="appbar-leading">
        <button type="button" className="ios-bar-button" aria-label="Edit" disabled={!view.loaded} onClick={onEdit}>
          {icon('M4 20h4L19 9l-4-4L4 16zM14 6l4 4')}
        </button>
        <FilterButton active={filtered} disabled={!view.loaded} onClick={onFilter} />
      </div>
      {/* The month is the bar's title, in the middle, and opens the month popover; the budget's name, and the sync's state when it has one to say, is a line under it. */}
      <div className="bar-month">
        <MonthPicker month={month} months={months} today={view.today} dates={dates} onPick={onMonth} />
        <div className="bar-caption" role="status">
          <span className="budget-name">{view.name}</span>
          <SyncStatus status={view.status} waiting={view.waiting} notSent={view.notSent} />
        </div>
      </div>
      <div className="appbar-actions">{actions}</div>
    </header>
  );
}
