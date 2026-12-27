// A category's Activity figure opens what makes it up in place, over the budget, as new YNAB's activity popover does:
// the transactions the budget's math counted in the category that month (a split by its lines in this category alone),
// newest first, and on new YNAB's rules the card spending each category moved into a card's payment category. The
// figures are the engine's (OpenBudget.activity), so they add up to the Activity figure itself. "Show in All accounts"
// opens the category's search on the accounts page, as the figure did before; ⌘-click on the figure opens it in a new tab.
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { useOpenBudget, useView } from '../data/context';
import { newestFirst } from '../model/activity';
import { dateFormat, monthName } from '../model/months';
import { hrefFor, navigate } from '../ui/router';
import { Money } from '../ui/Money';
import { Button, DialogHeading, Popover, PopoverDialog } from '../kit';

/** "13 Nov", in the budget's date order, read as the calendar day it names. */
function dayName(date: string, dates: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return dateFormat(dates.replace('_', '-'), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    Date.UTC(y, m - 1, d),
  );
}

// Made once, not for every cell on every redraw.
const figureLink = css({
  color: 'inherit',
  textDecoration: 'none',
  cursor: 'pointer',
  ':hover': { textDecoration: 'underline' },
  ':focus-visible': { outline: 'none', boxShadow: 'inset 0 0 0 2px var(--d-focus)' },
});

export function ActivityPopover({
  month,
  categoryId,
  name,
  amount,
  children,
}: {
  month: string;
  categoryId: string;
  name: string;
  amount: number;
  children: ReactNode;
}) {
  const open = useOpenBudget();
  const { currency } = useView();
  const trigger = useRef<HTMLAnchorElement>(null);
  const [shown, setShown] = useState(false);
  const named = monthName(month, currency.dates);
  const showInAccounts = () => {
    setShown(false);
    navigate({
      page: 'accounts',
      accountId: 'all',
      search: open.categorySearch(categoryId),
      months: { from: month, to: month },
    });
  };
  return (
    <>
      <a
        ref={trigger}
        // The category's own transactions, as Show in All accounts opens them, so ⌘-click or a new tab finds the same list
        // (without this, the address had the month alone, and a new tab listed every category's).
        href={hrefFor({
          page: 'accounts',
          accountId: 'all',
          search: open.categorySearch(categoryId),
          months: { from: month, to: month },
        })}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          setShown(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={shown}
        // Named by its figure, then what it opens (WCAG 2.5.3 Label in Name): "-₹59.99, Internet activity, March 2026".
        aria-label={`${currency.format(currency.sign(amount) === 0 ? 0 : amount)}, ${name} activity, ${named}`}
        className={figureLink}
      >
        {children}
      </a>
      {shown && (
        <Popover
          triggerRef={trigger}
          isOpen
          onOpenChange={(o) => !o && setShown(false)}
          placement="bottom"
          className="dd-activity"
        >
          <PopoverDialog aria-labelledby="dd-activity-title" className="dd-activity-body">
            <ActivityList month={month} categoryId={categoryId} name={name} named={named} onShowAll={showInAccounts} />
          </PopoverDialog>
        </Popover>
      )}
    </>
  );
}

/** Drawn only while open: the search reads the whole budget, so it is made on the click, not for every cell. */
function ActivityList({
  month,
  categoryId,
  name,
  named,
  onShowAll,
}: {
  month: string;
  categoryId: string;
  name: string;
  named: string;
  onShowAll: () => void;
}) {
  const open = useOpenBudget();
  const view = useView();
  const { currency } = view;
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when the budget changes (view), as the register is
  const found = useMemo(() => open.activity(categoryId, month), [open, view, categoryId, month]);
  const rows = newestFirst(found.rows);
  const count = rows.length + found.moved.length;
  return (
    <>
      <header className="dd-activity-head">
        <DialogHeading id="dd-activity-title" slot="title">
          {name}
        </DialogHeading>
        <span>{named}</span>
      </header>
      {count === 0 ? (
        <p className="dd-activity-empty">
          No activity in {name} in {named}.
        </p>
      ) : (
        <ul className="dd-activity-rows">
          {rows.map((t) => (
            <li key={t.id}>
              <span className="when">{dayName(t.date, currency.dates)}</span>
              <span className="who">
                <b>{t.payee || 'No payee'}</b>
                <small>{[t.accountName, t.split ? 'Split' : '', t.memo].filter(Boolean).join(' · ')}</small>
              </span>
              <Money amount={found.amounts[t.id] ?? t.amount} symbol />
            </li>
          ))}
          {found.moved.map((m) => (
            <li key={m.categoryId}>
              <span className="when" />
              <span className="who">
                <b>{m.name}</b>
                <small>{m.amount < 0 ? 'Card refunds returned' : 'Card spending funded'}</small>
              </span>
              <Money amount={m.amount} symbol />
            </li>
          ))}
        </ul>
      )}
      <footer className="dd-activity-foot">
        <span>
          {/* With card funding listed, the total is more than the transactions' own sum: name it as the column does. */}
          {found.moved.length > 0 ? 'Activity' : rows.length === 1 ? '1 transaction' : `${rows.length} transactions`}
          {count > 0 && (
            <>
              {' · '}
              <Money amount={found.total} symbol />
            </>
          )}
        </span>
        <Button variant="bare" onPress={onShowAll}>
          Show in All accounts
        </Button>
      </footer>
    </>
  );
}
