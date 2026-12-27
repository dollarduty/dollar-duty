// New YNAB's Recent Moves, a popover from the button over the categories (or from a row's clock): money assigned to categories or moved between them, by every device of the budget,
// newest first, by day. Read from the diffs in the budget's folder (engine/budget/session/recent-moves.ts), never written to it.
// What a category had before a change is said only where the files prove it; otherwise the move says what it was set to.
// A category row wears a clock in a month it had moves in (MovesMark); its click opens the popover on that category's moves.
// As new YNAB's: All, Moved or Assigned, by day; drawn as the Activity popover is (ActivityPopover.tsx), head, rows and foot.
import { createContext, type RefObject, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { css } from '@emotion/css';
import type { Move, RecentMoves } from '../../engine/budget/session';
import { useOpenBudget, useView } from '../data/context';
import { MOVES_GLYPH, MOVES_GLYPH_PAD, MOVES_MARK_START } from '../model/budget-grid';
import { monthName } from '../model/months';
import { Button, Chips, DialogHeading, Icon, type IconName, Popover, PopoverDialog } from '../kit';
import { failureWords } from '../model/sync-note';

/** How many moves the popover lists before "Show more". */
const PAGE = 100;

export type MovesState = { kind: 'reading' } | { kind: 'read'; moves: RecentMoves } | { kind: 'failed'; why: string };

/**
 * The budget's Recent Moves, read when the page opens and again after each sync (another device's moves arrive with it,
 * and this browser's own once sent). The last good read stays on show while the next one runs.
 */
export function useRecentMoves(): MovesState {
  const open = useOpenBudget();
  const { status } = useView();
  const [state, setState] = useState<MovesState>({ kind: 'reading' });
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when a sync finishes (lastSync), not on every change of the view
  useEffect(() => {
    let live = true;
    open.recentMoves().then(
      (moves) => live && setState({ kind: 'read', moves }),
      (e) => live && setState((s) => (s.kind === 'read' ? s : { kind: 'failed', why: failureWords(e) })),
    );
    return () => {
      live = false;
    };
  }, [open, status.lastSync]);
  return state;
}

/** The categories with moves, by month (yyyy-mm), and how a row opens them. */
export const MovesContext = createContext<{
  movedIn: ReadonlyMap<string, ReadonlySet<string>>;
  show: (categoryId: string, month: string, from: HTMLElement) => void;
}>({ movedIn: new Map(), show: () => {} });

export function movedInOf(state: MovesState): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (state.kind !== 'read') return out;
  for (const m of state.moves.moves) {
    const set = out.get(m.month) ?? new Set<string>();
    out.set(m.month, set);
    set.add(m.categoryId);
    if (m.kind === 'moved') set.add(m.from);
  }
  return out;
}

/** The clock on a category's budgeted cell in a month it had moves in. */
export function MovesMark({ categoryId, month, name }: { categoryId: string; month: string; name: string }) {
  const { movedIn, show } = useContext(MovesContext);
  const { currency } = useView();
  if (!movedIn.get(month)?.has(categoryId)) return null;
  const label = `Recent moves in ${name}, ${monthName(month, currency.dates)}`;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-haspopup="dialog"
      onClick={(e) => show(categoryId, month, e.currentTarget)}
      className={`dd-moves-mark ${markStyle}`}
    >
      <Icon name="history" size={MOVES_GLYPH} />
    </button>
  );
}

const markStyle = css({
  all: 'unset',
  position: 'absolute',
  // Just past the Assigned menu's chevron (BudgetedMenu, 24px from -1), and 24px wide itself (WCAG 2.5.8 target size).
  // Its glyph's place is what an Assigned column keeps clear of its figure (budget.css [data-budget-cell]).
  insetInlineStart: MOVES_MARK_START,
  top: 0,
  bottom: 0,
  width: 24,
  boxSizing: 'border-box',
  display: 'flex',
  alignItems: 'center',
  // The clock drawn at the box's start, near where it always sat; the rest of the 24px is room to hit.
  paddingInlineStart: MOVES_GLYPH_PAD,
  color: 'var(--d-accent)',
  cursor: 'pointer',
  ':focus-visible': { outline: 'none', boxShadow: 'inset 0 0 0 2px var(--d-focus)', borderRadius: 3 },
});

