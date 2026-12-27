import { useEffect, useRef, useState } from 'react';
import type { BudgetView, Saved } from '../../../engine/budget/session';
import type { Change } from '../../../engine/budget/changes';
import { chosenView } from '../../../engine/budget/plan';
import { useBudget, useDevice, useOpenBudget, useUiMemory } from '../../context';
import { useMoneyWords } from '../../context/hide-amounts';
import { keepMonth, lastMonth } from '../../context/kept-month';
import { problemWords } from '../../../engine/words/problem';
import { AddTransaction } from '../../sheets/entry/add-transaction';
import { BarActions, type MenuItem, SearchBox, settingsItem, useKeptScroll } from '../../kit';
import { BudgetPickerSheet } from '../../sheets/pickers/budget-picker';
import { BudgetBar } from './budget-bar';
import { FilterSheet } from './budget-chrome';
import { budgetMenu } from './budget-menu';
import { chooseMonth, FILTERS } from './budget-view';
import { ChooseDevice } from './choose-device';
import { EditCategoriesSheet } from './edit-categories-sheet';
import { askHide } from './edit-list';
import { blankMonth, FirstOpen } from './first-open';
import { useMonthSwipe, usePullToRefresh } from './gestures';
import { HistorySheet } from './history-sheet';
import { ImportNote } from './import-note';
import { LoadError } from './load-error';
import { currentMonth } from './months';
import { OfflineNotice, saysOffline } from './offline-notice';
import { OpenSheet } from './open-sheet';
import { BudgetPager } from './pager';
import type { PlanSheet } from './plan-sheet';
import { isQuiet } from './sync-status';
import { useOpening } from './use-opening';
import { useTabChoices } from './use-tab-choices';
import { WaitingList } from './waiting-list';

/** No groups shut, while a search shows what it finds inside them. */
const NO_GROUPS: Set<string> = new Set();

/**
 * The Budget tab: its bar with Edit, the filter and the "…" menu, the month's categories with their amounts, the number
 * pad that edits one, the sheets that write a note or move money, and the "+ Transaction" button. It pulls down to
 * sync and pages sideways through the months.
 *
 * `view` is the open budget, and `onChange` takes each budgeted amount, move of money or note it makes. The bar has no
 * sync button: the list pulls down to sync. The "…" menu opens Recent Moves here and asks the app for its Settings
 * through `onSettings`.
 */
