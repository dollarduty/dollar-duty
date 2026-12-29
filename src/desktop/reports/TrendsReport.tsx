// Spending Trends, laid out as YNAB's Spending Trends: the report bar shared with Spending Breakdown, a card with the
// average month and the total over a stacked month chart (a line joining the month totals over the groups' bars), then a
// card listing each month newest first, its total and how far it is from the average. The figures are the report's own
// (engine/budget/reports/reports.ts); this only draws them. A part of a bar lists its transactions in the side panel.
import {
  type CSSProperties,
  createContext,
  type Dispatch,
  memo,
  type ReactNode,
  type SetStateAction,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Bar,
  BarChart,
  type BarShapeProps,
  CartesianGrid,
  Line,
  Rectangle,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from 'recharts';
import { type TrendData, trendData, trendItems, trendPart, trendPick } from '../../engine/budget/charts';
import { linesOf, listKey, type Report, type ReportChoices, type ReportFilter } from '../../engine/budget/reports';
import { roundAmount, UNCATEGORIZED } from '../../engine/budget/model';
import { useReads, useView } from '../data/context';
import { Button, Icon, IconButton, Tooltip } from '../kit';
import { monthName, shortMonthName } from '../model/months';
import { niceAxis, percentWords, toggleReportSelection } from '../model/reports';
import type { ReportState } from '../model/routes';
import { Money } from '../ui/Money';
import { EntranceFigure } from './EntranceFigure';
import { type ReportEntrance, REPORT_ENTER_EASE, useOpeningEntrance } from './motion';
import { ReportBar } from './SpendingReport';
import { ReportShell } from './ReportShell';
import { SheenDefs, sheenFill, sheenUid } from './Sheen';
import { SlicePanel, useEscapeClears, useLeftOut, useLetsGo, WhatIfNote } from './SliceTransactions';
import { type SlotMemory, slotsFor } from './SpendingRing';

// A bar's fill by its slot: 0 is the grey of the rest, 1–7 the hues. Spelt out so each name can be checked against reports.css.
const SLOT_FILLS = [
  'var(--dd-s0)',
  'var(--dd-s1)',
  'var(--dd-s2)',
  'var(--dd-s3)',
  'var(--dd-s4)',
  'var(--dd-s5)',
  'var(--dd-s6)',
  'var(--dd-s7)',
];
const SLOT_COLORS = Object.fromEntries(SLOT_FILLS.map((fill, slot) => [`s${slot}`, fill]));

export interface TrendsProps {
  state: ReportState;
  report: Report;
  choices: ReportChoices;
  filter: ReportFilter;
  /** The Reports page's filters (accounts, categories, payees), drawn in this report's bar. */
  filters: ReactNode;
  /** The Reports page's Export, drawn at the end of this report's bar. */
  exporter: ReactNode;
  go: (next: Partial<ReportState>, how?: 'push' | 'replace') => void;
}

const COMPARE_NOTE =
  'This column highlights the difference between your spending in individual months and your average monthly spending for the selected time period.';

/** Whether the page reads right to left, following the root's dir (set by the app or a story). Shared with Net Worth. */
export function useRtl(): boolean {
  const read = () => typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  const [rtl, setRtl] = useState(read);
  useEffect(() => {
    const root = document.documentElement;
    const update = () => setRtl(root.dir === 'rtl');
    update();
    const watcher = new MutationObserver(update);
    watcher.observe(root, { attributes: true, attributeFilter: ['dir'] });
    return () => watcher.disconnect();
  }, []);
  return rtl;
}

type ChartPoint = { month: string; label: string; total: number } & Record<string, number | string>;

const groupKey = (i: number) => `v${i}`;

export function TrendsReport({ state, report, choices, filter, filters, exporter, go }: TrendsProps) {
  const reads = useReads();
  const view = useView();
  const { currency } = view;
  const entrance = useOpeningEntrance(
    'trends',
    [
      filter.from,
      filter.to,
      listKey(filter, 'accounts'),
      listKey(filter, 'categories'),
      listKey(filter, 'payees'),
    ].join('|'),
  );
  const data = useMemo(() => trendData(report, currency.digits), [report, currency.digits]);
  const slotMemory: SlotMemory = useRef(null);
  const slotOf = slotsFor(
    slotMemory,
    data.groups.map((g) => g.key),
    `trends:${report.kind}`,
  );
  const anySpent = data.points.some((p) => p.total !== 0 || Object.values(p.values).some((v) => v !== 0));
  // The part of a bar pressed: a group in one month. The address may name one a filter has taken out: then nothing is.
  const chosen = useMemo(() => trendPart(data, state.selected), [data, state.selected]);
  const select = (pick: string | null) => go({ selected: toggleReportSelection(state.selected, pick) }, 'replace');
  const pressRef = useRef(select);
  pressRef.current = select;
  useEscapeClears(state.selected, () => select(null));
  const chosenPick = chosen ? state.selected : undefined;
  const { lines, before } = useMemo(() => {
    if (!chosen) return { lines: [], before: null };
    const accounts = new Map(choices.accounts.map((a) => [a.id, a.name]));
    const categories = new Map(choices.groups.flatMap((g) => g.categories.map((c) => [c.id, c.name] as const)));
    // The month before is read too, also when the report starts after it.
    const prior = choices.months[choices.months.indexOf(chosen.month) - 1];
    const items = reads.reportItems('spending-by-category', {
      ...filter,
      from: prior ?? chosen.month,
      to: chosen.month,
    });
    const listed = (month: string) =>
      linesOf(trendItems({ month, group: chosen.group }, items), {
        account: (id) => accounts.get(id) ?? id,
        category: (id) => (id && id !== UNCATEGORIZED ? (categories.get(id) ?? id) : 'Uncategorized'),
      });
    return {
      lines: listed(chosen.month),
      before: prior ? { month: monthName(prior, currency.dates, false), lines: listed(prior) } : null,
    };
  }, [reads, filter, chosen, choices, currency.dates]);
  const leftOut = useLeftOut(chosenPick, lines, chosen && { month: chosen.month, key: chosen.group.key });
  const { drawn, from } = leftOut;
  const atMonth = from?.month;
  const atKey = from?.key;
  const shown = useMemo<TrendData>(() => {
    if (drawn === 0 || atKey === undefined) return data;
    return {
      ...data,
      points: data.points.map((p) =>
        p.month === atMonth
          ? {
              ...p,
              total: roundAmount(p.total - drawn, currency.digits),
              values: { ...p.values, [atKey]: roundAmount((p.values[atKey] ?? 0) - drawn, currency.digits) },
            }
          : p,
      ),
    };
  }, [data, drawn, atMonth, atKey, currency.digits]);
  const realTotal = data.points.find((p) => p.month === chosen?.month)?.total ?? 0;
  // The part pointed at, or reached with Tab, and where its pop-up points.
  const [tip, setTip] = useState<PointedPart | null>(null);
  const tipPart = tip && trendPart(shown, tip.pick);
  const docked = !!chosen;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the panel coming or going moves the bars from under the pop-up
  useLayoutEffect(() => setTip(null), [docked]);
  const held = useRef<string | null>(null);
  const parts = useMemo<Parts>(
    () => ({ pressed: chosenPick, press: (pick) => pressRef.current(pick), point: setTip, held }),
    [chosenPick],
  );
  // A new range or filter draws the chart anew, with a quick fade (reports.css).
  const chartKey = `${entrance.run}:${filter.from}:${filter.to}:${listKey(filter, 'accounts')}:${listKey(filter, 'categories')}:${listKey(filter, 'payees')}`;

  const empty = report.months.length === 0;
  const letGo = useLetsGo(state.selected, () => select(null));

  return (
    <ReportShell
      entrance={entrance}
      onPointerDown={letGo}
      panel={
        chosen &&
        chosenPick && (
          <SlicePanel
            pick={chosenPick}
            title={chosen.group.label}
            subtitle={monthName(chosen.month, currency.dates)}
            lines={lines}
            total={chosen.value}
            before={before}
            leftOut={leftOut.ids}
            onLeftOut={leftOut.set}
            onClose={() => select(null)}
          />
        )
      }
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
        <div className="dd-trends">
          <section className="dd-surface dd-trends-card" aria-label="Spending trends chart">
            <div className="dd-trends-summary">
              <div className="dd-trends-stat">
                <span className="dd-trends-stat-label">Average monthly spending</span>
                <span className="dd-spend-hero-figure dd-trends-stat-big">
                  <EntranceFigure
                    value={data.average}
                    entrance={entrance}
                    format={(n) => <Money amount={n} symbol />}
                  />
                </span>
              </div>
              <div className="dd-trends-stat">
                <span className="dd-trends-stat-label">Total spending</span>
                <span className="dd-trends-stat-total">
                  <EntranceFigure value={data.total} entrance={entrance} format={(n) => <Money amount={n} symbol />} />
                </span>
              </div>
            </div>
            {chosen && leftOut.any && (
              <WhatIfNote what="spending" month={chosen.month} cut={leftOut.cut} total={realTotal} />
            )}
            <div className="dd-trends-chart" data-dim={chosen ? '' : undefined}>
              {anySpent ? (
                <PartsContext.Provider value={parts}>
                  <TrendChart
                    key={chartKey}
                    data={shown}
                    real={data}
                    slotOf={slotOf}
                    entrance={entrance}
                    play={entrance.play && !from}
                  />
                </PartsContext.Provider>
              ) : null}
              {tip && tipPart && (
                <TrendTip
                  name={
                    shown !== data && tipPart.month === atMonth
                      ? `${tipPart.group.label} (what if)`
                      : tipPart.group.label
                  }
                  value={tipPart.value}
                  total={shown.points.find((p) => p.month === tipPart.month)?.total ?? 0}
                  x={tip.x}
                  y={tip.y}
                />
              )}
            </div>
          </section>
          <MonthTable key={entrance.run} data={data} anySpent={anySpent} />
        </div>
      )}
    </ReportShell>
  );
}

