// The Reports tab's first page as cards, after YNAB's iPhone app's Reflect tab: each card heads one report with its
// headline figure and a small chart of the last few months, and opens that report. The charts are plain SVG drawn to the
// card's width (no chart library: four small charts don't need one, and each draws exactly as Reflect's does). Bars grow
// and lines draw in once, when the card first shows; Reduce Motion skips it (reflect.css).
import { type ReactNode, useRef, useState } from 'react';
import { AGE_OF_MONEY_WORDS } from '../../../engine/budget/view';
import type { Currency } from '../../../engine/budget/model';
import { type Breakdown, type MonthFlow, type MonthWorth, niceCeiling } from '../../../engine/budget/reports';
import { AGE_OF_MONEY_REPORT_WORDS } from '../../../engine/words/age-of-money-report';
import type { NotePart } from '../../../engine/words/reports';
import { CappedMoney, tap, useBoundElement } from '../../kit';
import { Chevron } from './chevron';

/** The width a card's chart has, followed as the card resizes (a phone turning, a larger text size). */
function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number, boolean] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  const [rtl, setRtl] = useState(false);
  // The Age of Money chart draws nothing until there is an age to show, so its element can come later than the card.
  useBoundElement(ref, (el) => {
    const read = () => {
      setWidth(Math.round(el.getBoundingClientRect().width));
      setRtl(getComputedStyle(el).direction === 'rtl');
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el, { box: 'border-box' });
    return () => watch.disconnect();
  });
  return [ref, width, rtl];
}

/** An axis label in few characters: "$119M", "$5K", "₹2L", as the budget writes money. */
export const compactMoney = (currency: Currency, n: number): string => currency.compact(n);

const monthLetters = (month: string, dates: string) =>
  new Intl.DateTimeFormat(dates, { month: 'short', timeZone: 'UTC' }).format(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1),
  );

const ICONS = {
  pie: 'M12 3a9 9 0 1 0 9 9h-9z M14 2.5V10h7.5A8 8 0 0 0 14 2.5z',
  bars: 'M5 20V11h3v9zm5.5 0V5h3v15zM16 20v-6h3v6z',
  bank: 'M12 2 3 6.5V8h18V6.5zM5 10v7h2v-7zm4 0v7h2v-7zm4 0v7h2v-7zm4 0v7h2v-7zM3 19v2h18v-2z',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 10.4 3.3 2-1 1.7L11 13V6h2z',
};

