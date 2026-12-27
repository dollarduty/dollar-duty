// The Budget page's month strip (every month of the shown year, the shown ones lit, between the arrows, the year before them),
// and the rows' mode control (YNAB's segmented control). MonthNav, MonthStep and MonthTitle are the old header's, kept only for the design boards in stories/ until they go.
import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addMonths } from '../../engine/budget/model';
import { heldWidth } from '../ui/bar-least';
import { STRIP_MONTH_PADDING, STRIP_NARROW_PADDING, STRIP_TIGHT_PADDING, STRIP_TIGHT_SAVES, stripForm, stripAnchor, stripMinWidth, stripMonths, stripTight } from '../model/budget-grid';
import { monthName, narrowMonthName, shortMonthName } from '../model/months';
import { Button, Icon, Popover, Stack } from '../kit';

/**
 * One month: its name between previous and next, as YNAB heads its budget, with Today before them. The name opens a
 * compact month picker: the year with its arrows, and the year's twelve months, the shown one marked. Picking one shows it.
 */
export function MonthNav({ month, current, dates, onSelect }: { month: string; current: string; dates: string; onSelect: (month: string) => void }) {
  return (
    <Stack style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 }}>
      <MonthStep month={month} dir="back" onSelect={onSelect} />
      <MonthTitle month={month} current={current} dates={dates} onSelect={onSelect} />
      <MonthStep month={month} dir="forward" onSelect={onSelect} />
      {month !== current && (
        <Button variant="bare" style={{ marginInlineStart: 6, padding: '4px 8px' }} onPress={() => onSelect(current)}>
          Today
        </Button>
      )}
    </Stack>
  );
}

/** The chevron that steps the month back or forward. Its own element, so a header can place it apart from the month's name. */
export function MonthStep({ month, dir, onSelect }: { month: string; dir: 'back' | 'forward'; onSelect: (month: string) => void }) {
  const back = dir === 'back';
  return (
    <Button variant="bare" aria-label={back ? 'Previous month' : 'Next month'} style={{ padding: 4 }} onPress={() => onSelect(addMonths(month, back ? -1 : 1))}>
      <Icon name={back ? 'chevron-left-circle' : 'chevron-right-circle'} size={22} />
    </Button>
  );
}

/** The month's name, which opens the month picker: the year with its arrows, and the year's twelve months. */
export function MonthTitle({ month, current, dates, onSelect }: { month: string; current: string; dates: string; onSelect: (month: string) => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(month.slice(0, 4));
  return (
    <>
      <h1 style={{ margin: '0 4px', fontSize: 'var(--fs-display)', fontWeight: 'var(--fw-bold)', whiteSpace: 'nowrap' }}>
        <Button
          ref={trigger}
          variant="bare"
          aria-label={`${monthName(month, dates)}: choose a month`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onPress={() => {
            setYear(month.slice(0, 4));
            setOpen(!open);
          }}
          style={{ font: 'inherit', color: 'inherit', padding: '2px 6px', borderRadius: 6 }}
        >
          {monthName(month, dates)}
          <Icon name="caret" size={8} style={{ marginInlineStart: 6, verticalAlign: 2 }} />
        </Button>
      </h1>
      <Popover triggerRef={trigger} isOpen={open} onOpenChange={setOpen} placement="bottom" shouldCloseOnInteractOutside={(el) => !trigger.current?.contains(el)}>
        <MonthGrid month={month} current={current} dates={dates} year={year} onYear={setYear} onPick={(m) => { setOpen(false); onSelect(m); }} />
      </Popover>

    </>
  );
}

/**
 * The month picker's face: the year with its arrows, and the year's twelve months, marked as the strip marks them
 * (2026-12-05): the shown ones filled, this month in the accent ink; months outside the budget are dimmed.
 */
function MonthGrid({ month, count = 1, current, dates, year, onYear, onPick, from, to }: { month: string; count?: number; current: string; dates: string; year: string; onYear: (year: string) => void; onPick: (month: string) => void; from?: string; to?: string }) {
  const yearNumber = Number(year);
  const inYear = month.startsWith(year);
  const last = addMonths(month, count - 1);
  return (
    <Stack style={{ padding: 12, width: 260 }}>
      <Stack style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <Button variant="bare" aria-label="Previous year" style={{ padding: 6 }} onPress={() => onYear(String(yearNumber - 1))}>
          <Icon name="chevron-left" size={12} className="dd-mirror" />
        </Button>
        <span style={{ fontWeight: 'var(--fw-semibold)' }}>{year}</span>
        <Button variant="bare" aria-label="Next year" style={{ padding: 6 }} onPress={() => onYear(String(yearNumber + 1))}>
          <Icon name="chevron-right" size={12} className="dd-mirror" />
        </Button>
      </Stack>
      <fieldset aria-label={`Months of ${year}`} className="dd-month-grid">
        {Array.from({ length: 12 }, (_, i) => {
          const m = `${year}-${String(i + 1).padStart(2, '0')}`;
          const shown = m === month;
          const lit = m >= month && m <= last;
          const outside = (from !== undefined && m < from) || (to !== undefined && m > to);
          return (
            <button
              key={m}
              type="button"
              className="dd-month-cell k-layer"
              aria-current={m === current ? 'date' : undefined}
              aria-label={lit ? `${monthName(m, dates)}, shown` : monthName(m, dates)}
              data-shown={lit || undefined}
              data-outside={outside || undefined}
              // The shown month is the one in the tab order, as a grid's current cell is; arrows move among the twelve.
              tabIndex={shown || (!inYear && i === 0) ? 0 : -1}
              onKeyDown={(e) => {
                const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 } as Record<string, number>)[e.key];
                if (step === undefined) return;
                // Left and right follow the reader's direction; up and down don't.
                const flip = Math.abs(step) === 1 && e.currentTarget.matches(':dir(rtl)') ? -1 : 1;
                const next = e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('.dd-month-cell')[i + step * flip];
                if (next) {
                  e.preventDefault();
                  next.focus();
                }
              }}
              onClick={() => onPick(m)}
            >
              {shortMonthName(m, dates)}
            </button>
          );
        })}
      </fieldset>
    </Stack>
  );
}