/** What a part of a bar needs of the report. By context, since recharts draws every bar anew when the chart's props
 * change, and a bar replaced under the pointer or the focus loses the press and the focus. */
export interface Parts {
  pressed: string | undefined;
  press: (pick: string) => void;
  point: Dispatch<SetStateAction<PointedPart | null>>;
  /** The part a key was pressed on, until the focus is moved from it: drawn anew, it takes the focus back. */
  held: { current: string | null };
}
interface PointedPart {
  pick: string;
  x: number;
  y: number;
}
export const PartsContext = createContext<Parts>({
  pressed: undefined,
  press: () => {},
  point: () => {},
  held: { current: null },
});

/** The months' stacked bars under the line of their totals. Memoised: see Parts. */
const TrendChart = memo(
  function TrendChart({
    data,
    real,
    slotOf,
    entrance,
    play,
  }: {
    data: TrendData;
    /** The report's own figures, which `data` differs from while transactions are left out. */
    real: TrendData;
    slotOf: Map<string, number>;
    entrance: ReportEntrance;
    play: boolean;
  }) {
    const { currency } = useView();
    const rtl = useRtl();
    const uid = sheenUid(useId());
    const chartData = useMemo<ChartPoint[]>(
      () =>
        data.points.map((p, at) => {
          const row: ChartPoint = {
            month: p.month,
            label: shortMonthName(p.month, currency.dates),
            total: p.total,
            leftOut: Math.max(0, real.points[at].total - p.total),
          };
          data.groups.forEach((g, i) => {
            row[groupKey(i)] = p.values[g.key] ?? 0;
          });
          return row;
        }),
      [data, real, currency.dates],
    );
    const shownData = useMemo(() => (rtl ? [...chartData].reverse() : chartData), [chartData, rtl]);
    // The real figures count too, so the axis holds still as transactions are left out.
    const axis = useMemo(
      () =>
        niceAxis(
          [...real.points, ...data.points].flatMap((p) => [p.total, ...data.groups.map((g) => p.values[g.key] ?? 0)]),
          8,
        ),
      [real, data],
    );
    return (
      <ResponsiveContainer width="100%" height={320}>
        <BarChart
          data={shownData}
          margin={{ top: 16, right: rtl ? 0 : 8, left: rtl ? 8 : 0, bottom: 0 }}
          barCategoryGap="26%"
        >
          <SheenDefs uid={uid} colors={SLOT_COLORS} />
          <CartesianGrid vertical={false} stroke="var(--d-card-line)" strokeDasharray="2 2" />
          <XAxis
            dataKey="label"
            tick={{ fill: 'var(--d-text-2)', fontSize: 'var(--fs-caption)', fontWeight: 'var(--fw-medium)' }}
            axisLine={{ stroke: 'var(--d-card-line)' }}
            tickLine={false}
            interval="preserveStartEnd"
            minTickGap={4}
          />
          <YAxis
            orientation={rtl ? 'right' : 'left'}
            width={72}
            domain={axis.domain}
            ticks={axis.ticks}
            interval={0}
            tick={{ fill: 'var(--d-text-2)', fontSize: 'var(--fs-caption)', fontWeight: 'var(--fw-medium)' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) =>
              `\u2066${currency.format(v, axis.ticks.every(Number.isInteger) ? 0 : undefined)}\u2069`
            }
          />
          {data.groups.map((g, i) => {
            const slot = slotOf.get(g.key) ?? 0;
            return (
              <Bar
                key={g.key}
                dataKey={groupKey(i)}
                name={g.label}
                stackId="spending"
                fill={sheenFill(uid, `s${slot}`)}
                maxBarSize={80}
                shape={(bar: BarShapeProps) => <TrendPart bar={bar} dataKey={groupKey(i)} group={g} />}
                isAnimationActive={play}
                animationDuration={entrance.ms}
                animationEasing={REPORT_ENTER_EASE}
              />
            );
          })}
          <Bar
            dataKey="leftOut"
            name="Left out"
            stackId="spending"
            maxBarSize={80}
            shape={LeftOutPart}
            isAnimationActive={false}
          />
          <Line
            type="linear"
            dataKey="total"
            name="Total spending"
            stroke="var(--d-chip-line)"
            strokeWidth={1}
            dot={{ r: 5, fill: 'var(--d-card)', stroke: 'var(--d-text)', strokeWidth: 2 }}
            activeDot={false}
            isAnimationActive={play}
            animationDuration={entrance.ms}
            animationEasing={REPORT_ENTER_EASE}
            style={{ pointerEvents: 'none' }}
          />
        </BarChart>
      </ResponsiveContainer>
    );
  },
  (a, b) => a.data === b.data && a.real === b.real && a.play === b.play,
);

