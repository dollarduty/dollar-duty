// Actual's notifications (desktop-client/src/components/Notifications): what the budget reports doing, at the bottom
// of the reading end, newest in front, with the phone's words and its Undo or Redo (engine/words/receipt.ts). The look
// is the "Quiet" design: a plain card, the status in a small
// badge, an outlined Undo. Several fold into a deck that fans out under the pointer or focus, which also holds every
// timer; each is closed by its
// X, always shown (no swiping here: that is a finger's gesture). Each goes after a while, except a problem, which stays until closed.
// A sync problem is a toast too (problem-note.ts): one the next sync deals with closes itself, one that needs you stays
// with its button, offline has none (the line under the account's email says it, AccountMenu.tsx), and "Synced"
// A new build waiting is a toast too, until closed, with Reopen (views/update.ts).
// follows when one clears. Changes that have waited ten minutes to go up, whatever the reason, offline too, get a
// warning that stays until closed (sync-note.ts STUCK_MS): they are the ones not in Dropbox yet.
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { freshLoanOffers, LOAN_WORDS, loanCharge, stillOffered } from '../../engine/budget/plan';
import type { Problem } from '../../engine/budget/session';
import { scheduleOffer } from '../../engine/budget/changes';
import { starterOf } from '../../engine/prefs/starter';
import { DATED_AHEAD, DATED_AHEAD_MS } from '../../engine/words/one-time';
import { needsYou, problemWords } from '../../engine/words/problem';
import { STARTER_WORDS } from '../../engine/words/starter';
import { offerOf, quiet, receiptTone, receiptWords } from '../../engine/words/receipt';
import { reopenApp, UPDATE_READY_WORDS, UPDATE_REOPEN_LABEL, useUpdateReady } from '../../views/update';
import { useBudgets, useDevice, useOpenBudget, useView } from '../data/context';
import { keyLabel } from '../model/menubar';
import { Icon } from '../kit';
import { Money } from '../ui/Money';
import { STUCK_MS, stuckWords } from '../model/sync-note';
import { onPromptCopied, PROMPT_PAGE } from './help-items';
import { onShowProblem, useProblem, useWaitingSince } from './problem-note';

type Tone = ReturnType<typeof receiptTone>;

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** Undo's and Redo's keys on their buttons' tooltips, so the toast teaches the key the title bar has no button for. */
const offerKey = (label: string) =>
  label === 'Undo' ? keyLabel('Z', MAC) : label === 'Redo' ? keyLabel('Z', MAC, true) : undefined;

interface Note {
  id: number;
  tone: Tone;
  words: ReactNode;
  offer?: { label: string; run: () => void };
  /** A second button, before `offer`. */
  also?: { label: string; run: () => void };
  /** A sync problem's toast, the "Synced" after one, changes stuck waiting, or a new build waiting: there is one of each at most. */
  about?: 'problem' | 'synced' | 'stuck' | 'update' | 'starter';
  /** The person closed it, or took its offer. */
  onClosed?: () => void;
  /** Leaving: drawn on its way out, then removed. */
  out: boolean;
  /** How long it stays, in ms; 0 stays until closed (a problem has to be read). */
  lasts: number;
}

interface Pos {
  y: number;
  s: number;
  o: number;
  z: number;
  h?: number;
  behind?: boolean;
}

/** The most shown at once; a fourth sends the oldest away. */
const MAX = 3;
const GAP = 10;
/** How much of each card behind shows above the front one, folded. */
const PEEK = 12;
/** The exit's length, in notifications.css (--dd-note-out). */
const OUT_MS = 180;

const lastsFor = (tone: Tone, offer: boolean) => (tone === 'error' ? 0 : offer ? 5000 : 2500);
/** A problem the next sync deals with: long enough to read the sentence. */
const PASSING_MS = 6000;
const SYNCED_MS = 2500;
/** A loan payment's interest, offered: long enough to read the amount and answer. The loan's panel keeps the offer after. */
const CHARGE_MS = 10_000;

/** The button that fixes a problem, when one can: sign in again (the landing page signs in), open Dropbox, sync. */
function fixFor(p: Problem, sync: () => void): Note['offer'] {
  switch (p.kind) {
    case 'signed-out':
      return { label: 'Sign in', run: () => window.location.assign('/') };
    case 'no-space':
      // The self-hosted server's disk is the person's own: there is no page to open.
      if (import.meta.env.VITE_SELF_HOST === '1') return { label: 'Try again', run: sync };
      return { label: 'Open Dropbox', run: () => window.open('https://www.dropbox.com/', '_blank', 'noopener') };
    case 'still-waiting':
      return { label: 'Sync now', run: sync };
    case 'transport':
    case 'not-saved':
    case 'conflict':
    case 'failed':
      return { label: 'Try again', run: sync };
    default:
      return undefined;
  }
}

