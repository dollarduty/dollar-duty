// Desktop's five reports in the Reports tab: a report's filters, its table (a row per category, payee or account, a
// column per month, then the average and total), and Export..., which hands on the CSV file desktop writes.
import { type ReactNode, useLayoutEffect, useRef } from 'react';
import {
  type FilterList,
  listLabel,
  payeeItems,
  type Report,
  type ReportChoices,
  type ReportFilter,
  type ReportKind,
  type ReportRow,
  shows,
  toggleAll,
  toggleShown,
} from '../../../engine/budget/reports';
import { Check, Section } from '../../kit';
import type { DatePreset } from '../../sheets/entry/month-range';
import { formatShortMonth } from '../../sheets/entry/month-range';
import { reportNotes } from '../../../engine/words/reports';
import { Chevron } from './chevron';
import { datesLabel, reportAccounts } from './report-filters';

export type FilterPage = 'dates' | 'accounts' | 'categories' | 'payees';

/** A hidden category's name as desktop shows it: "OldMaster ` Name ` id" is "Name". */
const shownLabel = (row: ReportRow) => {
  if (row.master !== 'Hidden Categories') return row.label;
  const p = row.label.split('`');
  return p.length >= 2 ? p[1].trim() : row.label;
};

export function ReportPage({
  kind,
  report,
  choices,
  filter,
  presets,
  dates,
  money,
  onFilter,
  onExport,
  head,
}: {
  kind: ReportKind;
  report: Report;
  choices: ReportChoices;
  filter: ReportFilter;
  presets: DatePreset[];
  dates: string;
  money: (n: number) => string;
  onFilter: (page: FilterPage) => void;
  onExport: () => void;
  /** What heads the page above its filters: Reflect's range and chart, for the reports that have one. */
  head?: ReactNode;
}) {
  const filterRow = (page: FilterPage, label: string, value: string) => (
    <button type="button" className="ios-row" onClick={() => onFilter(page)}>
      <span className="ios-row-label grow">{label}</span>
      <span className="ios-row-value">{value}</span>
      <Chevron />
    </button>
  );
  return (
    <div className="ios-page-body">
      {head}
      <Section title={head ? 'Filters' : undefined}>
        {filterRow('dates', 'Dates', datesLabel(filter, presets, dates))}
        {filterRow('accounts', 'Accounts', filterLabel('accounts', filter, choices, kind))}
        {kind !== 'net-worth' &&
          filterRow('categories', 'Categories', filterLabel('categories', filter, choices, kind))}
        {kind !== 'net-worth' && filterRow('payees', 'Payees', filterLabel('payees', filter, choices, kind))}
      </Section>
      {report.months.length === 0 ? (
        <p className="ios-footnote">No months are chosen.</p>
      ) : (
        <ReportTable report={report} dates={dates} money={money} />
      )}
      {report.months.length > 0 &&
        reportNotes(report).map((note, i) => (
          <p key={i} className="ios-footnote report-note">
            {note.map((part, k) =>
              typeof part === 'string' ? (
                part
              ) : (
                <span key={k} className="money">
                  {money(part.amount)}
                </span>
              ),
            )}
          </p>
        ))}
      <Section>
        <button type="button" className="ios-row tinted" onClick={onExport}>
          <span className="ios-row-label grow">Export…</span>
        </button>
      </Section>
    </div>
  );
}

/**
 * The report's rows as desktop's grid shows them; Net Worth adds its totals of what is owned and owed. It opens
 * scrolled to its end, the latest months and the totals, which a phone's width can't show beside the first months.
 */
