// "Assign Money": what the Available to Budget pill opens. The month's figure in a hero card, Quick Budget, every
// category with its budgeted amount (tap one to type a new amount on the number pad below), and the month's summary
// and note as the desktop lists them. It draws figures the view gives it and sends each typed amount as the same
// `budget` change the inline number pad does, so every number stays the desktop's.
import { type ReactNode, useMemo, useRef, useState } from 'react';
import {
  AGE_OF_MONEY_WORDS,
  ageMeasuredOn,
  dateOfMoney,
  DAYS_OF_BUFFERING_WORDS,
  daysOfBufferingText,
} from '../../../engine/budget/view';
import {
  addMonths,
  balanceKind,
  type Category,
  MONEY_WORDS,
  type Month,
  RULES_WORDS,
  toBudgetHeading,
  toBudgetWord,
} from '../../../engine/budget/model';
import type { BudgetView, Saved } from '../../../engine/budget/session';
import type { Change } from '../../../engine/budget/changes';
import { summaryLines } from '../../../engine/budget/plan';
import { budgetChange, numericDate, onPad, typedSum } from '../../../engine/edit';
import { failureWords } from '../../../engine/words/problem';
import { useDevice } from '../../context';
import { applyFreshTillKey, type IosSheet, NumberKeys, useElementEvent } from '../../kit';
import { NoteSheet } from './budget-sheets';
import { groupCategories, visibleGroups, summaryPart } from './budget-view';
import { typedAmount } from './category-list';
import { formatMonth } from './months';
import { shortMonthWord } from '../../../engine/budget/reports';
import { QuickBudgetSheet } from './quick-budget-sheet';

type View = Pick<BudgetView, 'months' | 'categories' | 'currency' | 'today'> &
  Partial<Pick<BudgetView, 'rules' | 'accounts' | 'daysOfBuffering'>>;

