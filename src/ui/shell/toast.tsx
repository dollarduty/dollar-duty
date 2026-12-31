import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { balanceKind, type Currency } from '../../engine/budget/model';
import type { Budgets, OpenBudget, Receipt } from '../../engine/budget/session';
import { type Figures, figuresOf, type Moved, whatMoved } from '../../engine/budget/view';
import { freshLoanOffers, LOAN_WORDS, loanCharge, type LoanOffer, stillOffered } from '../../engine/budget/plan';
import { scheduleOffer } from '../../engine/budget/changes';
import { DATED_AHEAD, DATED_AHEAD_MS } from '../../engine/words/one-time';
import { offerOf, QUIET, receiptTone, receiptWords } from '../../engine/words/receipt';
import { useUiMemory } from '../context';
import { draftForUndo, type ReopenEntry, type SavedEntryDraft, takeSavedDraft } from '../context/saved-entry';
import { topSheet, watchTopSheet } from '../kit/sheet';
import { useTween } from '../../views/tween';
import { ToastClose } from './toast-close';

/** How long after tapping a toast action the same history entry ignores another tap, so a double tap on Undo can't turn into a Redo. */
const TAP_GUARD_MS = 350;

export { offerOf, receiptWords, unsyncedWords } from '../../engine/words/receipt';

/** How long a figure in the toast takes to count from what it was to what it is. */
const COUNT_MS = 600;
/** The most figures one toast shows; a bigger split says how many more. */
const MOST = 3;
/** How long a loan payment's interest is offered: long enough to read the amount and answer. The Loan sheet keeps the offer after. */
const CHARGE_MS = 10_000;

/**
 * The Budget tab's Available pill, its figure counting from what it was to what it is now. Its colour follows the figure
 * as it counts, so it turns grey at zero and red past it at the moment it crosses.
 */
function CountingPill({ from, to, currency }: { from: number; to: number; currency: Currency }) {
  const v = useTween(to, COUNT_MS, 250, from);
  return (
    <span className={`avail toast-pill ${balanceKind(currency, v)} ${v === to && from !== to ? 'landed' : ''}`}>
      <bdi className="money">{currency.format(v)}</bdi>
    </span>
  );
}

const watchSheet = (tell: () => void) => watchTopSheet(document, tell);
const currentSheet = () => topSheet(document);

/**
 * A short confirmation above the dock for whatever the budget reports doing, with the receipt's Undo or Redo. For a
 * saved transaction, and for an Undo or Redo, it shows what changed instead of saying so: each category's Available (or
 * Available to Budget) as one figure counting to its new value.
 */
