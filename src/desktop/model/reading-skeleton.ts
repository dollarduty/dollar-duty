// What the placeholder shows while a budget is read (app/Reading.tsx): which rows it draws, how wide each bar is, and how
// long it stays once shown. Pure, so a test can hold them; no figure of the budget is in it.

/** The placeholder appears only past this, so a quick read never flashes it. */
export const SHOW_AFTER_MS = 300;
/** Once it has appeared it stays at least this long: a placeholder that flashes for 100 ms reads as a glitch, not a wait. */
export const LEAST_SHOWN_MS = 400;

/**
 * How much longer to keep the placeholder over a budget that has just been read, `elapsed` ms after the read began.
 * Nothing when the placeholder never appeared (a quick read) or has been up long enough.
 */
export function holdFor(elapsed: number): number {
  if (elapsed < SHOW_AFTER_MS) return 0;
  return Math.max(0, SHOW_AFTER_MS + LEAST_SHOWN_MS - elapsed);
}

/** One row of the grid: a group's head or a category, with its name bar's width and each month's three bar widths (% of the cell). */
export type SkeletonRow = { group: boolean; name: number; figures: [number, number][] };

const NAMES = [58, 46, 64, 52, 70, 40, 56, 62, 44, 68];
const GROUP_NAMES = [42, 36, 48, 40];
/** The categories in each group, so the page reads as groups of unequal size. */
const SIZES = [3, 4, 3, 5, 2, 4];

/** The same widths every time (a drawing, not data): Assigned and Activity bars of unequal width, as figures are. */
function figure(i: number, c: number): number {
  return 34 + ((i * 7 + c * 13 + 5) % 5) * 7;
}

/** `count` rows, groups and their categories in turn, enough to run past the window's foot. */
export function skeletonRows(count: number, months: number): SkeletonRow[] {
  const rows: SkeletonRow[] = [];
  let g = 0;
  let left = 0;
  for (let i = 0; rows.length < count; i++) {
    const group = left === 0;
    if (group) left = SIZES[g % SIZES.length] ?? 3;
    else left--;
    rows.push({
      group,
      name: group ? (GROUP_NAMES[g % GROUP_NAMES.length] ?? 40) : (NAMES[i % NAMES.length] ?? 50),
      figures: Array.from({ length: months }, (_, m) => [figure(i, m * 2), figure(i, m * 2 + 1)] as [number, number]),
    });
    if (group) g++;
  }
  return rows;
}

/** Where the budget page keeps the word its first column wears (CategoryTable), so the placeholder can wear it before the budget is read. */
export const BUDGETED_WORD_KEY = 'dd.desktop.budgetedWord';

/** The remembered word, only if it is one the page uses: a stored value is never drawn as it is. */
export function rememberedBudgetedWord(stored: string | null): 'Budgeted' | 'Assigned' | null {
  return stored === 'Budgeted' || stored === 'Assigned' ? stored : null;
}

/** Where the budget page keeps what sizes its columns (BudgetPage), so the placeholder's are the page's to the pixel. No figure. */
export const BUDGET_SIZES_KEY = 'dd.desktop.budgetSizes';

/**
 * What the page measured last: the filter's first two chips (namesWidth), the corner's actions line (actionsLeast), the
 * budget's date locale, which names the months, and whether its filter has more
 * chips than fit, so More is drawn (BudgetFilter: targets or custom views; never their names).
 */
export type BudgetSizes = { chips: number; actions: number; dates: string; more: boolean };

const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,6}$/;
const sized = (n: unknown, most: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= most;

/** A stored record, or null if it is missing, damaged or out of range: a stored value is never drawn as it is. */
export function parseBudgetSizes(stored: string | null): BudgetSizes | null {
  if (!stored) return null;
  try {
    const raw = JSON.parse(stored) as Partial<Record<keyof BudgetSizes, unknown>> | null;
    if (
      !raw ||
      !sized(raw.chips, 2000) ||
      !sized(raw.actions, 2000) ||
      typeof raw.dates !== 'string' ||
      !LOCALE.test(raw.dates)
    )
      return null;
    return { chips: raw.chips, actions: raw.actions, dates: raw.dates, more: raw.more === true };
  } catch {
    return null;
  }
}

/** Where the sidebar keeps its shape (app/Sidebar.tsx): each group's title and how many account rows it shows. No account name or figure. */
export const SIDEBAR_SHAPE_KEY = 'dd.desktop.sidebarShape';

/** The sidebar's groups as drawn before the budget is read. */
export type SidebarShape = { title: string; rows: number }[];

/** The titles a group wears (Sidebar.tsx): a stored shape is only ever drawn with these words, never with stored text. */
const GROUP_TITLES = ['On budget', 'Off budget', 'Cash', 'Credit', 'Loans', 'Tracking', 'Closed'];
const MOST_ROWS = 12;

/** A stored shape, or null if it is missing, damaged or holds anything but a known title and a small count. */
export function parseSidebarShape(stored: string | null): SidebarShape | null {
  if (!stored) return null;
  try {
    const raw: unknown = JSON.parse(stored);
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > GROUP_TITLES.length) return null;
    const shape: SidebarShape = [];
    for (const g of raw) {
      const title = (g as { title?: unknown })?.title;
      const rows = (g as { rows?: unknown })?.rows;
      if (
        typeof title !== 'string' ||
        !GROUP_TITLES.includes(title) ||
        typeof rows !== 'number' ||
        !Number.isInteger(rows) ||
        rows < 0
      )
        return null;
      shape.push({ title, rows: Math.min(rows, MOST_ROWS) });
    }
    return shape;
  } catch {
    return null;
  }
}
