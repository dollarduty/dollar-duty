// What the desktop Budget page lays out: the months side by side, and per master category its categories and their
// totals. Every number is one the engine worked out (src/engine/budget/view/view.ts); the only sums here are a master
// category's, as YNAB 4 desktop shows them, added up and rounded to the currency's decimals so they never drift.
import { addMonths, type CategoryGroup, type CategoryMonth, type Currency, type Month, roundAmount, UNCATEGORIZED } from '../../engine/budget/model';

export interface GroupTotals {
  budgeted: number;
  activity: number;
  available: number;
}

/** The months shown from `first` on, as many as `count` that the budget has. */
export function visibleMonths(months: Month[], first: string, count: number): Month[] {
  const start = months.findIndex((m) => m.month === first);
  return start < 0 ? [] : months.slice(start, start + count);
}

/** The first month to show so that `count` months fit, starting at `wanted` but never past the budget's last. */
export function clampFirstMonth(months: Pick<Month, 'month'>[], wanted: string, count: number): string | undefined {
  if (months.length === 0) return undefined;
  const last = Math.max(0, months.length - count);
  const at = months.findIndex((m) => m.month === wanted);
  const index = at < 0 ? (wanted < months[0].month ? 0 : last) : Math.min(at, last);
  return months[index].month;
}

/**
 * The first month to show when `count` months are chosen, `first` shown now and `selected` the selected month: the
 * same first month while `selected` still fits after it, else moved only as far as brings `selected` into view, so a
 * change of how many months show never drops the selected month (2026-12-05: from three to one with February selected,
 * December showed and was selected instead).
 */
export function keptFirstMonth(months: Pick<Month, 'month'>[], first: string, selected: string | undefined, count: number): string {
  const from = months.findIndex((m) => m.month === first);
  const at = selected === undefined ? -1 : months.findIndex((m) => m.month === selected);
  if (from < 0 || at < 0) return first;
  const start = at < from ? at : at >= from + count ? at - count + 1 : from;
  return clampFirstMonth(months, months[start].month, count) ?? first;
}

/** A shown month beside today's: gone by, this month, or ahead. */
export type Tense = 'past' | 'now' | 'ahead';
export const monthTense = (month: string, thisMonth: string): Tense => (month < thisMonth ? 'past' : month === thisMonth ? 'now' : 'ahead');

/** How many of the shown months lead as months gone by, where more than one month shows; with one month on the page
 *  none is, as one month alone in the quieter ink reads as disabled rather than as gone by. */
export const pastShown = (shown: readonly Pick<Month, 'month'>[], thisMonth: string): number => (shown.length < 2 ? 0 : shown.filter((m) => m.month < thisMonth).length);

/**
 * The month the inspector reads: the one last clicked or tabbed into while it is shown, else this month while it is
 * shown, else the first shown. With one month on the page it is always that one.
 */
export function inspectedMonth<M extends Pick<Month, 'month'>>(shown: M[], chosen: string | null, thisMonth: string): M | undefined {
  return shown.find((m) => m.month === chosen) ?? shown.find((m) => m.month === thisMonth) ?? shown[0];
}

/**
 * Which shown month (0-based) a cell of the budget table is in, from its place in its row: in the cards' row the names'
 * corner and then one card a month; in every other row the names' cell and then three cells a month (CategoryTable).
 * Null for the names' column.
 */
export function monthOfCell(index: number, monthCard: boolean): number | null {
  if (index < 1) return null;
  return monthCard ? index - 1 : Math.floor((index - 1) / 3);
}

/**
 * The month whose Budgeted figure a name's click opens: the inspected one while its figure is in view, else the first
 * month whose figure is wholly in view, so a click while reading a month scrolled to never carries the page off to
 * another (2026-12-04: with October in view, a click opened December's and scrolled there). `cells` are each shown
 * month's figure, `view` the part of the page not under the names; edges in px, either direction.
 */
export function openedMonth(cells: readonly { month: string; start: number; end: number }[], view: { start: number; end: number }, inspected: string | undefined): string | undefined {
  const seen = (c: { start: number; end: number }) => c.start >= view.start - 1 && c.end <= view.end + 1;
  const wanted = cells.find((c) => c.month === inspected);
  if (wanted && seen(wanted)) return wanted.month;
  return (cells.find(seen) ?? wanted ?? cells[0])?.month;
}