/** What was left out of a month, dashed on top of its bar: up to there is what was really spent. */
export function LeftOutPart({ x, y, width, height }: BarShapeProps) {
  if (!(height > 1)) return null;
  return <rect className="dd-trends-left-out" x={x + 0.5} y={y + 0.5} width={width - 1} height={height - 1} />;
}

/** A group's part of a month's bar: a button that lists its transactions. */
export function TrendPart({
  bar,
  dataKey,
  group,
}: {
  bar: BarShapeProps;
  dataKey: string;
  group: TrendData['groups'][number];
}) {
  const { currency } = useView();
  const { pressed, press, point, held } = useContext(PartsContext);
  const row = bar.payload as ChartPoint;
  const month = String(row.month);
  const value = Number(row[dataKey] ?? 0);
  const pick = trendPick(month, group.key);
  const part = useRef<SVGGElement>(null);
  // The side panel coming or going resizes the chart, and recharts then draws every bar anew.
  useLayoutEffect(() => {
    if (held.current === pick && document.activeElement === document.body) part.current?.focus({ preventScroll: true });
  });
  if (value === 0) return null;
  // A refund's part is drawn downwards, its height below nought.
  const enter = () => point({ pick, x: bar.x + bar.width / 2, y: Math.min(bar.y, bar.y + bar.height) });
  const leave = () => point((was) => (was?.pick === pick ? null : was));
  return (
    // biome-ignore lint/a11y/useSemanticElements: a part of a drawing, which no button element can be
    <g
      ref={part}
      className="dd-trends-part"
      role="button"
      tabIndex={0}
      aria-pressed={pick === pressed}
      aria-label={`${group.label}, ${monthName(month, currency.dates)}, ${currency.format(value)}, show transactions`}
      data-keeps-selection=""
      onClick={() => press(pick)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Escape') return;
        held.current = pick;
        // Escape is the page's to act on (useEscapeClears).
        if (e.key === 'Escape') return;
        e.preventDefault();
        press(pick);
      }}
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={enter}
      onBlur={() => {
        held.current = null;
        leave();
      }}
    >
      <Rectangle {...bar} />
    </g>
  );
}

