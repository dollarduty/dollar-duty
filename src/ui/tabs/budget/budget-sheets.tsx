// Sheets opened from the Budget screen: writing a note, and moving money between categories. Each is an <ios-sheet>:
// dragged down or Escape closes it without a change; its confirming button makes the change, then closes it.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { CategoryList } from '../../sheets/pickers/category-picker';
import { useDevice } from '../../context';
import { applyFreshTillKey, ConfirmButton, type IosSheet, NumberKeys, useElementEvent, CloseButton } from '../../kit';
import { animateSpring, finished, springDuration } from '../../kit/motion';
import { dragToDismiss, exitMotion } from '../../kit/sheet-drag';
import { balanceKind, type Category, type CategoryMonth } from '../../../engine/budget/model';
import type { BudgetView, Saved } from '../../../engine/budget/session';
import type { Change } from '../../../engine/budget/changes';
import { moveChanges, onPad, TO_BUDGET, typedAmount, typedSum } from '../../../engine/edit';
import { failureWords } from '../../../engine/words/problem';
import type { OverspentRow } from './budget-view';

/** Writes, changes or removes a note. `onSave` takes the note (null to remove it); `onClose` follows every close. */
export function NoteSheet({
  title,
  note,
  onSave,
  onClose,
}: {
  title: string;
  note: string;
  onSave: (note: string | null) => Saved | undefined;
  onClose: () => void;
}) {
  const [text, setText] = useState(note);
  const [problem, setProblem] = useState('');
  const sheet = useRef<IosSheet>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  useElementEvent(sheet, 'closed', onClose);
  useEffect(() => ref.current?.focus(), []);
  const save = (value: string | null) => {
    const saved = onSave(value);
    if (saved?.saved === false) {
      setProblem(failureWords(saved.problem));
      return;
    }
    setProblem('');
    sheet.current?.close();
  };
  return (
    <ios-sheet ref={sheet} label={title}>
      <ios-nav-stack>
        <CloseButton />
        <ConfirmButton label="Save" onClick={() => save(text.trim() || null)} />
        <ios-page heading={title}>
          <div className="ios-page-body">
            <textarea
              ref={ref}
              className="note-input"
              rows={6}
              value={text}
              placeholder="Write a note"
              onInput={(e) => {
                setText(e.currentTarget.value);
                if (problem) setProblem('');
              }}
            />
            {problem && (
              <p className="entry-save-error" role="alert">
                {problem}
              </p>
            )}
            {note && (
              <div className="ios-group">
                <button type="button" className="ios-row destructive" onClick={() => save(null)}>
                  Remove Note
                </button>
              </div>
            )}
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}

/**
 * "Overspent Categories": the month's overspent categories, opened from the Cover bar under Available to Budget. A
 * medium sheet; picking one asks the tab for the cover sheet in Move Money for that category.
 */
export function OverspentSheet({
  items,
  currency,
  onPick,
  onClose,
}: {
  items: OverspentRow[];
  currency: BudgetView['currency'];
  onPick: (category: Category) => void;
  onClose: () => void;
}) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  return (
    <ios-sheet ref={sheet} label="Overspent Categories" detent="medium">
      <div className="cover-sheet">
        <div className="cover-sheet-head">
          <h2 className="cover-sheet-title">Overspent Categories</h2>
          <p className="cover-sheet-sub">Select a category to cover its overspending</p>
        </div>
        <div className="cover-sheet-body">
          <div className="ios-group">
            {items.map(({ c, v, credit }) => (
              <button key={c.id} type="button" className="ios-row cover-row" onClick={() => onPick(c)}>
                <span className="ios-row-label grow">{c.name}</span>
                <span className={`pick-amount ${balanceKind(currency, v[2])}${credit ? ' credit' : ''}`}>
                  <span className="money">{currency.format(v[2])}</span>
                </span>
                <Chevron />
              </button>
            ))}
          </div>
        </div>
      </div>
    </ios-sheet>
  );
}

const SWAP = 'Swap From and To';

/** One category (or Available to Budget) on the other side of a move, and the amount typed for it. */
type Leg = { id: string; text: string };