/** The month `n` after `month`, yyyy-mm. */
export function monthAfter(month: string, n: number): string {
  return addMonths(month, n);
}

/**
 * A step of the months shown, from `from` to `to` (each the first month shown), as the page slides it: which way, and
 * by how many month columns. A jump of more months than are shown slides the whole set of them, all new, in from the side.
 */
export function monthStep(from: string, to: string, shown: number): { way: 'next' | 'before'; months: number } | null {
  const at = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  const by = at(to) - at(from);
  if (!by) return null;
  return { way: by > 0 ? 'next' : 'before', months: Math.min(Math.abs(by), Math.max(1, shown)) };
}

const ZERO: CategoryMonth = [0, 0, 0];

/** A category's numbers in a month: zeros for a category the month doesn't list. */
export function cellOf(month: Month, categoryId: string): CategoryMonth {
  return month.categories[categoryId] ?? ZERO;
}

/**
 * Whether the page lists desktop's Uncategorized row: while any month
 * shown has uncategorised activity or money, the phone's rule (budget-view.ts uncategorizedGroup). Without it the rows
 * wouldn't add up to the header's Available; never an empty row.
 */
export function showsUncategorized(months: Month[], currency: Pick<Currency, 'sign'>): boolean {
  return months.some((m) => {
    const [, activity, available] = cellOf(m, UNCATEGORIZED);
    return currency.sign(activity) !== 0 || currency.sign(available) !== 0;
  });
}

/** A master category's totals in a month: the sums of its categories' numbers, rounded as the currency rounds. */
export function groupTotals(month: Month, group: Pick<CategoryGroup, 'categories'>, currency: Pick<Currency, 'digits'>): GroupTotals {
  let budgeted = 0;
  let activity = 0;
  let available = 0;
  for (const c of group.categories) {
    const [b, a, v] = cellOf(month, c.id);
    budgeted += b;
    activity += a;
    available += v;
  }
  return { budgeted: roundAmount(budgeted, currency.digits), activity: roundAmount(activity, currency.digits), available: roundAmount(available, currency.digits) };
}

/** The names column's least width beside the months, before its filter chips ask for more (namesWidth). */
export const CATEGORY_WIDTH = 200;

/**
 * The names column's least width in a page `room` wide: NAMES_ROOMY, so a name and its caption both fit beside the
 * months, which scroll under it; but no more than NAMES_SHARE of the page, so in a narrow window the pinned names leave
 * room for a month; and never under CATEGORY_WIDTH (2026-12-04: at 200px, names and captions were both cut).
 */
export const NAMES_ROOMY = 260;
export const NAMES_SHARE = 0.35;
export function namesRoom(room: number): number {
  return Math.max(CATEGORY_WIDTH, Math.min(NAMES_ROOMY, Math.floor(room * NAMES_SHARE)));
}

/** The corner's inset either side of the names (budget.css .dd-corner-box, 10px) and the corner cell's border (1px each side). */
export const CORNER_INSET = 22;

/**
 * One month's three figure columns (Assigned, Activity, Available): all `figure` wide, in every month shown, whatever
 * their amounts (2026-12-05: Budgeted 114px, Activity 106px, Available 140px read as uneven).
 */
export function columnWidths(figure: number): [number, number, number] {
  const w = Math.round(figure);
  return [w, w, w];
}

/**
 * The names column's least width: CATEGORY_WIDTH, or wider when the corner's lines need more at the reader's text size:
 * the filter's first two chips whole (`chipsWidth`, the two and their gap), and Add group, Undo, Redo, Recent Moves and
 * the search's icon (`actionsWidth`, the line at its least: the tools as icons), so the search never sits past the
 * column's edge, over the months (2026-12-04).
 */
export function namesWidth(chipsWidth: number, actionsWidth = 0, room = 0): number {
  return Math.max(namesRoom(room), Math.ceil(chipsWidth) + CORNER_INSET, Math.ceil(actionsWidth) + CORNER_INSET);
}

/** What the corner's actions line needs at its least: each control's width, less any words that would go when the
 *  column is narrow (none today: the tools are icons alone), the gaps between, and its margins, which reach past the
 *  corner's inset. */
export function actionsLeast(widths: readonly number[], words: number, gap: number, margins: number): number {
  if (!widths.length) return 0;
  return widths.reduce((a, b) => a + b, 0) - words + gap * (widths.length - 1) + margins;
}

