// What a month's page says above its categories: Available to Budget, what is overspent, money taken from a later month,
// and what the search or filter leaves out.
import { useMemo } from 'react';
import { balanceKind, type Month, toBudgetHeading } from '../../../engine/budget/model';
import { futureWarningWords, negativeFutureMonth } from '../../../engine/budget/plan';
import { narrowedWords } from '../../../engine/budget/view';
import { FitText } from '../../kit';
import { overspentCategories } from './budget-view';
import { currentMonth, formatMonth } from './months';
import type { MonthRows, MonthSource } from './use-month-rows';

export function ToBudget({
  view,
  summary,
  money,
  onAssign,
}: {
  view: MonthSource;
  summary: Month;
  money: (n: number) => string;
  onAssign: () => void;
}) {
  const atb = summary.availableToBudget;
  // The figure that fits beside the label: the pill keeps one line, shrinking the amount rather than wrapping the label.
  const atbText = money(atb);
  return (
    <button
      type="button"
      className={`atb ${balanceKind(view.currency, atb)}`}
      onClick={onAssign}
      aria-haspopup="dialog"
    >
      <span className="atb-money">
        <FitText className="atb-amount" full={atbText} whole={null} label={atbText} />
      </span>
      <span className="atb-label">
        {toBudgetHeading(view.rules, balanceKind(view.currency, atb))}
        <svg className="rtl-mirror atb-arrow" viewBox="0 0 26 26" aria-hidden="true">
          <path
            d="M7.5 13h10.2M13.6 8.6l4.4 4.4-4.4 4.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </button>
  );
}

/** The month's overspent categories, and the way to cover them. */
export function CoverBar({ view, summary, onCover }: { view: MonthSource; summary: Month; onCover: () => void }) {
  const cover = useMemo(
    () => overspentCategories(view.categories, summary.categories, view.hiddenCategories),
    [view.categories, view.hiddenCategories, summary.categories],
  );
  if (cover.length === 0) return null;
  return (
    <button type="button" className="cover-bar" aria-haspopup="dialog" onClick={onCover}>
      <span className="cover-count">{cover.length}</span>
      <span className="cover-label">{cover.length === 1 ? 'Overspent category' : 'Overspent categories'}</span>
      <span className="cover-action">Cover</span>
    </button>
  );
}

/** Money taken from the future: the first future month below zero (not on that month itself, whose own figure is already red). */
export function FutureWarning({
  view,
  month,
  money,
  onShowMonth,
}: {
  view: MonthSource;
  month: string;
  money: (n: number) => string;
  onShowMonth?: (month: string) => void;
}) {
  const warning = negativeFutureMonth(view.months, currentMonth(view.today), view.currency);
  if (!warning || warning.month === month) return null;
  const warningWords = futureWarningWords(view.rules, formatMonth(warning.month, view.currency.dates));
  return (
    <button
      type="button"
      className="banner warn future-warning"
      data-press
      aria-label={`${warningWords}, ${money(warning.availableToBudget)}`}
      onClick={() => onShowMonth?.(warning.month)}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 7.5v5.5M12 16.5h.01" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="future-warning-text">{warningWords}</span>
      <bdi className="money">{money(warning.availableToBudget)}</bdi>
      <svg className="rtl-mirror future-warning-arrow" viewBox="0 0 26 26" aria-hidden="true">
        <path
          d="M7.5 13h10.2M13.6 8.6l4.4 4.4-4.4 4.4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/** What a search or a filter leaves out of the list, and the way back from it. */
export function NarrowedNotes({
  rows,
  search,
  onClearSearch,
}: {
  rows: MonthRows;
  search: string;
  onClearSearch?: () => void;
}) {
  const { q, listed, words, filterLabel, groupsInView } = rows;
  return (
    <>
      {q && listed > 0 && words && (
        <div className="filter-note budget-search-note">
          <span>{words.hint}</span>
          {onClearSearch && (
            <button type="button" className="link" onClick={onClearSearch}>
              {narrowedWords(listed, search).clear}
            </button>
          )}
        </div>
      )}
      {!q && filterLabel && (
        <div className="filter-note">
          {filterLabel}
          {groupsInView.length === 0 && ' · nothing to show this month'}
        </div>
      )}
      {q && listed === 0 && words && (
        <div className="ios-empty budget-search-empty">
          <strong>No categories match.</strong>
          <span>{words.why}</span>
          {onClearSearch && (
            <button type="button" className="ios-empty-button" onClick={onClearSearch}>
              {narrowedWords(listed, search).clear}
            </button>
          )}
        </div>
      )}
    </>
  );
}
