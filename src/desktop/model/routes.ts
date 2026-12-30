// The desktop's pages, kept in the URL's path (/budget, /accounts/<id>), so each is an address of its own and a reload
// comes back to the same page. A register may carry its search, date filter and a transaction to open selected
// (/accounts?q=…&from=…&to=…&txn=…), as a category's Activity on the budget opens the transactions behind it
// (desktop's Activity click).
// The Worker (worker/index.ts) and the offline worker (build/service-worker.ts) serve the desktop page at these same paths.
// The demo's pages are the same paths under /demo (/demo/budget, /demo/accounts/<id>; src/engine/prefs/site.ts).
import { DEMO_PATH, isDemoPath, withoutDemo } from '../../engine/prefs/site';
import { type SettingsSection, settingsSection } from './settings-sections';

export type Months = { from: string; to: string };

/**
 * What the Reports page shows, all of it in the address so a view can be shared, reloaded and gone back to: the report
 * (`tab`), its months, its filters (a list of ids, or absent for all of them), and for Spending the lens it lists by,
 * what it compares with, the group drilled into, the row selected and the order. Anything absent is the default.
 */
export interface ReportState {
  tab?:
    | 'spending'
    | 'trends'
    | 'outflow-over-time'
    | 'income-expense'
    | 'income-breakdown'
    | 'net-worth'
    | 'balance-over-time'
    | 'age-of-money';
  months?: Months;
  accounts?: string[];
  categories?: string[];
  payees?: string[];
  /** Ids left out of a report that otherwise shows everything ("all but these"). */
  without?: { accounts?: string[]; categories?: string[]; payees?: string[] };
  by?: 'category' | 'group' | 'payee';
  vs?: 'typical' | 'prev' | 'year' | 'budget';
  /** The master category drilled into (Group lens). */
  inside?: string;
  /** The row selected: its key (reports.ts ReportRow.key). */
  selected?: string;
  sort?: 'spent' | 'change' | 'name' | 'order';
}

/** Where each budget's reports were left, and each report's own months, until the page is loaded again. */
const reportsLeft = new Map<string, { state: ReportState; months: Map<string, Months | undefined> }>();

export function rememberReports(budget: string, state: ReportState): void {
  const months = reportsLeft.get(budget)?.months ?? new Map<string, Months | undefined>();
  months.set(state.tab ?? 'spending', state.months);
  reportsLeft.set(budget, { state: { ...state, selected: undefined }, months });
}

/** The reports as they were left, or as they first open. */
export const lastReports = (budget: string): Route => ({ ...reportsLeft.get(budget)?.state, page: 'reports' });

/** The months last chosen on one report, or undefined for its own default. */
export const lastReportMonths = (budget: string, tab: string): Months | undefined =>
  reportsLeft.get(budget)?.months.get(tab);

export type Route =
  | { page: 'budget' }
  | { page: 'accounts'; accountId: string | 'all'; search?: string; months?: Months; txn?: string }
  | ({ page: 'reports' } & ReportState)
  | { page: 'schedules' }
  | { page: 'payees' }
  | { page: 'settings'; section?: SettingsSection };

/** A page of its own: Settings is a window over the last of these. */
export type PageRoute = Exclude<Route, { page: 'settings' }>;

const REPORT_TABS = [
  'spending',
  'trends',
  'outflow-over-time',
  'income-expense',
  'income-breakdown',
  'net-worth',
  'balance-over-time',
  'age-of-money',
] as const;
const LENSES = ['category', 'group', 'payee'] as const;
const COMPARES = ['typical', 'prev', 'year', 'budget'] as const;
const SORTS = ['spent', 'change', 'name', 'order'] as const;
const oneOf = <T extends string>(list: readonly T[], v: string | null): T | undefined =>
  (list as readonly string[]).includes(v ?? '') ? (v as T) : undefined;
/** The payee filter's [No Payee], whose id is '' (reports.ts NO_PAYEE), as the query writes it. */
const NO_PAYEE_TOKEN = '-';
/** A list in the query: "a,b" (ids are never written with commas), "" for none chosen, absent for all. */
const listOf = (q: URLSearchParams, key: string): string[] | undefined => {
  const v = q.get(key);
  return v === null
    ? undefined
    : v === ''
      ? []
      : v.split(',').map((id) => (id === NO_PAYEE_TOKEN ? '' : decodeURIComponent(id)));
};

/** Each page's first path segment. Every path that starts with one of these is the desktop's. */
export const DESKTOP_PAGES = ['budget', 'accounts', 'reports', 'schedules', 'payees', 'settings'] as const;

/** Whether `pathname` is one of the desktop's pages, or one of its demo's (/demo/budget). /demo alone is the phone's demo. */
export function isDesktopPath(pathname: string): boolean {
  const first = withoutDemo(pathname).split('/')[1] ?? '';
  return (DESKTOP_PAGES as readonly string[]).includes(first);
}