/**
 * The narrowest a figure column goes. The columns' width comes from the window alone (figureWidth), never from the
 * figures in them, as YNAB's does (its three columns are a share of its table, measured 2026-12-16): a figure wider than
 * its column ends in "…" (budget.css, figures cut at their end) rather than widen every month. At this width a pill with
 * its target mark holds −$9,999.99 whole, and the strip over one month (STRIP_MIN / 3) fits too.
 */
export const FIGURE_MIN = 120;

/** The Recent Moves clock (RecentMoves MovesMark): its 24px target starts this far into an Assigned cell, just past the
 *  menu's chevron (BudgetedMenu, 24px from -1), and draws its MOVES_GLYPH px clock MOVES_GLYPH_PAD into that target. */
export const MOVES_MARK_START = 23;
export const MOVES_GLYPH_PAD = 2;
export const MOVES_GLYPH = 11;
/** The least gap between the clock and the figure beside it. */
export const MOVES_GAP = 3;

/** What an Assigned figure keeps clear at its cell's start while the chevron and the clock's glyph show (on hover or
 *  keyboard focus), and a gap, less the figure's own 5px box (CategoryTable budgetBox: 4px and its border). A figure
 *  that reaches into it then ends in "…" (budget.css [data-budget-cell]), so the clock never lies over its digits
 *  (2026-12-04: it lay over the "₹" of an Assigned figure as wide as its column). Only the clock's glyph, not its whole
 *  24px target: the rest of that is room to hit. */
export const ASSIGNED_LEAD = MOVES_MARK_START + MOVES_GLYPH_PAD + MOVES_GLYPH + MOVES_GAP - 5;
/** The same, with the chevron alone (no recent moves, so no clock): its 24px target from -1, and the gap. */
export const ASSIGNED_LEAD_CHEVRON = MOVES_MARK_START + MOVES_GAP - 5;

/** A figure column's width on a page of about 990px, where YNAB's are 149px: a sample width the strip's tests use.
 *  The columns no longer stop at it on a narrow page; they take MONTHS_SHARE there too (figureWidth). */
export const FIGURE_MAX = 152;

/** The share of the table the months' figure columns take together once the page is wide, as YNAB lays its one month
 *  out at every width (its three columns are 45% of the table, the names the rest, measured 2026-11-27): the table
 *  fills the window and its columns grow with it, so the names never sit a screen away from their figures. */
export const MONTHS_SHARE = 0.45;

/**
 * The share of the table the months take together: MONTHS_SHARE for one month, as YNAB lays it out, and more for each
 * month beside it, so the names keep MONTHS_SHARE's other 55% split among them (2026-11-30: three months took 45% of a
 * 1483px page and left the names 448px, mostly empty).
 */
export function monthsShare(count: number): number {
  return count <= 1 ? MONTHS_SHARE : 1 - (1 - MONTHS_SHARE) / count;
}

/**
 * The strip's least width: Today, two arrows and a few months' short names either side of one (about 330px in English),
 * with a little to spare. The strip sits over the months only (stripWidth), and one month at its narrowest (3 ×
 * FIGURE_MIN) is wider than this, so the strip never needs the names' room: where it is short, it lists fewer months.
 */
export const STRIP_MIN = 360;

/**
 * The table's least width: the names column's least width and each month's three figure columns. Narrower than
 * this (a small window, or zoomed in) the page scrolls sideways, as YNAB's does, rather than squeeze the names, the
 * months or the corner's tools.
 */
export function tableMinWidth(count: number, figure: number, names = CATEGORY_WIDTH): number {
  return Math.max(STRIP_MIN, names + count * 3 * figure);
}

/** What the budget page takes beside the table: no padding, the table runs edge to edge as YNAB's does (2026-11-29),
 *  only its scrollbar's stable gutter, 11px (budget.css .dd-budget-page). */
export const PAGE_PADDING = 11;

/**
 * The month strip's width: over the months only, from the first month's panel to the last's, so it reads as theirs and
 * the names' corner keeps its place, at every width.
 */
export function stripWidth(count: number, figure: number): number {
  return Math.max(STRIP_MIN, count * 3 * figure);
}

