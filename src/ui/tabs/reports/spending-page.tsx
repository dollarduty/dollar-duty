// The phone's Spending report: the desktop's Spending (desktop/reports/SpendingReport.tsx) in the phone's rows, on the same
// figures (engine/budget/reports/spending.ts), so both say the same numbers in the same words. Its filters are the other
// reports'; Category, Group or Payee lists it; each row says what was spent, its share and its change; tapping a row
// pushes what made it up. Read-only: nothing here changes the budget.
import { type ReactNode, useMemo, useState } from 'react';
import { addMonths, roundAmount } from '../../../engine/budget/model';
import type { BudgetView } from '../../../engine/budget/session';
import {
  arrange,
  budgetedFor,
  budgetedOf,
  byDay,
  changeOf,
  type Compare,
  type Excluded,
  excludedFrom,
  type Figure,
  figures,
  isLastDay,
  type Lens,
  type LensRow,
  lensRows,
  movedBy,
  type Period,
  rangeMonths,
  type ReportChoices,
  type ReportFilter,
  type ReportItem,
  shows,
  totalFigure,
  transactionsOf,
} from '../../../engine/budget/reports';
import { reportNotes } from '../../../engine/words/reports';
import { useOpenBudget } from '../../context';
import { CappedMoney, Section, segmented } from '../../kit';
import { type DatePreset, presetOf } from '../../sheets/entry/month-range';
import { formatMonth, formatShortMonth, stepRange } from '../../sheets/entry/month-range';
import { Chevron } from './chevron';
import { type FilterPage, filterLabel } from './desktop-report';
import { Card, Headline } from './reflect-cards';

/** Reflect's quick spans over the range, each one of the Dates page's choices by its name. */
const SPANS: { short: string; preset: string }[] = [
  { short: '1M', preset: 'This Month' },
  { short: '3M', preset: 'Latest 3 Months' },
  { short: '6M', preset: 'Latest 6 Months' },
  { short: '12M', preset: 'Latest 12 Months' },
  { short: 'YTD', preset: 'Year to Date' },
  { short: 'All', preset: 'All Dates' },
];
/** How many of the largest rows get a colour of their own in the split bar; the rest share one grey. */
const TONES = 5;

/** The same words as the desktop's Compare menu. */
export const COMPARE_WORDS: Record<Compare, string> = {
  typical: 'vs typical',
  prev: 'vs period before',
  year: 'vs year before',
  budget: 'vs budgeted',
};
const LENSES: { id: Lens; label: string }[] = [
  { id: 'category', label: 'Category' },
  { id: 'group', label: 'Group' },
  { id: 'payee', label: 'Payee' },
];

export interface SpendingData {
  period: Period;
  rows: LensRow[];
  figs: Figure[];
  total: number;
  whole: { base: number | null; delta: number | null };
  vs: Compare;
  items: ReportItem[];
  notes: ReturnType<typeof reportNotes>;
  /** Whether the group asked for is open: not once every category in it is excluded. */
  inside: boolean;
  excluded: Excluded | null;
}

