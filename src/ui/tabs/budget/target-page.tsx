// New YNAB's targets on the phone, on a category's screen (category-transactions-sheet.tsx): a card saying what its
// target asks and how far the month has got, in the words desktop's inspector uses (engine TARGET_WORDS, describeTarget),
// and a page pushed over it to create, edit, snooze or remove the target, with the same choices as desktop's editor
// (engine/edit/target-form.ts). Targets are kept beside the budget, never in YNAB 4's files.
import { useMoneyWords } from '../../context/hide-amounts';
import { useState } from 'react';
import {
  addMonths,
  type Category,
  type Currency,
  type Target,
  type TargetProgress,
} from '../../../engine/budget/model';
import { describeTarget, TARGET_WORDS } from '../../../engine/budget/plan';
import {
  amountAsked,
  dayAsked,
  DAYS,
  dueAsked,
  everyFor,
  formOf,
  type TargetEvery,
  type TargetForm,
  targetOf,
  wholeAsked,
} from '../../../engine/edit';
import { Section, segmented } from '../../kit';
import { Chevron } from './budget-sheets';
import { formatMonth } from './months';
import { failureWords } from '../../../engine/words/problem';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The page's switch, as desktop's editor has it; every other choice is under Custom. */
const OFTEN: readonly (readonly [TargetEvery, string])[] = [
  ['week', 'Weekly'],
  ['month', 'Monthly'],
  ['year', 'Yearly'],
];