/** A strip month's padding, both sides together (budget.css .dd-strip-month), with its short name and with one letter. */
export const STRIP_MONTH_PADDING = 8;
export const STRIP_NARROW_PADDING = 10;
/** The same with one letter in the tight form, and what that form takes off the arrows and the year (budget.css). */
export const STRIP_TIGHT_PADDING = 8;
export const STRIP_TIGHT_SAVES = 24;

/**
 * The months the strip lists: `month`'s year, January to December, as YNAB 4's strip did, and never anything else
 * (2026-12-05: no strip that slides across a new year, no "2026–27"). Shown months in another year are simply not on
 * it: December to February, December selected, lights December alone.
 */
export function stripMonths(month: string): string[] {
  return Array.from({ length: 12 }, (_, i) => `${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`);
}

/** The month whose year the strip lists: the selected one where it is shown, else the first shown. */
export function stripAnchor(first: string, count: number, selected: string | undefined): string {
  return selected && selected >= first && selected <= addMonths(first, Math.max(1, count) - 1) ? selected : first;
}

/**
 * The names the strip draws across `available` pixels: short names ("Jan", `slot` each with their padding) where all
 * twelve fit beside what it always holds (`fixed`: the year and the arrows), else one letter each, never fewer months.
 * Nothing measured yet (the first frame) draws short names.
 */
export function stripForm(available: number, fixed: number, slot: number): 'short' | 'narrow' {
  if (slot <= 0) return 'short';
  return fixed + 12 * slot <= available ? 'short' : 'narrow';
}

/**
 * Whether the strip is drawn tight: where the title bar, its middle off the centre by now, has not the `needed` px for
 * the year, the arrows, Today's room and twelve letters. Tight, Today goes and the padding shrinks (2026-12-27: the
 * folded sidebar's rail took 56px of a half-width window, and the budget scrolled sideways).
 */
export function stripTight(available: number, needed: number): boolean {
  return needed > 0 && available < needed;
}

/**
 * The strip's least width: the year, the arrows and twelve months in letters (`slot` each), as the tight form draws them. It is never cut or
 * scrolled inside: it asks the title bar for this, and a narrower window or a zoom scrolls the page as a whole.
 */
export function stripMinWidth(fixed: number, slot: number): number {
  return Math.ceil(fixed + 12 * slot);
}

/** The most months the page shows side by side, and what it shows until fewer are chosen. */
export const MOST_MONTHS = 3;

/**
 * The months shown: what was chosen, up to MOST_MONTHS, and always one, whatever the window's width. A desktop page
 * keeps the months asked for: where they don't fit, the page scrolls sideways under the names column, which stays put,
 * as a spreadsheet's does (2026-12-04; until then a narrow window dropped months).
 */
export function shownMonths(chosen: number): number {
  return Math.max(1, Math.min(MOST_MONTHS, Math.floor(chosen) || 1));
}

/**
 * Each figure column's width for `count` months across `width` pixels: the months' share of the width (MONTHS_SHARE),
 * the names taking the rest, as YNAB lays its table out at every width, never more than the room the names leave, nor
 * under FIGURE_MIN. The figures in the columns take no part: a large one ends in "…" in a column of this width, as
 * YNAB's does, so one figure never widens every month (2026-12-16). On a narrow page the columns stay at FIGURE_MIN and
 * the names keep the room (2026-11-29: at 692px they were 152px each, leaving the names 236px, so "G11 DD Loan" read
 * "G11 DD L…"; YNAB's names had 55% of the same width). Narrower than STRIP_MIN the columns share STRIP_MIN, not the
 * window: else the names would widen again as the window narrows.
 */
export function figureWidth(width: number, count: number, names = CATEGORY_WIDTH): number {
  const room = Math.max(width, STRIP_MIN);
  const share = Math.floor((room - names) / (3 * count));
  const most = Math.floor((monthsShare(count) * room) / (3 * count));
  // One month's three columns are never narrower than the strip over them (STRIP_MIN), so it never reaches back over the names.
  const floor = Math.max(FIGURE_MIN, Math.ceil(STRIP_MIN / (3 * count)));
  return Math.max(floor, Math.min(most, share));
}

/** The most months to show, from what was kept (`dd.desktop.budgetMonths`): one until the person chooses more. */
export function monthCount(stored: string | null): number {
  const n = Number(stored);
  return stored && Number.isInteger(n) && n >= 1 ? Math.min(n, MOST_MONTHS) : 1;
}
