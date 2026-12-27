// The head of the Net Worth and Income vs. Expense report pages, as Reflect heads its own: the figure that matters
// in large type, what it is made of under it, and the range's chart. Touching a month on the chart, or sliding along
// it, puts that month's figures in the head; touching it again goes back to the whole range.
import { useEffect, useMemo, useState } from 'react';
import { AGE_OF_MONEY_WORDS } from '../../../engine/budget/view';
import type { Currency } from '../../../engine/budget/model';
import { flows, type Report, worth } from '../../../engine/budget/reports';
import {
  AGE_OF_MONEY_REPORT_WORDS,
  AGE_OF_MONEY_WINDOWS,
  ageOfMoneyReport,
  ageOfMoneySlice,
  type AgeOfMoneyWindow,
} from '../../../engine/words/age-of-money-report';
import { useDevice } from '../../context';
import { CappedMoney, Section, segmented } from '../../kit';
import { formatMonth } from '../../sheets/entry/month-range';
import { AgeChart, ageWords, Card, FlowChart, FlowLegend, Headline, Pairs, WorthChart } from './reflect-cards';
import { rangeWords } from './spending-page';

export function ReportOverview({ report, currency, current }: { report: Report; currency: Currency; current: string }) {
  const { settings } = useDevice();
  const haptics = settings.prefs.get().haptics;
  const [at, setAt] = useState<number | null>(null);
  const first = report.months[0];
  const last = report.months.at(-1);
  // A new range starts with nothing picked.
  useEffect(() => setAt(null), [first, last]);
  if (!first || !last) return null;
  const money = (n: number) => currency.format(n);
  const dates = currency.dates;
  const range = rangeWords(first, last, dates);
  const picked = at !== null && at < report.months.length ? at : null;

  if (report.kind === 'net-worth') {
    const data = worth(report);
    const i = picked ?? data.length - 1;
    const w = data[i];
    const since = i > 0 ? w.net - data[0].net : null;
    return (
      <Card icon="bank" title="Net Worth" className="report-overview">
        <span className="report-overview-head" aria-live="polite">
          <span className="reflect-sub">
            {picked === null ? `End of ${formatMonth(w.month, dates)}` : formatMonth(w.month, dates)}
          </span>
          <Headline text={money(w.net)} />
          {since !== null && (
            <span className="reflect-sub report-summary">
              <CappedMoney text={`${since >= 0 ? '+' : '−'}${money(Math.abs(since))}`} /> since{' '}
              {formatMonth(data[0].month, dates)}
            </span>
          )}
          <Pairs
            pairs={[
              { name: 'Assets', tone: 'assets', text: money(w.assets) },
              { name: 'Debts', tone: 'debts', text: money(-w.debts) },
            ]}
          />
        </span>
        <WorthChart
          key={`${first}${last}`}
          worth={data}
          current={current}
          currency={currency}
          height={190}
          at={picked}
          onAt={setAt}
          haptics={haptics}
        />
        <PickHint picked={picked} />
      </Card>
    );
  }

  if (report.kind === 'income-expense') {
    const data = flows(report);
    const sum = (k: 'income' | 'spending') => (picked === null ? data.reduce((s, f) => s + f[k], 0) : data[picked][k]);
    const income = sum('income');
    const spending = sum('spending');
    const net = income - spending;
    return (
      <Card icon="bars" title="Income vs. Expense" className="report-overview">
        <span className="report-overview-head" aria-live="polite">
          <span className="reflect-sub">
            {picked === null ? `Net income, ${range}` : `Net income, ${formatMonth(data[picked].month, dates)}`}
          </span>
          <Headline text={money(net)} />
          {picked === null && data.length > 1 && (
            <span className="reflect-sub report-summary">
              <CappedMoney text={money(net / data.length)} /> a month on average
            </span>
          )}
          <Pairs
            pairs={[
              { name: 'Income', tone: 'income', text: money(income) },
              { name: 'Expenses', tone: 'spending', text: money(-spending) },
            ]}
          />
        </span>
        <FlowChart
          key={`${first}${last}`}
          flows={data}
          current={current}
          currency={currency}
          height={190}
          at={picked}
          onAt={setAt}
          haptics={haptics}
        />
        <FlowLegend />
        <PickHint picked={picked} />
      </Card>
    );
  }
  return null;
}