/** The month picker as a popover from `triggerRef`: any month of any year in two clicks, not one step at a time. */
function PickerPopover({ triggerRef, shown, count, current, dates, from, to, open, setOpen, onSelect }: { triggerRef: RefObject<HTMLElement | null>; shown: string; count: number; current: string; dates: string; from: string; to: string; open: boolean; setOpen: (open: boolean) => void; onSelect: (month: string) => void }) {
  const [year, setYear] = useState(shown.slice(0, 4));
  // It opens on the shown month's year, wherever it was left.
  useEffect(() => {
    if (open) setYear(shown.slice(0, 4));
  }, [open, shown]);
  return (
    <Popover triggerRef={triggerRef} isOpen={open} onOpenChange={setOpen} placement="bottom" shouldCloseOnInteractOutside={(el) => !triggerRef.current?.contains(el)}>
      <MonthGrid month={shown} count={count} current={current} dates={dates} year={year} onYear={setYear} from={from} to={to} onPick={(m) => { setOpen(false); onSelect(m); }} />
    </Popover>
  );
}

/** The strip's year, which opens the month picker. */
function YearButton({ year, open, setOpen, triggerRef }: { year: string; open: boolean; setOpen: (open: boolean) => void; triggerRef: RefObject<HTMLButtonElement | null> }) {
  return (
    <Button
      ref={triggerRef}
      variant="bare"
      className="dd-strip-year"
      aria-label={`${year}: choose a month`}
      aria-haspopup="dialog"
      aria-expanded={open}
      onPress={() => setOpen(!open)}
    >
      {year}
      <Icon name="caret" size={8} style={{ marginInlineStart: 6 }} />
    </Button>
  );
}

/**
 * The month strip, laid out as YNAB 4's (2026-12-05): the previous arrow, the year (which opens a month picker), the
 * year's twelve months, January to December, then the next arrow. The year is the selected month's (stripAnchor), and
 * the twelve never slide across a new year: only the shown months in that year are lit, so December to February,
 * December selected, lights December alone (model/budget-grid.ts stripMonths).
 * Three marks, each with one meaning (2026-12-05), as calendars draw them (Google's, Apple's, Outlook's):
 * - the lit run: the months on the page;
 * - the dot under a name: the selected month among them (the one the inspector reads, its card capped), where more than one shows;
 * - the accent ink: this month, today's, wherever it is.
 * Today, after the next arrow, is there only while this month isn't shown (2026-12-22): it shows the months from it and
 * selects it, as the 0 key does. Its room is always kept, so the months never move as it comes and goes.
 * A click on a month shows the months from it and selects it, and
 * pointing at one marks the months a click would show. Where twelve short names don't fit the title bar's
 * middle, each is one letter (stripForm), its full name in its tooltip and label. Where those don't fit either it is drawn
 * tight (stripTight): less padding, and no Today, whose month is a letter here in its own year, and the year's menu or the
 * 0 key from another. Below that (stripMinWidth) the title bar scrolls sideways, never the strip.
 * Months outside the budget are dimmed: a click on one shows the budget's nearest (`landsAt`).
 */
