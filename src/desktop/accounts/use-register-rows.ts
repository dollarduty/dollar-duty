// The transactions a register lists: found by its filter or read a page at a time, in the order it is sorted, and how many
// of them are drawn.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Account, Transaction } from '../../engine/budget/model';
import { useReads, useView } from '../data/context';
import { isNewestFirst, registerOrder, type RegisterSort } from '../model/register-sort';
import type { RegisterFilter } from './use-register-filter';

const PAGE = 100;
/** How many rows are drawn at first, and added as the end comes near: more than a tall window shows. */
const DRAWN = 50;
/** Every row: a sorted register reads the whole register before it orders it. */
const EVERY = Number.MAX_SAFE_INTEGER;

const NO_ROWS: Transaction[] = [];

/** `reconciled`: whether the reconciled transactions are listed. `txn`: a transaction to bring into view. */
export function useRegisterRows(
  accountId: string,
  account: Account | null | undefined,
  { applied, months, filterKey }: RegisterFilter,
  reconciled: boolean,
  sort: RegisterSort,
  txn: string | undefined,
) {
  const view = useView();
  const reads = useReads();
  const all = accountId === 'all';
  /** How many rows past the first page have been asked for (readMore). */
  const [depth, setDepth] = useState(0);
  const found = useMemo(
    () => (applied.trim() || months ? reads.search(accountId, applied.trim(), months ?? undefined) : null),
    [reads, accountId, applied, months],
  );
  // A row changed so it no longer matches (cleared under Uncleared, given a category under Needs a category) stays where
  // it is, dimmed, until the filter changes, as Gmail keeps a read message in Unread: a row never jumps from under the
  // pointer. Its fresh copy comes from the register's whole list, read only while such a row is waiting.
  const [seen, setSeen] = useState<{ key: string; rows: Transaction[] }>({ key: '', rows: [] });
  const searched = useMemo(() => {
    if (!found) return null;
    const earlier = seen.key === filterKey ? seen.rows : [];
    const matching = new Set(found.rows.map((r) => r.id));
    if (!earlier.some((r) => !matching.has(r.id)))
      return { ...found, matched: found.rows.length, left: new Set<string>() };
    const now = new Map(reads.search(accountId, '', months ?? undefined).rows.map((r) => [r.id, r]));
    const left = new Set(earlier.filter((r) => !matching.has(r.id) && now.has(r.id)).map((r) => r.id));
    // The order is the register's: newest first, as both lists are.
    const rows = [...now.values()].filter((r) => matching.has(r.id) || left.has(r.id));
    return { ...found, rows, matched: found.rows.length, left };
  }, [found, seen, filterKey, reads, accountId, months]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rows shown are remembered for the filter they were shown under
  useEffect(() => {
    if (
      searched &&
      (seen.key !== filterKey || searched.rows.map((r) => r.id).join() !== seen.rows.map((r) => r.id).join())
    )
      setSeen({ key: filterKey, rows: searched.rows });
  }, [searched, filterKey]);
  // Reconciled transactions hidden, as desktop hides them: never while searching or filtering by date.
  const hiding = !reconciled && !searched;
  const unreconciled = useMemo(
    () => (hiding ? reads.olderRows(accountId, null, PAGE, true) : null),
    [reads, accountId, hiding],
  );
  // The first page is the view's (current with every change), or with reconciled hidden the first of the rest; further
  // pages are read on demand, as far down again when the view changes, so an edit leaves the register where it is scrolled.
  const first = unreconciled ? unreconciled.rows : all ? view.activity : (account?.transactions ?? NO_ROWS);
  const firstMore = unreconciled ? unreconciled.more : all ? view.activityMore : (account?.more ?? false);
  const lastOfFirst = first.at(-1)?.id ?? null;
  const older = useMemo(
    () => (depth ? reads.olderRows(accountId, lastOfFirst, depth, hiding) : null),
    [reads, accountId, lastOfFirst, depth, hiding],
  );
  const sorted = !isNewestFirst(sort);
  const allSorted = sorted && !searched;
  const every = useMemo(
    () =>
      allSorted ? [...(unreconciled ? [] : first), ...reads.olderRows(accountId, null, EVERY, hiding).rows] : null,
    [reads, accountId, allSorted, unreconciled, first, hiding],
  );
  const ordered = useMemo(
    () => (sorted ? registerOrder(searched ? searched.rows : (every ?? []), sort) : null),
    [sorted, searched, every, sort],
  );
  const paged = useMemo(() => (older ? [...first, ...older.rows] : first), [first, older]);
  const listed = ordered ?? (searched ? searched.rows : paged);
  // However many are listed, only the first of them are drawn, and more as the end comes near (ReadAhead): a search that
  // found 5,456 rows drew them all, and held the page 6 to 12 seconds a letter. A new filter or sort starts
  // from the first again. `rows` is what the page acts on: everything a search found, a sorted register's as far as drawn.
  const list = `${filterKey}|${sort.key}|${sort.dir}|${hiding}`;
  const [reach, setReach] = useState({ list, rows: DRAWN });
  const limit = reach.list === list ? reach.rows : DRAWN;
  const drawnRows = useMemo(() => (listed.length > limit ? listed.slice(0, limit) : listed), [listed, limit]);
  const rows = ordered && !searched ? drawnRows : listed;
  const hasMore = limit < listed.length || (!ordered && !searched && (older?.more ?? firstMore));
  // A transaction opened from a link is brought into view, reading the older pages if it lies past the first.
  const locating = useRef(txn);
  useEffect(() => {
    const id = locating.current;
    if (!id) return;
    const at = listed.findIndex((r) => r.id === id);
    // Listed and not yet drawn: drawn that far first.
    if (at >= limit) return setReach({ list, rows: at + DRAWN });
    if (at >= 0) {
      locating.current = undefined;
      document.querySelector<HTMLElement>(`tr[data-split-of="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' });
      return;
    }
    if (searched || !hasMore || !listed.length) return;
    setDepth(EVERY);
  }, [listed, limit, list, searched, hasMore]);

  const readMore = () => {
    const next = limit + DRAWN;
    setReach({ list, rows: next });
    if (!ordered && !searched && next > listed.length && (older?.more ?? firstMore)) setDepth((n) => n + PAGE);
  };

  return {
    searched,
    /** Reconciled transactions are there and not listed. */
    hiding,
    sorted,
    rows,
    drawnRows,
    /** Names the list: the same filter, sort and hiding. */
    list,
    hasMore,
    readMore,
  };
}

export type RegisterRows = ReturnType<typeof useRegisterRows>;