/** Says whether Help's "Copy setup prompt" copied it (help-items.ts), and where to read it when it didn't. */
function useCopiedPromptNote(push: (note: Omit<Note, 'id' | 'out'>) => void) {
  useEffect(
    () =>
      onPromptCopied((copied) =>
        copied
          ? push({ tone: 'positive', words: 'Copied to clipboard', lasts: lastsFor('positive', false) })
          : push({
              tone: 'warning',
              words: 'The setup prompt could not be copied.',
              offer: { label: 'Open it', run: () => window.open(PROMPT_PAGE, '_blank', 'noopener') },
              lasts: lastsFor('warning', true),
            }),
      ),
    [push],
  );
}

export function Notifications({ onSwitch }: { onSwitch: () => void }) {
  const budgets = useBudgets();
  const open = useOpenBudget();
  const [notes, setNotes] = useState<Note[]>([]);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const next = useRef(0);
  const [held, setHeld] = useState(false);
  const heldRef = useRef(held);
  heldRef.current = held;
  const timers = useRef(new Map<number, { left: number; start: number; handle: number }>());

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t.handle);
    timers.current.delete(id);
    setNotes((n) => n.map((x) => (x.id === id ? { ...x, out: true } : x)));
    window.setTimeout(() => setNotes((n) => n.filter((x) => x.id !== id)), OUT_MS + 40);
  }, []);

  const push = useCallback(
    (note: Omit<Note, 'id' | 'out'>) => {
      const id = next.current++;
      const live = notesRef.current.filter((x) => !x.out);
      // The update's toast and the starter budget's are never the ones sent away: they stay until closed.
      const oldest = live.find((x) => x.about !== 'update' && x.about !== 'starter');
      if (live.length >= MAX && oldest) dismiss(oldest.id);
      const n = { ...note, id, out: false };
      notesRef.current = [...notesRef.current, n];
      setNotes((x) => [...x, n]);
      const { lasts } = note;
      if (lasts)
        timers.current.set(id, {
          left: lasts,
          start: Date.now(),
          handle: heldRef.current ? 0 : window.setTimeout(() => dismiss(id), lasts),
        });
    },
    [dismiss],
  );

  useEffect(
    () =>
      budgets.watch(({ budget, told }) => {
        if (budget !== open.path) return;
        for (const receipt of told) {
          if (quiet(receipt)) continue;
          const tone = receiptTone(receipt);
          const offer = offerOf(receipt);
          const undo = offer ? { label: offer.label, run: () => open.undoOrRedo(offer.entry) } : undefined;
          // An edit that dated a transaction ahead: it counts now, and can wait for its day instead.
          const id = receipt.kind === 'recorded' ? receipt.ahead : undefined;
          const ahead = id && scheduleOffer(open.view(), id);
          if (id && ahead) {
            const schedule = () => {
              const still = scheduleOffer(open.view(), id);
              if (still) open.change(still.change);
            };
            push({
              tone,
              words: DATED_AHEAD.words(ahead.losesCheck),
              also: { label: DATED_AHEAD.schedule, run: schedule },
              offer: undo,
              lasts: DATED_AHEAD_MS,
            });
            continue;
          }
          push({ tone, words: receiptWords(receipt), offer: undo, lasts: lastsFor(tone, !!offer) });
        }
      }),
    [budgets, open, push],
  );

  // A payment to a loan came in with no interest recorded: its charge offered once, written only by Add.
  const view = useView();
  const seenPayments = useRef<{ path: string; seen: Set<string> | null }>({ path: '', seen: null });
  useEffect(() => {
    const was = seenPayments.current;
    const { offers, seen } = freshLoanOffers(view, was.path === view.path ? was.seen : null);
    seenPayments.current = { path: view.path, seen };
    for (const o of offers.slice(-MAX))
      push({
        tone: 'positive',
        words: (
          <>
            {LOAN_WORDS.offerCharge(o.escrow, o.accountName)} <Money amount={o.amount} symbol />
          </>
        ),
        offer: {
          label: LOAN_WORDS.addCharge,
          run: () => void (stillOffered(open.view(), o) && open.change(loanCharge(o))),
        },
        lasts: CHARGE_MS,
      });
  }, [view, open, push]);
  useCopiedPromptNote(push);
  const updateReady = useUpdateReady();
  useEffect(() => {
    if (!updateReady) return;
    push({
      about: 'update',
      tone: 'positive',
      words: UPDATE_READY_WORDS,
      offer: { label: UPDATE_REOPEN_LABEL, run: reopenApp },
      lasts: 0,
    });
  }, [updateReady, push]);

  // The starter budget made for someone who had none: whose it is, and the way to one they already have, until closed.
  const { settings } = useDevice();
  const saidStarter = useRef(false);
  useEffect(() => {
    const starter = starterOf(settings);
    if (saidStarter.current || !view.loaded || !starter.isNew(view.path)) return;
    saidStarter.current = true;
    push({
      about: 'starter',
      tone: 'positive',
      words: STARTER_WORDS.notice,
      offer: { label: STARTER_WORDS.other, run: onSwitch },
      onClosed: starter.closeNotice,
      lasts: 0,
    });
  }, [settings, view.loaded, view.path, onSwitch, push]);

  // The sync problem: a toast when it starts or changes, gone when it clears, with "Synced" after it.
  const problem = useProblem();
  const { status, waiting } = view;
  const problemRef = useRef(problem);
  problemRef.current = problem;
  const said = useRef<Problem['kind'] | null>(null);
  const sayProblem = useCallback(
    (p: Problem, lasts: number) => {
      for (const n of notesRef.current) if ((n.about === 'problem' || n.about === 'synced') && !n.out) dismiss(n.id);
      // Its button leaves the toast up: Try again can fail again, and the toast goes when the problem does.
      push({
        about: 'problem',
        tone: needsYou(p) ? 'error' : 'warning',
        words: problemWords(p),
        offer: fixFor(p, () => void open.sync()),
        lasts,
      });
    },
    [open, push, dismiss],
  );
  useEffect(() => {
    const was = said.current;
    said.current = problem?.kind ?? null;
    if (said.current === was) return;
    if (problem && problem.kind !== 'offline') return sayProblem(problem, needsYou(problem) ? 0 : PASSING_MS);
    for (const n of notesRef.current) if (n.about === 'problem' && !n.out) dismiss(n.id);
    // Only when the sync that cleared it sent everything: "Every change is in Dropbox" has to be true.
    if (!problem && was && status.kind === 'ok' && waiting === 0)
      push({ about: 'synced', tone: 'positive', words: 'Synced. Every change is in Dropbox.', lasts: SYNCED_MS });
  }, [problem, status.kind, waiting, sayProblem, push, dismiss]);
  // Changes waiting STUCK_MS: one warning, until closed, each time they start to wait; gone once they are all up.
  const waitingSince = useWaitingSince();
  const waitingRef = useRef(waiting);
  waitingRef.current = waiting;
  useEffect(() => {
    if (waitingSince === null) {
      for (const n of notesRef.current) if (n.about === 'stuck' && !n.out) dismiss(n.id);
      return;
    }
    // A problem that needs the person has its own toast up until closed, which says the changes are kept: not twice.
    const say = () => {
      const p = problemRef.current;
      if (!(p && needsYou(p)))
        push({ about: 'stuck', tone: 'warning', words: stuckWords(waitingRef.current), lasts: 0 });
    };
    const timer = window.setTimeout(say, Math.max(0, waitingSince + STUCK_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [waitingSince, push, dismiss]);
  // Opening the account's menu while a problem holds: the problem's toast again, until closed, if it is not up.
  useEffect(
    () =>
      onShowProblem(() => {
        const p = problemRef.current;
        if (p && !notesRef.current.some((n) => n.about === 'problem' && !n.out)) sayProblem(p, 0);
      }),
    [sayProblem],
  );

  // Hold every timer while the pointer or focus is on the stack; carry on with what was left after.
  useEffect(() => {
    const now = Date.now();
    for (const [id, t] of timers.current) {
      if (held && t.handle) {
        clearTimeout(t.handle);
        t.left -= now - t.start;
        t.handle = 0;
      } else if (!held && !t.handle) {
        t.start = now;
        t.handle = window.setTimeout(() => dismiss(id), Math.max(0, t.left));
      }
    }
  }, [held, dismiss]);

  useEffect(() => {
    const all = timers.current;
    return () => {
      for (const t of all.values()) clearTimeout(t.handle);
    };
  }, []);

  // Where each card sits: a list while held, a folded deck otherwise. A card on its way out keeps its last place.
  const [heights, setHeights] = useState<Record<number, number>>({});
  const report = useCallback((id: number, h: number) => setHeights((m) => (m[id] === h ? m : { ...m, [id]: h })), []);
  const last = useRef(new Map<number, Pos>());
  const shown = notes.filter((n) => !n.out).reverse();
  const front = heights[shown[0]?.id] ?? 64;
  let acc = 0;
  shown.forEach((n, i) => {
    const h = heights[n.id] ?? 64;
    last.current.set(
      n.id,
      held
        ? { y: acc, s: 1, o: 1, z: MAX - i, h }
        : { y: i * PEEK, s: 1 - i * 0.05, o: i < MAX ? 1 : 0, z: MAX - i, h: i ? front : h, behind: i > 0 },
    );
    acc += h + GAP;
  });
  for (const id of last.current.keys()) if (!notes.some((n) => n.id === id)) last.current.delete(id);
  const height = shown.length === 0 ? 0 : held ? acc - GAP : front + (Math.min(shown.length, MAX) - 1) * PEEK;

  return (
    <section
      className="dd-notes"
      role="status"
      aria-label="Notifications"
      style={{ height }}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setHeld(false);
      }}
    >
      {notes.map((n) => (
        <Slot key={n.id} note={n} pos={last.current.get(n.id) ?? { y: 0, s: 1, o: 1, z: MAX }} report={report}>
          <NoteCard
            note={n}
            pos={last.current.get(n.id)}
            held={held}
            onClose={() => {
              n.onClosed?.();
              dismiss(n.id);
            }}
            onOffer={() => {
              if (n.about !== 'problem') dismiss(n.id);
              n.offer?.run();
            }}
            onAlso={() => {
              dismiss(n.id);
              n.also?.run();
            }}
          />
        </Slot>
      ))}
    </section>
  );
}