/** The query keys that are the route's own; any other key in the query is the page's (?demo, ?rows). */
const ROUTE_KEYS = [
  'q',
  'from',
  'to',
  'txn',
  'tab',
  'acc',
  'cat',
  'pay',
  'xacc',
  'xcat',
  'xpay',
  'by',
  'vs',
  'in',
  'sel',
  'sort',
];

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The route at `pathname` and `search` (with or without its "?"), in the app or its demo. */
export function parseRoute(pathname: string, search = ''): Route {
  const parts = withoutDemo(pathname).split('/').filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case 'accounts': {
      const q = new URLSearchParams(search);
      const text = q.get('q') ?? '';
      const from = q.get('from') ?? '';
      const to = q.get('to') ?? '';
      const txn = q.get('txn') ?? '';
      return {
        page: 'accounts',
        accountId: parts[1] ?? 'all',
        ...(text && { search: text }),
        ...(MONTH.test(from) && MONTH.test(to) && from <= to && { months: { from, to } }),
        ...(txn && { txn }),
      };
    }
    case 'reports': {
      const q = new URLSearchParams(search);
      const from = q.get('from') ?? '';
      const to = q.get('to') ?? '';
      const left = Object.entries({
        accounts: listOf(q, 'xacc'),
        categories: listOf(q, 'xcat'),
        payees: listOf(q, 'xpay'),
      }).filter(([, ids]) => ids?.length);
      const state: ReportState = {
        tab: oneOf(REPORT_TABS, parts[1] ?? null),
        months: MONTH.test(from) && MONTH.test(to) && from <= to ? { from, to } : undefined,
        accounts: listOf(q, 'acc'),
        categories: listOf(q, 'cat'),
        payees: listOf(q, 'pay'),
        without: left.length ? Object.fromEntries(left) : undefined,
        by: oneOf(LENSES, q.get('by')),
        vs: oneOf(COMPARES, q.get('vs')),
        inside: q.get('in') || undefined,
        selected: q.get('sel') ?? undefined,
        sort: oneOf(SORTS, q.get('sort')),
      };
      return {
        page: 'reports',
        ...(Object.fromEntries(Object.entries(state).filter(([, v]) => v !== undefined)) as ReportState),
      };
    }
    case 'schedules':
    case 'payees':
      return { page: parts[0] };
    case 'settings': {
      const section = settingsSection(parts[1]);
      return { page: 'settings', ...(section && { section }) };
    }
    default:
      return { page: 'budget' };
  }
}

/**
 * The address of `route`. `kept` is the page's own query, carried to every page so a reload stays where it was (the
 * demo's ?demo and ?rows); the route's own keys in it are left out, the route's taking their place. `from` is the path
 * of the page the link is on: a page in the demo links to the demo's page, so a link never leaves the demo.
 */
export function hrefOf(route: Route, kept = '', from = ''): string {
  const q = new URLSearchParams(kept);
  for (const key of ROUTE_KEYS) q.delete(key);
  const base = isDemoPath(from) ? DEMO_PATH : '';
  let path = `${base}/${route.page}`;
  if (route.page === 'accounts') {
    if (route.accountId !== 'all') path = `${base}/accounts/${encodeURIComponent(route.accountId)}`;
    if (route.search) q.set('q', route.search);
    if (route.months) {
      q.set('from', route.months.from);
      q.set('to', route.months.to);
    }
    if (route.txn) q.set('txn', route.txn);
  }
  if (route.page === 'settings' && route.section) path += `/${route.section}`;
  if (route.page === 'reports') {
    if (route.tab && route.tab !== 'spending') path += `/${route.tab}`;
    if (route.months) {
      q.set('from', route.months.from);
      q.set('to', route.months.to);
    }
    const list = (key: string, ids: string[] | undefined) =>
      ids && q.set(key, ids.map((id) => (id === '' ? NO_PAYEE_TOKEN : encodeURIComponent(id))).join(','));
    list('acc', route.accounts);
    list('cat', route.categories);
    list('pay', route.payees);
    list('xacc', route.without?.accounts);
    list('xcat', route.without?.categories);
    list('xpay', route.without?.payees);
    if (route.by && route.by !== 'category') q.set('by', route.by);
    // Written whenever chosen: with no vs, a budget too new for a typical month compares with the months before.
    if (route.vs) q.set('vs', route.vs);
    if (route.inside) q.set('in', route.inside);
    if (route.selected !== undefined) q.set('sel', route.selected);
    if (route.sort && route.sort !== 'spent') q.set('sort', route.sort);
  }
  return q.size ? `${path}?${q}` : path;
}
