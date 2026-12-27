// Reconcile Account and Adjust Balance, as desktop's (ReconciliationStatementDialog with the reconciliation footer, and
// AccountBalanceDialog): the statement's date and balance, what the cleared transactions come to against it, and an
// adjustment for any difference. A liability's balance is entered as what is owed, unless it is overpaid. Find Matches
// offers the uncleared transactions that add up to the difference, as the desktop's reconcile bar does.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Account, Currency, Transaction } from '../../../engine/budget/model';
import type { Change } from '../../../engine/budget/changes';
import type { Saved } from '../../../engine/budget/session';
import {
  adjustBalanceChange,
  clearedThrough,
  isLiability,
  MATCH_WORDS,
  reconcileChange,
  reconcileDifference,
  reconcileMatches,
  typedBalance,
} from '../../../engine/edit';
import { ActionSheet, ConfirmButton, type IosSheet, Section, useElementEvent, CloseButton } from '../../kit';
import { failureWords } from '../../../engine/words/problem';

function BalanceField({
  label,
  text,
  setText,
  liability,
  overpaid,
  setOverpaid,
  currency,
}: {
  label: string;
  text: string;
  setText: (t: string) => void;
  liability: boolean;
  overpaid: boolean;
  setOverpaid: (o: boolean) => void;
  currency: Currency;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  return (
    <Section title={label}>
      <input
        ref={field}
        className="ios-row ios-field"
        inputMode="decimal"
        value={text}
        placeholder={currency.plain(0)}
        aria-label={label}
        enterKeyHint="done"
        onInput={(e) => setText(e.currentTarget.value)}
      />
      {liability && (
        <label className="ios-row">
          <span className="ios-row-label grow">Overpaid</span>
          <input
            type="checkbox"
            {...{ switch: '' }}
            role="switch"
            aria-checked={overpaid}
            checked={overpaid}
            onChange={(e) => setOverpaid(e.currentTarget.checked)}
          />
        </label>
      )}
    </Section>
  );
}

/** The uncleared transactions that add up to the difference, one match at a time, the likeliest first. Nothing clears until Clear. */
function MatchSections({
  rows,
  date,
  difference,
  currency,
  onClear,
}: {
  rows: Transaction[];
  date: string;
  difference: number;
  currency: Currency;
  onClear: (ids: string[]) => void;
}) {
  const found = useMemo(
    () => reconcileMatches(rows, date, difference, currency.digits),
    [rows, date, difference, currency.digits],
  );
  const [at, setAt] = useState(0);
  const place = Math.min(at, found.matches.length - 1);
  const match = found.matches[place];
  const [before, after] = MATCH_WORDS.gap(difference);
  const partial = found.partial && <p className="ios-section-footer">{MATCH_WORDS.partial}</p>;
  if (!match)
    return (
      <>
        <p className="ios-section-footer" role="status">
          {MATCH_WORDS.none(found, currency.longDate(date))} {before}
          <span className="money">{currency.format(Math.abs(difference))}</span>
          {after}
        </p>
        {partial}
      </>
    );
  const step = (label: string, to: number, d: string) => (
    <button
      type="button"
      className="match-step"
      aria-label={label}
      disabled={to < 0 || to >= found.matches.length}
      onClick={() => setAt(to)}
    >
      <svg className="rtl-mirror" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d={d} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
  return (
    <>
      <p className="ios-section-footer" role="status">
        {MATCH_WORDS.heading(match.length)}
      </p>
      <Section>
        {match.map((t) => (
          <div key={t.id} className="ios-row figure-row">
            <span className="ios-row-text grow">
              <span className="ios-row-title">{t.payee || 'No payee'}</span>
              <span className="ios-row-subtitle">{currency.longDate(t.date)}</span>
            </span>
            <span className="ios-row-value figure">
              <span className="money">{currency.format(t.amount)}</span>
            </span>
          </div>
        ))}
        {found.matches.length > 1 && (
          <div className="ios-row match-steps">
            {step('Previous match', place - 1, 'M15 5l-7 7 7 7')}
            <span role="status">{MATCH_WORDS.place(place, found)}</span>
            {step('Next match', place + 1, 'M9 5l7 7-7 7')}
          </div>
        )}
        <button type="button" className="ios-row tinted" onClick={() => onClear(match.map((t) => t.id))}>
          Clear
        </button>
      </Section>
      {partial}
    </>
  );
}

export function ReconcileSheet({
  account,
  today,
  currency,
  uncleared,
  onChange,
  onClose,
}: {
  account: Account;
  today: string;
  currency: Currency;
  uncleared: () => Transaction[];
  onChange: (change: Change) => Saved | undefined;
  onClose: () => void;
}) {
  const [date, setDate] = useState(today);
  const [text, setText] = useState('');
  const [overpaid, setOverpaid] = useState(false);
  const [asking, setAsking] = useState(false);
  const [saveProblem, setSaveProblem] = useState('');
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const liability = isLiability(account);
  const balance = typedBalance(account, text, overpaid, currency);
  const cleared = clearedThrough(account, date, currency);
  // What the cleared balance still needs, signed as the desktop's bar and the matches' own amounts are.
  const difference = balance === null ? null : reconcileDifference(account, { date, balance }, currency);
  const balanced = difference !== null && currency.sign(difference) === 0;
  // The uncleared rows, read when Find Matches is tapped; another date or balance asks a new question.
  const [finding, setFinding] = useState<Transaction[] | null>(null);
  const clear = (ids: string[]) => {
    const saved = onChange({ selection: ids, set: { cleared: true } });
    setSaveProblem(saved?.saved === false ? failureWords(saved.problem) : '');
    if (saved?.saved !== false) setFinding(null);
  };
  const valid = reconcileChange(account.id, date, balance, false) !== null;
  const finish = (adjust: boolean) => {
    const change = reconcileChange(account.id, date, balance, adjust);
    if (!change) return;
    const saved = onChange(change);
    if (saved?.saved === false) {
      setSaveProblem(failureWords(saved.problem));
      return;
    }
    setSaveProblem('');
    sheet.current?.close();
  };
  return (
    <ios-sheet ref={sheet} label="Reconcile Account">
      <ios-nav-stack>
        <CloseButton />
        <ConfirmButton label="Finish" disabled={!valid} onClick={() => (balanced ? finish(false) : setAsking(true))} />
        <ios-page heading="Reconcile Account">
          <div className="ios-page-body">
            <Section title="Statement date">
              <input
                className="ios-row ios-field"
                type="date"
                value={date}
                max={today}
                aria-label="Statement date"
                onInput={(e) => {
                  setDate(e.currentTarget.value);
                  setFinding(null);
                }}
              />
            </Section>
            <BalanceField
              label={liability ? 'Owed on that date' : 'Balance on that date'}
              text={text}
              setText={(t) => {
                setText(t);
                setFinding(null);
              }}
              liability={liability}
              overpaid={overpaid}
              setOverpaid={(o) => {
                setOverpaid(o);
                setFinding(null);
              }}
              currency={currency}
            />
            <Section>
              <div className="ios-row">
                <span className="ios-row-label grow">Cleared balance</span>
                <span className="ios-row-value">
                  <span className="money">{currency.format(cleared)}</span>
                </span>
              </div>
              <div className="ios-row">
                <span className="ios-row-label grow">Difference</span>
                <span className="ios-row-value">
                  {difference === null ? (
                    '—'
                  ) : (
                    <span className="money">{currency.format(balanced ? 0 : difference)}</span>
                  )}
                </span>
              </div>
              {valid && !balanced && !finding && (
                <button type="button" className="ios-row tinted" onClick={() => setFinding(uncleared())}>
                  Find Matches
                </button>
              )}
            </Section>
            {finding && difference !== null && !balanced && (
              <MatchSections rows={finding} date={date} difference={difference} currency={currency} onClear={clear} />
            )}
            {saveProblem && (
              <p className="entry-save-error" role="alert">
                {saveProblem}
              </p>
            )}
            <p className="ios-section-footer" role="status">
              {balanced
                ? 'The cleared transactions match the statement. Finish marks them reconciled.'
                : 'Clear or unclear transactions until the difference is zero, or finish with an adjustment.'}{' '}
              {account.lastReconciled
                ? `Reconciled ${currency.longDate(account.lastReconciled)}.`
                : 'This account has never been reconciled.'}
            </p>
          </div>
        </ios-page>
      </ios-nav-stack>
      <ActionSheet
        open={asking}
        title="YNAB and your bank aren’t balanced. Would you like YNAB to create an adjustment transaction to bring the account balance in line with your bank statement?"
        action="Create an Adjustment Transaction"
        onAction={() => {
          setAsking(false);
          finish(true);
        }}
        onCancel={() => setAsking(false)}
      />
    </ios-sheet>
  );
}

export function AdjustBalanceSheet({
  account,
  today,
  currency,
  onAdjust,
  onClose,
}: {
  account: Account;
  today: string;
  currency: Currency;
  onAdjust: (change: Change) => Saved | undefined;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [overpaid, setOverpaid] = useState(false);
  const [saveProblem, setSaveProblem] = useState('');
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const liability = isLiability(account);
  const change = adjustBalanceChange(account, typedBalance(account, text, overpaid, currency), today, currency);
  const save = () => {
    if (!change) return;
    const saved = onAdjust(change);
    if (saved?.saved === false) {
      setSaveProblem(failureWords(saved.problem));
      return;
    }
    setSaveProblem('');
    sheet.current?.close();
  };
  return (
    <ios-sheet ref={sheet} label="Adjust Balance">
      <ios-nav-stack>
        <CloseButton />
        <ConfirmButton label="Save" disabled={!change} onClick={save} />
        <ios-page heading="Adjust Balance">
          <div className="ios-page-body">
            <BalanceField
              label={liability ? 'Owed now' : 'Working balance'}
              text={text}
              setText={setText}
              liability={liability}
              overpaid={overpaid}
              setOverpaid={setOverpaid}
              currency={currency}
            />
            {saveProblem && (
              <p className="entry-save-error" role="alert">
                {saveProblem}
              </p>
            )}
            <p className="ios-section-footer">
              YNAB currently thinks the working balance is{' '}
              <span className="money">{currency.format(account.balance)}</span>. Saving adds a cleared adjustment for
              the difference, dated today.
            </p>
          </div>
        </ios-page>
      </ios-nav-stack>
    </ios-sheet>
  );
}
