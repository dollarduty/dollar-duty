// The budget's filter, as chips that choose in one click: YNAB web's set, with Overspent, the one a month's triage starts
// from. Underfunded, Overfunded and Snoozed read targets, so only a budget with targets has them: one without (every
// YNAB 4 budget) keeps the three chips it had.
// Overspent carries its count (model/attention.ts), worked out by the filter's own test, so the count is what the chip lists. The words are the phone's (budget-view.ts); the phone keeps its five, and a choice it
// made that desktop doesn't offer reads as All here (shownFilter) without being changed.
// After the filters, the budget's custom views (new YNAB's Views, engine/budget/plan/custom-views.ts), all in the order Manage
// Views keeps, and the views menu: Edit View while one is chosen, New View and Manage Views, as YNAB's.
import { useLayoutEffect, useRef, useState } from 'react';
import {
  type CustomView,
  type CustomViews,
  customViewId,
  FILTERS,
  type FilterId,
  VIEW_WORDS,
  type ViewChoice,
  viewCategories,
} from '../../engine/budget/plan';
import { Button, type ChipOption, Chips, Icon, Menu, Popover, Tooltip } from '../kit';
import { resizeBeforePaint } from '../ui/element-width';

/** The filters desktop offers, in YNAB web's order: the target filters only to a budget with targets. */
export const desktopFilters = (targets: boolean): FilterId[] =>
  targets
    ? ['all', 'overspent', 'underfunded', 'overfunded', 'available', 'snoozed']
    : ['all', 'overspent', 'available'];
/** A long name, shortened when the names column is at its least width (CATEGORY_WIDTH): its tooltip keeps the full words. */
const SHORT: Partial<Record<FilterId, string>> = { available: 'Available' };

/** The choice the page applies: the one kept, when desktop offers it (a filter it shows, a view that still exists), else All. */
export const shownFilter = (f: ViewChoice, targets: boolean, views: CustomView[] = []): ViewChoice => {
  const id = customViewId(f);
  if (id !== null) return views.some((v) => v.id === id) ? f : 'all';
  return desktopFilters(targets).includes(f as FilterId) ? f : 'all';
};

/** The chips desktop draws, in the order kept (Manage Views): the filters it offers and every custom view. */
export const offeredChoices = (targets: boolean, custom: CustomViews | undefined): ViewChoice[] => {
  const filters = desktopFilters(targets);
  const order: ViewChoice[] = custom?.order ?? filters;
  return order.filter((id) =>
    customViewId(id) !== null ? custom?.views.some((v) => `view:${v.id}` === id) : filters.includes(id as FilterId),
  );
};

const filterOf = (id: FilterId) => FILTERS.find((x) => x.id === id) ?? FILTERS[0];
/** Said after a filter's words when several months are shown: a filter reads only the selected month, named. */
const across = (id: FilterId, month: string | undefined) => (id !== 'all' && month ? ` in ${month}` : '');

/** A chip's tooltip: what it keeps, and with several months shown, in which (the selected one). */
export function filterTitle(id: FilterId, month?: string): string {
  const f = filterOf(id);
  return `${f.label}: ${f.detail}${across(id, month)}`;
}

/** What a screen reader hears for a chip with a count: its name, the count, and with several months, whose. */
export function filterCountLabel(id: FilterId, count: number, month?: string): string {
  return `${filterOf(id).label}, ${count} ${count === 1 ? 'category' : 'categories'}${across(id, month)}`;
}

/** Whether chips of these widths, laid in order and wrapping as a line fills, take no more than `lines` lines of `room`. */
function fitsIn(widths: number[], gap: number, room: number, lines: number): boolean {
  let line = 1;
  let used = 0;
  for (const w of widths) {
    if (used > 0 && used + gap + w > room) {
      line++;
      used = 0;
    }
    used += (used > 0 ? gap : 0) + w;
  }
  return line <= lines;
}