/**
 * Moves money from a category to one or more others (or back to Available to Budget) in one month, each leg lowering one
 * budgeted amount and raising another, like the YNAB app's Move Money. The arrow turns it round: the category receives,
 * and the legs are where the money comes from. It starts that way for a category with nothing to give, as an overspent
 * one is covered. The list to pick from is open from the start. The header takes the colour of the category's balance.
 * Every leg is one move, so a failure part-way leaves a budget in which each move that landed is whole.
 */
export function MoveMoneySheet({
  lists,
  month,
  category,
  categories,
  toBudget,
  money,
  onMove,
  onClose,
}: {
  lists: Pick<BudgetView, 'categories' | 'currency'>;
  month: string;
  category: Category;
  categories: Record<string, CategoryMonth>;
  /** The month's Available to Budget, under its own name. */
  toBudget: { name: string; amount: number };
  money: (n: number) => string;
  onMove: (change: Change) => Saved | undefined;
  onClose: () => void;
}) {
  const { settings } = useDevice();
  const { currency } = lists;
  const digits = currency.digits;
  const round = (n: number) => Math.round(n * 10 ** digits) / 10 ** digits;
  const here = categories[category.id][2];
  const overspent = currency.sign(here) < 0;
  /** The money comes into the category rather than out of it. */
  const [into, setInto] = useState(currency.sign(here) <= 0);
  const [legs, setLegs] = useState<Leg[]>([]);
  const [editing, setEditing] = useState<{ index: number; fresh: boolean } | null>(null);
  const [picking, setPicking] = useState(true);
  const [problem, setProblem] = useState('');
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);

  const amountOf = (leg: Leg) => typedAmount(leg.text, onPad(currency)) ?? NaN;
  const nameOf = (id: string) =>
    id === TO_BUDGET ? toBudget.name : (lists.categories.find((c) => c.id === id)?.name ?? 'a category');
  const balanceOf = (id: string) => (id === TO_BUDGET ? toBudget.amount : (categories[id]?.[2] ?? 0));
  const total = round(legs.reduce((sum, leg) => sum + (amountOf(leg) || 0), 0));
  // Moving out can't take more than the category has; covering is from wherever there is money.
  const pool = Math.max(here, 0);
  /** What moving out still has to give, or an overspent category still needs. */
  const left = round((into ? Math.max(-here, 0) : pool) - total);
  /** The most one leg can be: what is left of the category, or the other category's own balance when covering. */
  const capOf = (leg: Leg) => round(into ? Math.max(balanceOf(leg.id), 0) : left + (amountOf(leg) || 0));
  // What the category will hold once these legs are done: the header shows it, in the colour of that balance.
  const projected = round(into ? here + total : here - total);
  const kind = balanceKind(currency, projected);
  const moves = moveChanges(
    legs.map((leg) => ({ categoryId: leg.id, amount: amountOf(leg) })),
    month,
    category.id,
    here,
    into,
    currency,
    categories[category.id][0],
  );
  const valid = moves !== null;
  // What Done still waits for, said beside it while it is dimmed.
  const missing = valid
    ? ''
    : !into && currency.sign(pool) === 0
      ? `${category.name} has no money to move`
      : legs.length === 0
        ? 'Select a category'
        : left < 0 && !into
          ? `${category.name} has only ⁨${money(pool)}⁩`
          : 'Enter an amount';

  const add = (id: string) => {
    // An overspent category says how much it needs, so that is filled in. Moving out is for the person to say: it starts
    // at nothing, its slider there to drag, with the number pad only where there is nothing left to slide.
    const fill = into ? round(Math.min(left, Math.max(balanceOf(id), 0))) : 0;
    setLegs([...legs, { id, text: fill > 0 ? String(fill) : '' }]);
    setEditing(fill > 0 || (!into && left > 0) ? null : { index: legs.length, fresh: true });
    setPicking(false);
  };
  /** The other way round, starting over: what was picked to receive is rarely what should give. */
  const swap = () => {
    setInto(!into);
    setLegs([]);
    setEditing(null);
    setProblem('');
    setPicking(true);
  };
  const setText = (index: number, text: string) =>
    setLegs(legs.map((leg, i) => (i === index ? { ...leg, text } : leg)));
  const remove = (index: number) => {
    setLegs(legs.filter((_, i) => i !== index));
    setEditing(null);
  };
  const done = () => {
    if (!moves) return;
    let failed = '';
    for (const move of moves) {
      const saved = onMove(move);
      if (saved?.saved === false && !failed) failed = failureWords(saved.problem);
    }
    if (failed) {
      setProblem(failed);
      return;
    }
    setProblem('');
    sheet.current?.close();
  };
  const active = editing ? legs[editing.index] : undefined;

  return (
    <ios-sheet ref={sheet} label="Move Money">
      <div className="move-sheet">
        <div className={`move-hero k-${kind} ${active ? 'compact' : ''}`}>
          <button type="button" className="move-close" aria-label="Close" onClick={() => sheet.current?.requestClose()}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
          <div className="move-hero-title">{!into ? 'Move From' : overspent ? 'Cover Overspending In' : 'Move To'}</div>
          <div className="move-hero-name">{category.name}</div>
          <div className="move-hero-amount" aria-live="polite">
            <span className="money">{money(projected)}</span>
          </div>
          {!active && (
            <>
              <button
                type="button"
                className={`move-hero-arrow ${into ? 'into' : ''}`}
                aria-label={SWAP}
                onClick={swap}
              >
                <span>
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18">
                    <path
                      d="M12 5v14M6 13l6 6 6-6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </button>
              <div className="move-hero-to">{into ? 'From' : 'To'}</div>
            </>
          )}
        </div>
        <div className="move-body">
          <div className="move-legs">
            {legs.map((leg, i) => {
              const cap = capOf(leg);
              const after = round(balanceOf(leg.id) + (into ? -1 : 1) * (amountOf(leg) || 0));
              const afterKind = balanceKind(currency, after);
              const share = cap > 0 ? Math.min(Math.max((amountOf(leg) || 0) / cap, 0), 1) : 0;
              return (
                <div className="move-leg" key={leg.id}>
                  <div className="move-leg-line">
                    <button
                      type="button"
                      className="move-leg-remove"
                      aria-label={`Remove ${nameOf(leg.id)}`}
                      onClick={() => remove(i)}
                    >
                      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path d="M6 12h12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                      </svg>
                    </button>
                    <span className="move-leg-name">{nameOf(leg.id)}</span>
                    <button
                      type="button"
                      className={`move-leg-amount ${editing?.index === i ? 'on' : ''}`}
                      onClick={() => setEditing({ index: i, fresh: true })}
                      aria-label={`Amount for ${nameOf(leg.id)}`}
                    >
                      <span className="move-leg-figure">
                        <span className="money">
                          {into ? '−' : '+'} {leg.text === '' ? money(0) : money(amountOf(leg) || 0)}
                        </span>
                      </span>
                    </button>
                    <span className={`avail money ${afterKind}`}>{money(after)}</span>
                  </div>
                  {cap > 0 && (
                    <div className="move-slider-wrap">
                      <input
                        className="move-slider"
                        type="range"
                        min={0}
                        max={cap}
                        step={10 ** -digits}
                        value={Math.min(amountOf(leg) || 0, cap)}
                        style={{ '--share': `${share * 100}%` }}
                        aria-label={`Amount for ${nameOf(leg.id)}`}
                        onInput={(e) => setText(i, String(round(Number(e.currentTarget.value))))}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            {problem && (
              <p className="entry-save-error" role="alert">
                {problem}
              </p>
            )}
            <button
              type="button"
              className={`move-select ${legs.length ? 'another' : ''}`}
              onClick={() => setPicking(true)}
            >
              <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                <circle cx="12" cy="12" r="10" fill="currentColor" opacity="0.25" />
                <path d="M12 7v10M7 12h10" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
              {legs.length ? 'Select Another' : 'Select Category'}
            </button>
          </div>
        </div>
        {active ? (
          <div className="keypad amount-pad">
            <p className="move-missing" role="status">
              {missing}
            </p>
            <NumberKeys
              onKey={(key) => {
                if (!editing) return;
                if (key === '=') {
                  const sum = typedSum(active.text, onPad(currency));
                  if (sum !== null) setText(editing.index, String(sum));
                } else
                  setText(
                    editing.index,
                    applyFreshTillKey(active.text, editing.fresh, key, digits, (t) => typedSum(t, onPad(currency))),
                  );
                setEditing({ ...editing, fresh: false });
              }}
              onDone={() => {
                // Done settles a typed sum, as '=' would.
                const sum = editing ? typedSum(active.text, onPad(currency)) : null;
                if (editing && sum !== null) setText(editing.index, String(sum));
                setEditing(null);
              }}
              doneDisabled={typedSum(active.text, onPad(currency)) === null}
              haptics={settings.prefs.get().haptics}
              maths={settings.prefs.get().mathKeys}
            />
          </div>
        ) : (
          <div className="move-footer">
            <p className="move-missing" role="status">
              {missing}
            </p>
            <button type="button" className="move-done" disabled={!valid} onClick={done}>
              Done
            </button>
          </div>
        )}
        {picking && (
          <MovePicker label={into ? 'Take from' : 'Move to'} onClose={() => setPicking(false)}>
            <div className="move-picker-head">
              <h2 className="move-picker-title">{into ? 'Take from' : 'Move to'}</h2>
              {/* The list covers the arrow, so it has its own. */}
              {legs.length === 0 && (
                <button type="button" className="ios-bar-button" aria-label={SWAP} onClick={swap}>
                  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                    <path
                      d="M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              )}
            </div>
            <CategoryList
              categories={lists.categories}
              currency={currency}
              balances={categories}
              incomeFirst={false}
              budgetOnly
              exclude={[category.id, ...legs.map((leg) => leg.id)]}
              toBudget={
                legs.some((leg) => leg.id === TO_BUDGET) ? undefined : { ...toBudget, onPick: () => add(TO_BUDGET) }
              }
              onPick={(c) => add(c.id)}
            />
          </MovePicker>
        )}
      </div>
    </ios-sheet>
  );
}

/**
 * The list to pick from, over the sheet's own content. It drags down by itself (`data-drags-itself` keeps the sheet
 * still, kit/sheet.ts), and goes the same way however it is closed.
 */
function MovePicker({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLButtonElement>(null);
  const closing = useRef(false);
  const close = (from = 0, velocity = 0) => {
    const el = panel.current;
    if (closing.current || !el) return;
    closing.current = true;
    if (typeof el.animate !== 'function' || springDuration() <= 1) return onClose();
    const { duration, easing } = exitMotion(from, el.getBoundingClientRect().height, velocity);
    scrim.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration, fill: 'forwards' });
    void finished(
      el.animate([{ transform: `translateY(${from}px)` }, { transform: 'translateY(100%)' }], {
        duration,
        easing,
        fill: 'forwards',
      }),
    ).then(onClose);
  };
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    return dragToDismiss(
      el,
      // The panel is its own scroller, so a pull is only a drag once it is back at its top.
      (e) => (closing.current || el.scrollTop > 0 || (e.target as Element).closest('input') ? null : 'pull'),
      (dismiss, dy, velocity) => {
        if (dismiss) return latest.current(dy, velocity);
        el.style.transform = '';
        if (dy && typeof el.animate === 'function')
          animateSpring(el, [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { fill: 'none' });
      },
    );
  }, []);
  return (
    <>
      <button type="button" className="move-picker-scrim" aria-label="Close list" ref={scrim} onClick={() => close()} />
      <div className="move-picker" role="dialog" aria-label={label} ref={panel} data-drags-itself="">
        <button type="button" className="move-picker-grab" aria-label="Close list" onClick={() => close()}>
          <span />
        </button>
        {children}
      </div>
    </>
  );
}

export function Chevron() {
  return (
    <svg className="rtl-mirror ios-chevron" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path
        d="M9 4.5l7.5 7.5L9 19.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
