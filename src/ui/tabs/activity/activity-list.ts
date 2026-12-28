// What Activity's list shows: the all-accounts register, or what a search, dates, a category or the uncleared and
// to-review filters leave of it, by day, and how much of it is read and drawn so far.
import { useMemo, useRef, useState } from 'react';
import type { BudgetView, OpenBudget } from '../../../engine/budget/session';
import type { Transaction } from '../../../engine/budget/model';
import { byDay, usePages } from '../../kit';
import {
  type Searcher,
  useRegisterDates,
  useRegisterSearch,
  useSearchSuggestions,
} from '../../sheets/entry/register-search';
import { inCategories } from './category-filter';

/** What the list can be narrowed to from its head: the uncleared transactions, or those waiting for review. */
export type Only = 'uncleared' | 'review';
const KEEP: Record<Only, (t: Transaction) => boolean> = {
  uncleared: (t) => !t.cleared,
  review: (t) => Boolean(t.review),
};
/** Search results, or uncleared transactions, drawn at a time. */
const RESULTS_PAGE = 100;

/**
 * Activity's list over `view`, narrowed to `categories` (none: every one) and to what is typed and chosen here. It
 * opens with `olderCount` older rows read, the count it gave when it was last left. The list draws `days`, and calls
 * `readMore` as their end comes near while there is `more`: where the rows come from, and how many at a time, is its own.
 */
export function useActivityList(
  view: Pick<BudgetView, 'activity' | 'activityMore' | 'uncleared' | 'review' | 'today' | 'currency'>,
  olderRows: OpenBudget['olderRows'],
  searcher: Searcher,
  categories: ReadonlySet<string>,
  olderCount: number | undefined,
) {
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState<Only | null>(null);
  const [limit, setLimit] = useState(RESULTS_PAGE);
  // The view lists the start of the all-accounts register; the pages carry on from its last row, in desktop's order.
  const older = usePages((count) => olderRows('all', null, count), 'all', view, view.activityMore, olderCount);
  const rows = useMemo(
    // What waits to upload is listed apart, over this list.
    () => [...view.activity, ...older.rows].filter((t) => t.state !== 'waiting'),
    [view.activity, older.rows],
  );
  const dates = useRegisterDates(searcher, 'all', view, view.today, view.currency.dates);
  const suggest = useSearchSuggestions(searcher, 'all', query, view);
  // A search runs over every transaction, older pages too; the category and uncleared filters narrow it further. The
  // uncleared ones are all in the view, however old, so narrowing to them needs no pages.
  const found = useRegisterSearch(searcher.search, 'all', query, view, dates.range);
  const shown = useMemo(
    () => inCategories(found?.rows ?? (only ? view[only] : rows), categories).filter((r) => !only || KEEP[only](r)),
    [found, rows, view.uncleared, view.review, only, categories],
  );
  // Search results and the uncleared ones are all at hand; they are drawn a page at a time. The register is read so.
  const capped = !!found || only !== null;
  const days = useMemo(
    () => byDay(capped ? shown.slice(0, limit) : shown, view.today),
    [shown, capped, limit, view.today],
  );
  // With a category chosen, a page of the register may add nothing to show; the next read is then as large again.
  const seen = useRef(shown.length);
  const search = (text: string) => {
    setQuery(text);
    setLimit(RESULTS_PAGE);
  };
  return {
    query,
    search,
    /** The search's drop-down; `pick` puts a row's filter in the search. */
    suggest: { ...suggest, pick: (text: string) => search(suggest.pick(text)) },
    dates,
    only,
    narrow: (to: Only | null) => {
      setOnly(to);
      setLimit(RESULTS_PAGE);
    },
    /** Whether anything at all narrows the list. */
    filtering: only !== null || categories.size > 0 || query.trim() !== '' || dates.range !== null,
    /** The search's own results, before the other filters; null while nothing is typed and no dates are chosen. */
    found,
    /** The register has no transactions, whatever the list is narrowed to. */
    empty: rows.length === 0,
    days,
    /** How many transactions match, those not drawn yet too; of the register, how many of those read. */
    matches: shown.length,
    more: capped ? shown.length > limit : older.more,
    readMore: () => {
      if (capped) return setLimit((n) => n + RESULTS_PAGE);
      older.showMore(categories.size > 0 && shown.length === seen.current);
      seen.current = shown.length;
    },
    /** Goes up with each `readMore`, even one that adds nothing to show. */
    reached: capped ? limit : rows.length,
    /** The older rows read so far, to open with next time. */
    olderCount: older.count,
  };
}
