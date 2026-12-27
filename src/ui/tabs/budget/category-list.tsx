// The Budget screen's list: a group's header and a category's row. They draw numbers they are given and never
// work any out, so every figure stays the one desktop shows; the month view (month-view.tsx) owns editing and what
// a tap does.
import { Fragment, type ReactNode, type RefObject, useEffect, useRef } from 'react';
import {
  type Bills,
  balanceKind,
  type CategoryMonth,
  type Currency,
  MONEY_WORDS,
  type Rules,
  RULES_WORDS,
  type TargetProgress,
} from '../../../engine/budget/model';
import {
  barParts,
  barWeeks,
  barWords,
  captionParts,
  type RowCaption,
  rowCaption,
  TARGET_WORDS,
} from '../../../engine/budget/plan';
import { onPad, padText, typedSum } from '../../../engine/edit';
import { FitText, type MenuItem, useHoldMenu } from '../../kit';
import { animateSpring, finished, springDuration } from '../../kit/motion';
import { rubberBand } from '../../kit/swipe-pages';
import type { Amount } from './amount';
import { categoryMenuIcons } from './category-menu';

export function GroupHeader({
  name,
  closed,
  budgeted,
  available,
  amount,
  currency,
  rules,
  quiet,
  onToggle,
}: {
  name: string;
  /** The hidden categories' header: the same line in grey, with no band, so it can't pass for a group of one's own. */
  quiet?: boolean;
  /** The budget's rules, whose word the Budgeted column takes (new YNAB's Assigned). */
  rules?: Rules;
  closed: boolean;
  budgeted: number;
  available: number;
  amount: (n: number) => Amount;
  currency: Currency;
  onToggle: () => void;
}) {
  const b = amount(budgeted);
  const a = amount(available);
  return (
    <button
      type="button"
      className={`cat-group ${currency.sign(available) < 0 ? 'neg' : ''} ${quiet ? 'quiet' : ''}`}
      data-press
      onClick={onToggle}
      aria-expanded={!closed}
    >
      <svg
        className={`rtl-mirror chevron ${closed ? 'closed' : ''}`}
        viewBox="0 0 24 24"
        width="16"
        height="16"
        aria-hidden="true"
      >
        <path
          d="M6 9l6 6 6-6"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="cat-group-name">
        <span className="cat-group-title">{name}</span>
      </span>
      <span className="col">
        <span className="col-label">
          <span className="col-label-fit">{MONEY_WORDS[rules ?? 'ynab4'].budgeted}</span>
        </span>
        <FitText className="fit-plain" full={b.full} whole={b.whole} />
      </span>
      <span className="col avail-col">
        <span className="col-label">
          <span className="col-label-fit">Available</span>
        </span>
        <FitText className="fit-plain" full={a.full} whole={a.whole} />
      </span>
    </button>
  );
}

