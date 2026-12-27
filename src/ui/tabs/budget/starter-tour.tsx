// The one-time tour over a new starter budget's Budget tab, in the phone view: three spotlight steps show the gestures
// that are not obvious (swipe a category to move money, touch and hold it for its menu, pull the list down to sync).
// Finished or skipped once, it stays away: its flag is kept with the budget (dollar-duty.settings.<device>.json), so
// every device of the budget skips it too. It takes the place of the starter toast and the touch-and-hold tip.
import { useEffect, useRef, useState } from 'react';

/** The shared budget setting that says the starter tour was seen; kept in this device's settings file beside the budget. */
export const STARTER_TOUR_SETTING = 'starter-tour.seen';

/** Whether the open budget's settings say the starter tour was seen. */
export const starterTourSeen = (settings: Record<string, boolean>): boolean => settings[STARTER_TOUR_SETTING] === true;

type StepId = 'swipe' | 'hold' | 'pull';

interface TourStep {
  id: StepId;
  kicker: string;
  title: string;
  body: string;
  /** The app's own control this step points at. */
  target: string;
  /** The nth match of `target` on screen. */
  index: number;
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'swipe',
    kicker: 'Move money',
    title: 'Swipe right on a category',
    body: 'Slide a category to the right to reveal Move Money. Keep going to open it at once.',
    target: '.cat-swipe',
    index: 0,
  },
  {
    id: 'hold',
    kicker: 'All its actions',
    title: 'Touch and hold a category',
    body: 'Add a transaction, create a target or edit the category from its menu.',
    target: '.cat-swipe',
    index: 1,
  },
  {
    id: 'pull',
    kicker: 'Keep in sync',
    title: 'Pull down to sync',
    // The list's top row, not Available to Budget above it: the list is what pulls down, and taps on the summary open
    // its sheet rather than syncing.
    body: 'Pull the budget down to check Dropbox for changes from your other devices.',
    target: '.budget .cat-group',
    index: 0,
  },
];

const FALLBACK: TourStep = { id: 'swipe', kicker: '', title: '', body: '', target: '.cat-swipe', index: 0 };

const sameRect = (a: DOMRect, b: DOMRect) =>
  Math.abs(a.x - b.x) < 0.5 &&
  Math.abs(a.y - b.y) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 &&
  Math.abs(a.height - b.height) < 0.5;

/** The `index`th match of `step.target` that is on screen: the month pager keeps the months either side off the screen. */
function useTargetRect(step: TourStep): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    const read = () => {
      const shown = [...document.querySelectorAll(step.target)].filter((e) => {
        const box = e.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          box.right > 0 &&
          box.left < window.innerWidth &&
          box.bottom > 0 &&
          box.top < window.innerHeight
        );
      });
      const box = shown[step.index]?.getBoundingClientRect();
      setRect((was) =>
        box
          ? was && sameRect(was, box)
            ? was
            : new DOMRect(box.x, box.y, box.width, box.height)
          : was === null
            ? was
            : null,
      );
    };
    read();
    const timer = window.setInterval(read, 250);
    window.addEventListener('resize', read);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', read);
    };
  }, [step]);
  return rect;
}

/** The gesture cue's drawing: a row swiped sideways, a press held, or a pull down to a line. */
function GestureGlyph({ kind }: { kind: StepId }) {
  if (kind === 'swipe') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <rect x="2.5" y="7.5" width="8.5" height="9" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path
          className="st-mirror"
          d="M13.5 12h7m-2.6-2.6L20.5 12l-2.6 2.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (kind === 'hold') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        <circle cx="12" cy="12" r="3.2" fill="currentColor" />
        <path
          d="M12 5.2a6.8 6.8 0 0 1 6.8 6.8M6.4 14.6A6.8 6.8 0 0 0 12 18.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          d="M12 2.4a9.6 9.6 0 0 1 9.6 9.6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity=".45"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M12 4v10m-3.2-3.2L12 14l3.2-3.2M5.5 19.5h13"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Dots({ step, total }: { step: number; total: number }) {
  return (
    <span className="st-dots" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i === step ? 'on' : undefined} />
      ))}
    </span>
  );
}

function CloseGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** The tour over the Budget tab. `onDone` is called when the person finishes or skips it. */
export function StarterTour({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const primary = useRef<HTMLButtonElement>(null);
  const total = TOUR_STEPS.length;
  const s = TOUR_STEPS[Math.min(step, total - 1)] ?? FALLBACK;
  const rect = useTargetRect(s);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);
  // Each step has one primary action, focused as it comes up, so Enter or a keyboard moves through the tour.
  useEffect(() => {
    primary.current?.focus();
  }, [step]);
  const last = step === total - 1;
  const pad = 7;
  const hole = rect
    ? {
        left: Math.max(0, rect.left - pad),
        top: Math.max(0, rect.top - pad),
        width: Math.min(window.innerWidth, rect.width + pad * 2),
        height: rect.height + pad * 2,
      }
    : null;
  const cardTop = hole ? Math.min(hole.top + hole.height + 14, Math.max(16, window.innerHeight - 312)) : 220;
  return (
    <div className="st-layer">
      {hole && (
        <div
          className="st-hole"
          style={{ left: `${hole.left}px`, top: `${hole.top}px`, width: `${hole.width}px`, height: `${hole.height}px` }}
          aria-hidden="true"
        />
      )}
      {!hole && <div className="st-scrim" aria-hidden="true" />}
      <section
        key={step}
        className="st-card"
        style={{ top: `${cardTop}px` }}
        role="dialog"
        aria-modal="true"
        aria-label={`Tour step ${step + 1} of ${total}: ${s.title}`}
      >
        <div className="st-card-top">
          <span className="st-kicker">
            {step + 1} of {total} · {s.kicker}
          </span>
          <button type="button" className="st-x" aria-label="Close tour" onClick={onDone}>
            <CloseGlyph />
          </button>
        </div>
        <div className="st-title-row">
          <span className="st-glyph">
            <GestureGlyph kind={s.id} />
          </span>
          <h3>{s.title}</h3>
        </div>
        <p className="st-body">{s.body}</p>
        <div className="st-card-bottom">
          <Dots step={step} total={total} />
          <div className="st-actions">
            <button type="button" className="st-text" onClick={onDone}>
              Skip tour
            </button>
            <button
              ref={primary}
              type="button"
              className="st-primary"
              onClick={() => (last ? onDone() : setStep(step + 1))}
            >
              {last ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