/**
 * Which chips show and which go into More, from each chip's whole width (in `order`'s order), the gap between them, the
 * room on a line, More's own width and how many lines the chips may take (they wrap as a line fills): as many as fit
 * whole with More after them, never fewer than two, and the chosen one always a chip, taking the last place when it
 * would be in More (so with only two, All and the chosen one). test/desktop/filter-more.test.ts
 */
export function chipsShown<Id extends string>(
  order: Id[],
  widths: number[],
  gap: number,
  room: number,
  more: number,
  chosen: Id,
  lines = 1,
): { shown: Id[]; more: Id[] } {
  if (fitsIn(widths, gap, room, lines)) return { shown: order, more: [] };
  let n = 2;
  while (n < order.length && fitsIn([...widths.slice(0, n + 1), more], gap, room, lines)) n++;
  const shown = order.slice(0, n);
  if (!shown.includes(chosen)) shown[n - 1] = chosen;
  return { shown, more: order.filter((id) => !shown.includes(id)) };
}

/** How many lines the corner gives the chips: Add group, Undo, Redo and the search take the second (BudgetPage). */
export const CHIP_LINES = 1;

/** The width the chips take on one line: their own widths and gaps summed, which holds even when the group has wrapped and its box is narrower. */
const naturalWidth = (group: HTMLElement) => {
  const chips = Array.from(group.children) as HTMLElement[];
  const gap = parseFloat(getComputedStyle(group).columnGap) || 0;
  return chips.reduce((sum, chip) => sum + chip.getBoundingClientRect().width, 0) + gap * Math.max(0, chips.length - 1);
};

/** The width the first two chips take, whole, with their gap: the names column's least width asks for it (namesWidth). */
const leadingWidth = (group: HTMLElement) => {
  const [a, b] = Array.from(group.children).slice(0, 2) as HTMLElement[];
  if (!a || !b) return 0;
  const gap = parseFloat(getComputedStyle(group).columnGap) || 0;
  return a.getBoundingClientRect().width + gap + b.getBoundingClientRect().width;
};