/** A money figure, isolated so it reads the same in a right-to-left line (its minus stays in front). */
function Figure({ amount }: { amount: number }) {
  const { currency } = useView();
  return (
    <bdi
      dir="ltr"
      className="money"
      style={{
        unicodeBidi: 'isolate',
        direction: 'ltr',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
        fontWeight: 'var(--fw-semibold)',
      }}
    >
      {currency.format(currency.sign(amount) === 0 ? 0 : amount)}
    </bdi>
  );
}

const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();

/** A day's heading: its date at the start, "Today" or "Yesterday" at the end. */
function dayOf(at: number | null, dates: string): { key: string; date: string; ago: string } {
  if (at === null) return { key: 'unknown', date: 'Date not known', ago: '' };
  const d = new Date(at);
  const days = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000);
  const date = new Intl.DateTimeFormat(dates.replace('_', '-'), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
  // Only the two days the date alone doesn't say at a glance; older days are the date.
  const ago = days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : '';
  return { key: String(startOfDay(d)), date, ago };
}

/** One move: an icon, what happened and its figure, the category (with its month) after "from" or "to". */
function MoveRow({ move, nameOf }: { move: Move; nameOf: (id: string) => string }) {
  const { currency } = useView();
  const removed = move.kind === 'assigned' && move.amount < 0;
  const icon: IconName = move.kind === 'moved' ? 'swap' : removed ? 'minus-circle' : 'plus-circle';
  const month = monthName(move.month, currency.dates);
  // A category and its month as one chip; <bdi> so a name in another script never reorders the month beside it.
  const chip = (id: string) => (
    <span className="dd-moves-chip">
      <bdi>{nameOf(id)}</bdi>
      <small>{month}</small>
    </span>
  );
  const line = (word: string, id: string) => (
    <span className="dd-moves-line">
      <span className="dd-moves-word">{word}</span> {chip(id)}
    </span>
  );
  const head =
    move.kind === 'moved' ? (
      <>
        Moved <Figure amount={move.amount} />
      </>
    ) : move.kind === 'assigned' ? (
      removed ? (
        <>
          Removed <Figure amount={-move.amount} />
        </>
      ) : (
        <>
          Assigned <Figure amount={move.amount} />
        </>
      )
    ) : (
      <>
        Set to <Figure amount={move.after} />
      </>
    );
  return (
    <li>
      <span className="dd-moves-badge" aria-hidden="true">
        <Icon name={icon} size={move.kind === 'moved' ? 12 : 14} />
      </span>
      <span className="dd-moves-text">
        <span className="dd-moves-head">{head}</span>
        {move.kind === 'moved' ? (
          <>
            {line('from', move.from)}
            {line('to', move.categoryId)}
          </>
        ) : (
          line(move.kind === 'set' ? 'in' : removed ? 'from' : 'to', move.categoryId)
        )}
      </span>
    </li>
  );
}

type Show = 'all' | 'moved' | 'assigned';