export function BudgetTab({
  view,
  onChange,
  onSettings,
  installItem,
  offline,
}: {
  view: BudgetView;
  onChange: (change: Change) => Saved | undefined;
  onSettings: () => void;
  /** The Install App row of the bar's "…" menu, when this phone can install the app. */
  installItem?: MenuItem;
  /** The app opened without Dropbox and nobody has closed the notice saying so. */
  offline?: { close: () => void } | null;
}) {
  const { settings } = useDevice();
  const [sheet, setSheet] = useState<PlanSheet | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [editingCategories, setEditingCategories] = useState(false);
  const choices = useTabChoices();
  const { prefs, changePrefs, collapsed, toggleGroup } = choices;
  const [showViews, setShowViews] = useState(false);
  // The categories' search: the same words and matching as desktop's Budget page search (engine/budget/view/category-search.ts).
  const [search, setSearch] = useState('');
  const searchOpen = search.trim() !== '';
  const clearSearch = () => setSearch('');
  const [showBudgets, setShowBudgets] = useState(false);
  const months = view.months;
  const memory = useUiMemory();
  const [pickedMonth, pick] = useState(() => lastMonth(memory, settings, view.path));
  const setMonth = (m: string) => {
    memory.pickedMonth.set(view.path, m);
    pick(m);
  };
  // Kept past closing the app, so the next open is on the month last used.
  useEffect(
    () => keepMonth(settings, view.path, pickedMonth, currentMonth(view.today)),
    [settings, view.path, view.today, pickedMonth],
  );
  // This month, or the latest month before it, unless one was picked.
  const month = chooseMonth(months, pickedMonth, currentMonth(view.today));
  const ready = Boolean(view.loaded && month);
  const scroller = useRef<HTMLDivElement>(null);
  useMonthSwipe(scroller, ready, { month, months }, setMonth);
  const budget = useOpenBudget();
  const budgets = useBudget();
  usePullToRefresh(scroller, ready, budget.sync);
  // Back from another tab, the list is where it was left.
  useKeptScroll(scroller, memory.scrollPlace, ready ? `${view.path}|budget` : null);
  // The list's scroller starts right under the bar, whatever its height (text size, safe area).
  // The border box is watched: the safe area is the bar's padding, so a turn changes it and not the content box.
  const plan = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const set = () => plan.current?.style.setProperty('--appbar-h', `${el.getBoundingClientRect().height}px`);
    set();
    const observer = new ResizeObserver(set);
    observer.observe(el, { box: 'border-box' });
    return () => observer.disconnect();
  }, [ready]);

  const always = [...(installItem ? [[installItem]] : []), [settingsItem(onSettings)]];
  const menu = ready
    ? budgetMenu(view, month, choices, {
        undo: budget.undoOrRedo,
        showHistory: () => setShowHistory(true),
        showBudgets: () => setShowBudgets(true),
        onSettings,
        installItem,
      })
    : always;
  const moneyWords = useMoneyWords(view.currency.format);
  const asksHide = (change: Change) => (month ? askHide(view, month, change, moneyWords) : null);
  const { status } = view;
  const { pending, firstOpen, shownMonth, outline, arriving } = useOpening(view, month, pickedMonth);
  // Only a problem the person must act on is a banner; one the next sync fixes is a quiet line under the month.
  const warning = (status.kind === 'error' || status.kind === 'waiting') && !isQuiet(status.problem) && (
    <div className="banner warn" role="alert">
      {problemWords(status.problem)}
    </div>
  );
  return (
    <>
      <div className="plan" ref={plan}>
        {shownMonth ? (
          <BudgetBar
            ref={bar}
            view={view}
            month={shownMonth}
            months={pending ? [pending.summary] : firstOpen ? [] : months}
            dates={(pending ?? view).currency.dates}
            filtered={
              prefs.filter !== 'all' &&
              (FILTERS.some((f) => f.id === prefs.filter) || !!chosenView(prefs.filter, view.customViews?.views ?? []))
            }
            onEdit={() => setEditingCategories(true)}
            onFilter={() => setShowViews(true)}
            onMonth={setMonth}
            actions={<BarActions groups={menu} />}
          />
        ) : (
          <header className="appbar">
            <div>
              <h2>Budget</h2>
              <div className="muted small">{view.name}</div>
            </div>
            <div className="appbar-actions">
              <BarActions groups={always} />
            </div>
          </header>
        )}
        {month && (
          <FilterSheet
            open={showViews}
            filter={prefs.filter}
            targets={Object.keys(view.targets ?? {}).length > 0}
            custom={view.customViews}
            onPick={(filter) => {
              changePrefs({ filter });
              setShowViews(false);
            }}
            onClose={() => setShowViews(false)}
          />
        )}
        {view.loaded && month ? (
          // The list scrolls under a fixed bar, so pulling it down (to refresh) leaves the bar in place.
          <div
            className={`tab-scroller${arriving ? ' figures-arrive' : ''}`}
            ref={scroller}
            data-scroll-indicator-below=".budget-page:not([inert]) .atb"
          >
            {offline && saysOffline(status) && <OfflineNotice status={status} onClose={offline.close} />}
            {warning}
            <ImportNote key={view.path} path={view.path} currency={view.currency} />
            {/* The field itself sticks under the bar while its own place in the list keeps the scroll timeline that fades it. */}
            <div className="budget-search-exit" aria-hidden="true" />
            {/* biome-ignore lint/a11y/noStaticElementInteractions: Escape in the search field clears it, as desktop's search does */}
            <div
              className="budget-search"
              onKeyDown={(e) => {
                if (e.key === 'Escape' && search !== '') {
                  e.preventDefault();
                  clearSearch();
                }
              }}
            >
              <SearchBox value={search} label="Search categories" onInput={setSearch} />
            </div>
            <BudgetPager
              prefs={prefs}
              // A search shows what it finds inside a shut group too; the groups stay shut for after it is cleared.
              collapsed={searchOpen ? NO_GROUPS : collapsed}
              onToggle={toggleGroup}
              view={view}
              month={month}
              search={search}
              onClearSearch={clearSearch}
              onChange={onChange}
              onSheet={setSheet}
              onShowMonth={setMonth}
            />
          </div>
        ) : !view.loaded &&
          (status.problem?.kind === 'unreadable' || status.problem?.kind === 'unsupported-browser') ? (
          // The budget's own files could not be read, not Dropbox: desktop offers its latest backup. Any other failed
          // sync (a network or Dropbox error, a bug) is no reason to roll a healthy budget back to a backup; an old
          // browser without Web Locks says how to update instead.
          <LoadError budget={budget} problem={status.problem} />
        ) : status.problem?.kind === 'choose-device' ? (
          <ChooseDevice devices={status.problem.devices} budget={budget} />
        ) : pending ? (
          <>
            <WaitingList
              prefs={prefs}
              collapsed={collapsed}
              view={{ ...pending, months: [pending.summary], today: view.today, accounts: [] }}
              month={pending.month}
            />
            <p className="pending-said" role="status">
              Loading your budget…
            </p>
          </>
        ) : firstOpen ? (
          <FirstOpen
            status={status}
            onRetry={budget.sync}
            list={
              outline && (
                // The budget's own rows, from its full file.
                <WaitingList
                  className="first-open-outline"
                  prefs={prefs}
                  collapsed={collapsed}
                  view={{
                    months: [blankMonth(shownMonth ?? currentMonth(view.today), outline.categories)],
                    categories: outline.categories,
                    hiddenCategories: outline.hiddenCategories,
                    currency: view.currency,
                    today: view.today,
                    rules: outline.rules,
                    accounts: [],
                  }}
                  month={shownMonth ?? currentMonth(view.today)}
                />
              )
            }
          />
        ) : (
          <div className="card muted center" role={status.kind === 'error' ? 'alert' : undefined}>
            {status.kind === 'error' ? 'Could not load your budget yet.' : 'Syncing to load your budget…'}
            {status.kind === 'error' && status.problem?.kind === 'failed' && <p>{problemWords(status.problem)}</p>}
          </div>
        )}
      </div>
      {view.loaded && <AddTransaction />}
      {showBudgets && (
        <BudgetPickerSheet
          current={view.path}
          onClose={() => setShowBudgets(false)}
          onPick={(path) => {
            setShowBudgets(false);
            void budgets.open(path);
          }}
        />
      )}
      {showHistory && (
        <HistorySheet
          history={view.history}
          dates={view.currency.dates}
          onToggle={budget.undoOrRedo}
          onClose={() => setShowHistory(false)}
        />
      )}
      {editingCategories && (
        <EditCategoriesSheet
          groups={view.groups}
          hidden={view.hiddenCategories}
          asksHide={asksHide}
          onChange={onChange}
          onClose={() => setEditingCategories(false)}
        />
      )}
      <OpenSheet
        sheet={sheet}
        view={view}
        hidden={prefs.hideAmounts}
        asksHide={asksHide}
        onChange={onChange}
        onSheet={setSheet}
      />
    </>
  );
}
