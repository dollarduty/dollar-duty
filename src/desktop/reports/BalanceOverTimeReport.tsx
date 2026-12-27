// Balance Over Time, after Toolkit's report of the same name (Toolkit for YNAB's
// github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/toolkit-reports/pages/balance-over-time/BalanceOverTime.tsx and RunningBalanceGraph.tsx): each
// account's balance month by month as a step or line, selectable accounts in one line when grouped, hover for each
// account's balance and its change from the month before, and the shared date and account filters with Export. The
// figures are the engine's month-end account balances from the Net Worth report (engine/budget/reports/reports.ts); this only
// arranges and draws them. No inspector: the page uses the desktop's whole width.
import { type ReactNode, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TooltipContentProps } from 'recharts';
import { listKey, type Report, type ReportChoices, type ReportFilter } from '../../engine/budget/reports';
import { reportNotes } from '../../engine/words/reports';
import { useView } from '../data/context';
import { Button, Icon } from '../kit';
import { monthOf, shortMonthName } from '../model/months';
import { type BalanceOverTimeData, balanceOverTimeData, niceAxis } from '../model/reports';
import type { ReportState } from '../model/routes';
import { Money } from '../ui/Money';
import { EntranceFigure } from './EntranceFigure';
import { REPORT_ENTER_EASE, useReportEntrance } from './motion';
import { ReportShell } from './ReportShell';
import { ReportBar } from './SpendingReport';
import { useRtl } from './TrendsReport';

export interface BalanceOverTimeProps {
  report: Report;
  choices: ReportChoices;
  filter: ReportFilter;
  /** The Reports page's filters (accounts), drawn in this report's bar. */
  filters: ReactNode;
  /** The Reports page's Export, drawn at the end of this report's bar. */
  exporter: ReactNode;
  go: (next: Partial<ReportState>, how?: 'push' | 'replace') => void;
}

type ChartPoint = { month: string; label: string } & Record<string, number | string>;

// A change's tone and arrow by currency.sign (−1, 0, 1), indexed by sign + 1.
const TONES = ['neg', 'flat', 'pos'] as const;
const DIRECTIONS = ['down', null, 'up'] as const;

/** The palette slot for a line: the reports' validated categorical hues, cycling if more than seven accounts show. */
const SERIES = [
  'var(--dd-s1)',
  'var(--dd-s2)',
  'var(--dd-s3)',
  'var(--dd-s4)',
  'var(--dd-s5)',
  'var(--dd-s6)',
  'var(--dd-s7)',
];
const seriesColor = (i: number) => SERIES[i % SERIES.length];

