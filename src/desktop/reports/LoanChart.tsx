// The loan panel's chart (accounts/LoanPanel.tsx, given it by app/App.tsx): the projected balance on the current track and, with an extra payment, on that
// one. The reports' library, palette, sheen, tooltip and entrance (BalanceOverTimeReport.tsx).
import { useId } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from 'recharts';
import type { TooltipContentProps } from 'recharts';
import { LOAN_WORDS, type LoanPlan } from '../../engine/budget/plan';
import { useView } from '../data/context';
import { shortMonthName } from '../model/months';
import { niceAxis } from '../model/reports';
import { Money } from '../ui/Money';
import { REPORT_ENTER_EASE, useReportEntrance } from './motion';
import { SheenDefs, sheenFill, sheenUid } from './Sheen';
import { useRtl } from './TrendsReport';

// The reports' palette, in its order (reports.css --dd-s1, --dd-s2, which are scoped to a report's page).
const LINES = { base: 'var(--d-viz-3)', whatIf: 'var(--d-viz-4)' };

type ChartPoint = { month: string; base?: number; whatIf?: number };

/** The projected balance month by month, drawn as the reports draw theirs. Nothing for a track that never pays off. */
export function LoanChart({ accountId, balances }: { accountId: string; balances: LoanPlan['balances'] }) {
  const view = useView();
  // Once a session for each loan: what is typed moves the lines without replaying.
  const entrance = useReportEntrance(`loan:${accountId}`, 'payoff');
  const { currency } = view;
  const rtl = useRtl();
  const uid = sheenUid(useId());
  const { base, withExtra } = balances;
  const count = Math.max(base?.length ?? 0, withExtra?.length ?? 0);
  if (count < 2) return null;
  const [y, m] = view.today.split('-').map(Number);
  const data: ChartPoint[] = Array.from({ length: count }, (_, i) => ({
    month: new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7),
    base: base?.[i],
    whatIf: withExtra?.[i],
  }));
  const axis = niceAxis([...(base ?? []), ...(withExtra ?? [])], 3);
  const series = [
    ...(base ? [{ key: 'base' as const, name: LOAN_WORDS.onTrack }] : []),
    ...(withExtra ? [{ key: 'whatIf' as const, name: LOAN_WORDS.whatIf }] : []),
  ];
  const label = (month: string) => `${shortMonthName(month, currency.dates)} ${month.slice(0, 4)}`;
  const tick = { fill: 'var(--d-text-2)', fontSize: 'var(--fs-caption)', fontWeight: 'var(--fw-medium)' };
  return (
    <figure aria-label={LOAN_WORDS.chart} style={{ margin: 0 }}>
      <ResponsiveContainer className="dd-money-y" width="100%" height={170}>
        <AreaChart
          data={rtl ? [...data].reverse() : data}
          margin={{ top: 8, right: rtl ? 0 : 8, left: rtl ? 8 : 0, bottom: 0 }}
        >
          <SheenDefs uid={uid} colors={LINES} />
          <CartesianGrid vertical={false} stroke="var(--d-card-line)" strokeDasharray="2 2" />
          <XAxis
            dataKey="month"
            tick={tick}
            tickFormatter={label}
            axisLine={{ stroke: 'var(--d-card-line)', strokeDasharray: '2 2' }}
            tickLine={false}
            interval="preserveStartEnd"
            minTickGap={16}
          />
          <YAxis
            orientation={rtl ? 'right' : 'left'}
            width={72}
            domain={axis.domain}
            ticks={axis.ticks}
            interval={0}
            tick={tick}
            axisLine={false}
            tickLine={false}
            tickMargin={4}
            tickFormatter={(v: number) => `\u2066${currency.format(v, 0)}\u2069`}
          />
          {series.map((s) => (
            <Area
              key={s.key}
              type="linear"
              dataKey={s.key}
              name={s.name}
              stroke={LINES[s.key]}
              strokeWidth={2}
              // Only the current track is filled, so the two never muddy each other.
              fill={s.key === 'base' || !base ? sheenFill(uid, s.key) : 'none'}
              fillOpacity={0.2}
              dot={false}
              activeDot={{ r: 5, fill: 'var(--d-card)', stroke: LINES[s.key], strokeWidth: 2 }}
              isAnimationActive={entrance.active}
              animationDuration={entrance.ms}
              animationEasing={REPORT_ENTER_EASE}
            />
          ))}
          <ChartTooltip
            content={(props) => {
              const { active, payload } = props as TooltipContentProps<number, string>;
              const point = payload?.[0]?.payload as ChartPoint | undefined;
              if (!active || !point) return null;
              return (
                <div className="dd-trends-tip dd-bal-tip">
                  <span className="dd-bal-tip-title">{label(point.month)}</span>
                  {series.map((s) => (
                    <div key={s.key} className="dd-bal-tip-item">
                      <span className="dd-bal-tip-label">
                        <span className="dd-bal-swatch" style={{ background: LINES[s.key] }} aria-hidden="true" />
                        {s.name}
                      </span>
                      <span className="dd-bal-tip-figures">
                        <strong className="dd-bal-tip-figure">
                          <Money amount={point[s.key] ?? 0} symbol />
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              );
            }}
            cursor={{ stroke: 'var(--d-card-line)', strokeDasharray: '2 2' }}
            isAnimationActive={false}
            offset={14}
            wrapperStyle={{ outline: 'none', zIndex: 4 }}
          />
        </AreaChart>
      </ResponsiveContainer>
      {(series.length > 1 || !base) && (
        <ul className="dd-bal-legend" aria-label={LOAN_WORDS.chart}>
          {series.map((s) => (
            <li key={s.key} className="dd-bal-legend-item">
              <span className="dd-bal-swatch" style={{ background: LINES[s.key] }} aria-hidden="true" />
              {s.name}
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}
