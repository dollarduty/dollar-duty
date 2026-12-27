// Outflow Over Time, after Toolkit for YNAB's report of that name: one line per month, the x-axis the day of the month
// (1–31), daily or cumulative, with an optional average-of-N-months dashed line (Actual's Spending Analysis draws its
// average the same way). Toolkit's scheduled-transaction forecast is left out. The figures come from the spending
// report's own items (engine/budget/reports/reports.ts reportItems), so refunds count against outflow and transfers between
// budget accounts are left out as Spending Breakdown leaves them; the pure arithmetic is engine/budget/reports/outflow-over-time.ts.
// Layout, card, tooltip and table styles are the shared report ones (reports.css); no inspector.
import { type CSSProperties, type ReactNode, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import type { TooltipContentProps } from 'recharts';
import { addMonths } from '../../engine/budget/model';
import { listKey, outflowOverTime, type ReportChoices, type ReportFilter } from '../../engine/budget/reports';
import { useOpenBudget, useView } from '../data/context';
import { Button, Select } from '../kit';
import { monthName, shortMonthName } from '../model/months';
import { niceAxis } from '../model/reports';
import type { ReportState } from '../model/routes';
import { Money } from '../ui/Money';
import { EntranceFigure } from './EntranceFigure';
import { REPORT_ENTER_EASE, useReportEntrance } from './motion';
import { ReportShell } from './ReportShell';
import { ReportBar } from './SpendingReport';
import { useRtl } from './TrendsReport';

export interface OutflowOverTimeProps {
  choices: ReportChoices;
  filter: ReportFilter;
  /** The Reports page's filters (accounts, categories, payees), drawn in this report's bar. */
  filters: ReactNode;
  go: (next: Partial<ReportState>, how?: 'push' | 'replace') => void;
}

type ChartPoint = { day: number } & Record<string, number | null>;
const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => [i + 1, String(i + 1)] as const);
// Spelt out, not built from the slot, so each name can be checked against reports.css (test/desktop/theme-contrast.test.ts).
const LINE_COLOURS = [
  'var(--dd-oot-1)',
  'var(--dd-oot-2)',
  'var(--dd-oot-3)',
  'var(--dd-oot-4)',
  'var(--dd-oot-5)',
  'var(--dd-oot-6)',
  'var(--dd-oot-7)',
  'var(--dd-oot-8)',
  'var(--dd-oot-9)',
  'var(--dd-oot-10)',
  'var(--dd-oot-11)',
  'var(--dd-oot-12)',
];
const colorOf = (slot: number) => LINE_COLOURS[(slot - 1) % LINE_COLOURS.length];