/** Floats from `anchor`: the button over the categories, or the row's clock it was opened from. */
export function RecentMovesPopover({
  state,
  only,
  anchor,
  onShowAll,
  onClose,
}: {
  state: MovesState;
  only: { categoryId: string; month: string } | null;
  anchor: RefObject<Element | null>;
  onShowAll: () => void;
  onClose: () => void;
}) {
  const view = useView();
  const { currency } = view;
  const [shown, setShown] = useState(PAGE);
  const [show, setShow] = useState<Show>('all');
  const names = new Map(
    [...view.groups.flatMap((g) => g.categories), ...view.hiddenCategories].map((c) => [c.id, c.name]),
  );
  const nameOf = (id: string) => names.get(id) ?? 'A deleted category';
  const all = state.kind === 'read' ? state.moves.moves : [];
  const forCategory = only
    ? all.filter(
        (m) =>
          m.month === only.month &&
          (m.categoryId === only.categoryId || (m.kind === 'moved' && m.from === only.categoryId)),
      )
    : all;
  const listed =
    show === 'all'
      ? forCategory
      : forCategory.filter((m) => (show === 'moved' ? m.kind === 'moved' : m.kind !== 'moved'));
  const days: { key: string; date: string; ago: string; moves: Move[] }[] = [];
  for (const m of listed.slice(0, shown)) {
    const day = dayOf(m.at, currency.dates);
    const last = days[days.length - 1];
    if (last?.key === day.key) last.moves.push(m);
    else days.push({ ...day, moves: [m] });
  }
  const showWords = show === 'moved' ? 'moved money' : show === 'assigned' ? 'money assigned' : 'moves';
  return (
    <Popover
      triggerRef={anchor}
      isOpen
      onOpenChange={(o) => !o && onClose()}
      placement="bottom start"
      className="dd-moves"
    >
      <PopoverDialog aria-labelledby="dd-moves-title" className="dd-activity-body">
        <header className="dd-activity-head">
          <DialogHeading id="dd-moves-title" slot="title">
            Recent Moves
          </DialogHeading>
          {only && <span>{`${nameOf(only.categoryId)}, ${monthName(only.month, currency.dates)}`}</span>}
        </header>
        <div className="dd-moves-show">
          <Chips<Show>
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              { id: 'all', label: 'All' },
              { id: 'moved', label: 'Moved' },
              { id: 'assigned', label: 'Assigned' },
            ]}
          />
        </div>
        <div className="dd-moves-scroll">
          {state.kind === 'reading' && <p className="dd-moves-note">Reading the budget’s changes…</p>}
          {state.kind === 'failed' && (
            <div className="dd-empty dd-empty-small">
              <p>Recent Moves couldn’t be read.</p>
              <p className="why">{state.why}</p>
            </div>
          )}
          {state.kind === 'read' && listed.length === 0 && (
            <div className="dd-empty dd-empty-small">
              <p>
                No {showWords}
                {only ? ` in ${nameOf(only.categoryId)} in ${monthName(only.month, currency.dates)}` : ''}.
              </p>
              <p className="why">
                Money assigned to a category or moved between categories on any device is listed here once it has
                synced.
              </p>
            </div>
          )}
          {days.map((day) => (
            <section key={day.key} className="dd-moves-day" aria-label={day.date}>
              <h3>
                <span>{day.date}</span>
                <span>{day.ago}</span>
              </h3>
              <ul className="dd-moves-rows">
                {day.moves.map((m) => (
                  <MoveRow key={m.id} move={m} nameOf={nameOf} />
                ))}
              </ul>
            </section>
          ))}
          {listed.length > shown && (
            <div className="dd-moves-more">
              <Button variant="bare" onPress={() => setShown((n) => n + PAGE)}>
                Show more
              </Button>
            </div>
          )}
          {state.kind === 'read' && state.moves.unreadable > 0 && (
            <p className="dd-moves-note">
              {state.moves.unreadable > 0 &&
                `${state.moves.unreadable === 1 ? 'One change file' : `${state.moves.unreadable} change files`} couldn’t be read yet; ${state.moves.unreadable === 1 ? 'its' : 'their'} moves are missing.`}
            </p>
          )}
        </div>
        {only && (
          <footer className="dd-activity-foot">
            <Button variant="bare" onPress={onShowAll}>
              Show all moves
            </Button>
          </footer>
        )}
      </PopoverDialog>
    </Popover>
  );
}

/** Recent Moves over the Budget page, as new YNAB's floats: from its button over the categories, or from a row's clock on that category's moves. */
export function useMovesPopover() {
  const state = useRecentMoves();
  const button = useRef<HTMLButtonElement>(null);
  const [moves, setMoves] = useState<{
    only: { categoryId: string; month: string } | null;
    anchor: RefObject<Element | null>;
  } | null>(null);
  const context = useMemo(
    () => ({
      movedIn: movedInOf(state),
      show: (categoryId: string, month: string, from: HTMLElement) =>
        setMoves({ only: { categoryId, month }, anchor: { current: from } }),
    }),
    [state],
  );
  const showAll = (anchor: RefObject<Element | null>) => setMoves({ only: null, anchor });
  const all = moves !== null && !moves.only;
  return {
    context,
    button,
    /** Every move is on show, not one category's. */
    all,
    toggleAll: () => (all ? setMoves(null) : showAll(button)),
    popover: moves && (
      <RecentMovesPopover
        key={moves.only ? `${moves.only.categoryId} ${moves.only.month}` : 'all'}
        state={state}
        only={moves.only}
        anchor={moves.anchor}
        onShowAll={() => showAll(moves.anchor)}
        onClose={() => setMoves(null)}
      />
    ),
  };
}

export type MovesPopover = ReturnType<typeof useMovesPopover>;