export function AssignSheet({
  view,
  month,
  hidden,
  onChange,
  onClose,
}: {
  view: View;
  month: string;
  hidden: boolean;
  onChange: (change: Change) => Saved | undefined;
  onClose: () => void;
}) {
  const { settings } = useDevice();
  const { currency } = view;
  const digits = currency.digits;
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const [editing, setEditing] = useState<{ category: Category; text: string; fresh: boolean } | null>(null);
  const [more, setMore] = useState(false);
  const [quick, setQuick] = useState(false);
  const [noting, setNoting] = useState(false);
  const [ageDate, setAgeDate] = useState(false);
  const [saveProblem, setSaveProblem] = useState('');

  // biome-ignore lint/style/noNonNullAssertion: the shown month is always one of view.months
  const summary: Month = view.months.find((m) => m.month === month)!;
  const previous = view.months.find((m) => m.month === addMonths(month, -1));
  const fmt = (n: number) => (hidden ? '•••••' : currency.format(n));
  const monthName = (m: string) =>
    shortMonthWord(
      new Intl.DateTimeFormat(currency.dates, { month: 'short' }).format(
        new Date(Number(m.split('-')[0]), Number(m.split('-')[1]) - 1, 1),
      ),
    );
  const signed = (n: number) => (hidden ? `${n < 0 ? '-' : '+'}•••••` : summaryPart(n, currency));
  const groups = useMemo(
    () => visibleGroups(groupCategories(view.categories), summary.categories, 'all', currency),
    [view.categories, summary.categories, currency],
  );

  const atb = summary.availableToBudget;
  const kind = balanceKind(currency, atb);
  const ageDay =
    summary.ageOfMoney != null ? dateOfMoney(ageMeasuredOn(summary.month, view.today), summary.ageOfMoney) : null;

  const commit = () => {
    if (!editing) return true;
    // An amount that is not a sum is dropped; one that is no change changes nothing.
    const change = budgetChange(
      editing.text,
      summary.categories[editing.category.id]?.[0] ?? 0,
      month,
      editing.category.id,
      onPad(currency),
      false,
      view.rules,
    );
    if (change && change !== 'invalid') {
      const saved = onChange(change);
      if (saved?.saved === false) {
        setSaveProblem(failureWords(saved.problem));
        return false;
      }
    }
    setSaveProblem('');
    setEditing(null);
    setMore(false);
    return true;
  };
  const select = (category: Category, budgeted: number, row: HTMLElement) => {
    if (!commit()) return;
    setEditing({ category, text: String(budgeted), fresh: true });
    requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const fill = (amount: number) => {
    if (!editing) return;
    setEditing({ ...editing, text: String(Math.round(amount * 10 ** digits) / 10 ** digits), fresh: false });
    setMore(false);
  };
  const value = editing ? typedSum(editing.text, onPad(currency)) : null;
  const lastBudgeted = editing ? (previous?.categories[editing.category.id]?.[0] ?? 0) : 0;
  const lastSpent = editing ? Math.max(-(previous?.categories[editing.category.id]?.[1] ?? 0), 0) : 0;

  return (
    <ios-sheet ref={sheet} label="Assign Money">
      <div className="assign-sheet">
        <div className="assign-bar">
          <button type="button" className="move-close" aria-label="Close" onClick={() => sheet.current?.requestClose()}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
          <h2 className="assign-title">Assign Money</h2>
        </div>
        <div className="assign-body">
          <div className={`assign-hero k-${kind}`} aria-live="polite">
            <div className="assign-hero-amount">
              <span className="money">{fmt(atb)}</span>
            </div>
            <div className="assign-hero-label">{toBudgetHeading(view.rules, kind)}</div>
            <div className="assign-hero-note">
              <span className="money">{fmt(summary.budgeted)}</span>{' '}
              {MONEY_WORDS[view.rules ?? 'ynab4'].budgeted.toLowerCase()} in {monthName(month)}
            </div>
          </div>
          {saveProblem && (
            <p className="entry-save-error" role="alert">
              {saveProblem}
            </p>
          )}
          <button type="button" className="assign-quick-budget" data-press onClick={() => setQuick(true)}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="currentColor" />
            </svg>
            {view.rules === 'nynab' ? 'Auto-Assign…' : 'Quick Budget…'}
          </button>

          {groups.map(({ group, rows, budgeted, available }) => (
            <section key={group} className="assign-group">
              <div className="assign-group-head">
                <span className="assign-group-name">{group}</span>
                <span className="assign-col">
                  <span className="assign-cap">{MONEY_WORDS[view.rules ?? 'ynab4'].budgeted}</span>
                  <span className="assign-fig money">{fmt(budgeted)}</span>
                </span>
                <span className="assign-col">
                  <span className="assign-cap">Available</span>
                  <span className="assign-fig money">{fmt(available)}</span>
                </span>
              </div>
              <div className="assign-rows">
                {rows.map(({ c, v }) => {
                  const on = editing?.category.id === c.id;
                  const [budgeted, activity, available, overspending] = v;
                  const kind = balanceKind(currency, available);
                  const credit = kind === 'neg' && overspending === 'credit';
                  // Drawn as the Budget tab draws a row: a blank for nothing budgeted, the balance in its pill.
                  return (
                    <button
                      type="button"
                      key={c.id}
                      data-press
                      className={`assign-row ${on ? 'on' : ''}`}
                      aria-pressed={on}
                      onClick={(e) => select(c, budgeted, e.currentTarget)}
                    >
                      <span className="assign-row-name">{breakable(c.name)}</span>
                      <span className="assign-row-budget">
                        <span className={`money ${on && editing ? 'typing' : ''}`}>
                          {on && editing ? typedAmount(editing.text, currency) : budgeted !== 0 && fmt(budgeted)}
                        </span>
                      </span>
                      <span className="assign-row-bal">
                        {(available !== 0 || budgeted !== 0 || activity !== 0) &&
                          (credit ? (
                            // As the Budget tab's pill says it: the figure, then that it is owed on the card.
                            <span
                              className={`avail money ${kind} credit`}
                              role="img"
                              aria-label={`${fmt(available)}, ${RULES_WORDS.creditOverspent}`}
                            >
                              {fmt(available)}
                            </span>
                          ) : (
                            <span className={`avail money ${kind}`}>{fmt(available)}</span>
                          ))}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          <div className="ios-group assign-summary">
            {summaryLines(summary, currency).map((line) => (
              <DetailRow key={line.label} label={line.label} value={signed(line.amount)} />
            ))}
            <div className="ios-row summary-row total">
              <span className="ios-row-label grow">= {toBudgetWord(view.rules, atb < 0)}</span>
              <span className={`amount money ${currency.sign(atb) < 0 ? 'neg' : ''}`}>{fmt(atb)}</span>
            </div>
            {summary.ageOfMoney != null &&
              (ageDay ? (
                <>
                  <button
                    type="button"
                    className="ios-row summary-row"
                    aria-expanded={ageDate}
                    onClick={() => setAgeDate((open) => !open)}
                  >
                    <span className="ios-row-label grow">{AGE_OF_MONEY_WORDS.label}</span>
                    <span className="amount">{AGE_OF_MONEY_WORDS.days(summary.ageOfMoney)}</span>
                  </button>
                  {ageDate && (
                    <DetailRow
                      label={AGE_OF_MONEY_WORDS.dateOfMoney}
                      value={<bdi>{numericDate(ageDay, currency.dates)}</bdi>}
                      money={false}
                    />
                  )}
                </>
              ) : (
                <DetailRow
                  label={AGE_OF_MONEY_WORDS.label}
                  value={AGE_OF_MONEY_WORDS.days(summary.ageOfMoney)}
                  money={false}
                />
              ))}
            {view.daysOfBuffering && month === view.today.slice(0, 7) && (
              <DetailRow
                label={DAYS_OF_BUFFERING_WORDS.label}
                value={hidden ? '•••••' : daysOfBufferingText(view.daysOfBuffering)}
                money={false}
              />
            )}
            <button type="button" className="ios-row tinted note-row" onClick={() => setNoting(true)}>
              <span className="ios-row-label grow">
                {summary.note || `Add a note for ${formatMonth(month, currency.dates, false)}`}
              </span>
            </button>
          </div>
          {editing && <div className="pad-spacer" />}
        </div>

        {editing && (
          <div
            className="keypad amount-pad assign-pad"
            role="dialog"
            aria-label={`Budget for ${editing.category.name}`}
          >
            <div className="assign-fills">
              <div className="assign-fill-col">
                <button type="button" className="assign-fill" data-press onClick={() => fill(lastBudgeted)}>
                  <span className="money">{fmt(lastBudgeted)}</span>
                </button>
                <span className="assign-fill-cap">Last Month’s Assignment</span>
              </div>
              <div className="assign-fill-col more">
                <button
                  type="button"
                  className="assign-fill"
                  data-press
                  aria-label="More"
                  aria-expanded={more}
                  onClick={() => setMore(!more)}
                >
                  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                    <circle cx="5.5" cy="12" r="1.8" fill="currentColor" />
                    <circle cx="12" cy="12" r="1.8" fill="currentColor" />
                    <circle cx="18.5" cy="12" r="1.8" fill="currentColor" />
                  </svg>
                </button>
                <span className="assign-fill-cap">More</span>
                {more && (
                  <>
                    <button
                      type="button"
                      className="assign-more-scrim"
                      aria-label="Close menu"
                      onClick={() => setMore(false)}
                    />
                    <div className="assign-more">
                      <div className="assign-more-title">{editing.category.name}</div>
                      <button type="button" className="assign-more-item" data-press onClick={() => fill(lastSpent)}>
                        Spent Last Month: <span className="money">{fmt(lastSpent)}</span>
                      </button>
                      <button type="button" className="assign-more-item" data-press onClick={() => fill(0)}>
                        Set to <span className="money">{fmt(0)}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
            <NumberKeys
              haptics={settings.prefs.get().haptics}
              maths={settings.prefs.get().mathKeys}
              onKey={(key) => {
                if (key !== '=')
                  return setEditing({
                    ...editing,
                    text: applyFreshTillKey(editing.text, editing.fresh, key, digits, (t) =>
                      typedSum(t, onPad(currency)),
                    ),
                    fresh: false,
                  });
                if (value !== null) setEditing({ ...editing, text: String(value), fresh: false });
              }}
              onDone={commit}
              doneDisabled={value === null}
            />
          </div>
        )}
        {quick && <QuickBudgetSheet view={view} month={month} onChange={onChange} onClose={() => setQuick(false)} />}
        {noting && (
          <NoteSheet
            title={`${formatMonth(month, currency.dates)} note`}
            note={summary.note}
            onClose={() => setNoting(false)}
            onSave={(note) => onChange({ note: note ?? '', month, categoryId: null })}
          />
        )}
      </div>
    </ios-sheet>
  );
}

/** A row of the month's details: a figure, money unless `money` is false (Age of Money is days, not money). */
function DetailRow({ label, value, money = true }: { label: string; value: ReactNode; money?: boolean }) {
  return (
    <div className="ios-row summary-row">
      <span className="ios-row-label grow">{label}</span>
      {money ? <span className="amount money">{value}</span> : <bdi className="amount">{value}</bdi>}
    </div>
  );
}

/** A name that may wrap after each "/", so "Rent/Mortgage" breaks there and not mid-word in the narrow column. */
function breakable(name: string) {
  return name.split('/').flatMap((part, i) => (i === 0 ? [part] : ['/', <wbr key={i} />, part]));
}