/** The figures for the phone's Spending, as the desktop works them out. */
export function useSpending(
  view: BudgetView,
  filter: ReportFilter,
  choices: ReportChoices | null,
  by: Lens,
  asked: Compare | null,
  inside: string | null,
): SpendingData | null {
  const budget = useOpenBudget();
  const { firstData = null, months = [''], members = {} } = choices ?? {};
  const kind = by === 'payee' ? 'spending-by-payee' : 'spending-by-category';
  const histFrom = addMonths(filter.from, -12) < months[0] ? months[0] : addMonths(filter.from, -12);
  const data = useMemo(() => {
    const wide = { ...filter, from: histFrom };
    const history = budget.report(kind, wide);
    const range = budget.report(kind, filter);
    return history && range ? { history, range, items: budget.reportItems(kind, wide) } : null;
  }, [budget, view, kind, filter, histFrom]);
  const { currency } = view;
  const opened = by === 'group' && inside && data?.range.rows.some((r) => r.key === inside) ? inside : null;
  const excluded = useMemo(
    () =>
      data &&
      choices &&
      excludedFrom(
        filter,
        choices,
        data.range,
        (f) => budget.report(kind, f),
        (n) => roundAmount(n, currency.digits),
        opened,
      ),
    [data, filter, choices, budget, kind, currency.digits, opened],
  );
  if (!data) return null;
  const period: Period = {
    months: data.history.months,
    from: filter.from,
    to: filter.to,
    today: view.today,
    firstData,
  };
  const all = lensRows(data.history, by);
  const group = by === 'group' && inside ? all.find((r) => r.key === inside && r.children.length) : undefined;
  const rows = group ? group.children : all;
  const upToDay = byDay(data.items, view.today, currency.digits);
  const vs: Compare =
    asked ??
    (totalFigure(rows, period, 'typical', upToDay(group ?? null), currency.digits).base === null ? 'prev' : 'typical');
  const kept =
    filter.categories || filter.without?.categories
      ? Object.values(members)
          .flat()
          .filter((k) => shows(filter, 'categories', k))
      : null;
  const budgeted =
    by === 'payee'
      ? undefined
      : (row: LensRow) => budgetedFor(row, view.months, filter, currency.digits, members, kept);
  const shownCategories = (group ? (members[group.key] ?? []) : Object.values(members).flat()).filter(
    (k) => !kept || kept.includes(k),
  );
  const budgetedAll =
    by === 'payee' || !shownCategories.length
      ? null
      : budgetedOf(shownCategories, view.months, filter, currency.digits);
  const figs = figures(rows, period, vs, upToDay, currency, budgeted);
  const whole = totalFigure(rows, period, vs, upToDay(group ?? null), currency.digits, budgetedAll);
  return {
    period,
    rows,
    figs: figs.rows,
    total: figs.total,
    whole,
    vs,
    items: group ? data.items.filter((i) => i.group === group.key) : data.items,
    notes: reportNotes(data.range),
    inside: !!group,
    excluded,
  };
}

const share = (s: number) => {
  const pct = s * 100;
  return pct > 0 && pct < 0.1 ? '<0.1%' : pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
};

/** A change in words: "+12.40 more", "−3.00 less", "same"; the signed figure isolated, so its sign stays left of its digits right to left. */
export function changeWords(delta: number, money: (n: number) => string): ReactNode {
  if (Math.abs(delta) < 1e-9) return 'same';
  return (
    <>
      <CappedMoney text={`${delta > 0 ? '+' : '−'}${money(Math.abs(delta))}`} /> {delta > 0 ? 'more' : 'less'}
    </>
  );
}

/** The range itself, in words: "November 2026", "Sep to Nov 2026". */
function rangeTitle(p: Period, dates: string): string {
  return rangeWords(p.from, p.to, dates);
}

/** What the range is compared with, in words. */
function against(vs: Compare, p: Period, dates: string): string {
  const n = rangeMonths(p).all.length;
  const range = (from: string, to: string) =>
    from === to ? formatMonth(from, dates) : `${formatShortMonth(from, dates)} to ${formatShortMonth(to, dates)}`;
  if (vs === 'prev') return range(addMonths(p.from, -n), addMonths(p.to, -n));
  if (vs === 'year') return range(addMonths(p.from, -12), addMonths(p.to, -12));
  return vs === 'budget' ? 'budgeted' : 'typical';
}

/** Reflect's spans over the range, then the range itself with a step to either side; its name opens the Dates page. */
export function RangeBar({
  filter,
  presets,
  months,
  title,
  onRange,
  onDates,
}: {
  filter: ReportFilter;
  presets: DatePreset[];
  months: string[];
  title: string;
  onRange: (r: { from: string; to: string; label?: string }) => void;
  onDates: () => void;
}) {
  const prev = stepRange(filter, -1, months);
  const next = stepRange(filter, 1, months);
  const span = (name: string) => presets.find((p) => p.label === name);
  // Two spans can be the same months (12M and YTD in December, every longer one in a young budget): the one tapped shows as chosen.
  const chosen = SPANS.find((s) => s.preset === presetOf(filter, presets)?.label);
  return (
    <>
      <div className="segmented report-spans" ref={segmented} role="radiogroup" aria-label="Dates">
        {SPANS.map((s) => {
          const p = span(s.preset);
          const on = s === chosen;
          return (
            // biome-ignore lint/a11y/useSemanticElements: the phone's segmented control, chosen at once
            <button
              key={s.short}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={s.preset}
              className={on ? 'on' : ''}
              disabled={!p}
              onClick={() => p && onRange(p)}
            >
              {s.short}
            </button>
          );
        })}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a row of buttons, not a form's fields */}
      <div className="report-month report-range" role="group" aria-label="Months">
        <button
          type="button"
          className="report-step"
          aria-label="Previous months"
          disabled={!prev}
          onClick={() => prev && onRange(prev)}
        >
          <svg className="rtl-mirror" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M15 5l-7 7 7 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button type="button" className="report-month-name report-step-label" onClick={onDates}>
          {title}
        </button>
        <button
          type="button"
          className="report-step"
          aria-label="Next months"
          disabled={!next}
          onClick={() => next && onRange(next)}
        >
          <svg className="rtl-mirror" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M9 5l7 7-7 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </>
  );
}