export function BudgetFilter({
  filter,
  onFilter,
  overspent = 0,
  month,
  targets = false,
  custom,
  groups = [],
  onNewView,
  onEditView,
  onManageViews,
  onLeading,
}: {
  filter: ViewChoice;
  onFilter: (f: ViewChoice) => void;
  overspent?: number;
  month?: string;
  targets?: boolean;
  /** The budget's custom views and the chips' order. */
  custom?: CustomViews;
  /** The budget's groups: a view's tooltip counts the categories it lists. */
  groups?: { id: string; categories: { id: string }[] }[];
  onNewView?: () => void;
  onEditView?: (view: CustomView) => void;
  onManageViews?: () => void;
  onLeading?: (px: number) => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const views = custom?.views ?? [];
  const chosen = shownFilter(filter, targets, views);
  const offered = offeredChoices(targets, custom);
  const chosenView = views.find((v) => `view:${v.id}` === chosen);
  // With targets or views there are more chips than the names column holds: those that don't fit whole go into More
  // (chipsShown), measured whole in a hidden copy of the row. Without, the three chips shorten and cut their text as they always have.
  const splits = targets || views.length > 0;
  const measure = useRef<HTMLDivElement>(null);
  // The views menu's button, after the chips: its width is taken from the room the chips have.
  const menuButton = useRef<HTMLButtonElement>(null);
  const [split, setSplit] = useState<{ shown: ViewChoice[]; more: ViewChoice[] }>({ shown: offered, more: [] });
  // The full names, while they fit; measured as they are drawn, and kept for when the row has the room again.
  // When even the short names don't fit on the line, they cut their text (budget.css).
  const [full, setFull] = useState(true);
  const fullWidth = useRef(0);
  const fit = () => {
    const el = row.current;
    if (!el) return;
    const group = el.querySelector<HTMLElement>('.k-chips-group');
    if (full && group) fullWidth.current = naturalWidth(group);
    const gapOf = (g: HTMLElement) => parseFloat(getComputedStyle(g).columnGap) || 0;
    // The views menu's button and the gap before it: never shrinks, so what the chips have is what is left.
    const menu = menuButton.current
      ? Math.ceil(menuButton.current.getBoundingClientRect().width) + (group ? gapOf(group) : 0)
      : 0;
    // The first two chips never shrink (budget.css), so this is their own width at the reader's text size, whatever the room.
    // With targets or views the column holds All, the widest chip (the chosen one may take the second place) and More.
    const whole =
      splits && measure.current
        ? Array.from(measure.current.querySelectorAll<HTMLElement>('.k-chip')).map((c) =>
            Math.ceil(c.getBoundingClientRect().width),
          )
        : [];
    if (group && onLeading)
      onLeading(
        menu +
          (whole.length > 2
            ? whole[0] + Math.max(...whole.slice(1, -1)) + (whole.at(-1) ?? 0) + 2 * gapOf(group)
            : leadingWidth(group)),
      );
    const room = el.clientWidth - menu;
    if (splits && measure.current) {
      const chips = Array.from(measure.current.querySelectorAll<HTMLElement>('.k-chip'));
      const gap =
        parseFloat(getComputedStyle(measure.current.querySelector('.k-chips-group') as HTMLElement).columnGap) || 0;
      const widths = chips.slice(0, offered.length).map((c) => Math.ceil(c.getBoundingClientRect().width));
      const more = Math.ceil(chips.at(-1)?.getBoundingClientRect().width ?? 0);
      const next = chipsShown(offered, widths, gap, room, more, chosen, CHIP_LINES);
      if (next.shown.join() !== split.shown.join()) setSplit(next);
      return;
    }
    if (full && room < fullWidth.current) setFull(false);
    else if (!full && room >= fullWidth.current) setFull(true);
  };
  const fitLatest = useRef(fit);
  fitLatest.current = fit;
  const observer = useRef<ResizeObserver | null>(null);
  // Only when what the chips say changes, or which show; the observer sees their room change. Reading widths on every
  // redraw would lay the whole table out again each time, a third of the time a month's step takes. Once
  // drawn, the observer is asked to look again, which it does after the frame's own layout and before its paint.
  const drawnAs = [
    chosen,
    overspent,
    splits,
    full,
    split.shown.join(),
    offered.join(),
    views.map((v) => v.name).join('\n'),
  ].join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again for what the chips are drawn from, not for each redraw's new functions
  useLayoutEffect(() => {
    const el = row.current;
    if (!observer.current || !el) return fitLatest.current();
    observer.current.unobserve(el);
    observer.current.observe(el, { box: 'border-box' });
  }, [drawnAs]);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const ro = resizeBeforePaint(() => fitLatest.current());
    observer.current = ro;
    ro.observe(el, { box: 'border-box' });
    // The chips' own width changes with the text size, which need not resize the row.
    const group = el.querySelector<HTMLElement>('.k-chips-group');
    if (group) ro.observe(group, { box: 'border-box' });
    return () => {
      observer.current = null;
      ro.disconnect();
    };
  }, []);

  const chip = (id: ViewChoice, whole: boolean): ChipOption<ViewChoice> => {
    const v = views.find((x) => `view:${x.id}` === id);
    if (v) return { id, label: v.name, title: `${v.name}: ${VIEW_WORDS.detail(viewCategories(v, groups).size)}` };
    const f = filterOf(id as FilterId);
    const count = id === 'overspent' && overspent > 0 ? overspent : undefined;
    return {
      id,
      label: whole ? f.label : (SHORT[id as FilterId] ?? f.label),
      title: filterTitle(id as FilterId, month),
      count,
      tone: count ? ('negative' as const) : undefined,
      'aria-label': count ? filterCountLabel(id as FilterId, count, month) : undefined,
    };
  };
  const shown = splits ? split.shown.filter((id) => offered.includes(id)) : offered;
  const more = splits ? split.more.filter((id) => offered.includes(id)) : [];
  const nameOf = (id: ViewChoice) => views.find((v) => `view:${v.id}` === id)?.name ?? filterOf(id as FilterId).label;
  const titleOf = (id: ViewChoice) => chip(id, true).title;
  return (
    // Contained, so the chips' own width never widens or narrows the names column.
    <div ref={row} style={{ flex: '1 1 0', minWidth: 0, contain: 'inline-size', position: 'relative' }}>
      <Chips
        label={VIEW_WORDS.views}
        value={chosen}
        onChange={onFilter}
        onClear={chosen === 'all' ? undefined : () => onFilter('all')}
        options={shown.map((id) => chip(id, splits || full))}
      >
        {more.length > 0 && <MoreFilters ids={more} nameOf={nameOf} titleOf={titleOf} onFilter={onFilter} />}
        {onNewView && (
          <ViewsMenu
            buttonRef={menuButton}
            editing={chosenView}
            onNew={onNewView}
            onEdit={(v) => onEditView?.(v)}
            onManage={() => onManageViews?.()}
          />
        )}
      </Chips>
      {splits && (
        // Every chip, whole, and More, out of sight: their widths decide which fit (chipsShown).
        <div ref={measure} aria-hidden="true" inert className="dd-filter-measure">
          <Chips label="Views, measured" value={null} onChange={() => {}} options={offered.map((id) => chip(id, true))}>
            {/* Drawn as MoreFilters draws it, caret too: without it More measured 12px short, and the chips before it were cut. */}
            <span className="k-chip">
              <span className="k-chip-text">More</span>
              <Icon name="caret" size={8} />
            </span>
          </Chips>
        </div>
      )}
    </div>
  );
}

