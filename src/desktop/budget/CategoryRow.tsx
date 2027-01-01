// A category's row: its name with its bar, and each month's Assigned, Activity and Available.
import { memo, useEffect } from 'react';
import { type Category, type Month, MONEY_WORDS, toBudgetWord } from '../../engine/budget/model';
import { cellOf } from '../../engine/budget/totals';
import { useView } from '../data/context';
import { openedMonth } from '../model/budget-grid';
import { useChanged } from '../ui/changed';
import { Money } from '../ui/Money';
import { ActivityPopover } from './ActivityPopover';
import { BalanceMenu } from './BalanceMenu';
import { BudgetedMenu } from './BudgetedMenu';
import { MovesMark } from './RecentMoves';
import { dragProps, useDrop } from './drag';
import { CategoryName } from './CategoryNames';
import { useInspect } from './Inspector';
import { pillTip } from '../model/pill';
import { BalancePill } from './BalancePill';
import { BudgetedCell } from './BudgetedCell';
import { WithBar } from './CategoryBar';
import { CategoryPick, pickRow, setPickAnchor } from './PickBoxes';
import { landed, sayInBudget } from './say';
import { cellText, nameBox, pickedBox } from './table-look';

/** Drawn again only when its own category, its pick or the months change, not for every pick or fold on the page. */
export const CategoryRow = memo(function CategoryRow({
  category,
  picked,
  month,
  debt = false,
  hidden = false,
  months,
  bars = false,
  fresh = false,
}: {
  category: Category;
  picked: boolean;
  /** The month the inspector reads. */
  month?: string;
  debt?: boolean;
  hidden?: boolean;
  months: Month[];
  bars?: boolean;
  fresh?: boolean;
}) {
  const drop = useDrop({ category: category.id });
  const { select, pick } = useInspect();
  const pickFrom = (from: Element, shift: boolean) => pickRow(pick, category.id, picked, from, shift);
  const name = <CategoryName category={category} debt={debt} hidden={hidden} />;
  const barMonth = months.find((m) => m.month === month) ?? months[0];
  return (
    <tr
      data-budget-row={hidden ? undefined : ''}
      data-category-row={category.id}
      data-fresh={fresh || undefined}
      data-selected={picked || undefined}
      {...(hidden ? {} : drop)}
      className="dd-cat"
      // Activity and Available pick the row too, beside their figures; a popover's clicks bubble here but are not in the row.
      onClick={(e) => {
        const at = e.target as HTMLElement;
        if (!e.currentTarget.contains(at) || !at.closest('td.num:not(.m-start)') || at.closest('a,button')) return;
        if (e.shiftKey) return pickFrom(e.currentTarget, true);
        if (e.metaKey || e.ctrlKey) return pickFrom(e.currentTarget, false);
        setPickAnchor(e.currentTarget, category.id);
        select(category.id, 'available');
      }}
    >
      {/* A click here picks the category and opens the inspector on it. On the name it also opens the name's card; beside
          the name, its Budgeted figure to type in, as YNAB's does. ⌘ or Shift with it adds it to those picked, as its box
          does. A right-click opens the name's card. */}
      {/* The keyboard's ways are the checkbox, the Budgeted figure and the name */}
      <th
        scope="row"
        className="dd-name"
        // The row's head, named by the category alone: a screen reader says "Pet Care" moving along its figures.
        aria-label={category.name}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('button,input,label,[role="menu"],[role="dialog"]')) return;
          if (e.shiftKey) return pickFrom(e.currentTarget, true);
          if (e.metaKey || e.ctrlKey) return pickFrom(e.currentTarget, false);
          setPickAnchor(e.currentTarget, category.id);
          select(category.id, 'name');
          // The name itself opens its own card (CategoryNames EditName), so no figure opens under it.
          const onName = (e.target as HTMLElement).closest('[data-name-edit]');
          if (!hidden && !onName) openBudgeted(e.currentTarget.parentElement, month);
        }}
        onContextMenu={(e) => {
          const edit = e.currentTarget.querySelector<HTMLElement>('[data-name-edit]');
          if (!edit || (e.target as HTMLElement).closest('input,[role="dialog"]')) return;
          e.preventDefault();
          edit.click();
        }}
      >
        <div
          data-name-row=""
          {...dragProps(hidden ? null : { category: category.id })}
          className={`${nameBox} ${pickedBox}`}
        >
          <span className="dd-pick-slot">
            <CategoryPick id={category.id} name={category.name} picked={picked} />
          </span>
          {/* With several months shown, the bar is the chosen month's (the one whose card wears the accent cap), and its
              tooltip names that month. */}
          {bars && barMonth ? (
            <WithBar
              cell={cellOf(barMonth, category.id)}
              target={barMonth.targets?.[category.id]}
              bills={barMonth.bills?.[category.id]}
              debt={debt}
              month={months.length > 1 ? barMonth.month : undefined}
            >
              {name}
            </WithBar>
          ) : (
            name
          )}
        </div>
      </th>
      {/* By place, not by month: a step to another month redraws the cells' figures, where taking every one down and putting
          it up again was most of the step. What is open or being typed in a cell is its month's alone (CategoryMonthCells, BalanceMenu). */}
      {months.map((m, i) => {
        const Cells = hidden ? HiddenMonthCells : CategoryMonthCells;
        // biome-ignore lint/suspicious/noArrayIndexKey: a column's place in the row is who it is
        return <Cells key={i} month={m} category={category} />;
      })}
    </tr>
  );
});

