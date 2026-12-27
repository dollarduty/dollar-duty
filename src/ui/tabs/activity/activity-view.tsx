// The Activity tab: a full-screen navigation stack, styled like Accounts (see accounts-view.tsx).
// Top to bottom: what this phone has yet to upload, then every account's transactions in one list that
// can be searched and narrowed to the uncleared ones, like YNAB 4's all-accounts register. Tapping a
// transaction opens it in the entry sheet to review or change, as an account's register does. The bar carries the "…" menu, as Budget's does.
// The list is read a page at a time as it scrolls,
// each day under a heading that stays at the top while its rows go by, and the tab comes back where it was left.
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Autofill, Change } from '../../../engine/budget/changes';
import type { BudgetView, OpenBudget } from '../../../engine/budget/session';
import type { Currency, Scheduled, Transaction } from '../../../engine/budget/model';
import { CappedMoney, FLAG_COLORS, LockGlyph } from '../../kit';
import { PendingRows, SearchBox } from '../../kit';
import { type Only, useActivityList } from './activity-list';
import { CategoryFilterSheet, filterLabel } from './category-filter-sheet';
import { EditPayeesSheet, type SetPayeeMode } from './edit-payees-sheet';
import { AddTransaction, TransactionSheet } from '../../sheets/entry/add-transaction';
import { ScheduledSection } from '../../sheets/entry/scheduled-section';
import { ExportSheet } from '../../sheets/entry/export-sheet';
import {
  DatesButton,
  RegisterDatesSheet,
  SearchSuggestions,
  SearchSummary,
  type Searcher,
} from '../../sheets/entry/register-search';
import { useHideAmounts } from '../../context/hide-amounts';
import {
  BarActions,
  dayHeading,
  hideAmountsItem,
  type MenuItem,
  menuIcon,
  MorePages,
  monthHeading,
  settingsItem,
  tap,
  useHoldMenu,
  useTappedAgain,
} from '../../kit';
import { useDevice } from '../../context';
import { transactionMenu } from '../../sheets/entry/transaction-menu';
import { OpenProblemCard } from '../../sheets/entry/open-problem';
import { SyncStatus } from '../../sheets/entry/sync-status';

/** What the button that says what the list is narrowed to reads. */
const ONLY: Record<Only, string> = {
  uncleared: 'Uncleared only · Show all',
  review: 'To review only · Show all',
};