export function MonthStrip({
  first,
  count,
  selected,
  current,
  dates,
  from,
  to,
  landsAt,
  onSelect,
}: {
  first: string;
  count: number;
  /** The selected month among the shown ones (the inspector's): the dot. */
  selected?: string;
  current: string;
  dates: string;
  /** The budget's first and last months. */
  from: string;
  to: string;
  /** The first month shown after a click on `month`. */
  landsAt: (month: string) => string;
  /** Show the months from `month`, and bring `reveal` (one of them) into view where the page scrolls sideways. */
  onSelect: (month: string, reveal?: string) => void;
}) {
  const strip = useRef<HTMLElement>(null);
  const [form, setForm] = useState<'short' | 'narrow' | 'tight'>('short');
  const [slot, setSlot] = useState(0);
  const [least, setLeast] = useState(0);
  const [pointed, setPointed] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const picker = useRef<HTMLButtonElement>(null);
  // Every month's short name and letter are always drawn, unseen and out of the flow, so the widest of each can be
  // measured whichever is shown: the form never feeds back into what it is worked out from, and so never flickers.
  useLayoutEffect(() => {
    const nav = strip.current;
    if (!nav) return;
    const bar = nav.closest<HTMLElement>('.dd-titlebar');
    const end = bar?.querySelector<HTMLElement>(':scope > .dd-titlebar-end');
    const measure = () => {
      const width = (el: Element) => el.getBoundingClientRect().width;
      // With the year's margin, so the strip at its least never cuts the last month.
      const year = nav.querySelector(':scope > .dd-strip-year');
      const gap = year ? Number.parseFloat(getComputedStyle(year).marginInlineEnd) || 0 : 0;
      // As the roomier forms draw them, whichever is drawn now, so the form never feeds back into the measure.
      const saved = nav.dataset.form === 'tight' ? STRIP_TIGHT_SAVES : 0;
      const today = Math.ceil(nav.querySelector(':scope > .dd-strip-today')?.getBoundingClientRect().width ?? 0);
      const fixed = Math.ceil(saved + gap + nav.offsetWidth - nav.clientWidth + [...nav.querySelectorAll(':scope > .dd-strip-year, :scope > .dd-strip-arrow, :scope > .dd-strip-today')].reduce((sum, el) => sum + width(el), 0));
      // Measured in bold, as today's and the shown months are drawn, so lighting a month never widens it.
      const widest = (kind: string) => Math.max(0, ...[...nav.querySelectorAll(`.dd-strip-measure > .${kind}`)].map((el) => Math.ceil(width(el))));
      const short = widest('short') && widest('short') + STRIP_MONTH_PADDING;
      const narrow = widest('narrow') && widest('narrow') + STRIP_NARROW_PADDING;
      const tight = widest('narrow') && widest('narrow') + STRIP_TIGHT_PADDING;
      const centred = stripForm(Math.floor(room(bar, end)?.centred ?? nav.clientWidth), fixed, short);
      const next = centred === 'narrow' && stripTight(Math.floor(room(bar, end)?.most ?? nav.clientWidth), stripMinWidth(fixed, narrow)) ? 'tight' : centred;
      setForm(next);
      setSlot({ short, narrow, tight }[next]);
      // Always the tight form's, whichever is drawn: a bar held at a wider least could never shrink into it.
      setLeast(tight ? stripMinWidth(fixed - today - STRIP_TIGHT_SAVES, tight) : 0);
    };
    measure();
    // The title bar's width (the window, the sidebar, the inspector), what its end holds (Sync's words come and go), and
    // the names' own (the text size, a font loaded). Never the strip's own box: that is as wide as the names it draws.
    const watch = new ResizeObserver(measure);
    watch.observe(bar ?? nav, { box: 'border-box' });
    for (const el of end?.children ?? []) watch.observe(el, { box: 'border-box' });
    for (const el of nav.querySelectorAll('.dd-strip-measure > span')) watch.observe(el, { box: 'border-box' });
    return () => watch.disconnect();
  }, []);
  const anchor = stripAnchor(first, count, selected);
  const run = stripMonths(anchor);
  const shown = new Set(Array.from({ length: count }, (_, i) => addMonths(first, i)));
  // The dot says which of the shown months is selected: with one shown, it would only repeat the lit run.
  const dotted = count > 1 && selected && shown.has(selected) ? selected : null;
  const aim = pointed && landsAt(pointed);
  const marked = new Set(aim ? Array.from({ length: count }, (_, i) => addMonths(aim, i)) : []);
  // Where a click on this month would land: itself, or the budget's nearest. Shown already, Today would do nothing.
  const away = !shown.has(landsAt(current));
  const kindOf = (m: string | undefined) => (m === undefined ? null : shown.has(m) ? 'shown' : marked.has(m) ? 'marked' : null);
  return (
    <nav ref={strip} className="dd-strip" aria-label="Months" data-form={form} style={{ '--dd-strip-slot': `${slot}px`, minWidth: least || undefined } as CSSProperties}>
      <Button variant="bare" className="dd-strip-arrow" aria-label="Previous month" onPress={() => onSelect(addMonths(first, -1))}>
        <Icon name="chevron-left" size={14} />
      </Button>
      <YearButton year={anchor.slice(0, 4)} open={picking} setOpen={setPicking} triggerRef={picker} />
      <div className="dd-strip-months" onPointerLeave={() => setPointed(null)}>
        {run.map((m, i) => {
          const year = m.slice(0, 4);
          const kind = kindOf(m);
          return (
            <button
              key={m}
              type="button"
              className="dd-strip-month k-layer"
              // The short name, then the year (WCAG 2.5.3): what a voice user says is what they see, or begins with it.
              // Then what the fill and the dot say, which a screen reader can't see; today is aria-current's.
              aria-label={[`${shortMonthName(m, dates)} ${year}`, kind === 'shown' && 'shown', m === dotted && 'selected'].filter(Boolean).join(', ')}
              // A letter alone doesn't say which month: its full name, as the label does.
              title={monthName(m, dates)}
              aria-current={m === current ? 'date' : undefined}
              data-shown={kind === 'shown' || undefined}
              data-selected={m === dotted || undefined}
              data-marked={kind === 'marked' || undefined}
              // A run's ends are rounded, so the shown months, or the marked ones, read as one piece.
              data-run-start={(kind && kindOf(run[i - 1]) !== kind) || undefined}
              data-run-end={(kind && kindOf(run[i + 1]) !== kind) || undefined}
              data-today={m === current || undefined}
              data-outside={m < from || m > to || undefined}
              onPointerEnter={() => setPointed(m)}
              onClick={() => onSelect(m, m)}
            >
              {form === 'short' ? shortMonthName(m, dates) : narrowMonthName(m, dates)}
            </button>
          );
        })}
      </div>
      <Button variant="bare" className="dd-strip-arrow" aria-label="Next month" onPress={() => onSelect(addMonths(first, 1), addMonths(first, count))}>
        <Icon name="chevron-right" size={14} />
      </Button>
      {/* Hidden, not gone: see above. */}
      <Button
        variant="bare"
        className="dd-strip-today"
        data-away={away || undefined}
        title="This month (0)"
        onPress={(e) => {
          onSelect(current, current);
          // The button hides once pressed: a keyboard's place moves to the month it went to, not to the page's top.
          if (e.pointerType === 'keyboard' || e.pointerType === 'virtual') requestAnimationFrame(() => strip.current?.querySelector<HTMLElement>('.dd-strip-month[aria-current]')?.focus());
        }}
      >
        Today
      </Button>
      <PickerPopover triggerRef={picker} shown={first} count={count} current={current} dates={dates} from={from} to={to} open={picking} setOpen={setPicking} onSelect={(m) => onSelect(m, m)} />
      <span className="dd-strip-measure" aria-hidden="true">
        {A_YEAR.map((m) => (
          <span key={m} className="short">
            {shortMonthName(m, dates)}
          </span>
        ))}
        {A_YEAR.map((m) => (
          <span key={`n${m}`} className="narrow">
            {narrowMonthName(m, dates)}
          </span>
        ))}
      </span>
    </nav>
  );
}