/** A range of months in words: "November 2026", "Sep to Nov 2026". */
export function rangeWords(from: string, to: string, dates: string): string {
  return from === to ? formatMonth(from, dates) : `${formatShortMonth(from, dates)} to ${formatShortMonth(to, dates)}`;
}

export function SpendingReportPage({
  view,
  choices,
  filter,
  presets,
  months,
  data,
  by,
  inside,
  onUp,
  onRange,
  onFilter,
  onBy,
  onCompare,
  onRow,
  onInclude,
  onExport,
}: {
  view: BudgetView;
  choices: ReportChoices;
  filter: ReportFilter;
  presets: DatePreset[];
  /** Every month the budget has, for stepping the range. */
  months: string[];
  data: SpendingData;
  by: Lens;
  /** The group whose categories are listed, by name; null for all of them. */
  inside: string | null;
  onUp: () => void;
  onRange: (r: { from: string; to: string; label?: string }) => void;
  onFilter: (page: FilterPage) => void;
  onBy: (by: Lens) => void;
  onCompare: (vs: Compare) => void;
  onRow: (f: Figure) => void;
  /** Counts everything excluded again. */
  onInclude: () => void;
  onExport: () => void;
}) {
  const money = (n: number) => view.currency.format(n);
  const dates = view.currency.dates;
  const { shown, back, gone } = arrange(data.figs, 'spent', true);
  // A long list of rows with nothing spent (October's payees, say) folds past 10, its change added up, as desktop's does.
  const [goneAll, setGoneAll] = useState(false);
  const goneShown = goneAll || gone.length <= 11 ? gone : gone.slice(0, 10);
  const goneRest = gone.slice(goneShown.length);
  const goneRestChange = changeOf(goneRest, view.currency.digits);
  const tone = new Map(shown.slice(0, TONES).map((f, i) => [f.row.key, `t${i + 1}`]));
  const restSpent = shown.slice(TONES).reduce((s, f) => s + f.spent, 0);
  const parts = [
    ...shown.slice(0, TONES).map((f) => ({ key: f.row.key, spent: f.spent, tone: tone.get(f.row.key) })),
    ...(restSpent > 0 ? [{ key: '', spent: restSpent, tone: 'rest' }] : []),
  ];
  const filterRow = (page: FilterPage, label: string, value: string) => (
    <button type="button" className="ios-row" onClick={() => onFilter(page)}>
      <span className="ios-row-label grow">{label}</span>
      <span className="ios-row-value">{value}</span>
      <Chevron />
    </button>
  );
  const row = (f: Figure) => (
    <button type="button" className="ios-row figure-row" key={f.row.key} onClick={() => onRow(f)}>
      <span className="ios-row-label grow">
        {f.row.label}
        <span className="report-change" data-flag={f.flagged || undefined}>
          {f.share === null ? (
            'money back'
          ) : (
            <>
              {f.spent === 0 ? 'nothing spent' : share(f.share)}
              {f.basis === 'yearly' ? (
                ' · yearly'
              ) : f.basis === 'new' ? (
                ' · new'
              ) : f.delta !== null ? (
                <> · {changeWords(f.delta, money)}</>
              ) : null}
            </>
          )}
        </span>
      </span>
      <span className="ios-row-value figure">
        {f.share === null ? (
          <>
            +<CappedMoney text={money(-f.spent)} />
          </>
        ) : (
          <CappedMoney text={money(f.spent)} />
        )}
      </span>
      <Chevron />
      {f.share !== null && f.spent > 0 && (
        <span className="report-share" aria-hidden="true">
          <i
            className={`reflect-tone-${tone.get(f.row.key) ?? 'rest'}`}
            style={{ width: `${Math.max(f.share * 100, 0.8)}%` }}
          />
        </span>
      )}
    </button>
  );
  return (
    <div className="ios-page-body">
      <RangeBar
        filter={filter}
        presets={presets}
        months={months}
        title={rangeTitle(data.period, dates)}
        onRange={onRange}
        onDates={() => onFilter('dates')}
      />
      <Card icon="pie" title={inside ? `Total ${inside}` : 'Total Spending'} className="report-spent-card">
        <Headline text={money(data.total)} />
        {data.total > 0 && parts.length > 0 && (
          <span className="reflect-split" aria-hidden="true" key={`${filter.from}${filter.to}${by}${inside}`}>
            {parts.map((p, i) => (
              <i
                key={p.key}
                className={`reflect-tone-${p.tone}`}
                style={{ flexGrow: p.spent, animationDelay: `${i * 40}ms` }}
              />
            ))}
          </span>
        )}
        <span className="reflect-sub report-summary">
          {data.whole.delta !== null && data.whole.base !== null ? (
            <>
              {Math.abs(data.whole.delta) < 1e-9 ? 'The same as' : <>{changeWords(data.whole.delta, money)} than</>}{' '}
              {against(data.vs, data.period, dates)} (<span className="money">{money(data.whole.base)}</span>)
            </>
          ) : (
            'Nothing to compare with yet'
          )}
        </span>
        {data.excluded && (
          <span className="reflect-sub report-summary">
            Excludes <bdi>{data.excluded.names}</bdi> <span className="money">{money(data.excluded.amount)}</span>{' '}
            <span className="report-include-end">
              ·{' '}
              <button type="button" className="report-include" onClick={onInclude}>
                {data.excluded.count > 1 ? 'Include all' : 'Include'}
              </button>
            </span>
          </span>
        )}
      </Card>
      <div className="segmented report-lens" ref={segmented} role="radiogroup" aria-label="List by">
        {LENSES.map((l) => (
          // biome-ignore lint/a11y/useSemanticElements: the phone's segmented control, chosen at once
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={l.id === by}
            className={l.id === by ? 'on' : ''}
            onClick={() => onBy(l.id)}
          >
            {l.label}
          </button>
        ))}
      </div>
      {data.notes.map((note, i) => (
        <p key={i} className="ios-footnote report-note">
          {note.map((part, k) =>
            typeof part === 'string' ? (
              part
            ) : (
              <span key={k} className="money">
                {money(part.amount)}
              </span>
            ),
          )}
        </p>
      ))}
      {!data.figs.some((f) => f.spent !== 0) ? (
        <p className="ios-footnote">Nothing was spent from the accounts, categories and payees chosen.</p>
      ) : (
        <>
          {inside && (
            <Section>
              <button type="button" className="ios-row tinted" onClick={onUp}>
                <span className="ios-row-label grow">All groups</span>
              </button>
            </Section>
          )}
          <Section title={inside ?? undefined}>{shown.map(row)}</Section>
          {back.length > 0 && <Section title="Money back">{back.map(row)}</Section>}
          {gone.length > 0 && (
            <Section title={`Nothing spent in ${rangeTitle(data.period, dates)}`}>
              {goneShown.map(row)}
              {goneRest.length > 0 && (
                <button type="button" className="ios-row figure-row tinted" onClick={() => setGoneAll(true)}>
                  <span className="ios-row-label grow">
                    {goneRest.length} more
                    {goneRestChange !== null && (
                      <span className="report-change">{changeWords(goneRestChange, money)}</span>
                    )}
                  </span>
                </button>
              )}
            </Section>
          )}
          <Section>
            <div className="ios-row figure-row">
              <span className="ios-row-label grow">{inside ? `Total ${inside}` : 'Total'}</span>
              <span className="ios-row-value figure">
                <CappedMoney text={money(data.total)} />
              </span>
            </div>
          </Section>
        </>
      )}
      <Section title="Filters">
        {filterRow('accounts', 'Accounts', filterLabel('accounts', filter, choices, 'spending-by-category'))}
        {filterRow('categories', 'Categories', filterLabel('categories', filter, choices, 'spending-by-category'))}
        {filterRow('payees', 'Payees', filterLabel('payees', filter, choices, 'spending-by-category'))}
        <label className="ios-row">
          <span className="ios-row-label grow">Compare</span>
          <span className="ios-row-value">{COMPARE_WORDS[data.vs]}</span>
          <select
            className="ios-overlay"
            aria-label="Compare"
            value={data.vs}
            onChange={(e) => onCompare(e.currentTarget.value as Compare)}
          >
            {(Object.keys(COMPARE_WORDS) as Compare[])
              .filter((c) => c !== 'budget' || by !== 'payee')
              .map((c) => (
                <option key={c} value={c}>
                  {COMPARE_WORDS[c]}
                </option>
              ))}
          </select>
        </label>
      </Section>
      <Section>
        <button type="button" className="ios-row tinted" onClick={onExport}>
          <span className="ios-row-label grow">Export…</span>
        </button>
      </Section>
    </div>
  );
}

