// The Reports tab: a navigation stack, like Accounts. The first page lists the reports in one list: where a
// month's money went by master category, one category's budgeted against spent over the last year, and desktop's five
// reports with their filters and Export.... Tapping one pushes it, and it swipes back. Read-only: nothing here changes
// the budget.
import { useEffect, useRef, useState } from 'react';
import type { BudgetView } from '../../../engine/budget/session';
import { noTransactions, REPORTS_EMPTY } from '../../../engine/words/reports';
import { useHideAmounts } from '../../context/hide-amounts';
import { BarActions, hideAmountsItem, type IosNavStack, type MenuItem, settingsItem, useElementEvent } from '../../kit';
import { AddTransaction } from '../../sheets/entry/add-transaction';
import { OpenProblemCard } from '../../sheets/entry/open-problem';
import { SyncStatus } from '../../sheets/entry/sync-status';
import { CategoryList } from '../../sheets/pickers/category-picker';
import type { FilterPage } from './desktop-report';
import { SpendingPage, TrendPage } from './group-spending';
import { AgePage } from './report-overview';
import { type OpenReport, ReportsList } from './reports-list';
import { DesktopReportPage, FilterPages, SpendingPages } from './reports-pages';
import { useReports } from './use-reports';

type Page = 'age' | 'spending' | 'trend' | 'category' | 'desktop' | 'spend' | 'spend-row' | FilterPage;

/**
 * The whole tab. When `reselect` goes up, the tab was tapped again, and the open page goes back.
 */
export function ReportsTab({
  view,
  reselect,
  onSettings,
  installItem,
}: {
  view: BudgetView;
  reselect: number;
  onSettings: () => void;
  installItem?: MenuItem;
}) {
  const nav = useRef<IosNavStack>(null);
  const [pages, setPages] = useState<Page[]>([]);
  // What a row's page changes on its way out waits for the page to be gone: a change that takes the row off the report
  // would take its page away in the middle of going back, and the page would come back with the row.
  const leaving = useRef<(() => void) | null>(null);
  useElementEvent(nav, 'pop', () => {
    setPages((p) => p.slice(0, -1));
    leaving.current?.();
    leaving.current = null;
  });
  const leave = (then: () => void) => {
    leaving.current = then;
    nav.current?.pop();
  };
  const push = (page: Page) => setPages((p) => [...p, page]);
  const seen = useRef(reselect);
  useEffect(() => {
    if (reselect === seen.current) return;
    seen.current = reselect;
    nav.current?.pop();
  }, [reselect]);

  const reports = useReports(view);
  const { month, category, setCategory, choices, setKind, setInside, setBy } = reports;
  const money = (n: number) => view.currency.format(n);
  const hideAmounts = useHideAmounts();
  const filterPage = pages.find(
    (p): p is FilterPage => p === 'dates' || p === 'accounts' || p === 'categories' || p === 'payees',
  );
  const open: OpenReport = {
    page: push,
    desktop: (kind) => {
      setKind(kind);
      push('desktop');
    },
    spending: (shown) => {
      reports.setSpendFilter({ from: shown, to: shown, accounts: null, categories: null, payees: null });
      setKind('spending-by-category');
      setBy('category');
      setInside(null);
      push('spend');
    },
  };

  // Before the budget is read the list of reports is known, but none can open yet: every name shows, dimmed (pending.css).
  const pending = !view.loaded;
  const empty = !pending && noTransactions(view);
  const loadFailed = pending && view.status.kind === 'error';
  return (
    <>
      <ios-nav-stack ref={nav} className="tab-stack">
        <div slot="trailing">
          <BarActions
            groups={
              installItem
                ? [[installItem], [hideAmountsItem(hideAmounts), settingsItem(onSettings)]]
                : [[hideAmountsItem(hideAmounts), settingsItem(onSettings)]]
            }
          />
        </div>
        <div slot="caption" className="nav-caption" role="status">
          <SyncStatus status={view.status} waiting={view.waiting} notSent={view.notSent} />
        </div>
        <ios-page heading="Reports">
          {loadFailed ? (
            <div className="ios-page-body">
              <OpenProblemCard problem={view.status.problem} />
            </div>
          ) : (
            <>
              {pending && (
                <p className="pending-said" role="status">
                  Loading your budget…
                </p>
              )}
              <div className={`ios-page-body${pending ? ' reports-pending' : ''}`} inert={pending}>
                {pending && (
                  // Names only: a figure read from half the budget would be wrong.
                  <div className="reflect-feed">
                    {['Spending Breakdown', 'Income vs. Expense', 'Net Worth'].map((name) => (
                      <div key={name} className="reflect-card">
                        <span className="reflect-head">{name}</span>
                      </div>
                    ))}
                  </div>
                )}
                {empty ? (
                  <div className="ios-empty">{REPORTS_EMPTY}</div>
                ) : (
                  <ReportsList view={view} choices={choices} pending={pending} open={open} />
                )}
              </div>
            </>
          )}
        </ios-page>
        {pages.includes('age') && (
          <ios-page heading="Age of Money">
            <AgePage
              ages={view.months.map((m) => ({ month: m.month, days: m.ageOfMoney ?? null }))}
              current={view.today.slice(0, 7)}
              dates={view.currency.dates}
            />
          </ios-page>
        )}
        {pages.includes('spending') && (
          <ios-page heading="Spending by Group">
            <SpendingPage view={view} month={reports.shown} onMonth={reports.setShown} money={money} />
          </ios-page>
        )}
        {pages.includes('trend') && (
          <ios-page heading="Budgeted vs. Spent">
            <TrendPage
              view={view}
              month={month}
              category={category}
              money={money}
              onCategory={() => push('category')}
            />
          </ios-page>
        )}
        {pages.includes('desktop') && <DesktopReportPage view={view} reports={reports} push={push} />}
        {pages.includes('spend') && (
          <SpendingPages view={view} reports={reports} push={push} leave={leave} row={pages.includes('spend-row')} />
        )}
        {filterPage && <FilterPages view={view} reports={reports} page={filterPage} />}
        {pages.includes('category') && (
          <ios-page heading="Category">
            <CategoryList
              categories={view.categories}
              currency={view.currency}
              balances={view.months.find((m) => m.month === month)?.categories ?? {}}
              incomeFirst={false}
              budgetOnly
              selected={category?.id}
              onPick={(c) => {
                setCategory(c);
                nav.current?.pop();
              }}
            />
          </ios-page>
        )}
      </ios-nav-stack>
      {/* As on Budget: nothing is added before the budget is read. */}
      {!pending && <AddTransaction />}
    </>
  );
}
