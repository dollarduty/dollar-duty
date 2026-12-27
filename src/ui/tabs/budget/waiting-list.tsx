// The budget's rows with no figures yet: while it is read, drawn with Hide Amounts on so that no figure shows, and a bar in
// each one's place (pending.css).
import type { ComponentProps } from 'react';
import type { BudgetPrefs } from './budget-view';
import { BudgetPager } from './pager';

export function WaitingList({
  prefs,
  collapsed,
  view,
  month,
  className = '',
}: {
  prefs: BudgetPrefs;
  collapsed: Set<string>;
  view: ComponentProps<typeof BudgetPager>['view'];
  month: string;
  className?: string;
}) {
  return (
    <div className={`tab-scroller figures-pending${className && ` ${className}`}`} inert aria-hidden="true">
      <BudgetPager
        prefs={{ ...prefs, hideAmounts: true }}
        collapsed={collapsed}
        onToggle={() => {}}
        preview
        view={view}
        month={month}
        onChange={() => undefined}
        onSheet={() => {}}
      />
    </div>
  );
}