/** One row's page: its figure against its comparison, which payees moved it, and its transactions, largest first. */
export function SpendingRowPage({
  view,
  data,
  figure,
  onGroup,
  onExclude,
}: {
  view: BudgetView;
  data: SpendingData;
  figure: Figure;
  onGroup?: () => void;
  onExclude: () => void;
}) {
  const money = (n: number) => view.currency.format(n);
  const dates = view.currency.dates;
  const { list, outliers } = transactionsOf(figure.row, data.items, data.period);
  const moved = movedBy(figure.row, data.items, data.period, data.vs, view.currency.digits);
  const day = (date: string) =>
    new Intl.DateTimeFormat(dates, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))),
    );
  const sum = roundAmount(
    list.reduce((s, i) => s + i.amount, 0),
    view.currency.digits,
  );
  const soFar = rangeMonths(data.period).counted.includes(view.today.slice(0, 7)) && !isLastDay(view.today);
  return (
    <div className="ios-page-body">
      <Section>
        <div className="ios-row figure-row">
          <span className="ios-row-label grow">Spent</span>
          <span className="ios-row-value figure">
            <CappedMoney text={money(figure.spent)} />
          </span>
        </div>
        {figure.base !== null && figure.delta !== null && (
          <div className="ios-row figure-row">
            <span className="ios-row-label grow">
              {data.vs === 'typical'
                ? 'Typical'
                : data.vs === 'budget'
                  ? 'Budgeted'
                  : against(data.vs, data.period, dates)}
              {soFar && data.vs !== 'budget' ? ' (to today)' : ''}
            </span>
            <span className="ios-row-value figure">
              <CappedMoney text={money(figure.base)} /> ·{' '}
              <span className="report-change" data-flag={figure.flagged || undefined}>
                {changeWords(figure.delta, money)}
              </span>
            </span>
          </div>
        )}
        {figure.basis === 'yearly' && (
          <p className="ios-footnote">Paid now and then: compared with its last 12 months, so it is never flagged.</p>
        )}
        {figure.basis === 'new' && <p className="ios-footnote">Not enough history to say what is typical yet.</p>}
        {onGroup && (
          <button type="button" className="ios-row" onClick={onGroup}>
            <span className="ios-row-label grow">Its categories</span>
            <Chevron />
          </button>
        )}
        <button type="button" className="ios-row tinted" onClick={onExclude}>
          <span className="ios-row-label grow">Exclude</span>
        </button>
      </Section>
      {moved && moved.length > 0 && figure.delta !== null && (
        <Section title={`What moved it, against ${against(data.vs, data.period, dates)}`}>
          {moved.slice(0, 6).map((m) => (
            <div className="ios-row figure-row" key={m.payee}>
              <span className="ios-row-label grow">{m.payee}</span>
              <span className="ios-row-value figure">{changeWords(m.delta, money)}</span>
            </div>
          ))}
        </Section>
      )}
      <Section title="Transactions, largest first">
        {list.map((t) => (
          <div className="ios-row figure-row" key={t.id}>
            <span className="ios-row-label grow">
              {t.payee ?? '(no payee)'}
              {t.parentId ? ' (split)' : ''}
              <span className="report-change" data-flag={outliers.has(t.id) || undefined}>
                {day(t.date)}
                {outliers.has(t.id) ? ' · unusual' : ''}
              </span>
            </span>
            <span className="ios-row-value figure">
              {t.amount < 0 ? (
                <>
                  +<CappedMoney text={money(-t.amount)} />
                </>
              ) : (
                <CappedMoney text={money(t.amount)} />
              )}
            </span>
          </div>
        ))}
        <div className="ios-row figure-row">
          <span className="ios-row-label grow">
            {list.length} {list.length === 1 ? 'transaction' : 'transactions'}
          </span>
          <span className="ios-row-value figure">
            <CappedMoney text={money(sum)} />
          </span>
        </div>
      </Section>
    </div>
  );
}