function ReportTable({ report, dates, money }: { report: Report; dates: string; money: (n: number) => string }) {
  const wrap = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (wrap.current) wrap.current.scrollLeft = wrap.current.scrollWidth;
  }, [report.kind, report.months.length]);
  const totals = report.columns.includes('Total');
  const rows: ReportRow[] = report.rows.flatMap((r) => [r, ...r.children]);
  if (report.kind === 'net-worth' && report.assets && report.liabilities) {
    const sum = (label: string, values: number[]): ReportRow => ({
      label,
      master: null,
      values,
      average: 0,
      total: 0,
      kind: 'summary',
      exported: false,
      labelOnly: false,
      children: [],
    });
    rows.unshift(sum('Total Assets', report.assets), sum('Total Liabilities', report.liabilities));
  }
  const first = report.kind === 'spending-by-payee' ? 'Payee' : report.kind === 'net-worth' ? 'Account' : 'Category';
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a table wider than the phone scrolls sideways, so the keyboard must reach it
    <section className="report-table-wrap" ref={wrap} tabIndex={0} aria-label="Report table">
      <table className="report-table">
        <thead>
          <tr>
            <th scope="col">{first}</th>
            {report.months.map((m) => (
              <th scope="col" key={m}>
                {formatShortMonth(m, dates)}
              </th>
            ))}
            {totals && <th scope="col">Average</th>}
            {totals && <th scope="col">Total</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={`${i}-${r.label}`} className={`report-row-${r.kind}`}>
              <th scope="row">{shownLabel(r)}</th>
              {report.months.map((m, k) => (
                <td key={m}>{r.labelOnly ? '' : <span className="money">{money(r.values[k])}</span>}</td>
              ))}
              {totals && <td>{r.labelOnly ? '' : <span className="money">{money(r.average)}</span>}</td>}
              {totals && <td>{r.labelOnly ? '' : <span className="money">{money(r.total)}</span>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** A list filter (accounts, categories or payees): everything, everything but the items unchecked, or the items checked. */
export function ListFilterPage({
  list,
  all,
  groups,
  filter,
  onFilter,
}: {
  list: FilterList;
  all: string;
  groups: { name?: string; items: { id: string; name: string }[] }[];
  filter: ReportFilter;
  onFilter: (filter: ReportFilter) => void;
}) {
  const every = groups.flatMap((g) => g.items.map((i) => i.id));
  const on = (id: string) => shows(filter, list, id);
  const isAll = !filter[list] && every.every(on);
  return (
    <div className="ios-page-body">
      <Section>
        {/* biome-ignore lint/a11y/useSemanticElements: an iOS checkmark row, not a checkbox input */}
        <button
          type="button"
          className="ios-row"
          role="checkbox"
          aria-checked={isAll}
          onClick={() => onFilter(toggleAll(filter, list, isAll))}
        >
          <span className="ios-row-label grow">{all}</span>
          {isAll && <Check />}
        </button>
      </Section>
      {groups.map((g) => (
        <Section key={g.name ?? ''} title={g.name}>
          {g.items.map((item) => (
            // biome-ignore lint/a11y/useSemanticElements: an iOS checkmark row, not a checkbox input
            <button
              type="button"
              key={item.id}
              className="ios-row"
              role="checkbox"
              aria-checked={on(item.id)}
              onClick={() => onFilter(toggleShown(filter, list, item.id, every))}
            >
              <span className="ios-row-label grow">{item.name}</span>
              {on(item.id) && <Check />}
            </button>
          ))}
        </Section>
      ))}
    </div>
  );
}

/** The list filter page for `page`: its items, from the report's choices. */
export function filterLists(
  page: FilterList,
  choices: ReportChoices,
  filter: ReportFilter,
  kind: ReportKind,
): { all: string; groups: { name?: string; items: { id: string; name: string }[] }[] } {
  if (page === 'accounts')
    return {
      all: kind === 'net-worth' ? 'All Accounts' : 'Budget Accounts',
      groups: [{ items: reportAccounts(choices, kind) }],
    };
  if (page === 'categories')
    return { all: 'All Categories', groups: choices.groups.map((g) => ({ name: g.name, items: g.categories })) };
  return { all: 'All Payees', groups: [{ items: payeeItems(choices, filter) }] };
}

/** What a list filter's row says, in the desktop's words. */
export function filterLabel(page: FilterList, filter: ReportFilter, choices: ReportChoices, kind: ReportKind): string {
  const { all, groups } = filterLists(page, choices, filter, kind);
  const one = page === 'accounts' ? 'account' : page === 'categories' ? 'category' : 'payee';
  return listLabel(
    filter,
    page,
    choices,
    groups.flatMap((g) => g.items),
    { all, one, many: page },
  );
}