function ActivityRow({ t, currency, onDelete }: { t: Transaction; currency: Currency; onDelete?: () => void }) {
  return (
    <div className="ios-row reg-row">
      <div className="tx-main">
        <div className="tx-payee">{t.payee || 'No payee'}</div>
        <div className="tx-detail">
          {currency.date(t.date)} · {t.category || t.accountName}
        </div>
      </div>
      <div className={`amount ${currency.sign(t.amount) > 0 ? 'inflow' : ''}`}>
        <CappedMoney text={currency.format(t.amount)} />
      </div>
      {onDelete && (
        <button type="button" className="tx-delete" aria-label="Delete" onClick={onDelete}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

/** Builds a transaction's menu (sheets/entry/transaction-menu.tsx) and gives the haptic tap, the same function from render to render. */
type RowMenu = { menuFor: (t: Transaction) => MenuItem[][] | null; haptic: () => void };

/** A row of the register. Tapping it opens it to edit; touch and hold opens its menu. */
function SyncedRow({
  t,
  currency,
  money,
  onEdit,
  rowMenu,
}: {
  t: Transaction;
  currency: Currency;
  money: (n: number) => string;
  onEdit: (t: Transaction) => void;
  rowMenu: RowMenu;
}) {
  const waiting = t.state === 'waiting';
  const ref = useRef<HTMLButtonElement>(null);
  const menu = rowMenu.menuFor(t);
  const held = useHoldMenu(ref, menu, {
    label: `${t.payee || 'No payee'}, ${money(t.amount)}`,
    haptic: rowMenu.haptic,
  });
  // The menu is a sibling, not a child: a tap on its items mustn't bubble (through the portal) to the row's own tap.
  return (
    <>
      <button
        type="button"
        ref={ref}
        aria-haspopup={menu ? 'dialog' : undefined}
        className={`ios-row reg-row ${waiting ? 'waiting' : ''}`}
        disabled={waiting}
        onClick={() => onEdit(t)}
      >
        <div className="tx-main">
          <div className="tx-payee">
            {t.flag && <span className="flag-dot" style={{ background: FLAG_COLORS[t.flag] }} />}
            {t.payee || 'No payee'}
          </div>
          <div className="tx-detail">{[t.category, t.review && 'Needs review'].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="spend-end">
          <div className={`amount ${currency.sign(t.amount) > 0 ? 'inflow' : ''}`}>
            <CappedMoney text={money(t.amount)} />
          </div>
          <div className="tx-detail">{t.accountName}</div>
        </div>
        {t.reconciled ? (
          <span className="cleared-dot locked" role="img" aria-label="Reconciled">
            <LockGlyph />
          </span>
        ) : (
          <span
            className={`cleared-dot ${t.cleared ? 'on' : ''}`}
            role="img"
            aria-label={t.cleared ? 'Cleared' : 'Uncleared'}
          >
            C
          </span>
        )}
      </button>
      {held}
    </>
  );
}

// A long register is drawn only near the screen: a day further than two screens off is an empty box of its height, so
// the page holds a few dozen days' rows however far it has been read, and its sticky headings stay few. One observer on
// the page watches every day. Each day's height is kept as it goes off, and which days were near, for the session: the
// tab comes back at its place with the days there drawn and those above at their own height, so nothing jumps. A day
// never drawn is reckoned from its rows, at the heading's and a row's height as measured in the days drawn so far.
// Days are kept by budget: two budgets restored from one backup have the same transaction ids under different paths.
const NEAR = '200% 0px';
/** Days drawn before the observer first reports: enough to fill the top of the list. */
const EARLY = 12;
const dayHeights = new Map<string, number>();
const nearDays = new Set<string>();
const observers = new WeakMap<Element, IntersectionObserver>();
const watching = new WeakMap<Element, (entry: IntersectionObserverEntry) => void>();

/** The heading's and a row's height, summed over the days drawn: what a day never drawn is reckoned at. */
const measured = { days: 0, heads: 0, rows: 0, body: 0 };

function learnSize(day: Element, rows: number, height: number) {
  const head = (day.firstElementChild as HTMLElement | null)?.offsetHeight;
  if (!head || !rows) return;
  measured.days++;
  measured.heads += head;
  measured.rows += rows;
  measured.body += height - head;
}

function reckon(rows: number) {
  const m = measured;
  return m.days ? m.heads / m.days + (rows * m.body) / m.rows : undefined;
}

function watchNear(el: Element, onChange: (entry: IntersectionObserverEntry) => void) {
  const root = el.closest('ios-page');
  if (!root || typeof IntersectionObserver !== 'function') return () => undefined;
  let io = observers.get(root);
  if (!io) {
    io = new IntersectionObserver(
      (entries) => {
        // A page that is not shown (another tab's, or a hidden stack) reports nothing near; that is no reason to draw less.
        for (const e of entries) if (e.rootBounds?.height && e.boundingClientRect.height) watching.get(e.target)?.(e);
      },
      { root, rootMargin: NEAR },
    );
    observers.set(root, io);
  }
  const observer = io;
  watching.set(el, onChange);
  observer.observe(el);
  return () => {
    observer.unobserve(el);
    watching.delete(el);
  };
}

/**
 * One day of the register under its heading, the month's name above it when it opens a month. Drawn again only when its
 * rows, or what they show, change: the rows are the engine's own, the same objects from read to read while unchanged.
 * Off screen it is an empty box of the day's height, last measured or reckoned from its rows (see `NEAR` above).
 */
const DaySection = memo(
  function DaySection({
    path,
    items,
    heading,
    month,
    early,
    currency,
    money,
    onEdit,
    rowMenu,
  }: {
    path: string;
    items: Transaction[];
    heading: string;
    month?: string;
    early: boolean;
    currency: Currency;
    money: (n: number) => string;
    onEdit: (t: Transaction) => void;
    rowMenu: RowMenu;
  }) {
    const day = `${path}\n${heading}/${items.length}/${items[0]?.id}`;
    const [near, setNear] = useState(() => early || nearDays.has(day));
    const box = useRef<HTMLElement>(null);
    const drawn = useRef({ day, near, rows: items.length });
    drawn.current = { day, near, rows: items.length };
    useLayoutEffect(
      () =>
        watchNear(box.current as HTMLElement, (e) => {
          const { day, near, rows } = drawn.current;
          // A day drawn empty keeps the height it was first given, so it comes back at the same height and nothing moves.
          if (near || !dayHeights.has(day)) dayHeights.set(day, e.boundingClientRect.height);
          if (near) learnSize(e.target, rows, e.boundingClientRect.height);
          if (e.isIntersecting) nearDays.add(day);
          else nearDays.delete(day);
          setNear(e.isIntersecting);
        }),
      [],
    );
    const height = near ? undefined : (dayHeights.get(day) ?? reckon(items.length));
    return (
      <>
        {month && <h2 className="month-heading">{month}</h2>}
        <section
          ref={box}
          className="ios-section day-section"
          style={{ '--rows': items.length, height: height && `${height}px` }}
        >
          {near && (
            <>
              <h3 className="ios-section-header day-header">{heading}</h3>
              <div className="ios-group">
                {items.map((t) => (
                  <SyncedRow
                    key={`${t.accountId}/${t.id}`}
                    t={t}
                    currency={currency}
                    money={money}
                    onEdit={onEdit}
                    rowMenu={rowMenu}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      </>
    );
  },
  (a, b) =>
    a.path === b.path &&
    a.heading === b.heading &&
    a.month === b.month &&
    a.early === b.early &&
    a.items.length === b.items.length &&
    a.items.every((t, i) => t === b.items[i]),
);

export function ActivityTab({
  view,
  olderRows,
  search,
  exporter,
  categories,
  onCategories,
  autofill,
  onAutofill,
  onChange,
  onPayeeMode,
  onSettings,
  reselect,
  places,
  installItem,
}: {
  view: Pick<
    BudgetView,
    | 'path'
    | 'loaded'
    | 'months'
    | 'activity'
    | 'activityMore'
    | 'uncleared'
    | 'review'
    | 'unsent'
    | 'sent'
    | 'currency'
    | 'accounts'
    | 'categories'
    | 'hiddenCategories'
    | 'payees'
    | 'hiddenPayees'
    | 'scheduled'
    | 'today'
    | 'status'
    | 'waiting'
    | 'notSent'
  >;
  /** Reads the all-accounts register on from `view.activity`, a page of whole days at a time. */
  olderRows: OpenBudget['olderRows'];
  /** Desktop's search over every account's transactions, as typed in the search field, its drop-down and its Dates. */
  search: Searcher;
  /** Desktop's File → Export: the files it writes, and Dropbox's Exports folder they go to. */
  exporter: Pick<OpenBudget, 'export' | 'saveExports'>;
  /** The categories the list is narrowed to (none: every one), kept by the app for the session. */
  categories: ReadonlySet<string>;
  onCategories: (chosen: Set<string>) => void;
  /** What picking a payee fills in, kept on this phone. */
  autofill: Autofill;
  onAutofill: (a: Autofill) => void;
  /** A transaction not uploaded yet deleted, or an edit refused with its reason. */
  onChange: (change: Change) => void;
  onPayeeMode: SetPayeeMode;
  onSettings: () => void;
  /** Goes up when the tab is tapped again: the list scrolls back to the top. */
  reselect: number;
  /** Where Activity was left in each budget, kept by the app for the session: how far down, and how many older rows were read. */
  places: Map<string, { top: number; count: number }>;
  /** The Install App row of the bar's "…" menu, when this phone can install the app. */
  installItem?: MenuItem;
}) {
  const [choosing, setChoosing] = useState(false);
  const [editingPayees, setEditingPayees] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [editing, setEditing] = useState<Transaction | Scheduled | null>(null);
  const edit = (t: Transaction) => setEditing(t);
  const loadFailed = !view.loaded && view.status.kind === 'error';
  const { unsent: queue, sent, currency } = view;
  const hideAmounts = useHideAmounts();
  const place = places.get(view.path);
  const list = useActivityList(view, olderRows, search, categories, place?.count);
  const { query, only, dates, suggest, found } = list;
  const unclearedCount = view.uncleared.length;
  const reviewCount = view.review.length;
  const [choosingDates, setChoosingDates] = useState(false);

  // The tab comes back where it was left, with the rows that were read to get there; tapped again, it goes to the top.
  // Not useKeptScroll, which keeps where the list really is: this opens before the budget is read, with nothing to scroll
  // to yet, and left then, it still knows its place.
  const page = useRef<HTMLElement>(null);
  const kept = useRef({ top: place?.top ?? 0, count: list.olderCount });
  kept.current.count = list.olderCount;
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    el.scrollTop = kept.current.top;
    const keep = () => {
      kept.current.top = el.scrollTop;
    };
    el.addEventListener('scroll', keep, { passive: true });
    return () => {
      el.removeEventListener('scroll', keep);
      places.set(view.path, { ...kept.current });
    };
  }, []);
  useTappedAgain(reselect, () =>
    page.current?.scrollTo({
      top: 0,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    }),
  );

  const money = useMemo(() => (n: number) => currency.format(n || 0), [currency]);
  const onEdit = useRef(edit);
  onEdit.current = edit;
  const openRow = useMemo(() => (t: Transaction) => onEdit.current(t), []);
  // A day is drawn again only when its rows change, so its rows' menus reach today's date and onChange through a ref.
  const { settings } = useDevice();
  const forMenu = useRef({ today: view.today, onChange, settings });
  forMenu.current = { today: view.today, onChange, settings };
  const rowMenu = useMemo<RowMenu>(
    () => ({
      menuFor: (t) => transactionMenu(t, forMenu.current.today, (c) => forMenu.current.onChange(c)),
      haptic: () => {
        if (forMenu.current.settings.prefs.get().haptics) tap();
      },
    }),
    [],
  );
  const empty = queue.length === 0 && sent.length === 0 && list.empty && view.scheduled.length === 0;
  const editPayeesItem: MenuItem = {
    label: 'Edit Payees',
    detail: 'Rename, combine, hide',
    icon: menuIcon('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0'),
    onSelect: () => setEditingPayees(true),
  };
  const exportItem: MenuItem = {
    label: 'Export',
    detail: 'CSV or QIF',
    icon: menuIcon('M12 3v12M7 8l5-5 5 5M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6'),
    onSelect: () => setExporting(true),
  };
  const menu: MenuItem[][] = installItem
    ? [[editPayeesItem, exportItem], [installItem], [hideAmountsItem(hideAmounts), settingsItem(onSettings)]]
    : [[editPayeesItem, exportItem, hideAmountsItem(hideAmounts), settingsItem(onSettings)]];
  return (
    <>
      <ios-nav-stack className="tab-stack">
        <div slot="trailing">
          <BarActions groups={menu} />
        </div>
        <div slot="caption" className="nav-caption" role="status">
          <SyncStatus status={view.status} waiting={view.waiting} notSent={view.notSent} />
        </div>
        <ios-page ref={page} heading="Activity">
          <div className="ios-page-body activity">
            {/* Before the budget is read there is nothing to list yet, which is not "nothing to show". */}
            {!view.loaded && (loadFailed ? <OpenProblemCard problem={view.status.problem} /> : <PendingRows />)}
            {view.loaded && queue.length > 0 && (
              <section className="ios-section">
                <h3 className="ios-section-header">Waiting to sync</h3>
                <div className="ios-group">
                  {queue.map((t) => (
                    <ActivityRow key={t.id} t={t} currency={currency} onDelete={() => onChange({ remove: t.id })} />
                  ))}
                </div>
              </section>
            )}
            {/* As YNAB's iPhone app heads its list: what waits for review, and the uncleared, each a tap from a list of its own. */}
            {view.loaded && !only && (reviewCount > 0 || unclearedCount > 0) && (
              <section className="ios-section activity-head">
                <div className="ios-group">
                  {reviewCount > 0 && (
                    <button type="button" className="ios-row" onClick={() => list.narrow('review')}>
                      <span className="ios-row-label grow">
                        <b className="activity-count">{reviewCount}</b>{' '}
                        {reviewCount === 1 ? 'transaction' : 'transactions'} to review
                      </span>
                      <span className="activity-review">Review</span>
                    </button>
                  )}
                  {unclearedCount > 0 && (
                    <button type="button" className="ios-row" onClick={() => list.narrow('uncleared')}>
                      <span className="ios-row-label grow">
                        Show <b className="activity-count">{unclearedCount}</b> uncleared{' '}
                        {unclearedCount === 1 ? 'transaction' : 'transactions'}
                      </span>
                      <span className="chev rtl-mirror" aria-hidden="true">
                        ›
                      </span>
                    </button>
                  )}
                </div>
              </section>
            )}
            {view.loaded && (
              <ScheduledSection
                items={view.scheduled}
                currency={currency}
                money={money}
                today={view.today}
                showAccount
                onOpen={setEditing}
              />
            )}
            {!list.empty && (
              <div className="spend-tools">
                <SearchBox
                  value={query}
                  label="Search transactions"
                  onInput={list.search}
                  onFocus={suggest.focus}
                  onBlur={suggest.blur}
                />
                {(suggest.focused || query.trim() || dates.range) && (
                  <DatesButton dates={dates} onOpen={() => setChoosingDates(true)} />
                )}
                <button
                  type="button"
                  className={`spend-filter ${categories.size ? 'on' : ''}`}
                  aria-haspopup="dialog"
                  onClick={() => setChoosing(true)}
                >
                  {filterLabel(categories)}
                  <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                    <path
                      d="M7 10l5 5 5-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
                {only && (
                  <button
                    type="button"
                    className="spend-filter on"
                    aria-pressed="true"
                    onClick={() => list.narrow(null)}
                  >
                    {ONLY[only]}
                  </button>
                )}
              </div>
            )}
            <SearchSuggestions suggestions={suggest.suggestions} onPick={suggest.pick} />
            {found && (
              <SearchSummary
                found={found}
                query={query}
                money={money}
                narrowed={categories.size || only ? list.matches : undefined}
              />
            )}
            {list.days.map((d, i) => (
              <DaySection
                key={d.date}
                path={view.path}
                early={i < EARLY}
                items={d.items}
                heading={dayHeading(d.date, view.today, currency.dates)}
                month={d.month && monthHeading(d.month, currency.dates)}
                currency={currency}
                money={money}
                onEdit={openRow}
                rowMenu={rowMenu}
              />
            ))}
            {!list.empty && (
              <MorePages
                more={list.more}
                onMore={list.readMore}
                shown={list.reached}
                end={list.matches ? (list.filtering ? 'No more matches' : 'No older transactions') : undefined}
              />
            )}
            {!list.empty && list.filtering && list.matches === 0 && !list.more && (
              <div className="ios-empty">
                <strong>No matches</strong>
                Nothing found in any account.
              </div>
            )}
            {view.loaded && empty && (
              <div className="ios-empty">
                <strong>Nothing to show</strong>
                Transactions from your budget and ones you add on this phone show up here.
              </div>
            )}
          </div>
        </ios-page>
      </ios-nav-stack>
      {/* As on Budget: nothing is added before the budget is read. */}
      {view.loaded && <AddTransaction />}
      {editing && <TransactionSheet editing={editing} onClose={() => setEditing(null)} />}
      {exporting && (
        <ExportSheet
          exporter={exporter}
          view={
            query.trim() || dates.range
              ? { register: 'all', name: 'All Accounts', query, months: dates.range ?? undefined }
              : undefined
          }
          onClose={() => setExporting(false)}
        />
      )}
      {editingPayees && (
        <EditPayeesSheet
          payees={view.payees}
          hidden={view.hiddenPayees}
          categories={view.categories}
          autofill={autofill}
          onAutofill={onAutofill}
          onChange={onChange}
          onMode={onPayeeMode}
          onClose={() => setEditingPayees(false)}
        />
      )}
      {choosingDates && (
        <RegisterDatesSheet dates={dates} dateLocale={currency.dates} onClose={() => setChoosingDates(false)} />
      )}
      {choosing && (
        <CategoryFilterSheet
          categories={[...view.categories, ...view.hiddenCategories]}
          chosen={categories}
          onChoose={onCategories}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  );
}