export function BalanceOverTimeReport({ report, choices, filter, filters, exporter, go }: BalanceOverTimeProps) {
  const view = useView();
  const { currency } = view;
  const thisMonth = monthOf(view.today);
  const rtl = useRtl();
  const [grouped, setGrouped] = useState(false);
  const [step, setStep] = useState(true);
  const entrance = useReportEntrance(
    'balance-over-time',
    [
      filter.from,
      filter.to,
      listKey(filter, 'accounts'),
      listKey(filter, 'categories'),
      listKey(filter, 'payees'),
      grouped ? 'grouped' : 'accounts',
      step ? 'step' : 'line',
    ].join('|'),
  );
  const data = useMemo(
    () => balanceOverTimeData(report, grouped, currency.digits, thisMonth),
    [report, grouped, currency.digits, thisMonth],
  );
  const chartData = useMemo<ChartPoint[]>(
    () =>
      data.months.map((month, m) => {
        const row: ChartPoint = { month, label: shortMonthName(month, currency.dates) };
        data.series.forEach((s, i) => {
          row[`v${i}`] = s.points[m]?.balance ?? 0;
        });
        return row;
      }),
    [data, currency.dates],
  );
  const shownData = useMemo(() => (rtl ? [...chartData].reverse() : chartData), [chartData, rtl]);
  const axis = useMemo(() => {
    const values = data.series.flatMap((s) => s.points.map((p) => p.balance));
    return niceAxis(values, 8);
  }, [data.series]);
  const notes = reportNotes(report);
  // A new range, filter or chart option redraws the lines in, as YNAB redraws its charts when the controls change.
  const chartKey = `${entrance.run}:${filter.from}:${filter.to}:${listKey(filter, 'accounts')}:${grouped ? 'grouped' : 'accounts'}:${step ? 'step' : 'line'}:${rtl ? 'rtl' : 'ltr'}`;
  const empty = report.months.length === 0;
  const noAccounts = data.series.length === 0;
  // By the sign the figure is drawn with, so a change that rounds to nothing is flat, not a gain.
  const changeSign = currency.sign(data.change);
  const tone = TONES[changeSign + 1];
  const direction = DIRECTIONS[changeSign + 1];
  const summaryLabel = data.series.length === 1 ? data.series[0].name : 'Total balance';

  return (
    <ReportShell
      entrance={entrance}
      bar={<ReportBar choices={choices} filter={filter} go={go} filters={filters} exporter={exporter} />}
    >
      {empty || noAccounts ? (
        <div className="dd-surface dd-empty dd-empty-small">
          <p>{noAccounts && !empty ? 'No accounts in this report.' : 'No months in this report.'}</p>
          <p className="why">
            {noAccounts && !empty
              ? 'No account is chosen for the months chosen. Pick an account in All accounts; the filters only choose what is reported.'
              : 'Nothing is recorded between the months chosen for the accounts chosen. The filters only choose what is reported; no figure changes.'}
          </p>
          <Button
            onPress={() =>
              go({
                months: undefined,
                accounts: undefined,
                categories: undefined,
                payees: undefined,
                without: undefined,
                selected: undefined,
                inside: undefined,
              })
            }
          >
            Reset the filters
          </Button>
        </div>
      ) : (
        <div className="dd-bal">
          <section className="dd-surface dd-trends-card" aria-label="Balance over time chart">
            <div className="dd-bal-head">
              <div className="dd-nw-summary">
                <div className="dd-nw-headline">
                  <span className="dd-nw-label">{summaryLabel}</span>
                  <span className="dd-spend-hero-figure dd-nw-value">
                    <EntranceFigure
                      value={data.balance}
                      entrance={entrance}
                      format={(n) => <Money amount={n} symbol />}
                    />
                  </span>
                </div>
                <div className="dd-nw-stats">
                  <div className="dd-nw-stat">
                    <span className="dd-nw-stat-label">Change in balance</span>
                    <span className="dd-nw-stat-value dd-nw-delta" data-tone={tone}>
                      {direction && <Icon name={direction === 'up' ? 'arrow-up' : 'arrow-down'} size={12} />}
                      {direction && (
                        <span className="dd-sr">{`${direction === 'up' ? 'Up' : 'Down'} in balance: `}</span>
                      )}
                      <span className="dd-nw-delta-text" dir="ltr">
                        {changeSign > 0 && '+'}
                        <EntranceFigure
                          value={data.change}
                          entrance={entrance}
                          format={(n) => <Money amount={n} symbol />}
                        />
                      </span>
                    </span>
                  </div>
                </div>
              </div>
              <div className="dd-bal-options">
                {/* biome-ignore lint/a11y/useSemanticElements: a segmented control, as the budget's rows control, not a form's fieldset */}
                <div className="dd-rows-control dd-bal-type" role="group" aria-label="Chart type">
                  <button type="button" aria-pressed={step} onClick={() => setStep(true)}>
                    Step
                  </button>
                  <button type="button" aria-pressed={!step} onClick={() => setStep(false)}>
                    Line
                  </button>
                </div>
                <label className="dd-bal-check">
                  <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.currentTarget.checked)} />{' '}
                  Group accounts
                </label>
              </div>
            </div>
            <div className="dd-trends-chart">
              <ResponsiveContainer className="dd-money-y" width="100%" height={320}>
                <LineChart
                  key={chartKey}
                  data={shownData}
                  margin={{ top: 10, right: rtl ? 0 : 8, left: rtl ? 8 : 0, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--d-card-line)" strokeDasharray="2 2" />
                  {axis.domain[0] < 0 && <ReferenceLine y={0} stroke="var(--d-card-line)" />}
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--d-text-2)', fontSize: 'var(--fs-caption)', fontWeight: 'var(--fw-medium)' }}
                    axisLine={{ stroke: 'var(--d-card-line)', strokeDasharray: '2 2' }}
                    tickLine={false}
                    interval="preserveStartEnd"
                    minTickGap={4}
                  />
                  <YAxis
                    orientation={rtl ? 'right' : 'left'}
                    width={80}
                    domain={axis.domain}
                    ticks={axis.ticks}
                    interval={0}
                    tick={{ fill: 'var(--d-text-2)', fontSize: 'var(--fs-caption)', fontWeight: 'var(--fw-medium)' }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={6}
                    tickFormatter={(v: number) =>
                      `\u2066${currency.format(v, axis.ticks.every(Number.isInteger) ? 0 : undefined)}\u2069`
                    }
                  />
                  {data.series.map((s, i) => (
                    <Line
                      key={s.key}
                      type={step ? 'stepAfter' : 'linear'}
                      dataKey={`v${i}`}
                      name={s.name}
                      stroke={seriesColor(i)}
                      strokeWidth={2}
                      dot={{ r: 3.5, fill: 'var(--d-card)', stroke: seriesColor(i), strokeWidth: 2 }}
                      activeDot={{ r: 5, fill: 'var(--d-card)', stroke: seriesColor(i), strokeWidth: 2 }}
                      isAnimationActive={entrance.play}
                      animationDuration={entrance.ms}
                      animationEasing={REPORT_ENTER_EASE}
                    />
                  ))}
                  <ChartTooltip
                    content={(props) => <BalanceTip {...(props as TooltipContentProps<number, string>)} data={data} />}
                    cursor={{ stroke: 'var(--d-card-line)', strokeDasharray: '2 2' }}
                    isAnimationActive={false}
                    offset={14}
                    wrapperStyle={{ outline: 'none', zIndex: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            {data.series.length > 1 && (
              <ul key={entrance.run} className="dd-bal-legend" aria-label="Accounts">
                {data.series.map((s, i) => (
                  <li key={s.key} className="dd-bal-legend-item">
                    <span className="dd-bal-swatch" style={{ background: seriesColor(i) }} aria-hidden="true" />
                    <span className="dd-bal-legend-name">{s.name}</span>
                    <span className="dd-bal-legend-figure">
                      <Money amount={s.balance} symbol />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {notes.length > 0 && (
              <div className="dd-trends-notes">
                {notes.map((note, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the notes are in a fixed order
                  <p key={i} className="dd-report-note dd-trends-note">
                    {note.map((part, k) =>
                      // biome-ignore lint/suspicious/noArrayIndexKey: a note's parts are in a fixed order
                      typeof part === 'string' ? (
                        <span key={k}>{part}</span>
                      ) : (
                        <Money key={k} amount={part.amount} symbol />
                      ),
                    )}
                  </p>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </ReportShell>
  );
}

/** The tooltip over a month, as Toolkit's: each shown account's balance and its change from the month before. */
function BalanceTip({ active, payload, data }: TooltipContentProps<number, string> & { data: BalanceOverTimeData }) {
  const { currency } = useView();
  const point = payload?.[0]?.payload as { month?: string } | undefined;
  const at = point?.month ? data.months.indexOf(point.month) : -1;
  if (!active || !point?.month || at < 0) return null;
  return (
    <div className="dd-trends-tip dd-bal-tip">
      <span className="dd-bal-tip-title">
        {shortMonthName(point.month, currency.dates)} {point.month.slice(0, 4)}
      </span>
      {data.series.map((s, i) => {
        const p = s.points[at];
        if (!p) return null;
        const changeSign = p.change === null ? 0 : currency.sign(p.change);
        const tone = TONES[changeSign + 1];
        return (
          <div key={s.key} className="dd-bal-tip-item">
            <span className="dd-bal-tip-label">
              <span className="dd-bal-swatch" style={{ background: seriesColor(i) }} aria-hidden="true" />
              {s.name}
            </span>
            <span className="dd-bal-tip-figures">
              <strong className="dd-bal-tip-figure">
                <Money amount={p.balance} symbol />
              </strong>
              <span className="dd-bal-tip-change" data-tone={tone}>
                <span className="dd-bal-tip-change-label">Change</span>
                <span className="dd-bal-tip-change-value" dir="ltr">
                  {p.change === null ? (
                    '—'
                  ) : (
                    <>
                      {changeSign > 0 && '+'}
                      <Money amount={p.change} symbol />
                    </>
                  )}
                </span>
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}
