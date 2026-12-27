// Spending Trends, laid out as YNAB's Spending Trends: the report bar shared with Spending Breakdown, a card with the
// average month and the total over a stacked month chart (a line joining the month totals over the groups' bars), then a
// card listing each month newest first, its total and how far it is from the average. The figures are the report's own
// (engine/budget/reports/reports.ts); this only draws them. No inspector: the page uses the desktop's whole width.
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
import { linesOf, listKey, type Report, type ReportChoices, type ReportFilter } from '../../engine/budget/reports';
import { UNCATEGORIZED } from '../../engine/budget/model';
import { reportNotes } from '../../engine/words/reports';
import { useOpenBudget, useView } from '../data/context';
import { Button, Icon, IconButton, Tooltip } from '../kit';
import { monthName, shortMonthName } from '../model/months';
import {
  niceAxis,
  percentWords,
  toggleReportSelection,
  trendData,
  type TrendData,
  trendItems,
  trendPart,
  trendPick,
} from '../model/reports';
import type { ReportState } from '../model/routes';
import { Money } from '../ui/Money';
import { EntranceFigure } from './EntranceFigure';
import { type ReportEntrance, REPORT_ENTER_EASE, useReportEntrance } from './motion';
import { ReportBar } from './SpendingReport';
import { ReportShell } from './ReportShell';
import { SheenDefs, sheenFill, sheenUid } from './Sheen';
import { SliceTransactions, useBroughtIntoView, useEscapeClears } from './SliceTransactions';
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
  const open = useOpenBudget();
  const view = useView();
  const { currency } = view;
  const entrance = useReportEntrance(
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
  const chosen = trendPart(data, state.selected);
  const select = (pick: string | null) => go({ selected: toggleReportSelection(state.selected, pick) }, 'replace');
  const pressRef = useRef(select);
  pressRef.current = select;
  useEscapeClears(state.selected, () => select(null));
  const chosenPick = chosen ? state.selected : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is a changed budget, whose items are read again; chosenPick stands for chosen, which is a new object every time
  const lines = useMemo(() => {
    if (!chosen) return [];
    const accounts = new Map(choices.accounts.map((a) => [a.id, a.name]));
    const categories = new Map(choices.groups.flatMap((g) => g.categories.map((c) => [c.id, c.name] as const)));
    return linesOf(trendItems(chosen, open.reportItems('spending-by-category', filter)), {
      account: (id) => accounts.get(id) ?? id,
      category: (id) => (id && id !== UNCATEGORIZED ? (categories.get(id) ?? id) : 'Uncategorized'),
    });
  }, [open, view, filter, chosenPick, data, choices]);
  const panel = useBroughtIntoView(chosenPick);
  // The part pointed at, or reached with Tab, and where its pop-up points.
  const [tip, setTip] = useState<PointedPart | null>(null);
  const tipPart = tip && trendPart(data, tip.pick);
  const parts = useMemo<Parts>(
    () => ({ pressed: chosenPick, press: (pick) => pressRef.current(pick), point: setTip }),
    [chosenPick],
  );
  const notes = reportNotes(report);
  // A new range or filter replays the bars growing in, as YNAB redraws the chart when its controls change.
  const chartKey = `${entrance.run}:${filter.from}:${filter.to}:${listKey(filter, 'accounts')}:${listKey(filter, 'categories')}:${listKey(filter, 'payees')}`;

  const empty = report.months.length === 0;

  return (
    <ReportShell
      entrance={entrance}
      onPointerDown={(e) => {
        // Outside a bar and the list, a press lets the selection go, as on Income Breakdown.
        if (
          state.selected !== undefined &&
          !(e.target instanceof Element && e.target.closest('[data-keeps-selection]'))
        )
          select(null);
      }}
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
            <div className="dd-trends-chart" data-dim={chosen ? '' : undefined}>
              {anySpent ? (
                <PartsContext.Provider value={parts}>
                  <TrendChart key={chartKey} data={data} slotOf={slotOf} entrance={entrance} />
                </PartsContext.Provider>
              ) : null}
              {tip && tipPart && (
                <TrendTip
                  name={tipPart.group.label}
                  value={tipPart.value}
                  total={data.points.find((p) => p.month === tipPart.month)?.total ?? 0}
                  x={tip.x}
                  y={tip.y}
                />
              )}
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
          {chosen && (
            <SliceTransactions
              key={chosenPick}
              panel={panel}
              label={`${chosen.group.label}, ${monthName(chosen.month, currency.dates)}`}
              lines={lines}
              total={chosen.value}
              categories
              onClose={() => select(null)}
            />
          )}
          <MonthTable key={entrance.run} data={data} anySpent={anySpent} />
        </div>
      )}
    </ReportShell>
  );
}

