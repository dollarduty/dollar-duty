// Net Worth, laid out as YNAB's Net Worth report: the report bar shared with Spending Breakdown and Spending Trends, a
// card with the latest net worth over what is owned, owed and how far it moved, a month chart of assets and debts bars
// with a net worth line, then a card listing each month newest first with its net worth and its change from the month
// before. The figures are the report's own (engine/budget/reports/reports.ts); this only draws them. No inspector: the page uses
// the desktop's whole width.
import { type ReactNode, useId, useMemo } from 'react';
import {
  Bar,
  ComposedChart,
  Line,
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
import { Button, Icon, IconButton, Tooltip } from '../kit';
import { monthName, shortMonthName } from '../model/months';
import { netWorthData, niceAxis, percentWords, type NetWorthData, type NetWorthPoint } from '../model/reports';
import type { ReportState } from '../model/routes';
import { Money } from '../ui/Money';
import { EntranceFigure } from './EntranceFigure';
import { REPORT_ENTER_EASE, useReportEntrance } from './motion';
import { ReportShell } from './ReportShell';
import { SheenDefs, sheenFill, sheenUid } from './Sheen';
import { ReportBar } from './SpendingReport';
import { useRtl } from './TrendsReport';

export interface NetWorthProps {
  report: Report;
  choices: ReportChoices;
  filter: ReportFilter;
  /** The Reports page's filters (accounts), drawn in this report's bar. */
  filters: ReactNode;
  /** The Reports page's Export, drawn at the end of this report's bar. */
  exporter: ReactNode;
  go: (next: Partial<ReportState>, how?: 'push' | 'replace') => void;
}

const CHANGE_NOTE = 'This column highlights how much your net worth has changed month over month.';

type ChartPoint = { month: string; label: string; net: number; assets: number; debts: number };

// A change's tone and arrow by currency.sign (−1, 0, 1), indexed by sign + 1.
const TONES = ['neg', 'flat', 'pos'] as const;
const DIRECTIONS = ['down', null, 'up'] as const;

export function NetWorthReport({ report, choices, filter, filters, exporter, go }: NetWorthProps) {
  const { currency } = useView();
  const rtl = useRtl();
  const uid = sheenUid(useId());
  const entrance = useReportEntrance(
    'net-worth',
    [
      filter.from,
      filter.to,
      listKey(filter, 'accounts'),
      listKey(filter, 'categories'),
      listKey(filter, 'payees'),
    ].join('|'),
  );
  const data = useMemo(() => netWorthData(report, currency.digits), [report, currency.digits]);
  const chartData = useMemo<ChartPoint[]>(
    () =>
      data.points.map((p) => ({
        month: p.month,
        label: shortMonthName(p.month, currency.dates),
        net: p.net,
        assets: p.assets,
        debts: p.debts,
      })),
    [data, currency.dates],
  );
  const shownData = useMemo(() => (rtl ? [...chartData].reverse() : chartData), [chartData, rtl]);
  const axis = useMemo(() => {
    const values = shownData.flatMap((p) => [p.net, p.assets, p.debts]);
    return niceAxis(values, 8);
  }, [shownData]);
  const notes = reportNotes(report);
  // A new range or filter replays the bars and line drawing in, as YNAB redraws the chart when its controls change.
  const chartKey = `${entrance.run}:${filter.from}:${filter.to}:${listKey(filter, 'accounts')}:${rtl ? 'rtl' : 'ltr'}`;
  const empty = report.months.length === 0;
  // By the sign the figure is drawn with, so a change that rounds to nothing is flat, not a gain.
  const changeSign = currency.sign(data.change);
  const tone = TONES[changeSign + 1];
  const direction = DIRECTIONS[changeSign + 1];
  const pctShown = changeSign === 0 ? 0 : data.changePct;

  // Debts sit left of Assets, as YNAB draws them; right-to-left mirrors the pair along with the months.
  const series = useMemo(
    () =>
      rtl
        ? [
            { key: 'assets', name: 'Assets', fill: 'var(--dd-nw-assets)' },
            { key: 'debts', name: 'Debts', fill: 'var(--dd-nw-debts)' },
          ]
        : [
            { key: 'debts', name: 'Debts', fill: 'var(--dd-nw-debts)' },
            { key: 'assets', name: 'Assets', fill: 'var(--dd-nw-assets)' },
          ],
    [rtl],
  );
  const colors = Object.fromEntries(series.map((s) => [s.key, s.fill]));

  return (
    <ReportShell
      entrance={entrance}
      bar={<ReportBar choices={choices} filter={filter} go={go} filters={filters} exporter={exporter} />}
    >
      {empty ? (
        <div className="dd-surface dd-empty dd-empty-small">
          <p>No months in this report.</p>
          <p className="why">
            Nothing is recorded between the months chosen for the accounts chosen. The filters only choose what is
            reported; no figure changes.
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
        <div className="dd-nw">
          <section className="dd-surface dd-nw-card" aria-label="Net worth chart">
            <div className="dd-nw-summary">
              <div className="dd-nw-headline">
                <span className="dd-nw-label">Net Worth</span>
                <span className="dd-spend-hero-figure dd-nw-value">
                  <EntranceFigure value={data.net} entrance={entrance} format={(n) => <Money amount={n} symbol />} />
                </span>
              </div>
              <div className="dd-nw-stats">
                <div className="dd-nw-stat">
                  <span className="dd-nw-stat-label">
                    <span className="dd-nw-swatch" data-series="assets" aria-hidden="true" />
                    Assets
                  </span>
                  <span className="dd-nw-stat-value">
                    <EntranceFigure
                      value={data.assets}
                      entrance={entrance}
                      format={(n) => <Money amount={n} symbol />}
                    />
                  </span>
                </div>
                <div className="dd-nw-stat">
                  <span className="dd-nw-stat-label">
                    <span className="dd-nw-swatch" data-series="debts" aria-hidden="true" />
                    Debts
                  </span>
                  <span className="dd-nw-stat-value">
                    <EntranceFigure
                      value={data.debts}
                      entrance={entrance}
                      format={(n) => <Money amount={-n} symbol />}
                    />
                  </span>
                </div>
                <div className="dd-nw-stat">
                  <span className="dd-nw-stat-label">Change in Net Worth</span>
                  <span className="dd-nw-stat-value dd-nw-change" data-tone={tone}>
                    <span className="dd-nw-change-text" dir="ltr">
                      {changeSign > 0 && '+'}
                      <EntranceFigure
                        value={data.change}
                        entrance={entrance}
                        format={(n) => <Money amount={n} symbol />}
                      />
                    </span>
                    {(direction || pctShown !== null) && (
                      <span className="dd-nw-change-trend">
                        {direction && <Icon name={direction === 'up' ? 'arrow-up' : 'arrow-down'} size={12} />}
                        {direction && (
                          <span className="dd-sr">{`${direction === 'up' ? 'Up' : 'Down'} in net worth: `}</span>
                        )}
                        {pctShown !== null && <span className="dd-pct">{percentWords(pctShown, currency.dates)}</span>}
                      </span>
                    )}
                  </span>
                </div>
              </div>
            </div>
            <div className="dd-nw-chart">
              <ResponsiveContainer width="100%" height={320}>
                <ComposedChart
                  key={chartKey}
                  data={shownData}
                  margin={{ top: 10, right: rtl ? 0 : 8, left: rtl ? 8 : 0, bottom: 0 }}
                  barGap={0}
                  barCategoryGap="25%"
                >
                  <SheenDefs uid={uid} colors={colors} />
                  {axis.domain[0] < 0 && <ReferenceLine y={0} stroke="var(--d-card-line)" />}
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--d-text-2)', fontSize: 'var(--fs-caption)', fontWeight: 'var(--fw-medium)' }}
                    axisLine={{ stroke: 'var(--d-muted)', strokeDasharray: '2 2' }}
                    tickLine={{ stroke: 'var(--d-muted)' }}
                    tickMargin={6}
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
                    tickLine={{ stroke: 'var(--d-muted)' }}
                    tickMargin={6}
                    tickFormatter={(v: number) =>
                      `\u2066${currency.format(v, axis.ticks.every(Number.isInteger) ? 0 : undefined)}\u2069`
                    }
                  />
                  {series.map((s) => (
                    <Bar
                      key={s.key}
                      dataKey={s.key}
                      name={s.name}
                      fill={sheenFill(uid, s.key)}
                      maxBarSize={32}
                      activeBar={{ fillOpacity: 0.75 }}
                      isAnimationActive={entrance.play}
                      animationDuration={entrance.ms}
                      animationEasing={REPORT_ENTER_EASE}
                    />
                  ))}
                  <Line
                    type="linear"
                    dataKey="net"
                    name="Net Worth"
                    stroke="var(--dd-nw-line)"
                    strokeWidth={1}
                    dot={{ r: 5, fill: 'var(--d-card)', stroke: 'var(--dd-nw-line)', strokeWidth: 2 }}
                    activeDot={{ r: 5, fill: 'var(--d-card)', stroke: 'var(--dd-nw-line)', strokeWidth: 2 }}
                    isAnimationActive={entrance.play}
                    animationDuration={entrance.ms}
                    animationEasing={REPORT_ENTER_EASE}
                  />
                  <ChartTooltip
                    content={(props) => <NetWorthTip {...(props as TooltipContentProps<number, string>)} />}
                    cursor={false}
                    isAnimationActive={false}
                    offset={14}
                    wrapperStyle={{ outline: 'none', zIndex: 4 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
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
          <NetWorthTable key={entrance.run} data={data} />
        </div>
      )}
    </ReportShell>
  );
}

/** The tooltip over a month, as YNAB's: the month, then what was owed, owned and the net worth. */
function NetWorthTip({ active, payload }: TooltipContentProps<number, string>) {
  const { currency } = useView();
  const point = payload?.[0]?.payload as ChartPoint | undefined;
  if (!active || !point) return null;
  return (
    <div className="dd-trends-tip dd-nw-tip">
      <span className="dd-nw-tip-title">
        {shortMonthName(point.month, currency.dates)} {point.month.slice(0, 4)}
      </span>
      <div className="dd-nw-tip-item">
        <span className="dd-nw-tip-label">
          <span className="dd-nw-swatch" data-series="debts" aria-hidden="true" />
          Debts
        </span>
        <strong className="dd-nw-tip-figure">
          <Money amount={point.debts} symbol />
        </strong>
      </div>
      <div className="dd-nw-tip-item">
        <span className="dd-nw-tip-label">
          <span className="dd-nw-swatch" data-series="assets" aria-hidden="true" />
          Assets
        </span>
        <strong className="dd-nw-tip-figure">
          <Money amount={point.assets} symbol />
        </strong>
      </div>
      <div className="dd-nw-tip-item">
        <span className="dd-nw-tip-label">
          <span className="dd-nw-swatch" data-series="net" aria-hidden="true" />
          Net Worth
        </span>
        <strong className="dd-nw-tip-figure">
          <Money amount={point.net} symbol />
        </strong>
      </div>
    </div>
  );
}

/** Each month newest first: its net worth and how far it moved from the month before, as YNAB's table under the chart. */
function NetWorthTable({ data }: { data: NetWorthData }) {
  const { currency } = useView();
  const months = [...data.points].reverse();
  return (
    <section className="dd-surface dd-trends-table-card" aria-label="Net worth by month">
      <table className="dd-trends-table dd-nw-table">
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col" className="dd-trends-num">
              Net Worth
            </th>
            <th scope="col" className="dd-trends-cmp">
              <span className="dd-trends-cmp-head">
                <span>Monthly Change</span>
                <Tooltip text={CHANGE_NOTE}>
                  <IconButton icon="info-fill" size={14} label="About monthly change" className="dd-trends-info" />
                </Tooltip>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month}>
              <td>{monthName(m.month, currency.dates)}</td>
              <td className="dd-trends-num dd-nw-net">
                <Money amount={m.net} symbol />
              </td>
              <td className="dd-trends-cmp">
                <MonthlyChange point={m} locale={currency.dates} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** One month's change: its arrow and tone by direction, its figure and percentage bidi-isolated as one. */
function MonthlyChange({ point, locale }: { point: NetWorthPoint; locale: string }) {
  const { currency } = useView();
  const changeSign = currency.sign(point.change);
  const tone = TONES[changeSign + 1];
  const direction = DIRECTIONS[changeSign + 1];
  const pct = changeSign === 0 ? 0 : point.pct;
  return (
    <span className="dd-nw-delta" data-tone={tone}>
      {direction && <Icon name={direction === 'up' ? 'arrow-up' : 'arrow-down'} size={12} />}
      {direction && <span className="dd-sr">{`${direction === 'up' ? 'Up' : 'Down'} from last month: `}</span>}
      <span className="dd-trends-delta-text" dir="ltr">
        {changeSign > 0 && '+'}
        <Money amount={point.change} symbol />
        {pct !== null && <span className="dd-nw-delta-pct"> ({percentWords(pct, locale)})</span>}
      </span>
    </span>
  );
}
