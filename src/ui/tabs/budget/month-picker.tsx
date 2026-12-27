import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePopoverFocus } from '../../kit/popover-focus';
import { usePresence } from '../../kit/presence';
import { currentMonth, formatMonth, formatShortMonth } from './months';
import { shortMonthWord } from '../../../engine/budget/reports';

/** The popover's width, and the room kept between it and the screen's edge. */
const WIDTH = 344;
const MARGIN = 12;

const Chevron = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Smooth as the New transaction calendar's strip scrolls, and at once for a person who asks for less motion. */
const smooth = (): ScrollBehavior =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

/**
 * The month, with `subtitle` under it, which opens a popover under it: a year with ‹ › and the twelve months of that year. Months the budget has
 * no month for are dimmed and cannot be picked.
 */
export function MonthPicker({
  month,
  months,
  today,
  dates,
  subtitle,
  onPick,
}: {
  month: string;
  months: { month: string }[];
  today: string;
  dates: string;
  subtitle?: string;
  onPick: (month: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const { shown, closing } = usePresence(open);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        type="button"
        className="month-picker"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${formatShortMonth(month, dates)}${subtitle ? ` ${subtitle}` : ''}, change month`}
        ref={trigger}
        onClick={() => setOpen(!open)}
      >
        <span className="month-name">
          {formatShortMonth(month, dates)}
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path
              d="M6 9l6 6 6-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        {subtitle && <span className="budget-name">{subtitle}</span>}
      </button>
      {shown &&
        createPortal(
          <MonthPopover
            closing={closing}
            // the title as a whole (the budget's name under it too), so the popover does not cover it
            anchor={trigger.current?.closest<HTMLElement>('.bar-month') ?? trigger.current}
            month={month}
            months={months.map((m) => m.month)}
            thisMonth={currentMonth(today)}
            dates={dates}
            onPick={(m) => {
              setOpen(false);
              if (m !== month) onPick(m);
            }}
            onClose={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  );
}

function MonthPopover({
  closing,
  anchor,
  month,
  months,
  thisMonth,
  dates,
  onPick,
  onClose,
}: {
  closing: boolean;
  anchor: HTMLElement | null;
  month: string;
  months: string[];
  thisMonth: string;
  dates: string;
  onPick: (month: string) => void;
  onClose: () => void;
}) {
  const years = months.map((m) => Number(m.slice(0, 4)));
  const first = Math.min(...years);
  const last = Math.max(...years);
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const box = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const settle = useRef(0);
  const [place, setPlace] = useState<{ left: number; top: number; arrow: number } | null>(null);

  // The strip holds the year either side of the shown one, and the shown year sits in the middle page.
  useLayoutEffect(() => {
    if (strip.current) strip.current.scrollLeft = strip.current.clientWidth;
  }, [year]);

  // An arrow scrolls the strip a year, and a swipe does the same; the year changes once the strip settles.
  const step = (d: number) => {
    const el = strip.current;
    if (el) el.scrollTo({ left: el.clientWidth * (1 + d), behavior: smooth() });
  };
  const onScroll = () => {
    clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const el = strip.current;
      if (!el?.clientWidth) return;
      const page = Math.round(el.scrollLeft / el.clientWidth);
      if (page === 1) return;
      const next = Math.min(Math.max(year + page - 1, first), last);
      // A swipe past the first or last year settles back on the year shown.
      if (next === year) el.scrollTo({ left: el.clientWidth, behavior: smooth() });
      else setYear(next);
    }, 90);
  };

  // Hangs from the title, centred under it and kept on the screen; the arrow stays on the title.
  useLayoutEffect(() => {
    const r = anchor?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(WIDTH, window.innerWidth - 2 * MARGIN);
    const centre = r.left + r.width / 2;
    const left = Math.min(Math.max(centre - width / 2, MARGIN), window.innerWidth - MARGIN - width);
    setPlace({ left, top: r.bottom + 8, arrow: centre - left });
  }, [anchor]);

  // Focus opens on the month shown.
  usePopoverFocus(box, place !== null, onClose, (el) =>
    el.querySelector<HTMLElement>('[aria-hidden="false"] [aria-pressed="true"]'),
  );

  const style = place
    ? {
        left: `${place.left}px`,
        top: `${place.top}px`,
        width: `${Math.min(WIDTH, window.innerWidth - 2 * MARGIN)}px`,
        '--arrow': `${place.arrow}px`,
      }
    : { visibility: 'hidden' as const };
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a tap outside closes the popover; Escape and its buttons are the keyboard path */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a tap outside closes the popover; Escape and its buttons are the keyboard path */}
      <div className="month-pop-backdrop" onClick={onClose} />
      <div
        className={`month-pop ${closing ? 'closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Choose a month"
        ref={box}
        style={style}
      >
        <div className="month-pop-year">
          <button
            type="button"
            className="month-pop-step"
            aria-label="Previous year"
            disabled={year <= first}
            onClick={() => step(-1)}
          >
            <Chevron d="M15 4.5 7.5 12l7.5 7.5" />
          </button>
          <span className="month-pop-title" aria-live="polite">
            {year}
          </span>
          <button
            type="button"
            className="month-pop-step"
            aria-label="Next year"
            disabled={year >= last}
            onClick={() => step(1)}
          >
            <Chevron d="M9 4.5 16.5 12 9 19.5" />
          </button>
        </div>
        <div className="month-pop-strip" ref={strip} onScroll={onScroll}>
          {[-1, 0, 1].map((n) => {
            const y = year + n;
            const shown = n === 0;
            const names = Array.from({ length: 12 }, (_, i) =>
              shortMonthWord(new Intl.DateTimeFormat(dates, { month: 'short' }).format(new Date(y, i, 1))),
            );
            return (
              <div key={y} className="month-pop-page" aria-hidden={!shown}>
                <div className="month-pop-grid">
                  {names.map((name, i) => {
                    const m = `${y}-${String(i + 1).padStart(2, '0')}`;
                    return (
                      <button
                        key={m}
                        type="button"
                        className={`month-pop-month ${m === thisMonth ? 'now' : ''}`}
                        disabled={!months.includes(m)}
                        tabIndex={shown ? undefined : -1}
                        aria-pressed={m === month}
                        aria-current={m === thisMonth ? 'date' : undefined}
                        aria-label={formatMonth(m, dates, true)}
                        onClick={() => onPick(m)}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