function CategoryMonthCells({ month, category }: { month: Month; category: Category }) {
  const cell = cellOf(month, category.id);
  const [budgeted, activity, available, overspending] = cell;
  const waiting = month.waiting.includes(category.id);
  const { currency, rules } = useView();
  const changed = useChanged(available, `${month.month} ${category.id}`);
  // Once a typed figure lands, a screen reader hears what it did: the row's Assigned and Available, and what is left to
  // assign (YNAB's says nothing; its reader has to go and find them). Said from the page's status region (sayInBudget).
  useEffect(() => {
    if (!landed(`${month.month} ${category.id}`)) return;
    const fig = (n: number) => currency.format(currency.sign(n) === 0 ? 0 : n);
    const words = MONEY_WORDS[rules ?? 'ynab4'];
    const left = month.availableToBudget;
    sayInBudget(
      `${category.name}: ${words.budgeted} ${fig(budgeted)}, Available ${fig(available)}. ${toBudgetWord(rules, currency.sign(left) < 0)} ${fig(left)}.`,
    );
  }, [budgeted, available, month.availableToBudget, month.month, category, currency, rules]);
  return (
    <>
      <td className="num m-start">
        {/* Made afresh for each month, so a figure half typed or a menu left open never carries over to another month. */}
        <div key={month.month} data-budgeted="" style={{ position: 'relative', display: 'grid', minWidth: 0 }}>
          <BudgetedMenu month={month.month} categoryId={category.id} name={category.name} />
          <MovesMark month={month.month} categoryId={category.id} name={category.name} />
          <BudgetedCell
            month={month.month}
            categoryId={category.id}
            name={category.name}
            budgeted={budgeted}
            waiting={waiting}
          />
        </div>
      </td>
      <td className="num">
        <ActivityPopover
          key={month.month}
          month={month.month}
          categoryId={category.id}
          name={category.name}
          amount={activity}
        >
          <Money amount={activity} style={{ ...cellText, lineHeight: '24px' }} symbol zero="subdued" />
        </ActivityPopover>
      </td>
      <td className="num m-end">
        <BalanceMenu
          month={month}
          category={category}
          cell={cell}
          tip={pillTip(
            currency,
            available,
            overspending === 'carry',
            overspending === 'credit',
            month.targets?.[category.id],
            false,
            month.cardShort?.[category.id],
            month.bills?.[category.id],
          )}
        >
          <BalancePill
            available={available}
            carry={overspending === 'carry'}
            credit={overspending === 'credit'}
            target={month.targets?.[category.id]}
            cardShort={month.cardShort?.[category.id]}
            bills={month.bills?.[category.id]}
            titled={false}
            changed={changed}
          />
        </BalanceMenu>
      </td>
    </>
  );
}

function HiddenMonthCells({ month, category }: { month: Month; category: Category }) {
  const [budgeted, activity, available, overspending] = cellOf(month, category.id);
  return (
    <>
      <td className="num m-start">
        <Money amount={budgeted} style={cellText} symbol zero="subdued" />
      </td>
      <td className="num">
        <Money amount={activity} style={cellText} symbol zero="subdued" />
      </td>
      <td className="num m-end">
        <BalancePill
          available={available}
          carry={overspending === 'carry'}
          credit={overspending === 'credit'}
          cardShort={month.cardShort?.[category.id]}
          bills={month.bills?.[category.id]}
        />
      </td>
    </>
  );
}

/** A click beside a name opens its row's Budgeted figure: the inspected month's while it is in view, else the first in view (openedMonth). */
function openBudgeted(row: Element | null, month: string | undefined) {
  const cells = [...(row?.querySelectorAll<HTMLElement>('[data-budget-cell]') ?? [])];
  const page = row?.closest('.dd-budget-page');
  const names = row?.querySelector('th.dd-name')?.getBoundingClientRect();
  let opened = month;
  if (page && names) {
    const box = page.getBoundingClientRect();
    const left = box.left + page.clientLeft;
    const right = left + page.clientWidth;
    // The sticky names cover the page's start: its left in a left-to-right page, its right in a right-to-left one.
    const rtl = getComputedStyle(page).direction === 'rtl';
    const view = rtl ? { start: left, end: names.left } : { start: names.right, end: right };
    opened = openedMonth(
      cells.map((c) => ({
        month: c.dataset.month ?? '',
        start: c.getBoundingClientRect().left,
        end: c.getBoundingClientRect().right,
      })),
      view,
      month,
    );
  }
  (cells.find((c) => c.dataset.month === opened) ?? cells[0])?.click();
}