/** The pop-up over a part of a bar, as YNAB's: its group, its figure and its share of that month's spending. Its arrow
 * stays on the bar when the pop-up itself is moved in from the card's edge. */
function TrendTip({ name, value, total, x, y }: { name: string; value: number; total: number; x: number; y: number }) {
  const { currency } = useView();
  const ref = useRef<HTMLDivElement>(null);
  const [shift, setShift] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again for each part, whose words and place differ
  useLayoutEffect(() => {
    const el = ref.current;
    const room = el?.offsetParent?.clientWidth ?? 0;
    if (!el || !room) return;
    const half = el.offsetWidth / 2;
    setShift(Math.max(0, half - x) + Math.min(0, room - half - x));
  }, [name, value, x]);
  const share = total === 0 ? 0 : (value / total) * 100;
  return (
    <div
      ref={ref}
      className="dd-trends-tip dd-tip-over"
      style={{ left: x + shift, top: y, '--dd-tip-shift': `${shift}px` } as CSSProperties}
    >
      <span className="dd-trends-tip-title">{name}</span>
      <strong className="dd-trends-tip-figure">
        <Money amount={value} symbol />
      </strong>
      <em className="dd-trends-tip-share">
        <span className="dd-pct">{percentWords(share, currency.dates)}</span> of total
      </em>
    </div>
  );
}