/** One card: its icon and name in the tint with a chevron, as Reflect heads each, and what it shows. */
export function Card({
  icon,
  title,
  onOpen,
  children,
  label,
  className = '',
}: {
  icon: keyof typeof ICONS;
  title: string;
  onOpen?: () => void;
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  const head = (
    <span className="reflect-head">
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
        <path d={ICONS[icon]} fill="currentColor" fillRule="evenodd" />
      </svg>
      <span className="grow">{title}</span>
      {onOpen && <Chevron />}
    </span>
  );
  return onOpen ? (
    <button
      type="button"
      className={`reflect-card ios-card-press ${className}`}
      data-press
      onClick={onOpen}
      aria-label={label}
    >
      {head}
      {children}
    </button>
  ) : (
    <section className={`reflect-card ${className}`} aria-label={label}>
      {head}
      {children}
    </section>
  );
}

/** A big headline figure that shrinks to stay whole on one line. */
export function Headline({ text }: { text: string }) {
  return (
    <span className="reflect-figure">
      <CappedMoney text={text} />
    </span>
  );
}

export function BreakdownCard({
  data,
  monthName,
  currency,
  onOpen,
}: {
  data: Breakdown;
  monthName: string;
  currency: Currency;
  onOpen: () => void;
}) {
  const money = (n: number) => currency.format(n);
  const parts = [
    ...data.top.map((s, i) => ({ key: s.id, name: s.name, spent: s.spent, tone: `t${i + 1}` })),
    ...(data.rest > 0 ? [{ key: 'rest', name: 'Everything else', spent: data.rest, tone: 'rest' }] : []),
  ];
  return (
    <Card icon="pie" title="Spending Breakdown" onOpen={onOpen}>
      <span className="reflect-sub">{monthName}</span>
      <Headline text={money(data.total)} />
      {data.total > 0 ? (
        <>
          <span className="reflect-split" aria-hidden="true">
            {parts.map((p, i) => (
              <i
                key={p.key}
                className={`reflect-tone-${p.tone}`}
                style={{ flexGrow: p.spent, animationDelay: `${i * 40}ms` }}
              />
            ))}
          </span>
          <span className="reflect-table">
            <span className="reflect-table-head">
              <span className="grow">Top Categories</span>
              <span>Spent</span>
            </span>
            {data.top.slice(0, 3).map((s, i) => (
              <span className="reflect-table-row" key={s.id}>
                <i className={`reflect-pill reflect-tone-t${i + 1}`} aria-hidden="true" />
                <span className="grow reflect-name">{s.name}</span>
                <CappedMoney text={money(s.spent)} />
              </span>
            ))}
          </span>
        </>
      ) : (
        <span className="reflect-empty">Nothing spent yet this month.</span>
      )}
    </Card>
  );
}

/** Words with their amounts drawn as isolated figures. */
function Sentence({ parts, currency }: { parts: NotePart[]; currency: Currency }) {
  return (
    <span className="reflect-sentence">
      {parts.map((p, i) =>
        typeof p === 'string' ? (
          p
        ) : (
          <bdi key={i} className="money">
            {currency.format(p.amount)}
          </bdi>
        ),
      )}
    </span>
  );
}

/** The plot's frame: the axis's labels on the right, as Reflect sets them, months under the plot. */
const GUTTER = 52;
const AXIS = 22;

/**
 * Where a chart's plot and axis go across its width. Right to left, time runs from the right and the axis's labels
 * sit on the left, as a right-to-left phone draws its charts.
 */
function across(width: number, count: number, rtl: boolean) {
  const plot = Math.max(0, width - GUTTER);
  const slot = plot / Math.max(1, count);
  const start = rtl ? GUTTER : 0;
  return {
    slot,
    /** The middle of the i-th month's slot. */
    x: (i: number) => (rtl ? width - (slot * i + slot / 2) : slot * i + slot / 2),
    /** One step towards later months: +1 left to right, -1 right to left. */
    later: rtl ? -1 : 1,
    grid: { x1: start, x2: start + plot },
    label: { x: rtl ? 0 : width, textAnchor: rtl ? ('start' as const) : ('end' as const) },
  };
}

/** Month names under the plot; a long range names every few months so the names never run together, and the month picked always, its neighbours giving way. */
function MonthAxis({
  months,
  x,
  height,
  current,
  dates,
  slot,
  at,
}: {
  months: string[];
  x: (i: number) => number;
  height: number;
  current: string;
  dates: string;
  slot: number;
  at?: number | null;
}) {
  const every = Math.max(1, Math.ceil(30 / Math.max(1, slot)));
  return (
    <>
      {months.map((m, i) =>
        i !== at && ((months.length - 1 - i) % every || (at != null && Math.abs(i - at) < every)) ? null : (
          <text
            key={m}
            x={x(i)}
            y={height - 6}
            textAnchor="middle"
            className={`reflect-axis${m === current ? ' now' : ''}${i === at ? ' picked' : ''}`}
          >
            {monthLetters(m, dates)}
          </text>
        ),
      )}
    </>
  );
}

/**
 * Picking a month on a chart, as Reflect's report pages do: touch a month, or slide along the chart, and the page's
 * figures follow it; a light tap each time the month changes. Sliding up or down still scrolls the page. Touching the
 * month picked again lets it go. From the keyboard, the arrows step it and Escape lets it go.
 */
function usePick(
  count: number,
  slot: number,
  width: number,
  rtl: boolean,
  at: number | null | undefined,
  onAt: ((i: number | null) => void) | undefined,
  haptics: boolean,
) {
  const down = useRef<{ start: number | null; moved: boolean } | null>(null);
  if (!onAt) return {};
  const index = (e: React.PointerEvent<SVGSVGElement>) => {
    const left = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const along = rtl ? width - left : left;
    return Math.min(count - 1, Math.max(0, Math.floor(along / Math.max(1, slot))));
  };
  const go = (i: number | null) => {
    if (i === at) return;
    if (haptics && i !== null) tap();
    onAt(i);
  };
  return {
    tabIndex: 0,
    className: 'reflect-pickable',
    onPointerDown: (e: React.PointerEvent<SVGSVGElement>) => {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // A pointer the browser no longer tracks: the pick still happens, only the slide isn't captured.
      }
      const i = index(e);
      down.current = { start: at ?? null, moved: false };
      go(i);
    },
    onPointerMove: (e: React.PointerEvent<SVGSVGElement>) => {
      if (!down.current) return;
      const i = index(e);
      if (i !== at) down.current.moved = true;
      go(i);
    },
    onPointerUp: (e: React.PointerEvent<SVGSVGElement>) => {
      const was = down.current;
      down.current = null;
      if (was && !was.moved && was.start === index(e)) onAt(null);
    },
    onPointerCancel: () => {
      down.current = null;
    },
    onKeyDown: (e: React.KeyboardEvent<SVGSVGElement>) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (e.key === 'Escape' && at != null) {
        e.preventDefault();
        onAt(null);
      } else if (step) {
        e.preventDefault();
        const later = rtl ? -step : step;
        go(at == null ? count - 1 : Math.min(count - 1, Math.max(0, at + later)));
      }
    },
  };
}

