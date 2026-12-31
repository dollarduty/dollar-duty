// Age of Money, laid out as YNAB's Age of Money report: a chart card with the current age (days) over a month area chart,
// its 6 Months / 1 Year / 2 Years windows when there is history to choose between, a dashed average line over the
// displayed months (Toolkit's report overlay), then a card explaining what Age of Money means. The figures are the
// engine's monthly ages (engine/budget/view/age-of-money.ts); this only draws them. No inspector: the page uses the desktop's
// whole width.
import { useId, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { TooltipContentProps, XAxisTickContentProps } from 'recharts';
import { AGE_OF_MONEY_WORDS } from '../../engine/budget/view';
import {
  AGE_OF_MONEY_REPORT_WORDS,
  AGE_OF_MONEY_WINDOWS,
  ageOfMoneyReport,
  ageOfMoneySlice,
  type AgeOfMoneyWindow,
} from '../../engine/words/age-of-money-report';
import { useView } from '../data/context';
import { shortMonthName } from '../model/months';
import { EntranceFigure } from './EntranceFigure';
import { REPORT_ENTER_EASE, useOpeningEntrance } from './motion';
import { ReportShell } from './ReportShell';
import { SheenDefs, sheenFill, sheenUid } from './Sheen';
import { useRtl } from './TrendsReport';
import { slidePressed } from '../ui/sliding';

type ChartPoint = { month: string; days: number };
const AOM_COLORS = { area: 'var(--dd-aom-area)' };

export function AgeOfMoneyReport() {
  const view = useView();
  const { currency } = view;
  const rtl = useRtl();
  const uid = sheenUid(useId());
  const currentMonth = view.today.slice(0, 7);
  const data = useMemo(
    () =>
      ageOfMoneyReport(
        view.months.map((m) => ({ month: m.month, days: m.ageOfMoney ?? null })),
        currentMonth,
      ),
    [view.months, currentMonth],
  );
  const [windowId, setWindowId] = useState<AgeOfMoneyWindow['id']>('6m');
  const entrance = useOpeningEntrance('age-of-money', windowId);
  const selected = data.windows.find((w) => w.id === windowId) ?? AGE_OF_MONEY_WINDOWS[0];
  const slice = useMemo(() => ageOfMoneySlice(data.points, selected.months), [data.points, selected.months]);
  const chartData = useMemo<ChartPoint[]>(() => slice.points, [slice.points]);
  const shownData = useMemo(() => (rtl ? [...chartData].reverse() : chartData), [chartData, rtl]);
  const top = useMemo(() => {
    const most = Math.max(0, ...chartData.map((p) => p.days), slice.average ?? 0);
    return most > 10 ? 10 * Math.ceil((most * 1.1) / 10) : 10;
  }, [chartData, slice.average]);
  const average = slice.points.length >= 3 ? slice.average : null;
  const chartKey = `${entrance.run}:${selected.id}:${slice.points[0]?.month ?? ''}:${slice.points[slice.points.length - 1]?.month ?? ''}:${slice.points.length}:${rtl ? 'rtl' : 'ltr'}`;

  const info = (
    <section className="dd-surface dd-aom-info" aria-labelledby="dd-aom-understanding">
      <h2 id="dd-aom-understanding">{AGE_OF_MONEY_REPORT_WORDS.understanding}</h2>
      <div className="dd-aom-info-content">
        <p>{AGE_OF_MONEY_REPORT_WORDS.description1}</p>
        <p>{AGE_OF_MONEY_REPORT_WORDS.description2}</p>
      </div>
    </section>
  );

  return (
    <ReportShell entrance={entrance}>
      <div className="dd-aom">
        {data.current == null ? (
          <section className="dd-surface dd-aom-card dd-aom-card-empty" aria-label="Age of Money">
            <div className="dd-aom-empty">
              <h4>{AGE_OF_MONEY_REPORT_WORDS.emptyTitle}</h4>
              <p>{AGE_OF_MONEY_REPORT_WORDS.emptyDescription}</p>
            </div>
          </section>
        ) : (
          <section className="dd-surface dd-aom-card" aria-label="Age of Money chart">
            <div className="dd-aom-head">
              <div className="dd-aom-current">
                <span className="dd-aom-label">{AGE_OF_MONEY_REPORT_WORDS.current}</span>
                <span className="dd-spend-hero-figure dd-aom-value">
                  <span className="dd-aom-days">
                    <EntranceFigure
                      value={data.current ?? 0}
                      entrance={entrance}
                      format={(n) => <bdi>{AGE_OF_MONEY_WORDS.days(Math.round(n))}</bdi>}
                    />
                  </span>
                </span>
              </div>
              {data.windows.length > 0 && (
                // biome-ignore lint/a11y/useSemanticElements: a segmented control, as the budget's rows control, not a form's fieldset
                <div className="dd-rows-control dd-aom-windows" ref={slidePressed} role="group" aria-label="Timeframe">
                  {data.windows.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      aria-pressed={w.id === selected.id}
                      onClick={() => setWindowId(w.id)}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="dd-aom-chart">
              <ResponsiveContainer width="100%" height={300}>
                <AreaChart
                  key={chartKey}
                  data={shownData}
                  margin={{ top: 12, right: rtl ? 0 : 12, left: rtl ? 12 : 0, bottom: 0 }}
                >
                  <SheenDefs uid={uid} colors={AOM_COLORS} />
                  <CartesianGrid vertical={false} stroke="var(--d-card-line)" strokeDasharray="2 2" />
                  <XAxis
                    dataKey="month"
                    height={40}
                    tick={(props) => <MonthTick {...(props as XAxisTickContentProps)} dates={currency.dates} />}
                    axisLine={{ stroke: 'var(--d-card-line)', strokeDasharray: '2 2' }}
                    tickLine={false}
                    interval="preserveStartEnd"
                    minTickGap={4}
                  />
                  <YAxis
                    orientation={rtl ? 'right' : 'left'}
                    width={62}
                    domain={[0, top]}
                    ticks={[0, top]}
                    interval={0}
                    tick={{ fill: 'var(--d-text-2)', fontSize: 'var(--fs-caption)', fontWeight: 'var(--fw-medium)' }}
                    axisLine={false}
                    tickLine={false}
                    tickMargin={6}
                    tickFormatter={(v: number) => `\u2066${AGE_OF_MONEY_WORDS.days(v)}\u2069`}
                  />
                  {average !== null && (
                    <ReferenceLine
                      y={average}
                      stroke="var(--d-muted)"
                      strokeDasharray="4 4"
                      strokeWidth={1}
                      label={{
                        value: AGE_OF_MONEY_REPORT_WORDS.average,
                        position: rtl ? 'insideTopLeft' : 'insideTopRight',
                        fill: 'var(--d-text-2)',
                        fontSize: 'var(--fs-caption)',
                        fontWeight: 'var(--fw-medium)',
                      }}
                    />
                  )}
                  <Area
                    type="linear"
                    dataKey="days"
                    name={AGE_OF_MONEY_WORDS.label}
                    stroke="var(--dd-aom-line)"
                    strokeWidth={2.5}
                    fill={sheenFill(uid, 'area')}
                    fillOpacity={0.28}
                    dot={{ r: 4, fill: 'var(--dd-aom-line)', stroke: 'var(--d-card)', strokeWidth: 2 }}
                    activeDot={{ r: 5, fill: 'var(--dd-aom-active)', stroke: 'var(--d-card)', strokeWidth: 2 }}
                    isAnimationActive={entrance.play}
                    animationDuration={entrance.ms}
                    animationEasing={REPORT_ENTER_EASE}
                  />
                  <ChartTooltip
                    content={(props) => (
                      <AgeTip {...(props as TooltipContentProps<number, string>)} average={average} />
                    )}
                    cursor={{ stroke: 'var(--d-inflow)', strokeDasharray: '2 2', strokeWidth: 1 }}
                    isAnimationActive={false}
                    offset={14}
                    wrapperStyle={{ outline: 'none', zIndex: 4 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>
        )}
        {info}
      </div>
    </ReportShell>
  );
}

/** A month over its year under the chart, as YNAB's Age of Money axis writes them, isolated in right-to-left. */
function MonthTick({ x, y, payload, dates }: XAxisTickContentProps & { dates: string }) {
  const month = String(payload?.value ?? '');
  if (!month) return null;
  return (
    <g transform={`translate(${Number(x)},${Number(y)})`}>
      <text textAnchor="middle" fill="var(--d-text-2)" fontSize="var(--fs-caption)" fontWeight="var(--fw-medium)">
        <tspan x={0} dy={12}>
          {shortMonthName(month, dates)}
        </tspan>
        <tspan x={0} dy={13}>
          {month.slice(0, 4)}
        </tspan>
      </text>
    </g>
  );
}

/** The tooltip over a month, as YNAB's: the month, then its days, and the average when the overlay is drawn. */
function AgeTip({ active, payload, average }: TooltipContentProps<number, string> & { average: number | null }) {
  const { currency } = useView();
  const point = payload?.[0]?.payload as ChartPoint | undefined;
  if (!active || !point) return null;
  return (
    <div className="dd-trends-tip dd-aom-tip">
      <span className="dd-aom-tip-title">
        {shortMonthName(point.month, currency.dates)} {point.month.slice(0, 4)}
      </span>
      <strong className="dd-aom-tip-days">
        <span className="dd-aom-days">
          <bdi>{AGE_OF_MONEY_WORDS.days(point.days)}</bdi>
        </span>
      </strong>
      {average !== null && (
        <em className="dd-aom-tip-average">
          {AGE_OF_MONEY_REPORT_WORDS.average}{' '}
          <span className="dd-aom-days">
            <bdi>{AGE_OF_MONEY_WORDS.days(Math.round(average * 10) / 10)}</bdi>
          </span>
        </em>
      )}
    </div>
  );
}