/** Each month newest first: its spending and the difference from the range's average, as YNAB's table under the chart. */
function MonthTable({ data, anySpent }: { data: TrendData; anySpent: boolean }) {
  const { currency } = useView();
  const months = [...data.points].reverse();
  return (
    <section className="dd-surface dd-trends-table-card" aria-label="Spending by month">
      <table className="dd-trends-table">
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col" className="dd-trends-num">
              Total spending
            </th>
            <th scope="col" className="dd-trends-cmp">
              <span className="dd-trends-cmp-head">
                <span>Compared to average</span>
                <Tooltip text={COMPARE_NOTE}>
                  <IconButton icon="info-fill" size={14} label="About compared to average" className="dd-trends-info" />
                </Tooltip>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {anySpent &&
            months.map((m) => {
              const direction = m.delta > 0 ? 'Up from average' : m.delta < 0 ? 'Down from average' : 'Same as average';
              const pct = m.pct === null ? '0.0%' : `${m.pct.toFixed(1)}%`;
              return (
                <tr key={m.month}>
                  <td>{monthName(m.month, currency.dates)}</td>
                  <td className="dd-trends-num">
                    <Money amount={m.total} symbol />
                  </td>
                  <td className="dd-trends-cmp">
                    <span className="dd-trends-delta">
                      {m.delta !== 0 && <Icon name={m.delta > 0 ? 'arrow-up' : 'arrow-down'} size={12} />}
                      <span className="dd-sr">{`${direction}: `}</span>
                      <span className="dd-trends-delta-text" dir="ltr">
                        {m.delta > 0 && '+'}
                        <Money amount={m.delta} symbol /> <span className="dd-pct">({pct})</span>
                      </span>
                    </span>
                  </td>
                </tr>
              );
            })}
          {!anySpent && (
            <tr>
              <td colSpan={3} className="dd-trends-empty">
                <div className="dd-empty dd-empty-small">
                  <p>No spending in these months.</p>
                  <p className="why">
                    Nothing was spent from the accounts, categories and payees chosen. More months, or All in a filter,
                    may find some.
                  </p>
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