export function OutflowOverTimeReport({ choices, filter, filters, go }: OutflowOverTimeProps) {
  const open = useOpenBudget();
  const view = useView();
  const { currency } = view;
  const rtl = useRtl();
  const [cumulative, setCumulative] = useState(true);
  const [averageOn, setAverageOn] = useState(false);
  const [averageMonths, setAverageMonths] = useState(3);
  const entrance = useReportEntrance(
    'outflow-over-time',
    [
      filter.from,
      filter.to,
      listKey(filter, 'accounts'),
      listKey(filter, 'categories'),
      listKey(filter, 'payees'),
      cumulative ? 'cumulative' : 'daily',
      averageOn ? averageMonths : 0,
    ].join('|'),
  );
  const todayMonth = view.today.slice(0, 7);
  // The average needs the months before today's month even when the chosen range is elsewhere, so read both in one pass.
  const averageFrom = addMonths(todayMonth, -averageMonths);
  const averageTo = addMonths(todayMonth, -1);
  const wideFrom = averageOn && averageFrom < filter.from ? averageFrom : filter.from;
  const wideTo = averageOn && averageTo > filter.to ? averageTo : filter.to;
  // biome-ignore lint/correctness/useExhaustiveDependencies: view is a changed budget, which the items are read from again
  const items = useMemo(
    () => open.reportItems('spending-by-category', { ...filter, from: wideFrom, to: wideTo }),
    [open, view, filter, averageOn, averageMonths, wideFrom, wideTo],
  );
  const data = useMemo(
    () =>
      outflowOverTime(items, {
        from: filter.from,
        to: filter.to,
        today: view.today,
        firstData: choices.firstData,
        cumulative,
        averageMonths: averageOn ? averageMonths : 0,
        digits: currency.digits,
      }),
    [
      items,
      filter.from,
      filter.to,
      view.today,
      choices.firstData,
      cumulative,
      averageOn,
      averageMonths,
      currency.digits,
    ],
  );
  const chartData = useMemo<ChartPoint[]>(() => {
    const rows: ChartPoint[] = [];
    for (let day = 1; day <= 31; day++) {
      const row: ChartPoint = { day };
      data.lines.forEach((_, i) => {
        row[`v${i}`] = null;
      });
      if (data.average) row.avg = null;
      rows.push(row);
    }
    data.lines.forEach((line, i) => {
      for (const point of line.days) {
        const row = rows[point.day - 1];
        if (row) row[`v${i}`] = point.value;
      }
    });
    if (data.average)
      for (const point of data.average.days) {
        const row = rows[point.day - 1];
        if (row) row.avg = point.value;
      }
    return rows;
  }, [data]);
  const shownData = useMemo(() => (rtl ? [...chartData].reverse() : chartData), [chartData, rtl]);
  const axis = useMemo(() => {
    const values = data.lines.flatMap((line) => line.days.map((p) => p.value));
    if (data.average) values.push(...data.average.days.map((p) => p.value));
    return niceAxis(values, 8);
  }, [data]);
  const chartKey = [
    entrance.run,
    filter.from,
    filter.to,
    listKey(filter, 'accounts'),
    listKey(filter, 'categories'),
    listKey(filter, 'payees'),
    cumulative ? 'cumulative' : 'daily',
    averageOn ? averageMonths : 0,
    rtl ? 'rtl' : 'ltr',
  ].join(':');
  const empty = data.lines.length === 0;
  const averageCount = data.average?.months.length ?? 0;
  const averageLabel = `${averageCount}-month average`;

  return (
    <ReportShell
      entrance={entrance}
      bar={<ReportBar choices={choices} filter={filter} go={go} filters={filters} exporter={null} />}
    >
      {empty ? (
        <div className="dd-surface dd-empty dd-empty-small">
          <p>No outflow in these months.</p>
          <p className="why">
            Nothing went out from the accounts, categories and payees chosen. More months, or All in a filter, may find
            some.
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
        <div className="dd-oot">
          <section className="dd-surface dd-oot-card" aria-label="Outflow over time chart">
            <div className="dd-oot-head">
              <div className="dd-trends-summary">
                <div className="dd-trends-stat">
                  <span className="dd-trends-stat-label">Average monthly outflow</span>
                  <span className="dd-spend-hero-figure dd-trends-stat-big">
                    <EntranceFigure
                      value={data.averageMonth}
                      entrance={entrance}
                      format={(n) => <Money amount={n} symbol />}
                    />
                  </span>
                </div>
                <div className="dd-trends-stat">
                  <span className="dd-trends-stat-label">Total outflow</span>
                  <span className="dd-trends-stat-total">
                    <EntranceFigure
                      value={data.total}
                      entrance={entrance}
                      format={(n) => <Money amount={n} symbol />}
                    />
                  </span>
                </div>
              </div>
              <div className="dd-oot-controls">
                {/* biome-ignore lint/a11y/useSemanticElements: a segmented control, as the budget's rows control, not a form's fieldset */}
                <div className="dd-rows-control dd-oot-mode" role="group" aria-label="Outflow mode">
                  <button type="button" aria-pressed={!cumulative} onClick={() => setCumulative(false)}>
                    Daily
                  </button>
                  <button type="button" aria-pressed={cumulative} onClick={() => setCumulative(true)}>
                    Cumulative
                  </button>
                </div>
                <label className="dd-oot-average">
                  <input type="checkbox" checked={averageOn} onChange={(e) => setAverageOn(e.currentTarget.checked)} />{' '}
                  Average
                </label>
                {averageOn && (
                  <>
                    <Select
                      aria-label="Months to average"
                      options={MONTH_OPTIONS}
                      value={averageMonths}
                      onChange={setAverageMonths}
                      className="dd-oot-months"
                    />
                    <span className="dd-oot-average-unit">{averageMonths === 1 ? 'month' : 'months'}</span>
                  </>
                )}
              </div>
            </div>
            <div className="dd-oot-chart">
              <ResponsiveContainer width="100%" height={320}>
                <LineChart
                  key={chartKey}
                  data={shownData}
                  margin={{ top: 16, right: rtl ? 0 : 8, left: rtl ? 8 : 0, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--d-card-line)" strokeDasharray="2 2" />
                  <XAxis
                    dataKey="day"
                    ticks={[1, 5, 10, 15, 20, 25, 31]}
                    tick={{ fill: 'var(--d-text-2)', fontSize: 'var(--fs-caption)', fontWeight: 'var(--fw-medium)' }}
                    axisLine={{ stroke: 'var(--d-card-line)' }}
                    tickLine={false}
                    interval={0}
                    tickFormatter={(v: number) => String(v)}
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
                  {data.lines.map((line, i) => (
                    <Line
                      key={line.month}
                      type="linear"
                      dataKey={`v${i}`}
                      name={`${shortMonthName(line.month, currency.dates)} ${line.month.slice(0, 4)}`}
                      stroke={colorOf(line.slot)}
                      strokeWidth={1.75}
                      dot={cumulative ? false : { r: 3, stroke: 'var(--d-card)', strokeWidth: 1 }}
                      activeDot={{ r: 4 }}
                      connectNulls={!cumulative}
                      isAnimationActive={entrance.play}
                      animationDuration={entrance.ms}
                      animationEasing={REPORT_ENTER_EASE}
                    />
                  ))}
                  {data.average && (
                    <Line
                      type="linear"
                      dataKey="avg"
                      name={averageLabel}
                      stroke="var(--d-text-2)"
                      strokeWidth={1.5}
                      strokeDasharray="6 4"
                      dot={false}
                      activeDot={{ r: 4 }}
                      connectNulls
                      isAnimationActive={entrance.play}
                      animationDuration={entrance.ms}
                      animationEasing={REPORT_ENTER_EASE}
                      style={{ pointerEvents: 'none' }}
                    />
                  )}
                  <ChartTooltip
                    content={(props) => <OutflowTip {...(props as TooltipContentProps<number, string>)} />}
                    cursor={{ stroke: 'var(--d-muted)', strokeDasharray: '2 2', strokeWidth: 1 }}
                    isAnimationActive={false}
                    offset={14}
                    wrapperStyle={{ outline: 'none', zIndex: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <ul key={entrance.run} className="dd-oot-legend" aria-label="Months">
              {data.lines.map((line) => (
                <li key={line.month}>
                  <span
                    className="dd-oot-swatch"
                    style={{ '--dd-c': colorOf(line.slot) } as CSSProperties}
                    aria-hidden="true"
                  />
                  {shortMonthName(line.month, currency.dates)} {line.month.slice(0, 4)}
                </li>
              ))}
              {data.average && (
                <li>
                  <span className="dd-oot-swatch" data-avg aria-hidden="true" />
                  <bdi>{averageLabel}</bdi>
                </li>
              )}
            </ul>
            {(data.average || averageOn) && (
              <div className="dd-trends-notes">
                <p className="dd-report-note dd-trends-note">
                  {data.average
                    ? `The dashed line is the average of the ${averageCount} ${averageCount === 1 ? 'whole month' : 'whole months'} before ${monthName(todayMonth, currency.dates)}.`
                    : `There are no whole months before ${monthName(todayMonth, currency.dates)} to average yet.`}
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </ReportShell>
  );
}

/** The tooltip over a day: each month's figure on that day, and the average when it is drawn. */
function OutflowTip({ active, payload, label }: TooltipContentProps<number, string>) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter(
    (item) =>
      typeof item.dataKey === 'string' &&
      (item.dataKey === 'avg' || /^v\d+$/.test(item.dataKey)) &&
      item.value != null &&
      Number.isFinite(Number(item.value)),
  );
  if (!rows.length) return null;
  const day = Number(label);
  return (
    <div className="dd-trends-tip dd-oot-tip">
      <span className="dd-trends-tip-title">Day {Number.isFinite(day) ? day : ''}</span>
      {rows.map((item) => {
        const average = item.dataKey === 'avg';
        const stroke = String(item.stroke ?? item.color ?? '');
        return (
          <div key={String(item.dataKey)} className="dd-oot-tip-row">
            <span className="dd-oot-tip-label">
              {average ? (
                <span className="dd-oot-swatch" data-avg aria-hidden="true" />
              ) : (
                <span className="dd-oot-swatch" style={{ '--dd-c': stroke } as CSSProperties} aria-hidden="true" />
              )}
              <bdi>{item.name}</bdi>
            </span>
            <strong>
              <Money amount={Number(item.value)} symbol />
            </strong>
          </div>
        );
      })}
    </div>
  );
}
