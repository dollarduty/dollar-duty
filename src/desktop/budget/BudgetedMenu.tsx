// Actual's BudgetMenu (budget/envelope/BudgetMenu): the chevron at the left of a budgeted cell, shown on hover, opens
// what the cell can be set to; F2 on the figure opens it as YNAB 4's does (its AutoSuggest). The amounts are desktop's quick budget for the one category (engine/edit's cellFills, which the phone's number pad offers too).
import { useRef, useState } from 'react';
import { css } from '@emotion/css';
import { useChange, useView } from '../data/context';
import { autoAssignFills, budgetTo, cellFills } from '../../engine/edit';
import { Icon, Menu, Popover } from '../kit';

// Made once, not for every cell on every redraw.
const chevron = css({
  all: 'unset',
  position: 'absolute',
  // 24px wide (WCAG 2.5.8 target size), the chevron where it was: 11px into the cell, at its start (mirrored
  // right to left, beside the clock, which is at the start too).
  insetInlineStart: -1,
  top: 0,
  bottom: 0,
  display: 'flex',
  alignItems: 'center',
  padding: '0 7px',
  cursor: 'pointer',
  color: 'var(--d-accent)',
  // Shown on the cell's hover, as Actual's chevron is, and while its menu is open.
  opacity: 0,
  '[data-budgeted]:hover > &, &[aria-expanded="true"], &:focus-visible': { opacity: 1 },
});

export function BudgetedMenu({ month, categoryId, name }: { month: string; categoryId: string; name: string }) {
  const view = useView();
  const change = useChange();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Worked out when the menu opens: the averages read every month.
  // With a target that falls short this month, what meets it comes first (new YNAB's Auto-Assign "Underfunded").
  // On new YNAB's rules, new YNAB's Auto-Assign for the one category, as its inspector lists it.
  const fills = !open
    ? []
    : view.rules === 'nynab'
      ? autoAssignFills(view, month, categoryId)
      : cellFills(
          view.months,
          month,
          categoryId,
          view.today,
          view.currency,
          view.months.find((m) => m.month === month)?.targets?.[categoryId],
        );
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={`${name} budget menu, ${month}`}
        aria-haspopup="menu"
        aria-expanded={open}
        // F2 on the cell's figure opens it too, as YNAB 4's AutoSuggest (CategoryTable.tsx openFills).
        data-budgeted-menu=""
        onClick={() => setOpen(true)}
        className={chevron}
      >
        <Icon name="chevron-down" size={10} />
      </button>
      <Popover
        triggerRef={trigger}
        isOpen={open}
        onOpenChange={setOpen}
        placement="bottom start"
        style={{ minWidth: 280 }}
      >
        <Menu
          label="Fill in"
          items={
            fills.length
              ? fills.map((f) => ({ name: f.kind, text: f.label, figure: view.currency.plain(f.amount) }))
              : [{ name: 'none', text: 'Nothing to fill in', disabled: true }]
          }
          onMenuSelect={(kind) => {
            const fill = fills.find((f) => f.kind === kind);
            const c =
              fill &&
              budgetTo(
                fill.amount,
                view.months.find((m) => m.month === month)?.categories[categoryId]?.[0] ?? 0,
                month,
                categoryId,
                view.currency,
              );
            if (c) change(c);
            setOpen(false);
          }}
        />
      </Popover>
    </>
  );
}