/** A quiet line that says the chart can be touched, until a month is picked. */
function PickHint({ picked }: { picked: number | null }) {
  return (
    <span className="report-pick-hint">
      {picked === null ? 'Touch a month to see its figures.' : 'Touch it again for the whole range.'}
    </span>
  );
}

/**
 * Age of Money, as Reflect shows it: the current days over the month chart, with YNAB's 6 Months / 1 Year / 2 Years
 * windows when there is history to choose from, each of the window's months with its days (latest first), and the
 * explanation card under them. Touching a month shows its days in
 * the head; touching it again goes back to Current.
 */
export function AgePage({
  ages,
  current,
  dates,
}: {
  ages: { month: string; days: number | null }[];
  current: string;
  dates: string;
}) {
  const { settings } = useDevice();
  const haptics = settings.prefs.get().haptics;
  const data = useMemo(() => ageOfMoneyReport(ages, current), [ages, current]);
  const [windowId, setWindowId] = useState<AgeOfMoneyWindow['id']>('6m');
  const selected = data.windows.find((w) => w.id === windowId) ?? AGE_OF_MONEY_WINDOWS[0];
  const slice = useMemo(() => ageOfMoneySlice(data.points, selected.months), [data.points, selected.months]);
  const [at, setAt] = useState<number | null>(null);
  const first = slice.points[0]?.month;
  const last = slice.points.at(-1)?.month;
  // A new window starts with nothing picked.
  useEffect(() => setAt(null), [first, last, selected.id]);
  const picked = at !== null && at < slice.points.length ? at : null;
  const shown = picked === null ? slice.points.at(-1) : slice.points[picked];
  const empty = data.points.length === 0;
  const average = slice.points.length >= 3 ? slice.average : null;
  return (
    <div className="ios-page-body">
      {empty ? (
        <Card icon="clock" title="Age of Money" className="report-overview report-age-empty">
          <div className="report-age-empty-box">
            <h4>{AGE_OF_MONEY_REPORT_WORDS.emptyTitle}</h4>
            <p>{AGE_OF_MONEY_REPORT_WORDS.emptyDescription}</p>
          </div>
        </Card>
      ) : shown ? (
        <Card icon="clock" title="Age of Money" className="report-overview report-age-card">
          <div className="report-age-top">
            <span className="report-overview-head" aria-live="polite">
              <span className="reflect-sub">
                {picked === null ? AGE_OF_MONEY_REPORT_WORDS.current : formatMonth(shown.month, dates)}
              </span>
              <span className="reflect-figure report-age-days">
                <bdi>{AGE_OF_MONEY_WORDS.days(shown.days)}</bdi>
              </span>
            </span>
            {data.windows.length > 0 && (
              <div className="segmented report-age-windows" ref={segmented} role="radiogroup" aria-label="Timeframe">
                {data.windows.map((w) => (
                  // biome-ignore lint/a11y/useSemanticElements: the phone's segmented control, chosen at once
                  <button
                    key={w.id}
                    type="button"
                    role="radio"
                    aria-checked={w.id === selected.id}
                    className={w.id === selected.id ? 'on' : ''}
                    onClick={() => setWindowId(w.id)}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <AgeChart
            key={`${selected.id}:${first}:${last}`}
            ages={slice.points}
            current={current}
            dates={dates}
            height={190}
            at={picked}
            onAt={setAt}
            haptics={haptics}
            average={average}
          />
          <PickHint picked={picked} />
        </Card>
      ) : null}
      {!empty && (
        <Section title="By month">
          {[...slice.points].reverse().map((a) => (
            <div className="ios-row" key={a.month}>
              <span className="ios-row-label grow">{formatMonth(a.month, dates)}</span>
              <span className="ios-row-value">
                <bdi>{ageWords(a.days)}</bdi>
              </span>
            </div>
          ))}
        </Section>
      )}
      <section className="reflect-card report-age-info" aria-labelledby="report-age-understanding">
        <h2 id="report-age-understanding">{AGE_OF_MONEY_REPORT_WORDS.understanding}</h2>
        <p>{AGE_OF_MONEY_REPORT_WORDS.description1}</p>
        <p>{AGE_OF_MONEY_REPORT_WORDS.description2}</p>
      </section>
    </div>
  );
}