/** What a part of a bar needs of the report. By context, since recharts draws every bar anew when the chart's props
 * change, and a bar replaced under the pointer or the focus loses the press and the focus. */
interface Parts {
  pressed: string | undefined;
  press: (pick: string) => void;
  point: Dispatch<SetStateAction<PointedPart | null>>;
}
interface PointedPart {
  pick: string;
  x: number;
  y: number;
}
const PartsContext = createContext<Parts>({ pressed: undefined, press: () => {}, point: () => {} });

/** The months' stacked bars under the line of their totals. Memoised: see Parts. */
const TrendChart = memo(
  function TrendChart({
    data,
    slotOf,
    entrance,
  }: {
    data: TrendData;
    slotOf: Map<string, number>;
    entrance: ReportEntrance;
  }) {
    const { currency } = useView();
    const rtl = useRtl();
    const uid = sheenUid(useId());
    const chartData = useMemo<ChartPoint[]>(
      () =>
        data.points.map((p) => {
          const row: ChartPoint = { month: p.month, label: shortMonthName(p.month, currency.dates), total: p.total };
          data.groups.forEach((g, i) => {
            row[groupKey(i)] = p.values[g.key] ?? 0;
          });
          return row;
        }),
      [data, currency.dates],
    );
    const shownData = useMemo(() => (rtl ? [...chartData].reverse() : chartData), [chartData, rtl]);
    const axis = useMemo(() => {
      const values = shownData.flatMap((p) => [
        Number(p.total),
        ...data.groups.map((_, i) => Number(p[groupKey(i)] ?? 0)),
      ]);
      return niceAxis(values, 8);
    }, [shownData, data.groups]);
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
                isAnimationActive={entrance.play}
                animationDuration={entrance.ms}
                animationEasing={REPORT_ENTER_EASE}
              />
            );
          })}
          <Line
            type="linear"
            dataKey="total"
            name="Total spending"
            stroke="var(--dd-trend-line)"
            strokeWidth={1}
            dot={{ r: 5, fill: 'var(--d-card)', stroke: 'var(--d-text)', strokeWidth: 2 }}
            activeDot={false}
            isAnimationActive={entrance.play}
            animationDuration={entrance.ms}
            animationEasing={REPORT_ENTER_EASE}
            style={{ pointerEvents: 'none' }}
          />
        </BarChart>
      </ResponsiveContainer>
    );
  },
  (a, b) => a.data === b.data && a.entrance.play === b.entrance.play,
);

/** A group's part of a month's bar: a button that lists its transactions. */
function TrendPart({
  bar,
  dataKey,
  group,
}: {
  bar: BarShapeProps;
  dataKey: string;
  group: TrendData['groups'][number];
}) {
  const { currency } = useView();
  const { pressed, press, point } = useContext(PartsContext);
  const row = bar.payload as ChartPoint;
  const month = String(row.month);
  const value = Number(row[dataKey] ?? 0);
  if (value === 0) return null;
  const pick = trendPick(month, group.key);
  // A refund's part is drawn downwards, its height below nought.
  const enter = () => point({ pick, x: bar.x + bar.width / 2, y: Math.min(bar.y, bar.y + bar.height) });
  const leave = () => point((was) => (was?.pick === pick ? null : was));
  return (
    // biome-ignore lint/a11y/useSemanticElements: a part of a drawing, which no button element can be
    <g
      className="dd-trends-part"
      role="button"
      tabIndex={0}
      aria-pressed={pick === pressed}
      aria-label={`${group.label}, ${monthName(month, currency.dates)}, ${currency.format(value)}, show transactions`}
      data-keeps-selection=""
      onClick={() => press(pick)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        press(pick);
      }}
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={enter}
      onBlur={leave}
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