/** Desktop's arrow in an overspent pill: the overspending stays in the category next month. */
function CarryArrow() {
  return (
    <svg className="rtl-mirror carry" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
      <path
        d="M1.5 6h8M6.5 2.5L10 6l-3.5 3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The name with its note glyph, kept on the line of the name's last word rather than wrapping alone. */
function NamedWithNote({ name }: { name: string }) {
  const cut = name.lastIndexOf(' ') + 1;
  return (
    <>
      {name.slice(0, cut)}
      <span className="nowrap">
        {name.slice(cut)}
        <span className="note-mark" title="Has a note" />
      </span>
    </>
  );
}

/** What the number pad has typed, as the cell shows it: the whole amount with the currency's symbol and decimals; a sum in progress as typed. */
export function typedAmount(text: string, currency: Currency): string {
  const sum = /[-+×÷]/.test(text.slice(1));
  const value = typedSum(text, onPad(currency));
  return sum || value === null ? padText(text, currency) : currency.format(value);
}

/** How far a row slides right to show its action: the action's width. */
const ACTION_W = 188;
/** Past this share of the row's width (and never short of the action's width and a half), letting go runs the action
 * itself, as a full swipe does in UIKit; the action stretches after the finger to say so. */
const FULL_SHARE = 0.6;
/** A touch this close to the screen's left edge is the system's swipe back, not a row's. */
const EDGE = 24;
/** A release this far ahead of the row (its velocity over this long) is where it is taken to be headed. */
const PROJECT_MS = 180;
/** A finger that has paused this long before lifting is not flicking. */
const STALE_MS = 80;
/** The one row that is slid open; opening another, scrolling or touching elsewhere closes it. */
let slidOpen: { close: () => void } | null = null;

/**
 * A category row that slides right to show a "Move Money" action behind it, like a UIKit swipe action. The drag
 * is taken only once it is clearly more sideways than vertical, so scrolling stays native, and the month swipe
 * leaves touches that start here alone (`.cat-swipe`).
 */
function SwipeRow({ onMove, haptic, children }: { onMove: () => void; haptic?: () => void; children: ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null);
  const open = useRef(false);
  const latest = useRef({ onMove, haptic });
  latest.current = { onMove, haptic };
  useEffect(() => {
    const el = wrap.current;
    const row = el?.querySelector<HTMLElement>('.cat-row');
    const action = el?.querySelector<HTMLElement>('.cat-swipe-action');
    if (!el || !row || !action) return;
    let start: { x: number; y: number } | null = null;
    let axis: 'x' | 'y' | null = null;
    let base = 0;
    let offset = 0;
    let last = { t: 0, x: 0, v: 0 };
    let running: Animation | null = null;
    let pillRunning: Animation | null = null;
    const pill = action.firstElementChild as HTMLElement;
    // Right to left, the row slides the other way and the action sits at the right: every x here is measured from the
    // row's start edge, and turned into the screen's direction only where it is drawn.
    const dir = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    /** The action comes out from behind the row as it moves: it fades up, grows from its start edge and slides into place. */
    const pillAt = (x: number): Keyframe => {
      const p = Math.min(Math.max(x / ACTION_W, 0), 1);
      return {
        opacity: Math.min(1, p * 1.6),
        transform: `translateX(${(p - 1) * 24 * dir}px) scale(${0.85 + 0.15 * p})`,
      };
    };
    const fullAt = () => Math.max(ACTION_W * 1.5, el.offsetWidth * FULL_SHARE);
    let full = false;
    const place = (x: number) => {
      offset = x;
      row.style.transform = x ? `translateX(${x * dir}px)` : '';
      Object.assign(pill.style, pillAt(x));
      // Past its own width the action widens with the row, so the pill keeps hold of the row's edge.
      action.style.width = x > ACTION_W ? `${x}px` : '';
    };
    /** Crossing the full-swipe line, either way, is felt: one tap, as UIKit gives. */
    const markFull = (now: boolean) => {
      if (now === full) return;
      full = now;
      el.classList.toggle('full', now);
      latest.current.haptic?.();
    };
    /** Springs the row open (1) or shut (0) from wherever it is, the action keeping pace with it. */
    const settle = async (to: 0 | 1) => {
      open.current = to !== 0;
      action.inert = !open.current;
      if (open.current) {
        // Opening this row shuts any other one; it must not shut this one, which may already be open.
        if (slidOpen && slidOpen !== handle) slidOpen.close();
        slidOpen = handle;
      } else if (slidOpen === handle) slidOpen = null;
      el.classList.toggle('open', open.current);
      el.classList.remove('armed', 'full');
      full = false;
      const target = to * ACTION_W;
      // A short way to go takes a shorter spring, so a nudge doesn't drift.
      const duration =
        springDuration() === 1 ? 1 : Math.max(220, Math.round((350 * Math.abs(target - offset)) / ACTION_W));
      running?.cancel();
      pillRunning?.cancel();
      const spring = animateSpring(
        row,
        [{ transform: `translateX(${offset}px)` }, { transform: `translateX(${target}px)` }],
        { duration },
      );
      pillRunning = animateSpring(pill, [pillAt(offset), pillAt(target)], { duration });
      running = spring;
      place(target);
      await finished(spring);
      if (running === spring) {
        spring.cancel();
        pillRunning?.cancel();
        running = pillRunning = null;
        // Once shut, the action is not drawn at all, so a row that paints late in a fast scroll can't show it.
        if (!open.current) el.classList.remove('revealing');
      }
    };
    const handle = { close: () => void settle(0) };
    const onStart = (e: TouchEvent) => {
      const x = e.touches[0]?.clientX ?? 0;
      // The system's swipe back starts at the leading screen edge: the left one, or the right one right to left.
      if (e.touches.length !== 1 || (dir === 1 ? x < EDGE : x > window.innerWidth - EDGE)) return;
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      axis = null;
      if (running) {
        // Take the row over where it is.
        offset = new DOMMatrix(getComputedStyle(row).transform).m41;
        running.cancel();
        pillRunning?.cancel();
        running = pillRunning = null;
        place(offset);
        axis = 'x';
        el.classList.add('revealing');
      }
      base = offset;
      last = { t: e.timeStamp, x: start.x, v: 0 };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = (e.touches[0].clientX - start.x) * dir;
      const dy = e.touches[0].clientY - start.y;
      if (!axis) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      }
      if (axis !== 'x') return;
      e.preventDefault();
      el.classList.add('revealing');
      const raw = base + dx;
      // Back past its place the row resists, as a scroll view does: the further the finger goes the less it follows.
      // Forward it follows the finger all the way, as a row that can be swiped through does.
      place(raw < 0 ? -rubberBand(-raw, ACTION_W / 2) : Math.min(raw, el.offsetWidth));
      // Past halfway, letting go opens it: the action swells to say so. Past the full line, letting go runs it.
      el.classList.toggle('armed', offset > ACTION_W / 2);
      markFull(offset > fullAt());
      const dt = Math.max(1, e.timeStamp - last.t);
      const now = e.touches[0].clientX;
      last = { t: e.timeStamp, x: now, v: ((now - last.x) * dir) / dt };
    };
    const onEnd = (e: TouchEvent) => {
      if (!start) return;
      const was = axis;
      start = null;
      if (was !== 'x') return;
      // Where the row is headed: its place now plus a little of its speed, so a flick opens it from short of halfway.
      const v = e.timeStamp - last.t > STALE_MS ? 0 : last.v;
      // A full swipe runs the action as the row springs home.
      if (full) {
        void settle(0);
        latest.current.onMove();
        return;
      }
      void settle(offset + v * PROJECT_MS > ACTION_W / 2 ? 1 : 0);
    };
    // A tap on an open row only closes it, instead of opening the number pad.
    const onClick = (e: MouseEvent) => {
      if (!open.current || !row.contains(e.target as Node)) return;
      e.preventDefault();
      e.stopPropagation();
      handle.close();
    };
    const away = (e: TouchEvent) => {
      if (open.current && !el.contains(e.target as Node)) handle.close();
    };
    const scrolled = () => open.current && handle.close();
    action.inert = true;
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    el.addEventListener('click', onClick, true);
    document.addEventListener('touchstart', away, { passive: true, capture: true });
    document.addEventListener('scroll', scrolled, { passive: true, capture: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      el.removeEventListener('click', onClick, true);
      document.removeEventListener('touchstart', away, true);
      document.removeEventListener('scroll', scrolled, true);
      if (slidOpen === handle) slidOpen = null;
    };
  }, []);
  return (
    <div className="cat-swipe" ref={wrap}>
      <button
        type="button"
        className="cat-swipe-action"
        data-press
        onClick={() => {
          onMove();
          slidOpen?.close();
        }}
      >
        <span>
          {categoryMenuIcons.move}
          Move Money
        </span>
      </button>
      {children}
    </div>
  );
}

export function CategoryRow({
  name,
  v,
  amount,
  currency,
  bar,
  target,
  cardShort,
  bills,
  debt = false,
  editing,
  pending,
  note,
  menu = null,
  haptic,
  onTap,
  onBalance,
  onMove,
}: {
  name: string;
  /** A card's payment category (new YNAB's rules): its caption says nothing, as YNAB's doesn't. */
  debt?: boolean;
  v: CategoryMonth;
  /** The category's target this month (new YNAB's): a short one ambers the pill and says what it needs under the bar. */
  target?: TargetProgress;
  /** What a card with no target owes beyond what this holds (new YNAB's rules): the pill amber too. */
  cardShort?: number;
  /** Scheduled bills this can't cover yet (new YNAB's rules): the pill amber, and the caption says why. */
  bills?: Bills;
  amount: (n: number) => Amount;
  currency: Currency;
  /** Draw the progress bar under the row. */
  bar: boolean;
  note?: boolean;
  /** The number pad's text while this row's budgeted amount is being changed. */
  editing: string | null;
  /** A budgeted amount changed on this phone and not synced yet. */
  pending: boolean;
  /** Opens the number pad for the budgeted amount; absent for a read-only row (e.g. Uncategorized). */
  onTap?: (row: HTMLElement) => void;
  /** Shows the transactions behind the balance, for a tap on its pill (desktop's "Click to see transactions"). */
  onBalance?: () => void;
  /** Opens Move Money for this category; the row slides right to show it. Absent on a passive month. */
  onMove?: () => void;
  /** The row's own menu, opened by touch and hold (kit/hold-menu.tsx). */
  menu?: MenuItem[][] | null;
  /** The haptic tap as the menu opens, when the person has haptics on. */
  haptic?: () => void;
}) {
  const rowRef = useRef<HTMLElement>(null);
  const held = useHoldMenu(rowRef, menu, { label: name, haptic });
  const [budgeted, , available, overspending] = v;
  const kind = balanceKind(currency, available);
  const carry = kind === 'neg' && overspending === 'carry';
  // New YNAB's rules: card spending nothing funded is debt on the card, not taken from next month; YNAB shows it yellow.
  const credit = kind === 'neg' && overspending === 'credit';
  // A target still short this month, as desktop shows it (CategoryTable): the pill amber unless it is already overspent.
  const short = Math.max(target?.state === 'underfunded' ? target.underfunded : (cardShort ?? 0), bills?.short ?? 0);
  const under = short > 0 && kind !== 'neg';
  // Isolated, so a right-to-left sentence keeps the figure whole.
  const p = bar ? barParts(v, target, currency) : null;
  const b = amount(budgeted);
  const a = amount(available);
  const cls = `cat-row ${editing !== null ? 'editing' : ''} ${bar ? `bar k-${kind}` : ''}`;
  const inner = (
    <>
      <span className="cat-line">
        <span className="cat-name">{note ? <NamedWithNote name={name} /> : name}</span>
        <span className={`cat-budgeted ${pending ? 'pending' : ''}`}>
          {editing !== null ? (
            <span className="edit-value">
              <span className="money typing">{typedAmount(editing, currency)}</span>
              <span className="caret-bar" />
            </span>
          ) : (
            <FitText className="fit-plain" full={b.full} whole={b.whole} />
          )}
        </span>
        <span className="cat-avail">
          <FitText
            className={`avail ${kind}${credit ? ' credit' : ''}${under ? ' under' : ''}`}
            full={a.full}
            whole={a.whole}
            label={
              carry
                ? `${a.full}, carried into next month`
                : credit
                  ? `${a.full}, ${RULES_WORDS.creditOverspent}`
                  : under
                    ? `${a.full}, ${bills ? TARGET_WORDS.bills(amount(bills.due).full, amount(short).full) : (cardShort === undefined ? TARGET_WORDS.pill : TARGET_WORDS.cardShort)(amount(short).full)}`
                    : undefined
            }
          >
            {carry && <CarryArrow />}
          </FitText>
        </span>
      </span>
      {p && (
        <>
          {/* Desktop's bar (CategoryTable CategoryBar), cut as new YNAB's is (engine barParts): striped what was spent, solid
              what is left, red past what there was money for (amber when owed on a card), an outlined stretch for what a
              target still asks of this month and bare track for later months; yellow while the target falls short. */}
          <span
            className={`cat-bar t-${p.tone}${credit ? ' credit' : ''}`}
            role="img"
            aria-label={barWords(p, target, currency, (n) => amount(n).full)}
          >
            {(['spent', 'available', 'over', 'needed', 'later'] as const)
              .filter((k) => currency.sign(p[k]) > 0)
              .map((k) => (
                <span key={k} className={`cat-bar-${k}`} style={{ flexGrow: p[k] }} />
              ))}
            {barWeeks(p).map((at) => (
              <span key={at} className="cat-bar-tick" style={{ insetInlineStart: `${at * 100}%` }} />
            ))}
          </span>
          {/* Desktop's words (CategoryTable RowCaptionText), from the same rule. */}
          <RowCaptionText caption={rowCaption(v, target, currency, debt, bills)} amount={amount} />
        </>
      )}
    </>
  );
  const row = onTap ? (
    <button
      type="button"
      ref={rowRef as RefObject<HTMLButtonElement>}
      className={cls}
      data-press
      aria-haspopup={menu ? 'dialog' : undefined}
      onClick={(e) => (onBalance && (e.target as Element).closest('.cat-avail') ? onBalance() : onTap(e.currentTarget))}
    >
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
  return (
    <>
      {onMove ? (
        <SwipeRow onMove={onMove} haptic={haptic}>
          {row}
        </SwipeRow>
      ) : (
        row
      )}
      {held}
    </>
  );
}

/** A row's caption under its bar, in desktop's words (engine captionParts); each figure is money, which .money isolates for right-to-left. */
function RowCaptionText({ caption, amount }: { caption: RowCaption | null; amount: (n: number) => Amount }) {
  if (!caption) return null;
  return (
    <span className={`cat-bar-caption${caption.kind === 'overspent' ? ' over' : ''}`}>
      {captionParts(caption).map((p, i) =>
        typeof p === 'number' ? (
          <span key={i} className="money">
            {amount(p).full}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </span>
  );
}
