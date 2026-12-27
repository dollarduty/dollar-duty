import { useRef } from 'react';
import type { Change } from '../../../engine/budget/changes';
import type { Month } from '../../../engine/budget/model';
import type { Saved } from '../../../engine/budget/session';
import { useDevice } from '../../context';
import { Collapse, tap } from '../../kit';
import { amountFormatter } from './amount';
import { BudgetPad, useBudgetPad } from './budget-pad';
import { type BudgetPrefs, hiddenWords, UNCATEGORIZED_CATEGORY } from './budget-view';
import { categoryHoldMenu } from './category-hold-menu';
import { CategoryRow, GroupHeader } from './category-list';
import { CoverBar, FutureWarning, NarrowedNotes, ToBudget } from './month-notices';
import type { PlanSheet } from './plan-sheet';
import { revealRow } from './reveal';
import { type MonthSource, useMonthRows } from './use-month-rows';

export function MonthView({
  view,
  month,
  passive,
  preview,
  prefs,
  collapsed,
  onToggle,
  onChange,
  onSheet,
  search = '',
  onClearSearch,
  onShowMonth,
}: {
  view: MonthSource;
  month: string;
  /** A neighbouring month shown beside the current one while paging: no editing, no sheets. */
  passive?: boolean;
  /** A grey stand-in drawn while the budget loads: no toasts, no figures, and no Cover bar. */
  preview?: boolean;
  prefs: BudgetPrefs;
  /** Shared by the months on show, so a month paged into view looks as the one paged out did. */
  collapsed: Set<string>;
  onToggle: (group: string) => void;
  /** The categories' search, as desktop's Budget page (engine/budget/view/category-search.ts). */
  search?: string;
  /** Clears the search: the way back from the line under the list or an empty result. */
  onClearSearch?: () => void;
  /** A budgeted amount, money moved, or a note. */
  onChange: (change: Change) => Saved | undefined;
  /** A note or a move of money to ask the person for: the sheet that does it is not this screen's. */
  onSheet: (sheet: PlanSheet) => void;
  /** Takes the person to another month: the future-month warning's click. */
  onShowMonth?: (month: string) => void;
}) {
  // The month as it will be once what waits on this phone has synced.
  // biome-ignore lint/style/noNonNullAssertion: the shown month is always one of view.months
  const summary: Month = view.months.find((m) => m.month === month)!;
  const pad = useBudgetPad(view, summary, onChange);
  const { editing, setEditing, commit } = pad;
  const padElement = useRef<HTMLDivElement>(null);
  const hidden = prefs.hideAmounts;
  const money = (n: number) => (hidden ? '•••••' : view.currency.format(n));
  const amount = amountFormatter(money, hidden ? null : (n) => view.currency.format(n, 0), view.currency);
  const rows = useMonthRows(view, summary, prefs, search);
  const menuContext = { view, month, summary, debtIds: rows.debtIds, money, onChange, onSheet };
  const { settings } = useDevice();
  const haptic = () => {
    if (settings.prefs.get().haptics) tap();
  };

  return (
    <div className="budget">
      <ToBudget
        view={view}
        summary={summary}
        money={money}
        onAssign={() => !passive && onSheet({ kind: 'assign', month })}
      />
      {!passive && !preview && (
        <CoverBar view={view} summary={summary} onCover={() => onSheet({ kind: 'cover', month })} />
      )}
      {!passive && <FutureWarning view={view} month={month} money={money} onShowMonth={onShowMonth} />}
      <NarrowedNotes rows={rows} search={search} onClearSearch={onClearSearch} />
      <div className={`cats ${prefs.bars ? 'with-bars' : ''}`}>
        {rows.groupsInView.map(({ group, rows: listed, budgeted, available }) => {
          const closed = collapsed.has(group);
          return (
            <section key={group} className={rows.hiddenRows?.group === group ? 'cats-hidden' : undefined}>
              <GroupHeader
                name={rows.hiddenRows?.group === group ? hiddenWords(view.hiddenCategories.length) : group}
                quiet={rows.hiddenRows?.group === group}
                closed={closed}
                budgeted={budgeted}
                available={available}
                amount={amount}
                currency={view.currency}
                rules={view.rules}
                onToggle={() => onToggle(group)}
              />
              <Collapse open={!closed} className="cat-rows">
                {listed.map(({ c, v }) => (
                  <CategoryRow
                    key={c.id}
                    name={c.name}
                    v={v}
                    amount={amount}
                    currency={view.currency}
                    bar={prefs.bars}
                    target={summary.targets?.[c.id]}
                    cardShort={summary.cardShort?.[c.id]}
                    bills={summary.bills?.[c.id]}
                    debt={rows.debtIds.has(c.id)}
                    editing={editing?.category.id === c.id ? editing.text : null}
                    pending={summary.waiting.includes(c.id)}
                    note={Boolean(summary.notes[c.id] || c.note)}
                    onMove={
                      passive || c.id === UNCATEGORIZED_CATEGORY.id
                        ? undefined
                        : () =>
                            onSheet({
                              kind: 'move',
                              month,
                              category: c,
                              categories: summary.categories,
                              money,
                              onMove: onChange,
                            })
                    }
                    onBalance={
                      passive
                        ? undefined
                        : () => {
                            commit();
                            onSheet({ kind: 'transactions', month, category: c });
                          }
                    }
                    menu={passive ? null : categoryHoldMenu(c, menuContext)}
                    haptic={haptic}
                    onTap={
                      c.id === UNCATEGORIZED_CATEGORY.id
                        ? undefined
                        : (row) => {
                            commit();
                            setEditing({ category: c, text: String(v[0]), fresh: true });
                            requestAnimationFrame(() => revealRow(row, padElement.current));
                          }
                    }
                  />
                ))}
              </Collapse>
            </section>
          );
        })}
      </div>

      {/* Room to scroll the last rows above the number pad, added at the end so nothing above moves. The pad itself is
          drawn on the page, over the tab bar and the + button, which stay as they are underneath. */}
      {editing && <div className="pad-spacer" />}
      {!passive && (
        <BudgetPad
          pad={pad}
          elementRef={padElement}
          view={view}
          summary={summary}
          money={money}
          onChange={onChange}
          onSheet={onSheet}
        />
      )}
    </div>
  );
}