/** How far the month has got towards the target, as YNAB's iPhone app rings it: yellow while short, green once met. */
function TargetRing({ progress }: { progress: TargetProgress }) {
  const r = 17.5;
  const done = Math.min(100, Math.max(0, progress.percent));
  return (
    <span
      className={`target-ring ${progress.state === 'underfunded' ? 'short' : progress.state === 'snoozed' ? 'snoozed' : 'met'}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
        <circle cx="20" cy="20" r={r} className="target-ring-track" />
        {/* One unit around: the ring draws in as the card first shows (ios-draw), and turns on to a new figure. */}
        <circle
          cx="20"
          cy="20"
          r={r}
          className="target-ring-done"
          pathLength={1}
          style={{ strokeDashoffset: 1 - done / 100 }}
        />
      </svg>
      <span className="target-ring-pct">{done}%</span>
    </span>
  );
}

/**
 * The card on the category's screen when it has a target: what the target asks and where the month stands. With
 * `assign`, a target still short this month has one button that budgets what it needs, as YNAB's iPhone app has.
 */
export function TargetCard({
  target,
  progress,
  currency,
  onOpen,
  assign,
}: {
  target: Target;
  progress: TargetProgress | undefined;
  currency: Currency;
  onOpen: () => void;
  /** What a tap adds to the month's budgeted, and the tap. */
  assign?: { amount: number; onAssign: () => void };
}) {
  const money = useMoneyWords((n) => currency.format(n));
  const words = describeTarget(target, money, (m) => formatMonth(m, currency.dates));
  const state = !progress
    ? null
    : progress.state === 'snoozed'
      ? TARGET_WORDS.snoozed
      : progress.state === 'underfunded'
        ? TARGET_WORDS.needed(`⁨${money(progress.underfunded)}⁩`)
        : `${progress.percent}% funded`;
  return (
    <Section title="Target">
      <button type="button" className="ios-row target-row" onClick={onOpen}>
        {progress && <TargetRing progress={progress} />}
        <span className="ios-row-text grow">
          <span className="ios-row-title">{words}</span>
          {state && <span className="ios-row-subtitle">{state}</span>}
        </span>
        <Chevron />
      </button>
      {assign && progress?.state === 'underfunded' && (
        <button type="button" className="ios-row tinted target-assign" onClick={assign.onAssign}>
          <span>
            Assign <bdi className="money">{currency.format(assign.amount)}</bdi> more this month
          </span>
        </button>
      )}
    </Section>
  );
}

/** A choice of one, as an iOS row with its value at the end. */
function Choice<V extends string | number | boolean | null>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: V;
  options: readonly (readonly [V, string])[];
  onChange: (v: V) => void;
}) {
  const at = options.findIndex(([v]) => v === value);
  return (
    <label className="ios-row">
      <span className="ios-row-label grow">{label}</span>
      <span className="ios-row-value">{options[at]?.[1] ?? ''}</span>
      {/* Laid over the row, so a tap anywhere opens iOS's own menu (components.css). */}
      <select
        className="ios-overlay"
        aria-label={label}
        value={String(at)}
        onChange={(e) => onChange(options[Number(e.currentTarget.value)][0])}
      >
        {options.map(([, text], i) => (
          <option key={text} value={String(i)}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The page pushed over the category's screen: the target's fields, Save, and for one already made, Snooze and Remove. */
export function TargetPage({
  category,
  month,
  today,
  target,
  currency,
  onSave,
  onRemove,
  problem: removeProblem = null,
}: {
  category: Category;
  month: string;
  today: string;
  target: Target | undefined;
  currency: Currency;
  /** Saves the target (null removes it); resolves once kept, or rejects with what stopped it. */
  onSave: (target: Target | null) => Promise<void>;
  /** Asks whether to remove it: the question is the sheet's, over the whole stack. */
  onRemove: () => void;
  /** Why the removal the sheet asked about didn't happen. */
  problem?: string | null;
}) {
  const [form, setForm] = useState<TargetForm>(() => formOf(target, currency));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (f: Partial<TargetForm>) => {
    setProblem(null);
    setForm((x) => ({ ...x, ...f }));
  };
  const save = async (t: Target | null) => {
    setBusy(true);
    try {
      await onSave(t);
    } catch (e) {
      setProblem(failureWords(e));
    } finally {
      setBusy(false);
    }
  };
  const money = useMoneyWords((n) => currency.format(n));
  const customs = everyFor(target).filter(([every]) => !OFTEN.some(([often]) => often === every));
  const custom = customs.some(([every]) => every === form.every);
  const saved = formOf(target, currency);
  const monthAsked = form.every !== 'month' || (saved.every === 'month' && !!saved.due);
  const draft = targetOf(monthAsked ? form : { ...form, due: '' }, target, today, currency);
  const submit = () => {
    if ('problem' in draft) return setProblem(draft.problem);
    void save(draft);
  };
  const due = dueAsked(form.every);
  // Due months from this month, three years on; "No date" first where a date is optional. A yearly one asks only which
  // month of the year: the next of each, or the one already set where that has gone by.
  const yearly = form.every === 'year';
  const from = today.slice(0, 7) > month ? today.slice(0, 7) : month;
  const months = Array.from({ length: yearly ? 12 : 37 }, (_, i) => addMonths(from, i)).map((m) =>
    yearly && form.due && form.due < m && form.due.slice(5) === m.slice(5) ? form.due : m,
  );
  const dueOptions: (readonly [string, string])[] = [
    ...(due === 'optional' || !form.due ? [['', due === 'optional' ? 'No date' : 'Choose'] as const] : []),
    ...months.map((m) => [m, formatMonth(m, currency.dates, !yearly)] as const),
  ];
  if (form.due && !months.includes(form.due)) dueOptions.push([form.due, formatMonth(form.due, currency.dates)]);
  const snoozed = target?.snoozed === month;
  return (
    <ios-page heading={target ? 'Edit Target' : 'Create Target'}>
      <div className="ios-page-body">
        <div className="segmented" ref={segmented} role="radiogroup" aria-label="How Often">
          {OFTEN.map(([every, label]) => (
            // biome-ignore lint/a11y/useSemanticElements: the phone's segmented control, chosen at once
            <button
              key={every}
              type="button"
              role="radio"
              aria-checked={form.every === every}
              className={form.every === every ? 'on' : ''}
              onClick={() => form.every !== every && set({ every })}
            >
              {label}
            </button>
          ))}
          {/* biome-ignore lint/a11y/useSemanticElements: the phone's segmented control, chosen at once */}
          <button
            type="button"
            role="radio"
            aria-checked={custom}
            className={custom ? 'on' : ''}
            onClick={() => !custom && set({ every: customs[0][0] })}
          >
            Custom
          </button>
        </div>
        <Section title={category.name}>
          {custom && (
            <Choice
              label="Kind"
              value={form.every}
              options={customs}
              onChange={(every: TargetEvery) => set({ every })}
            />
          )}
          {amountAsked(form.every) && (
            <label className="ios-row">
              <span className="ios-row-label grow">
                {form.every === 'balance' ? 'Balance' : form.every === 'debt' ? 'Payment' : 'I Need'}
              </span>
              <input
                className="ios-row-value ios-field money"
                inputMode="decimal"
                dir="ltr"
                autoComplete="off"
                aria-label="Amount"
                placeholder={currency.plain(0)}
                value={form.amount}
                onInput={(e) => set({ amount: e.currentTarget.value })}
              />
            </label>
          )}
          {form.every === 'week' && (
            <Choice
              label="By"
              value={form.weekday}
              options={WEEKDAYS.map((d, i) => [i, d] as const)}
              onChange={(weekday: number) => set({ weekday })}
            />
          )}
          {form.every === 'months' && (
            <Choice
              label="Every"
              value={form.months}
              options={Array.from({ length: 10 }, (_, i) => [i + 2, `${i + 2} months`] as const)}
              onChange={(n: number) => set({ months: n })}
            />
          )}
          {dayAsked(form.every) && (
            <Choice label="By" value={form.day} options={DAYS} onChange={(day: number | null) => set({ day })} />
          )}
          {monthAsked && due && (
            <Choice
              label={form.every === 'months' ? 'Next Due' : 'Due Month'}
              value={form.due}
              options={dueOptions}
              onChange={(d: string) => set({ due: d })}
            />
          )}
          {wholeAsked(form.every) && (
            <Choice
              label={
                form.every === 'week'
                  ? 'Next Week'
                  : form.every === 'month'
                    ? 'Next Month'
                    : form.every === 'year'
                      ? 'Next Year'
                      : 'Next Time'
              }
              value={form.whole}
              options={[
                [true, 'Set aside another'],
                [false, 'Refill up to'],
              ]}
              onChange={(whole: boolean) => set({ whole })}
            />
          )}
        </Section>
        {!('problem' in draft) && (
          <p className="ios-section-footer target-sum">
            {describeTarget(draft, money, (m) => formatMonth(m, currency.dates))}
          </p>
        )}
        {(problem ?? removeProblem) && (
          <p className="ios-section-footer" role="alert">
            {problem ?? removeProblem}
          </p>
        )}
        <Section>
          <button type="button" className="ios-row tinted" disabled={busy} onClick={submit}>
            Save Target
          </button>
        </Section>
        {target && (
          <Section>
            <button
              type="button"
              className="ios-row tinted"
              disabled={busy}
              onClick={() => void save({ ...target, snoozed: snoozed ? null : month })}
            >
              {snoozed ? 'Unsnooze' : `Snooze for ${formatMonth(month, currency.dates)}`}
            </button>
            <button type="button" className="ios-row destructive" disabled={busy} onClick={onRemove}>
              Remove Target
            </button>
          </Section>
        )}
      </div>
    </ios-page>
  );
}