/** What a chart shows a month as, when one can be picked: the rest dimmed, a guide at the month picked. */
const dim = (at: number | null | undefined, i: number) => (at != null && at !== i ? ' dim' : '');

export interface PickProps {
  /** The month picked, by its place in the chart; null for none. Leave out, with onAt, for a chart that only shows. */
  at?: number | null;
  onAt?: (i: number | null) => void;
  haptics?: boolean;
}

export function FlowChart({
  flows,
  current,
  currency,
  height = 170,
  at,
  onAt,
  haptics = false,
}: { flows: MonthFlow[]; current: string; currency: Currency; height?: number } & PickProps) {
  const [ref, width, rtl] = useWidth<HTMLSpanElement>();
  const top = niceCeiling(Math.max(0, ...flows.flatMap((f) => [f.income, f.spending])) * 1.08);
  const { slot, x, later, grid, label } = across(width, flows.length, rtl);
  const bar = Math.max(1, Math.min(22, slot / 3));
  const base = height - AXIS;
  const y = (n: number) => (top ? base - (Math.max(0, n) / top) * (base - 8) : base);
  const pick = usePick(flows.length, slot, grid.x2 - grid.x1, rtl, at, onAt, haptics);
  return (
    <span className="reflect-plot" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Income and expenses by month" {...pick}>
          <line x1={grid.x1} x2={grid.x2} y1="8" y2="8" className="reflect-grid" />
          <line x1={grid.x1} x2={grid.x2} y1={base} y2={base} className="reflect-grid" />
          <text {...label} y="12" className="reflect-axis money">
            {compactMoney(currency, top)}
          </text>
          <text {...label} y={base + 4} className="reflect-axis money">
            {compactMoney(currency, 0)}
          </text>
          {at != null && (
            <rect
              className="reflect-pick"
              x={x(at) - slot / 2 + 1}
              y="4"
              width={Math.max(0, slot - 2)}
              height={base - 4}
              rx="6"
            />
          )}
          {flows.map((f, i) => (
            <g key={f.month} className={`reflect-month${dim(at, i)}`}>
              <rect
                className="reflect-grow reflect-income"
                x={later > 0 ? x(i) - bar - 1 : x(i) + 1}
                y={y(f.income)}
                width={bar}
                height={Math.max(2, base - y(f.income))}
                rx={Math.min(3, bar / 2)}
                style={{ animationDelay: `${Math.min(i, 12) * 50}ms` }}
              />
              <rect
                className="reflect-grow reflect-spending"
                x={later > 0 ? x(i) + 1 : x(i) - bar - 1}
                y={y(f.spending)}
                width={bar}
                height={Math.max(2, base - y(f.spending))}
                rx={Math.min(3, bar / 2)}
                style={{ animationDelay: `${Math.min(i, 12) * 50 + 30}ms` }}
              />
            </g>
          ))}
          <MonthAxis
            months={flows.map((f) => f.month)}
            x={x}
            height={height}
            current={current}
            dates={currency.dates}
            slot={slot}
            at={at}
          />
        </svg>
      )}
    </span>
  );
}

export function FlowCard({
  flows,
  sentence,
  current,
  currency,
  onOpen,
}: {
  flows: MonthFlow[];
  sentence: NotePart[] | null;
  current: string;
  currency: Currency;
  onOpen: () => void;
}) {
  return (
    <Card icon="bars" title="Income vs. Expense" onOpen={onOpen}>
      {sentence && <Sentence parts={sentence} currency={currency} />}
      <FlowChart flows={flows} current={current} currency={currency} />
      <FlowLegend />
    </Card>
  );
}

export function FlowLegend() {
  return (
    <span className="reflect-legend" aria-hidden="true">
      <span>
        <i className="reflect-dot reflect-income" /> Income
      </span>
      <span>
        <i className="reflect-dot reflect-spending" /> Expenses
      </span>
    </span>
  );
}