/**
 * The room the title bar gives its middle (chrome.css .dd-titlebar), with the middle centred: its width inside the
 * padding, less the two gaps and, either side, the more of what the end holds and the start's least (its budget name
 * whole up to its cap, bar-least.ts); and the most it can give, the middle off the centre. Null outside a title bar (a story).
 */
function room(bar: HTMLElement | null | undefined, end: HTMLElement | null | undefined): { centred: number; most: number } | null {
  if (!bar || !end) return null;
  const style = getComputedStyle(bar);
  const inner = bar.clientWidth - Number.parseFloat(style.paddingInlineStart) - Number.parseFloat(style.paddingInlineEnd);
  const gap = Number.parseFloat(style.columnGap) || 0;
  const start = Number.parseFloat(bar.style.getPropertyValue('--dd-start-least')) || 0;
  const ends = heldWidth(end);
  return { centred: inner - 2 * gap - 2 * Math.max(ends, start), most: inner - 2 * gap - ends - start };
}

/** Any year's twelve months, for measuring their names. */
const A_YEAR = Array.from({ length: 12 }, (_, i) => `2001-${String(i + 1).padStart(2, '0')}`);

/** How the category rows look: with progress bars, compact (shorter, and without the bars), or plain when neither is on. */
export type RowMode = 'bars' | 'plain' | 'compact';