function Slot({
  note,
  pos,
  report,
  children,
}: {
  note: Note;
  pos: Pos;
  report: (id: number, h: number) => void;
  children: React.ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [fresh, setFresh] = useState(true);
  useLayoutEffect(() => {
    const row = el.current?.querySelector<HTMLElement>('.dd-note-row');
    if (!row) return;
    // The row's own height (it is never clipped), plus the card's two edges.
    const measure = () => report(note.id, row.offsetHeight + 2);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(row, { box: 'border-box' });
    return () => ro.disconnect();
  }, [note.id, report]);
  return (
    <div
      ref={el}
      className="dd-note-slot"
      data-fresh={fresh ? '' : undefined}
      data-out={note.out ? '' : undefined}
      onAnimationEnd={(e) => {
        if (e.animationName === 'dd-note-in') setFresh(false);
      }}
      style={{ transform: `translateY(${-pos.y}px) scale(${pos.s})`, opacity: pos.o, zIndex: pos.z }}
    >
      {children}
    </div>
  );
}

function NoteCard({
  note,
  pos,
  held,
  onClose,
  onOffer,
  onAlso,
}: {
  note: Note;
  pos?: Pos;
  held: boolean;
  onClose: () => void;
  onOffer: () => void;
  onAlso: () => void;
}) {
  const { tone, words, offer, also, lasts } = note;
  return (
    <div className="dd-note" data-tone={tone} data-behind={pos?.behind ? '' : undefined} style={{ height: pos?.h }}>
      <div className="dd-note-row">
        <span className="dd-note-glyph" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={GLYPHS[tone]} />
          </svg>
        </span>
        <p className="dd-note-words">{words}</p>
        {also && (
          <button type="button" className="dd-note-offer" onClick={onAlso}>
            {also.label}
          </button>
        )}
        {offer && (
          <button type="button" className="dd-note-offer" title={offerKey(offer.label)} onClick={onOffer}>
            {offer.label}
          </button>
        )}
      </div>
      <button type="button" className="dd-note-close" aria-label="Close" onClick={onClose}>
        <Icon name="close" size={12} />
      </button>
      {lasts > 0 && (
        <span
          className="dd-note-timer"
          aria-hidden="true"
          style={{ animationDuration: `${lasts}ms`, animationPlayState: held ? 'paused' : 'running' }}
        />
      )}
    </div>
  );
}

const GLYPHS: Record<Tone, string> = {
  positive: 'M5 12.5l4.5 4.5L19 7.5',
  warning: 'M12 7v6M12 17v.01',
  error: 'M7 7l10 10M17 7L7 17',
};