export function Toast({
  budgets,
  open,
  onReopen,
}: {
  budgets: Pick<Budgets, 'watch'>;
  open: Pick<OpenBudget, 'path' | 'undoOrRedo' | 'view' | 'change'>;
  onReopen?: (reopen: ReopenEntry) => void;
}) {
  const [shown, setShown] = useState<{ receipt: Receipt; moved: Moved[]; at: number; ahead?: string } | null>(null);
  // Payments to a loan that came in with no interest recorded, each offered its charge once no receipt is showing.
  const [charges, setCharges] = useState<LoanOffer[]>([]);
  const timer = useRef(0);
  const memory = useUiMemory();
  const reopen = useRef(onReopen);
  reopen.current = onReopen;
  // The saved transaction draft whose Undo is in flight, to reopen the entry sheet once the budget reports the Undo went through.
  const pendingUndo = useRef<{ entry: string; saved: SavedEntryDraft } | null>(null);
  // The toast object whose action was just tapped, so a second tap on the same toast does nothing; and the same entry's
  // action for a moment after, so a double tap turning Undo into Redo in place doesn't redo the change.
  const acted = useRef<object | null>(null);
  const lastTap = useRef<{ entry: string; at: number } | null>(null);
  // The figures on screen before the latest change, to tell what it moved.
  const before = useRef<Figures | null>(null);
  // How long the toast shown stays (long enough to reach Undo), and whether a pointer or focus is on it. While it is
  // held it waits; let go, it has its full time again (WCAG 2.2.1). Its Undo is also in Recent Moves after it goes.
  const lasts = useRef(0);
  const held = useRef(false);
  const wait = () => {
    clearTimeout(timer.current);
    if (!held.current && lasts.current > 0) timer.current = window.setTimeout(() => setShown(null), lasts.current);
  };
  const hold = (on: boolean) => {
    held.current = on;
    if (on) clearTimeout(timer.current);
    else wait();
  };
  const dismiss = () => {
    clearTimeout(timer.current);
    held.current = false;
    setShown(null);
  };
  useEffect(() => {
    before.current = figuresOf(open.view());
    let { seen } = freshLoanOffers(open.view(), null);
    setCharges([]);
    const stop = budgets.watch(({ budget, told }) => {
      if (budget !== open.path) return;
      const view = open.view();
      const was = before.current;
      before.current = figuresOf(view);
      for (const r of told) {
        if (r.kind === 'recorded' && QUIET.has(r.done)) continue;
        if (r.kind === 'undone' && pendingUndo.current?.entry === r.entry) {
          const saved = pendingUndo.current.saved;
          pendingUndo.current = null;
          takeSavedDraft(memory.savedEntryDrafts, r.entry);
          reopen.current?.({ ...saved, entry: r.entry });
        }
        // A save shows what it changed; so do its Undo and Redo, the figure counting back to where it was.
        const shows =
          (r.kind === 'recorded' && r.done === 'transaction-saved') || r.kind === 'undone' || r.kind === 'redone';
        // An edit that dated a transaction ahead: it counts now, and can wait for its day instead.
        const ahead = r.kind === 'recorded' && r.ahead && scheduleOffer(view, r.ahead) ? r.ahead : undefined;
        setShown({ receipt: r, moved: shows && was ? whatMoved(was, view) : [], at: Date.now(), ahead });
        // Like desktop's error toasts, a change lost or not sent stays until the person closes it.
        lasts.current = receiptTone(r) === 'error' ? 0 : ahead ? DATED_AHEAD_MS : offerOf(r) ? 5000 : 2000;
        wait();
      }
      const fresh = freshLoanOffers(view, seen);
      seen = fresh.seen;
      if (fresh.offers.length) setCharges((c) => [...c, ...fresh.offers]);
    });
    return () => {
      stop();
      clearTimeout(timer.current);
    };
  }, [budgets, open]);
  // An open sheet is modal: over the page, and the page behind it takes no taps. The toast shows inside it meanwhile.
  const sheet = useSyncExternalStore(watchSheet, currentSheet);
  // Moving drops the toast's element without its pointer or focus leaving it, so it would be held for good.
  useEffect(() => {
    if (held.current) hold(false);
  }, [sheet]);
  const offer = shown && offerOf(shown.receipt);
  const moved = shown?.moved ?? [];
  const ahead = shown?.ahead ? scheduleOffer(open.view(), shown.ahead) : null;
  const currency = moved.length ? open.view().currency : null;
  // The status region is always there, empty between toasts: a screen reader announces what comes into a live region,
  // and can miss one that arrives with its words already in it.
  const region = (
    <div className="toast-region" role="status">
      {!shown && charges[0] && (
        <ChargeToast
          key={charges[0].payment}
          offer={charges[0]}
          currency={open.view().currency}
          onAdd={() => stillOffered(open.view(), charges[0]) && open.change(loanCharge(charges[0]))}
          onDone={() => setCharges((c) => c.slice(1))}
        />
      )}
      {shown && (
        // biome-ignore lint/a11y/noStaticElementInteractions: not a control; a pointer over it or focus inside it (its Undo) holds the toast up
        <div
          key={shown.at}
          className={`toast ${moved.length ? 'has-figures' : ahead ? 'has-two' : ''}`}
          // A tap focuses it, which shows words cut at two lines (shell.css).
          tabIndex={-1}
          onPointerEnter={() => hold(true)}
          onPointerLeave={() => hold(false)}
          onFocus={() => hold(true)}
          onBlur={() => hold(false)}
        >
          {currency ? (
            <span className="toast-figures">
              {/* Read once, as it ends: a screen reader would otherwise hear every step of the count. */}
              <span className="toast-said">{`${receiptWords(shown.receipt)}. ${moved.map((m) => `${m.name} ${currency.format(m.to)}`).join(', ')}`}</span>
              {moved.slice(0, moved.length > MOST ? MOST - 1 : MOST).map((m) => (
                <span key={m.id ?? ''} className="toast-figure" aria-hidden>
                  <span className="toast-name">{m.name}</span>
                  <CountingPill from={m.from} to={m.to} currency={currency} />
                </span>
              ))}
              {moved.length > MOST && (
                <span className="toast-more" aria-hidden>{`and ${moved.length - (MOST - 1)} more`}</span>
              )}
            </span>
          ) : (
            <span className="toast-words">
              {ahead ? DATED_AHEAD.words(ahead.losesCheck) : receiptWords(shown.receipt)}
            </span>
          )}
          <span className="toast-buttons">
            {ahead && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  if (acted.current === shown) return;
                  acted.current = shown;
                  dismiss();
                  open.change(ahead.change);
                }}
              >
                {DATED_AHEAD.schedule}
              </button>
            )}
            {offer && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  if (acted.current === shown) return;
                  const now = Date.now();
                  if (lastTap.current?.entry === offer.entry && now - lastTap.current.at < TAP_GUARD_MS) return;
                  acted.current = shown;
                  lastTap.current = { entry: offer.entry, at: now };
                  const saved = draftForUndo(memory.savedEntryDrafts, offer);
                  dismiss();
                  if (saved && reopen.current) {
                    pendingUndo.current = { entry: offer.entry, saved };
                    open.undoOrRedo(offer.entry);
                    if (pendingUndo.current?.entry === offer.entry) pendingUndo.current = null;
                  } else {
                    open.undoOrRedo(offer.entry);
                  }
                }}
              >
                {offer.label}
              </button>
            )}
            <ToastClose onClose={dismiss} />
          </span>
        </div>
      )}
    </div>
  );
  return sheet ? createPortal(region, sheet) : region;
}

/** A loan payment's interest and escrow, offered with the amount it would add; only Add writes it. */
function ChargeToast({
  offer,
  currency,
  onAdd,
  onDone,
}: {
  offer: LoanOffer;
  currency: Currency;
  onAdd: () => void;
  onDone: () => void;
}) {
  const [held, setHeld] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (held) return;
    const t = window.setTimeout(() => done.current(), CHARGE_MS);
    return () => clearTimeout(t);
  }, [held]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: not a control; a pointer over it or focus inside it holds the toast up
    <div
      className="toast"
      tabIndex={-1}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {/* The amount stands outside the words that are trimmed, so a long account name never cuts it. */}
      <span className="toast-ask">
        <span className="toast-words">{LOAN_WORDS.offerCharge(offer.escrow, offer.accountName)}</span>{' '}
        <span className="money">{currency.format(offer.amount)}</span>
      </span>
      <button
        type="button"
        className="toast-action"
        onClick={() => {
          onDone();
          onAdd();
        }}
      >
        {LOAN_WORDS.addCharge}
      </button>
      <ToastClose onClose={onDone} />
    </div>
  );
}
