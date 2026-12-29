// The Available pill, and the marks in it.
import type { Bills, TargetProgress } from '../../engine/budget/model';
import { useView } from '../data/context';
import { CARRY_TIP, pillState, pillTip } from '../model/pill';

/**
 * A category's Available as the phone's pill: green, grey at zero, red when overspent, with YNAB 4's arrow when the
 * overspending is kept in the category; yellow on new YNAB's rules when the overspending is owed on a credit card.
 * `titled`: a pill on its own says what its colour means in a native title; inside the Available button, its tooltip says it.
 */
export function BalancePill({
  available,
  carry,
  credit = false,
  target,
  cardShort,
  bills,
  titled = true,
  changed,
  uncategorized = false,
}: {
  available: number;
  carry: boolean;
  credit?: boolean;
  target?: TargetProgress;
  cardShort?: number;
  bills?: Bills;
  titled?: boolean;
  changed?: 'a' | 'b';
  uncategorized?: boolean;
}) {
  const { currency } = useView();
  const { kind, owed, under } = pillState(currency, available, credit, target, cardShort, bills);
  const title = titled
    ? pillTip(currency, available, false, credit, target, uncategorized, cardShort, bills)[0]
    : undefined;
  return (
    <span
      className={`dd-avail ${kind}${owed ? ' credit' : ''}${under ? ' under' : ''}`}
      title={title}
      data-changed={changed}
    >
      {owed && <PillGlyph name="card" />}
      {kind !== 'neg' && (bills ? <PillGlyph name="calendar" /> : target && <TargetMark target={target} />)}
      <span className="money">{currency.format(kind === 'zero' ? 0 : available)}</span>
      {carry && <span title={titled ? CARRY_TIP : undefined}>→</span>}
    </span>
  );
}

/** The pill's other marks, as new YNAB's: a calendar for scheduled bills it can't cover yet, a card for overspending owed on one. */
function PillGlyph({ name }: { name: 'calendar' | 'card' }) {
  return (
    <svg
      className="dd-target-mark"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {name === 'calendar' ? (
        <path d="M2 2.5h8v8H2zM2 5.2h8M4 1v2.2M8 1v2.2" />
      ) : (
        <path d="M1 2.5h10v7H1zM1 5h10M3 7.5h2" />
      )}
    </svg>
  );
}

/**
 * A target's state at a glance inside its pill, as new YNAB marks it: a ring filling clockwise with what is funded while
 * it falls short or is on track for a later month, a ticked disc once met, and a small "zz" while snoozed. Words say the same in the row's caption, so the
 * mark is a picture only. None on an overspent pill, whose red says more.
 */
function TargetMark({ target }: { target: TargetProgress }) {
  if (target.state === 'snoozed')
    return (
      <svg className="dd-target-mark" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        <path
          d="M1 5.5h4.5L1 11h4.5M6.5 1H11L6.5 6.5H11"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  // On track for a later month, or a balance not yet reached, is not met: its ring says how far it has got.
  const met = target.state !== 'underfunded' && (target.due === 'month' || target.left <= 0);
  const f = met ? 1 : Math.min(0.999, Math.max(0, target.percent / 100));
  const a = 2 * Math.PI * f;
  const x = 6 + 4 * Math.sin(a);
  const y = 6 - 4 * Math.cos(a);
  return (
    <svg className="dd-target-mark" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      {met ? (
        <>
          <circle cx="6" cy="6" r="5.5" fill="currentColor" />
          <path
            d="M3.4 6.2l1.8 1.8 3.4-3.6"
            fill="none"
            stroke="var(--dd-pill)"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <circle cx="6" cy="6" r="5" fill="none" stroke="currentColor" strokeWidth="1.2" />
          {f > 0 && (
            <path d={`M6 6V2A4 4 0 ${f > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`} fill="currentColor" />
          )}
        </>
      )}
    </svg>
  );
}
