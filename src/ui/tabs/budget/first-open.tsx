// The Budget tab the first time a budget is opened on this phone: nothing of it is known yet, so a few grey rows of the
// list's shape, and a card with how far the read is (the budget's status, engine/budget/session/session.ts progressOf). Once the
// full file is read, its own groups and categories (`list`, drawn from the status's outline) take the grey rows' place
// while the changes after it download. The first read is the slow one; after it the phone keeps a copy, and later opens
// draw the last screen (last-seen.ts).
import { type ReactNode, useEffect, useState } from 'react';
import type { Category, Month } from '../../../engine/budget/model';
import type { Status } from '../../../engine/budget/session';
import { firstOpenWords } from '../../../engine/words/problem';

const STEPS = ['Reach Dropbox', 'Read the budget', 'Download changes', 'Work out this month'] as const;
/** A read longer than this says to keep the app open: iOS may pause a home-screen app in the background. */
const SLOW_MS = 8000;
const GROUPS = [3, 3, 2];
const WIDTHS = ['52%', '38%', '46%', '60%', '34%', '44%', '56%', '40%'];

/** Which step the read is at, from the status: the full file, then its diffs, then the month worked out from them. */
export function stepOf(status: Status): { step: number; done?: number; total?: number } {
  const p = status.progress;
  if (!p) return { step: 0 };
  if (p.step === 'read') return { step: 1 };
  return p.done < p.total ? { step: 2, done: p.done, total: p.total } : { step: 3 };
}

/** A month with no figures, for drawing the outline's rows with Hide Amounts on: every figure is a bar there. */
export function blankMonth(month: string, categories: Category[]): Month {
  const rows: Month['categories'] = Object.fromEntries(
    categories.filter((c) => !c.income).map((c) => [c.id, [0, 0, 0]]),
  );
  return {
    month,
    notBudgetedLastMonth: 0,
    overspentLastMonth: 0,
    income: 0,
    budgeted: 0,
    outflows: 0,
    remaining: 0,
    availableToBudget: 0,
    categories: rows,
    note: '',
    notes: {},
    waiting: [],
    hasData: false,
    scheduled: {},
    upcoming: {},
  };
}

export function FirstOpen({ status, onRetry, list }: { status: Status; onRetry: () => void; list?: ReactNode }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, []);
  const at = stepOf(status);
  const trouble = status.kind === 'error' && status.problem ? status.problem : null;
  const share = at.step === 2 && at.total ? (at.done ?? 0) / at.total : 0;
  // Reach 0–10%, the full file to 25%, the diffs to 90%, the month the rest.
  const progress = [0.04, 0.1, 0.25 + 0.65 * share, 0.95][at.step];
  let r = 0;
  return (
    // With the budget's own rows, they are the scroller (inert, as a later open's are) and this holds them and the card.
    <div className={list ? 'first-open' : 'tab-scroller first-open'}>
      {list ?? (
        <div className="pending-skeleton first-open-list" aria-hidden="true">
          <span className="pending-bone first-open-atb" />
          {GROUPS.map((n, g) => (
            <section key={g} className="first-open-group">
              <div className="first-open-head">
                <span className="pending-bone" style={{ width: `${30 + g * 6}%` }} />
              </div>
              {Array.from({ length: n }, (_, k) => (
                <div key={k} className="first-open-row">
                  <span className="pending-bone" style={{ width: WIDTHS[r++ % WIDTHS.length] }} />
                  <span className="pending-bone first-open-pill" />
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
      <section className="first-open-card" aria-label="Opening your budget">
        <ol className="first-open-steps">
          {STEPS.map((s, i) => (
            <li
              key={s}
              className={i < at.step ? 'done' : i === at.step ? (trouble ? 'stopped' : 'now') : ''}
              aria-current={i === at.step ? 'step' : undefined}
            >
              <span className="first-open-mark" aria-hidden="true">
                {i < at.step ? '✓' : ''}
              </span>
              <span className="first-open-step">{s}</span>
              {i === 2 && at.step === 2 && at.total !== undefined && (
                <span className="first-open-count">
                  <bdi>{(at.done ?? 0).toLocaleString()}</bdi> of <bdi>{at.total.toLocaleString()}</bdi>
                </span>
              )}
            </li>
          ))}
        </ol>
        <div
          className="first-open-progress"
          role="progressbar"
          aria-label="Opening your budget"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <span style={{ transform: `scaleX(${progress})` }} />
        </div>
        {trouble ? (
          <div className="first-open-trouble" role="alert">
            <span>{firstOpenWords(trouble)}</span>
            <button type="button" onClick={onRetry}>
              Try Again
            </button>
          </div>
        ) : (
          <p className="first-open-note" role="status">
            {slow
              ? 'Keep Dollar Duty open while it reads your budget. This happens only the first time.'
              : 'The first time takes longer. After this, your budget opens right away.'}
          </p>
        )}
      </section>
    </div>
  );
}
