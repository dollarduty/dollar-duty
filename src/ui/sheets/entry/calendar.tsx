import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dayAt } from '../../../engine/budget/model';

const parseISO = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const shiftDays = (date: string, n: number) => {
  const d = parseISO(date);
  d.setDate(d.getDate() + n);
  return dayAt(d);
};

/** "Today", "Yesterday" or nothing, for the date row. */
export function relativeDay(date: string, now: string): string | null {
  if (date === now) return 'Today';
  if (date === shiftDays(now, -1)) return 'Yesterday';
  if (date === shiftDays(now, 1)) return 'Tomorrow';
  return null;
}

/** Height of a row of the month and year wheels, in px: keep in step with `.cal-wheel-item` in entry.css. */
const WHEEL_ROW = 44;
const smooth = () => (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

/** One rolling column, like the wheels of iOS's Add Alarm: it snaps a row to the middle band, and a tap on a row rolls it there. */
function Wheel({
  label,
  items,
  index,
  onChange,
}: {
  label: string;
  items: string[];
  index: number;
  onChange: (i: number) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const settle = useRef(0);
  useLayoutEffect(() => {
    if (el.current) el.current.scrollTop = index * WHEEL_ROW;
    // Placed once, when the wheel opens: after that the finger is what moves it.
  }, []);
  const onScroll = () => {
    clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      if (!el.current) return;
      const i = Math.min(items.length - 1, Math.max(0, Math.round(el.current.scrollTop / WHEEL_ROW)));
      if (i !== index) onChange(i);
    }, 90);
  };
  const roll = (i: number) => {
    onChange(i);
    el.current?.scrollTo?.({ top: i * WHEEL_ROW, behavior: smooth() });
  };
  return (
    <div
      className="cal-wheel"
      data-no-scroll-indicator
      ref={el}
      role="listbox"
      aria-label={label}
      tabIndex={0}
      onScroll={onScroll}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        roll(Math.min(items.length - 1, Math.max(0, index + step)));
      }}
    >
      {items.map((item, i) => (
        <button
          type="button"
          key={item}
          role="option"
          tabIndex={-1}
          aria-selected={i === index}
          className={`cal-wheel-item ${i === index ? 'on' : ''}`}
          onClick={() => roll(i)}
        >
          {item}
        </button>
      ))}
    </div>
  );
}

/** The month and year wheels that stand in for the grid, so a date years away is a few rolls and not hundreds of taps. */
function MonthYearWheels({
  view,
  now,
  loc,
  onView,
}: {
  view: Date;
  now: string;
  loc: string;
  onView: (view: Date) => void;
}) {
  const months = useMemo(
    () => [...Array(12)].map((_, m) => new Intl.DateTimeFormat(loc, { month: 'long' }).format(new Date(2023, m, 1))),
    [loc],
  );
  const years = useMemo(() => {
    const thisYear = parseISO(now).getFullYear();
    const first = Math.min(thisYear, view.getFullYear()) - 40;
    const last = Math.max(thisYear, view.getFullYear()) + 10;
    return [...Array(last - first + 1)].map((_, i) => first + i);
  }, []);
  return (
    <div className="cal-wheels">
      <Wheel
        label="Month"
        items={months}
        index={view.getMonth()}
        onChange={(m) => onView(new Date(view.getFullYear(), m, 1))}
      />
      <Wheel
        label="Year"
        items={years.map(String)}
        index={years.indexOf(view.getFullYear())}
        onChange={(i) => onView(new Date(years[i], view.getMonth(), 1))}
      />
    </div>
  );
}

/**
 * The calendar under the Date row, like UIDatePicker's inline style. Months sit in a horizontal
 * scroll-snap strip (previous, shown, next), so a swipe follows the finger and settles natively.
 */
