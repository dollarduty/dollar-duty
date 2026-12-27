// The pages Reports pushes for desktop's reports: the report itself, Spending with the row opened in it, and the filters.
import type { BudgetView } from '../../../engine/budget/session';
import { excludeRow, includeAll, type ReportKind } from '../../../engine/budget/reports';
import { useOpenBudget } from '../../context';
import { shareFiles } from '../../kit';
import { DatesPage } from '../../sheets/entry/month-range';
import { type FilterPage, filterLists, ListFilterPage, ReportPage } from './desktop-report';
import { ReportOverview } from './report-overview';
import { RangeBar, rangeWords, SpendingReportPage, SpendingRowPage } from './spending-page';
import type { Reports } from './use-reports';

/** Each desktop report's title on the phone, in iOS's title case (REPORT_NAMES keeps desktop's, for the CSV's name). */
export const REPORT_TITLES: Record<ReportKind, string> = {
  'spending-by-category': 'Spending by Category',
  'spending-by-payee': 'Spending by Payee',
  'spending-trends': 'Spending Trends',
  'income-expense': 'Income vs. Expense',
  'net-worth': 'Net Worth',
  'balance-over-time': 'Balance Over Time',
};

type PushedPage = 'desktop' | 'spend' | 'spend-row' | FilterPage;

interface PageProps {
  view: BudgetView;
  reports: Reports;
  push: (page: PushedPage) => void;
}

export function DesktopReportPage({ view, reports, push }: PageProps) {
  const budget = useOpenBudget();
  const { kind, report, choices, filter, setFilter, presets } = reports;
  const money = (n: number) => view.currency.format(n);
  if (!choices || !filter || !report) return null;
  return (
    <ios-page heading={REPORT_TITLES[kind]}>
      <ReportPage
        kind={kind}
        report={report}
        choices={choices}
        filter={filter}
        presets={presets}
        dates={view.currency.dates}
        money={money}
        onFilter={push}
        onExport={() => void shareFiles([budget.exportReport(report)])}
        head={
          kind === 'net-worth' || kind === 'income-expense' ? (
            <>
              <RangeBar
                filter={filter}
                presets={presets}
                months={choices.months}
                title={rangeWords(filter.from, filter.to, view.currency.dates)}
                onRange={(r) => setFilter({ ...filter, ...r })}
                onDates={() => push('dates')}
              />
              <ReportOverview report={report} currency={view.currency} current={view.today.slice(0, 7)} />
            </>
          ) : undefined
        }
      />
    </ios-page>
  );
}

interface SpendingProps extends PageProps {
  /** A row is opened over it. */
  row: boolean;
  /** Goes back, then does `then` once the page is gone. */
  leave: (then: () => void) => void;
}

export function SpendingPages({ view, reports, push, leave, row }: SpendingProps) {
  const budget = useOpenBudget();
  const {
    choices,
    presets,
    by,
    setBy,
    setVs,
    inside,
    setInside,
    setRowKey,
    spendFilter,
    setSpendFilter,
    spendingKind,
    spending,
    pickedRow,
  } = reports;
  if (!choices || !spendFilter || !spending) return null;
  return (
    <>
      <ios-page heading="Spending Breakdown">
        <SpendingReportPage
          view={view}
          choices={choices}
          filter={spendFilter}
          presets={presets}
          months={choices.months}
          data={spending}
          by={by}
          inside={spending.inside ? (inside?.label ?? null) : null}
          onUp={() => setInside(null)}
          onRange={(r) => setSpendFilter({ ...spendFilter, ...r })}
          onFilter={push}
          onBy={(b) => {
            setBy(b);
            setInside(null);
          }}
          onCompare={setVs}
          onRow={(f) => {
            setRowKey(f.row.key);
            push('spend-row');
          }}
          onInclude={() => setSpendFilter(includeAll(spendFilter))}
          onExport={() => {
            const shown = budget.report(spendingKind, spendFilter);
            if (shown) void shareFiles([budget.exportReport(shown)]);
          }}
        />
      </ios-page>
      {row && pickedRow && (
        <ios-page heading={pickedRow.row.label}>
          <SpendingRowPage
            view={view}
            data={spending}
            figure={pickedRow}
            onGroup={
              by === 'group' && !inside && pickedRow.row.children.length
                ? () => {
                    // Back to Spending, listing the group's categories, with All groups above them.
                    leave(() => setInside({ key: pickedRow.row.key, label: pickedRow.row.label }));
                  }
                : undefined
            }
            onExclude={() => leave(() => setSpendFilter(excludeRow(spendFilter, pickedRow.row, by, choices)))}
          />
        </ios-page>
      )}
    </>
  );
}

const FILTER_HEADINGS: Record<FilterPage, string> = {
  dates: 'Dates',
  accounts: 'Accounts',
  categories: 'Categories',
  payees: 'Payees',
};

export function FilterPages({ view, reports, page }: { view: BudgetView; reports: Reports; page: FilterPage }) {
  const { kind, choices, presets, filter, setFilter } = reports;
  if (!choices || !filter) return null;
  const lists = page === 'dates' ? null : filterLists(page, choices, filter, kind);
  return (
    <ios-page heading={FILTER_HEADINGS[page]}>
      {page === 'dates' ? (
        <DatesPage
          range={filter}
          months={choices.months}
          presets={presets}
          dates={view.currency.dates}
          onRange={(r) => setFilter({ ...filter, ...r })}
        />
      ) : (
        lists && (
          <ListFilterPage list={page} all={lists.all} groups={lists.groups} filter={filter} onFilter={setFilter} />
        )
      )}
    </ios-page>
  );
}
