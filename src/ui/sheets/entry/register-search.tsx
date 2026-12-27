// A register's search, as desktop's search bar runs it: the text in desktop's search language over every transaction
// of the register, not only the pages shown, narrowed by the Dates button's months, and its summary, "Showing 3
// results for “payee: Shop”", with their total. As the person types, desktop's drop-down offers the filters that fit
// the term being typed; tapping one puts it in the search.
import { type PointerEvent as ReactPointerEvent, useMemo, useRef, useState } from 'react';
import { type MonthRange, type Results, type SearchSuggestion, withSuggestion } from '../../../engine/budget/view';
import type { OpenBudget } from '../../../engine/budget/session';
import { type IosSheet, useElementEvent } from '../../kit';
import { DatesPage, datePresets, datesLabel, monthsOf } from './month-range';

/** What a register's search reads from the budget: the search, its drop-down, and the months its Dates button offers. */
export type Searcher = Pick<OpenBudget, 'search' | 'searchSuggestions' | 'registerMonths'>;

/** The search's results, or null while nothing is typed and no months are chosen. Run again when the budget's view changes. */
export function useRegisterSearch(
  search: OpenBudget['search'],
  register: string,
  query: string,
  view: object,
  months?: MonthRange | null,
): Results | null {
  return useMemo(
    () => (query.trim() || months ? search(register, query, months ?? undefined) : null),
    [search, register, query, view, months],
  );
}

/**
 * The register's date filter: null for All Dates, else the months chosen; the months it chooses among; and what its
 * button says. Back to All Dates for another register.
 */
export function useRegisterDates(
  budget: Pick<OpenBudget, 'registerMonths'>,
  register: string,
  view: object,
  today: string,
  dates: string,
) {
  const [chosen, setChosen] = useState<{ register: string; months: MonthRange } | null>(null);
  const span = useMemo(() => budget.registerMonths(register), [budget, register, view]);
  const months = useMemo(() => monthsOf(span), [span]);
  const presets = useMemo(() => datePresets(months, today), [months, today]);
  const range = chosen?.register === register ? chosen.months : null;
  return {
    range,
    span,
    months,
    presets,
    label: range ? datesLabel(range, presets, dates) : 'All Dates',
    // All Dates is no filter at all, as desktop's SELECT_ALL_DATES is.
    choose: (r: MonthRange) => setChosen(r.from === span.from && r.to === span.to ? null : { register, months: r }),
  };
}

/**
 * Whether the search is open, as desktop widens its search while the field has focus, and the drop-down's rows for
 * what is typed while it does. `pick` gives the search with a row's filter in place of the term being typed.
 */
export function useSearchSuggestions(
  budget: Pick<OpenBudget, 'searchSuggestions'>,
  register: string,
  query: string,
  view: object,
) {
  const [focused, setFocused] = useState(false);
  const suggestions = useMemo(
    () => (focused ? budget.searchSuggestions(register, query) : []),
    [budget, register, query, view, focused],
  );
  return {
    focused,
    suggestions,
    focus: () => setFocused(true),
    blur: () => setFocused(false),
    pick: (text: string) => withSuggestion(query, text),
  };
}

/** A press that leaves the search field focused, so the drop-down stays and the keyboard stays up. */
const keepFocus = (e: ReactPointerEvent) => e.preventDefault();

/** The Dates button beside a register's search, shown while the search is open or months are chosen (resizeSearch). */
export function DatesButton({ dates, onOpen }: { dates: ReturnType<typeof useRegisterDates>; onOpen: () => void }) {
  return (
    <button
      type="button"
      className={`spend-filter ${dates.range ? 'on' : ''}`}
      aria-haspopup="dialog"
      onPointerDown={keepFocus}
      onClick={onOpen}
    >
      Dates: {dates.label}
    </button>
  );
}

/** Desktop's search drop-down under the search field: a tap puts the row's filter in the search. */
export function SearchSuggestions({
  suggestions,
  onPick,
}: {
  suggestions: SearchSuggestion[];
  onPick: (text: string) => void;
}) {
  if (!suggestions.length) return null;
  return (
    <div className="ios-group search-suggestions" role="listbox" aria-label="Search filters">
      {suggestions.map((s, i) => {
        const words = (
          <>
            {s.prefix && <span className="search-suggestion-prefix">{s.prefix}</span>}
            <span className={s.heading ? 'search-suggestion-heading' : undefined}>{s.description}</span>
          </>
        );
        return s.text === null ? (
          <div key={i} className="ios-row search-suggestion hint">
            {words}
          </div>
        ) : (
          <button
            key={i}
            type="button"
            role="option"
            aria-selected={false}
            className="ios-row search-suggestion"
            onPointerDown={keepFocus}
            onClick={() => onPick(s.text as string)}
          >
            {words}
          </button>
        );
      })}
    </div>
  );
}

/** The Dates sheet a register's Dates button opens: desktop's quick choices, or any first and last month. */
export function RegisterDatesSheet({
  dates,
  dateLocale,
  onClose,
}: {
  dates: ReturnType<typeof useRegisterDates>;
  dateLocale: string;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  return (
    <ios-sheet ref={sheet} label="Dates">
      <ios-nav-stack>
        <button
          type="button"
          slot="trailing"
          className="ios-bar-button prominent"
          aria-label="Done"
          onClick={() => sheet.current?.close()}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M5 12.5l4.5 4.5L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <ios-page heading="Dates">
          <DatesPage
            range={dates.range ?? dates.span}
            months={dates.months}
            presets={dates.presets}
            dates={dateLocale}
            onRange={dates.choose}
          />
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}

/** RegisterSearchController's message: how many, for what, and their total, a split by its matching lines alone. */
export function SearchSummary({
  found,
  query,
  money,
  narrowed,
}: {
  found: Results;
  query: string;
  money: (n: number) => string;
  narrowed?: number;
}) {
  const text = query.trim().replace(/,$/, '');
  const count = narrowed ?? found.rows.length;
  return (
    <p className="ios-footnote search-summary" role="status">
      Showing {count} result{count === 1 ? '' : 's'}
      {text && ` for “${text}”`}
      {/* The total is the search's own; other filters on top of it would leave it wrong. */}
      {narrowed === undefined && found.rows.length > 0 && (
        <>
          {' · Total '}
          {/* Worked out from the rows found, not a figure the engine holds: the Search stories check it against them. */}
          <span className="money" data-derived="search-total">
            {money(found.total)}
          </span>
        </>
      )}
    </p>
  );
}