/** The filters and views that don't fit, as a chip that opens a menu of them. */
function MoreFilters({
  ids,
  nameOf,
  titleOf,
  onFilter,
}: {
  ids: ViewChoice[];
  nameOf: (id: ViewChoice) => string;
  titleOf: (id: ViewChoice) => string | undefined;
  onFilter: (f: ViewChoice) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        ref={trigger}
        variant="bare"
        className="k-chip"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="More views"
        onPress={() => setOpen(true)}
      >
        <span className="k-chip-text">More</span>
        <Icon name="caret" size={8} />
      </Button>
      <Popover triggerRef={trigger} isOpen={open} onOpenChange={setOpen} placement="bottom start">
        <Menu
          label="More views"
          items={ids.map((id) => ({ name: id, text: nameOf(id), title: titleOf(id) }))}
          onMenuSelect={(id) => {
            setOpen(false);
            onFilter(id);
          }}
        />
      </Popover>
    </>
  );
}

/** The views menu, after the chips, as YNAB's: Edit View while a custom view is chosen, New View and Manage Views. */
function ViewsMenu({
  buttonRef,
  editing,
  onNew,
  onEdit,
  onManage,
}: {
  buttonRef: React.RefObject<HTMLButtonElement | null>;
  editing?: CustomView;
  onNew: () => void;
  onEdit: (view: CustomView) => void;
  onManage: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip text={VIEW_WORDS.views}>
        <Button
          ref={buttonRef}
          variant="bare"
          className="dd-tool dd-views-menu"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`${VIEW_WORDS.views} menu`}
          onPress={() => setOpen(true)}
        >
          <Icon name="filter-plus" size={16} />
        </Button>
      </Tooltip>
      <Popover triggerRef={buttonRef} isOpen={open} onOpenChange={setOpen} placement="bottom start">
        <Menu
          label={`${VIEW_WORDS.views} menu`}
          items={[
            ...(editing ? [{ name: 'edit', text: `${VIEW_WORDS.editView}…` }] : []),
            { name: 'new', text: `${VIEW_WORDS.newView}…` },
            { name: 'manage', text: `${VIEW_WORDS.manageViews}…` },
          ]}
          onMenuSelect={(n) => {
            setOpen(false);
            if (n === 'edit' && editing) onEdit(editing);
            else if (n === 'new') onNew();
            else if (n === 'manage') onManage();
          }}
        />
      </Popover>
    </>
  );
}