export function Calendar({
  value,
  dates,
  now,
  onPick,
}: {
  value: string;
  dates: string;
  now: string;
  onPick: (date: string) => void;
}) {
  const [view, setView] = useState(() => {
    const d = parseISO(value);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [picking, setPicking] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const settle = useRef(0);
  const loc = dates;
  const year = view.getFullYear();
  const month = view.getMonth();
  const months = [-1, 0, 1].map((n) => new Date(year, month + n, 1));

  // Keep the shown month in the middle of the strip.
  const center = (el: HTMLDivElement | null) => {
    if (el) el.scrollLeft = el.clientWidth;
  };
  const go = (n: number) => {
    const el = strip.current;
    if (!el) return;
    el.scrollTo({ left: el.clientWidth * (1 + n), behavior: 'smooth' });
  };
  const onScroll = () => {
    clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const el = strip.current;
      if (!el?.clientWidth) return;
      const page = Math.round(el.scrollLeft / el.clientWidth);
      if (page !== 1) setView(new Date(year, month + page - 1, 1));
    }, 90);
  };

  const quick = [0, -1, -2].map((n) => {
    const d = shiftDays(now, n);
    const weekday = new Intl.DateTimeFormat(loc, { weekday: 'short' }).format(parseISO(d));
    return { date: d, label: relativeDay(d, now) ?? `${weekday} ${parseISO(d).getDate()}` };
  });
  // 1 January 2023 was a Sunday.
  const weekdays = useMemo(
    () =>
      [...Array(7)].map((_, i) =>
        new Intl.DateTimeFormat(loc, { weekday: 'short' }).format(new Date(2023, 0, 1 + i)).toUpperCase(),
      ),
    [loc],
  );
  useLayoutEffect(() => center(strip.current), [year, month, picking]);

  return (
    <div className="calendar">
      <div className="cal-quick">
        {quick.map((q) => (
          <button
            type="button"
            key={q.date}
            className={`chip-btn ${q.date === value ? 'on' : ''}`}
            onClick={() => onPick(q.date)}
          >
            {q.label}
          </button>
        ))}
      </div>
      <div className="cal-head">
        <button
          type="button"
          className="cal-title"
          aria-expanded={picking}
          aria-label={`${new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' }).format(view)}, choose month and year`}
          onClick={() => setPicking(!picking)}
        >
          {new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' }).format(view)}
          <svg className="rtl-mirror cal-title-chevron" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path
              d="M9 5l7 7-7 7"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        {!picking && (
          <>
            <button type="button" className="cal-nav" aria-label="Previous month" onClick={() => go(-1)}>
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
            <button type="button" className="cal-nav" aria-label="Next month" onClick={() => go(1)}>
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
          </>
        )}
      </div>
      {picking ? (
        <MonthYearWheels view={view} now={now} loc={loc} onView={setView} />
      ) : (
        <>
          <div className="cal-weekdays" aria-hidden="true">
            {weekdays.map((w, i) => (
              <span key={i}>{w}</span>
            ))}
          </div>
          <div className="cal-strip" ref={strip} onScroll={onScroll} style={{ height: `${weeksIn(view) * 42 - 2}px` }}>
            {months.map((m, i) => (
              <MonthGrid key={dayAt(m)} first={m} value={value} now={now} loc={loc} hidden={i !== 1} onPick={onPick} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** The rows of weeks a month fills: its first day's weekday offset plus its days, in sevens. */
const weeksIn = (first: Date) =>
  Math.ceil((first.getDay() + new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()) / 7);

function MonthGrid({
  first,
  value,
  now,
  loc,
  hidden,
  onPick,
}: {
  first: Date;
  value: string;
  now: string;
  loc: string;
  hidden: boolean;
  onPick: (date: string) => void;
}) {
  // Only the weeks the month fills, so a five-week month has no empty sixth row.
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
  const cells = [...Array(weeksIn(first) * 7)].map(
    (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
  const full = new Intl.DateTimeFormat(loc, { dateStyle: 'full' });
  return (
    <div className="cal-grid" aria-hidden={hidden}>
      {cells.map((c) => {
        const d = dayAt(c);
        const outside = c.getMonth() !== first.getMonth();
        return (
          <button
            type="button"
            key={d}
            tabIndex={hidden ? -1 : undefined}
            className={`cal-day ${d === value ? 'on' : ''} ${d === now ? 'today' : ''} ${outside ? 'outside' : ''} ${d > now ? 'future' : ''}`}
            aria-label={full.format(c)}
            aria-pressed={d === value}
            onClick={() => onPick(d)}
          >
            {outside ? '' : c.getDate()}
          </button>
        );
      })}
    </div>
  );
}