/** Points joined into an SVG path. */
const path = (pts: [number, number][]) =>
  pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)} ${py.toFixed(1)}`).join(' ');

export function WorthChart({
  worth,
  current,
  currency,
  height = 150,
  at,
  onAt,
  haptics = false,
}: { worth: MonthWorth[]; current: string; currency: Currency; height?: number } & PickProps) {
  const [ref, width, rtl] = useWidth<HTMLSpanElement>();
  const reach = niceCeiling(Math.max(0, ...worth.flatMap((w) => [w.assets, w.debts, Math.abs(w.net)])) * 1.08);
  const { slot, x, grid, label } = across(width, worth.length, rtl);
  const bar = Math.max(1, Math.min(26, slot / 2.4));
  const mid = (height - AXIS) / 2 + 2;
  const half = mid - 8;
  const y = (n: number) => (reach ? mid - (n / reach) * half : mid);
  const now = worth.findIndex((w) => w.month === current);
  const pick = usePick(worth.length, slot, grid.x2 - grid.x1, rtl, at, onAt, haptics);
  // A long range draws its points only where one is picked or it is the current month: a dot a month would crowd the line.
  const dots = slot >= 14;
  return (
    <span className="reflect-plot" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Assets, debts and net worth by month" {...pick}>
          <line x1={grid.x1} x2={grid.x2} y1="8" y2="8" className="reflect-grid" />
          <line x1={grid.x1} x2={grid.x2} y1={mid} y2={mid} className="reflect-grid" />
          <line x1={grid.x1} x2={grid.x2} y1={mid + half} y2={mid + half} className="reflect-grid" />
          <text {...label} y="12" className="reflect-axis money">
            {compactMoney(currency, reach)}
          </text>
          <text {...label} y={mid + 4} className="reflect-axis money">
            {compactMoney(currency, 0)}
          </text>
          <text {...label} y={mid + half + 4} className="reflect-axis money">
            {compactMoney(currency, -reach)}
          </text>
          {at != null ? (
            <rect
              className="reflect-pick"
              x={x(at) - slot / 2 + 1}
              y="4"
              width={Math.max(0, slot - 2)}
              height={mid + half - 4}
              rx="6"
            />
          ) : (
            now >= 0 && <line x1={x(now)} x2={x(now)} y1="4" y2={mid + half} className="reflect-now" />
          )}
          {worth.map((w, i) => (
            <g key={w.month} className={`reflect-month${dim(at, i)}`}>
              <rect
                className="reflect-grow reflect-assets"
                x={x(i) - bar / 2}
                y={y(w.assets)}
                width={bar}
                height={Math.max(1.5, mid - y(w.assets))}
                rx={Math.min(2, bar / 2)}
                style={{ animationDelay: `${Math.min(i, 12) * 50}ms` }}
              />
              <rect
                className="reflect-grow-down reflect-debts"
                x={x(i) - bar / 2}
                y={mid}
                width={bar}
                height={Math.max(1.5, y(-w.debts) - mid)}
                rx={Math.min(2, bar / 2)}
                style={{ animationDelay: `${Math.min(i, 12) * 50}ms` }}
              />
            </g>
          ))}
          <path className="reflect-draw reflect-line" d={path(worth.map((w, i) => [x(i), y(w.net)]))} pathLength={1} />
          {worth.map((w, i) =>
            dots || i === now || i === at ? (
              <circle
                key={w.month}
                className={`reflect-point${i === now ? ' now' : ''}${i === at ? ' picked' : ''}${dim(at, i)}`}
                cx={x(i)}
                cy={y(w.net)}
                r="4.5"
                style={{ animationDelay: `${300 + Math.min(i, 12) * 60}ms` }}
              />
            ) : null,
          )}
          <MonthAxis
            months={worth.map((w) => w.month)}
            x={x}
            height={height}
            current={current}
            dates={currency.dates}
            slot={slot}
            at={at}
          />
        </svg>
      )}
    </span>
  );
}

export function WorthCard({
  worth,
  current,
  currency,
  onOpen,
}: {
  worth: MonthWorth[];
  current: string;
  currency: Currency;
  onOpen: () => void;
}) {
  const money = (n: number) => currency.format(n);
  const last = worth.at(-1);
  return (
    <Card icon="bank" title="Net Worth" onOpen={onOpen}>
      {last ? (
        <>
          <Headline text={money(last.net)} />
          <Pairs
            pairs={[
              { name: 'Assets', tone: 'assets', text: money(last.assets) },
              { name: 'Debts', tone: 'debts', text: money(-last.debts) },
            ]}
          />
          <WorthChart worth={worth} current={current} currency={currency} />
        </>
      ) : (
        <span className="reflect-empty">No accounts yet.</span>
      )}
    </Card>
  );
}

/** Named figures under a headline, each name in its chart colour. */
export function Pairs({ pairs }: { pairs: { name: string; tone: string; text: string }[] }) {
  return (
    <span className="reflect-pairs">
      {pairs.map((p) => (
        <span className="reflect-pair" key={p.name}>
          <span className={`grow reflect-${p.tone}-text`}>{p.name}</span>
          <CappedMoney text={p.text} />
        </span>
      ))}
    </span>
  );
}

/** Age of Money's days, month by month, as a line over a soft fill; null where there is too little to say. */
export function AgeChart({
  ages,
  current,
  dates,
  height = 130,
  at,
  onAt,
  haptics = false,
  average = null,
}: {
  ages: { month: string; days: number | null }[];
  current: string;
  dates: string;
  height?: number;
  average?: number | null;
} & PickProps) {
  const [ref, width, rtl] = useWidth<HTMLSpanElement>();
  const known = ages.filter((a): a is { month: string; days: number } => a.days !== null);
  const top = niceCeiling(Math.max(1, ...known.map((a) => a.days), average ?? 0) * 1.08);
  const { slot, x, grid, label } = across(width, ages.length, rtl);
  const base = height - AXIS;
  const y = (n: number) => base - (n / top) * (base - 8);
  const pts = ages.flatMap((a, i): [number, number][] => (a.days === null ? [] : [[x(i), y(a.days)]]));
  const now = ages.findIndex((a) => a.month === current);
  const pick = usePick(ages.length, slot, grid.x2 - grid.x1, rtl, at, onAt, haptics);
  const dots = slot >= 14;
  const avgY = average === null ? null : y(average);
  if (!pts.length) return null;
  return (
    <span className="reflect-plot" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Age of money by month" {...pick}>
          <line x1={grid.x1} x2={grid.x2} y1="8" y2="8" className="reflect-grid" />
          <line x1={grid.x1} x2={grid.x2} y1={base} y2={base} className="reflect-grid" />
          <text {...label} y="12" className="reflect-axis money">
            {top}
          </text>
          <text {...label} y={base + 4} className="reflect-axis money">
            0
          </text>
          {at != null && (
            <rect
              className="reflect-pick"
              x={x(at) - slot / 2 + 1}
              y="4"
              width={Math.max(0, slot - 2)}
              height={base - 4}
              rx="6"
            />
          )}
          {pts.length > 1 && (
            <path
              className="reflect-fade reflect-area"
              d={`${path(pts)} L${pts.at(-1)?.[0]} ${base} L${pts[0][0]} ${base} Z`}
            />
          )}
          {at == null && now >= 0 && <line x1={x(now)} x2={x(now)} y1="4" y2={base} className="reflect-now age" />}
          {pts.length > 1 && <path className="reflect-draw reflect-line" d={path(pts)} pathLength={1} />}
          {avgY !== null && (
            <g className="reflect-average">
              <line x1={grid.x1} x2={grid.x2} y1={avgY} y2={avgY} />
              <text x={label.x} y={Math.max(12, avgY - 4)} textAnchor={label.textAnchor} className="reflect-axis">
                {AGE_OF_MONEY_REPORT_WORDS.average}
              </text>
            </g>
          )}
          {ages.map((a, i) =>
            a.days === null || !(dots || i === now || i === at) ? null : (
              <circle
                key={a.month}
                className={`reflect-point${i === now ? ' now age' : ''}${i === at ? ' picked' : ''}${dim(at, i)}`}
                cx={x(i)}
                cy={y(a.days)}
                r="4.5"
                style={{ animationDelay: `${300 + Math.min(i, 12) * 60}ms` }}
              />
            ),
          )}
          <MonthAxis
            months={ages.map((a) => a.month)}
            x={x}
            height={height}
            current={current}
            dates={dates}
            slot={slot}
            at={at}
          />
        </svg>
      )}
    </span>
  );
}

/** "12 days", "1 day", "—" when there is too little to say, as the desktop writes it too. */
export const ageWords = (days: number | null) => (days === null ? '—' : AGE_OF_MONEY_WORDS.days(days));

export function AgeCard({
  ages,
  current,
  dates,
  onOpen,
}: {
  ages: { month: string; days: number | null }[];
  current: string;
  dates: string;
  onOpen?: () => void;
}) {
  const latest = ages.at(-1)?.days ?? null;
  return (
    <Card
      icon="clock"
      title="Age of Money"
      onOpen={onOpen}
      label={latest === null ? 'Age of Money' : `Age of Money: ${latest} ${latest === 1 ? 'day' : 'days'}`}
    >
      <span className="reflect-figure">
        <bdi>{ageWords(latest)}</bdi>
      </span>
      <AgeChart ages={ages} current={current} dates={dates} />
    </Card>
  );
}
