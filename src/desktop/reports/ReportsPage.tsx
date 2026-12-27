// Actual's reports (reports/) on desktop's reports: a tab for each, the months and accounts it covers, a chart of the
// report's own rows (model/reports.ts picks which), then desktop's table and Export. Colours are the validated two-slot
// categorical pair, stepped for the dark theme; amounts and labels stay in text colours.
import { type ReactNode, useId, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AGE_OF_MONEY_WORDS } from '../../engine/budget/view';
import {
  type FilterList,
  isPayee,
  listKey,
  listLabel,
  payeeItems,
  type Report,
  REPORT_NAMES,
  type ReportChoices,
  type ReportFilter,
  type ReportKind,
  type ReportRow,
  shows,
  toggleAll,
  toggleShown,
} from '../../engine/budget/reports';
import type { ReportState } from '../model/routes';
import { navigate, replaceRoute, useRoute } from '../ui/router';
import { AgeOfMoneyReport } from './AgeOfMoneyReport';
import { BalanceOverTimeReport } from './BalanceOverTimeReport';
import { IncomeBreakdownReport } from './IncomeBreakdownReport';
import { NetWorthReport } from './NetWorthReport';
import { OutflowOverTimeReport } from './OutflowOverTimeReport';
import { ReportShell } from './ReportShell';
import { SheenDefs, sheenFill, sheenUid } from './Sheen';
import { ReportBar, SpendingReport } from './SpendingReport';
import { TrendsReport } from './TrendsReport';
import { useOpenBudget, useView } from '../data/context';
import { shortMonthName } from '../model/months';
import { noTransactions, REPORTS_EMPTY, reportNotes } from '../../engine/words/reports';
import { Money } from '../ui/Money';
import { defaultFilter, monthly, RANKED, ranked } from '../model/reports';
import { table } from '../accounts/register-table';
import { Button, Icon, Popover, Stack, Text } from '../kit';
import { type ReportEntrance, REPORT_ENTER_EASE, useReportEntrance } from './motion';

type Tab = NonNullable<ReportState['tab']>;
/** The tabs: Spending Breakdown (desktop's Spending By Category and By Payee, as one report with a lens, named as YNAB
 * names it), then desktop's others. */
const TABS: { id: Tab; label: string; kind?: ReportKind }[] = [
  { id: 'spending', label: 'Spending Breakdown' },
  { id: 'trends', label: REPORT_NAMES['spending-trends'], kind: 'spending-trends' },
  { id: 'outflow-over-time', label: 'Outflow Over Time' },
  { id: 'income-expense', label: REPORT_NAMES['income-expense'], kind: 'income-expense' },
  { id: 'income-breakdown', label: 'Income Breakdown', kind: 'income-expense' },
  { id: 'net-worth', label: REPORT_NAMES['net-worth'], kind: 'net-worth' },
  { id: 'balance-over-time', label: REPORT_NAMES['balance-over-time'], kind: 'balance-over-time' },
  { id: 'age-of-money', label: AGE_OF_MONEY_WORDS.label },
];

export function ReportsPage() {
  const view = useView();
  const open = useOpenBudget();
  const route = useRoute();
  const state: ReportState = route.page === 'reports' ? route : {};
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is a changed budget, whose choices are read again
  const choices = useMemo(() => open.reportChoices(), [open, view]);
  const tab: Tab = state.tab ?? 'spending';
  const kind: ReportKind =
    TABS.find((t) => t.id === tab)?.kind ?? (state.by === 'payee' ? 'spending-by-payee' : 'spending-by-category');
  const go = (next: Partial<ReportState>, how: 'push' | 'replace' = 'push') => {
    const to = { ...state, ...next, page: 'reports' as const };
    if (how === 'replace') replaceRoute(to);
    else navigate(to);
  };
  // The filter is kept while only the selection or the lens changes, so the report is not read again for those.
  const filterKey = JSON.stringify([state.months, state.accounts, state.categories, state.payees, state.without]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: filterKey stands for the parts of state the filter reads
  const f = useMemo(
    () => (choices ? filterOf(state, choices, tab, view.today) : null),
    [choices, filterKey, tab, view.today],
  );
  const others = tab !== 'spending' && tab !== 'age-of-money' && tab !== 'outflow-over-time';
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is a changed budget, which the report reads again
  const report = useMemo(() => (f && others ? open.report(kind, f) : null), [open, view, kind, f, others]);
  if (!choices || !f) return <Text style={{ padding: 20, color: 'var(--d-muted)' }}>Loading…</Text>;
  const allAccounts = kind === 'net-worth' || kind === 'balance-over-time';
  const accounts = choices.accounts.filter((a) => allAccounts || a.onBudget);
  const months = choices.months;
  const setFilter = (next: ReportFilter) =>
    go({
      months: { from: next.from, to: next.to },
      accounts: next.accounts ?? undefined,
      categories: next.categories ?? undefined,
      payees: next.payees ?? undefined,
      without: next.without,
      selected: undefined,
    });
  const download = () => {
    const shown = report ?? open.report(kind, f);
    if (!shown) return;
    const file = open.exportReport(shown);
    const url = URL.createObjectURL(new Blob([file.text], { type: file.type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exporter = (
    <Button variant="normal" className="dd-bar-button" onPress={download}>
      Export
    </Button>
  );
  const lists = (
    <>
      <ListFilter
        list="accounts"
        filter={f}
        choices={choices}
        groups={[{ items: accounts }]}
        all={allAccounts ? 'All accounts' : 'Budget accounts'}
        one="account"
        onFilter={setFilter}
      />
      {!allAccounts && (
        <>
          <ListFilter
            list="categories"
            filter={f}
            choices={choices}
            groups={choices.groups.map((g) => ({ name: g.name, items: g.categories }))}
            all="All categories"
            one="category"
            many="categories"
            onFilter={setFilter}
          />
          <ListFilter
            list="payees"
            filter={f}
            choices={choices}
            groups={[{ items: payeeItems(choices, f) }]}
            all="All payees"
            one="payee"
            onFilter={setFilter}
          />
        </>
      )}
    </>
  );
  return (
    // The scrollbar comes out of the right padding (scrollbar-inset.ts), so the title bar does not move for it.
    <Stack style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
      <div className="dd-reports-head" data-least-row="">
        {/* The sidebar and the window's title already name the page: its tabs come first, the name is for screen readers. */}
        <h1 className="dd-visually-hidden">Reports</h1>
        <div className="dd-tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="dd-tab"
              aria-pressed={t.id === tab}
              onClick={() => go({ tab: t.id, selected: undefined, inside: undefined })}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {noTransactions(view) ? (
        <div className="dd-empty">
          <p>{REPORTS_EMPTY}</p>
        </div>
      ) : months.length === 0 ? (
        <div className="dd-empty">
          <p>Nothing to report on yet.</p>
          <p className="why">
            Reports are worked out from the budget’s transactions. Once an account has some, its months can be chosen
            above.
          </p>
        </div>
      ) : tab === 'spending' ? (
        <SpendingReport state={state} choices={choices} filter={f} filters={lists} exporter={exporter} go={go} />
      ) : tab === 'outflow-over-time' ? (
        <OutflowOverTimeReport choices={choices} filter={f} filters={lists} go={go} />
      ) : tab === 'trends' && report ? (
        <TrendsReport
          state={state}
          report={report}
          choices={choices}
          filter={f}
          filters={lists}
          exporter={exporter}
          go={go}
        />
      ) : tab === 'income-breakdown' && report ? (
        <IncomeBreakdownReport
          state={state}
          report={report}
          choices={choices}
          filter={f}
          filters={lists}
          exporter={exporter}
          go={go}
        />
      ) : tab === 'net-worth' && report ? (
        <NetWorthReport report={report} choices={choices} filter={f} filters={lists} exporter={exporter} go={go} />
      ) : tab === 'balance-over-time' && report ? (
        <BalanceOverTimeReport
          report={report}
          choices={choices}
          filter={f}
          filters={lists}
          exporter={exporter}
          go={go}
        />
      ) : tab === 'age-of-money' ? (
        <AgeOfMoneyReport />
      ) : (
        <IncomeExpenseReport report={report} choices={choices} filter={f} filters={lists} exporter={exporter} go={go} />
      )}
    </Stack>
  );
}

/** Income v. Expense: the months and the shared filters over its income/spending bar chart and month table. */
function IncomeExpenseReport({
  report,
  choices,
  filter,
  filters,
  exporter,
  go,
}: {
  report: Report | null;
  choices: ReportChoices;
  filter: ReportFilter;
  filters: ReactNode;
  exporter: ReactNode;
  go: (next: Partial<ReportState>, how?: 'push' | 'replace') => void;
}) {
  const entrance = useReportEntrance(
    'income-expense',
    [
      filter.from,
      filter.to,
      listKey(filter, 'accounts'),
      listKey(filter, 'categories'),
      listKey(filter, 'payees'),
    ].join('|'),
  );
  return (
    <ReportShell
      entrance={entrance}
      bar={<ReportBar choices={choices} filter={filter} go={go} filters={filters} exporter={exporter} />}
    >
      {report && report.months.length > 0 ? (
        <>
          <Stack className="dd-surface" style={{ padding: '18px 14px 8px', marginBottom: 16, flexShrink: 0 }}>
            <Chart report={report} entrance={entrance} />
            {reportNotes(report).map((note, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the notes are in a fixed order
              <Text
                key={i}
                className="dd-report-note"
                style={{
                  display: 'block',
                  color: 'var(--d-text-2)',
                  fontSize: 'var(--fs-caption)',
                  margin: '8px 6px 4px',
                }}
              >
                {note.map((part, k) =>
                  // biome-ignore lint/suspicious/noArrayIndexKey: a note's parts are in a fixed order
                  typeof part === 'string' ? (
                    <span key={k}>{part}</span>
                  ) : (
                    <Money key={k} amount={part.amount} symbol />
                  ),
                )}
              </Text>
            ))}
          </Stack>
          <ReportTable key={entrance.run} report={report} />
        </>
      ) : (
        <div className="dd-empty">
          <p>No months in this report.</p>
          <p className="why">
            Nothing is recorded between the months chosen for the accounts chosen. The filters only choose what is
            reported; no figure changes.
          </p>
          <Button
            onPress={() =>
              go({
                months: undefined,
                accounts: undefined,
                categories: undefined,
                payees: undefined,
                without: undefined,
                selected: undefined,
                inside: undefined,
              })
            }
          >
            Reset the filters
          </Button>
        </div>
      )}
    </ReportShell>
  );
}

/**
 * The filter the address asks for, within the months there are. Spending opens on this month (what is happening now,
 * compared with what is typical up to today); desktop's other reports on the months desktop opens them on.
 */
function filterOf(state: ReportState, choices: ReportChoices, tab: Tab, today: string): ReportFilter {
  const clamp = (m: string) =>
    m < choices.months[0]
      ? choices.months[0]
      : m > choices.months[choices.months.length - 1]
        ? choices.months[choices.months.length - 1]
        : m;
  const fallback =
    tab === 'spending' ? { from: clamp(today.slice(0, 7)), to: clamp(today.slice(0, 7)) } : defaultFilter(choices);
  const months = state.months ? { from: clamp(state.months.from), to: clamp(state.months.to) } : fallback;
  const ids = new Set([
    ...choices.accounts.map((a) => a.id),
    ...choices.groups.flatMap((g) => g.categories.map((c) => c.id)),
    ...choices.payees.map((p) => p.id),
  ]);
  const known = (list: string[] | undefined) => (list ? list.filter((id) => ids.has(id)) : null);
  const { accounts = [], categories = [], payees = [] } = state.without ?? {};
  const without = Object.fromEntries(
    Object.entries({
      accounts: accounts.filter((id) => ids.has(id)),
      categories: categories.filter((id) => ids.has(id)),
      payees: payees.filter((id) => isPayee(choices, id)),
    }).filter(([, list]) => list.length),
  );
  return {
    from: months.from,
    to: months.to,
    accounts: known(state.accounts),
    categories: known(state.categories),
    payees: known(state.payees),
    ...(Object.keys(without).length > 0 && { without }),
  };
}

/** A list filter, as the phone's: everything, everything but the items unchecked, or the items checked (grouped where the list has groups). */
function ListFilter({
  list,
  filter,
  choices,
  groups,
  all,
  one,
  many = `${one}s`,
  onFilter,
}: {
  list: FilterList;
  filter: ReportFilter;
  choices: ReportChoices;
  groups: { name?: string; items: { id: string; name: string }[] }[];
  all: string;
  one: string;
  many?: string;
  onFilter: (f: ReportFilter) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const every = groups.flatMap((g) => g.items);
  const on = (id: string) => shows(filter, list, id);
  const isAll = !filter[list] && every.every((x) => on(x.id));
  const label = listLabel(filter, list, choices, every, { all, one, many });
  return (
    <>
      <Button
        ref={trigger}
        variant="normal"
        className="dd-filter-menu"
        data-on={!isAll || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPress={() => setOpen(true)}
      >
        <span className="dd-filter-label">
          <bdi>{label}</bdi>
        </span>
        <Icon name="caret" size={8} />
      </Button>
      <Popover
        triggerRef={trigger}
        isOpen={open}
        onOpenChange={setOpen}
        placement="bottom start"
        style={{ padding: 10, minWidth: 240, maxHeight: 420, overflowY: 'auto' }}
      >
        {/* The rows keep their height and the popover scrolls: shrunk to fit its 420px, they drew over each other. */}
        <Stack style={{ gap: 6, flexShrink: 0 }}>
          <label style={{ display: 'flex', gap: 6, fontWeight: 'var(--fw-semibold)', flexShrink: 0 }}>
            <input type="checkbox" checked={isAll} onChange={() => onFilter(toggleAll(filter, list, isAll))} /> {all}
          </label>
          {groups.map((g) => (
            <Stack key={g.name ?? ''} style={{ gap: 6, flexShrink: 0 }}>
              {g.name && (
                <Text style={{ color: 'var(--d-muted)', fontSize: 'var(--fs-caption)', marginTop: 4, flexShrink: 0 }}>
                  {g.name}
                </Text>
              )}
              {g.items.map((a) => (
                <label key={a.id} style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                  <input
                    type="checkbox"
                    checked={on(a.id)}
                    onChange={() =>
                      onFilter(
                        toggleShown(
                          filter,
                          list,
                          a.id,
                          every.map((x) => x.id),
                        ),
                      )
                    }
                  />
                  {a.name}
                </label>
              ))}
            </Stack>
          ))}
        </Stack>
      </Popover>
    </>
  );
}

const CHART_COLORS = { viz1: 'var(--d-viz-1)', viz2: 'var(--d-viz-2)' };

function Chart({ report, entrance }: { report: Report; entrance: ReportEntrance }) {
  const { currency } = useView();
  const uid = sheenUid(useId());
  const money = (n: number) => currency.plain(n);
  // Stable for the showing: the entrance timer's one re-render must not hand Recharts a new data array.
  const rankedData = useMemo(() => (RANKED.has(report.kind) ? ranked(report, 12, currency) : []), [report, currency]);
  const monthlyData = useMemo(
    () =>
      RANKED.has(report.kind)
        ? []
        : monthly(report).map((p) => ({ ...p, label: shortMonthName(p.month, currency.dates) })),
    [report, currency],
  );
  const axis = { fill: 'var(--d-muted)', fontSize: 'var(--fs-caption)' };
  const tooltip = {
    formatter: (v: unknown, name: unknown) => [money(Number(v)), String(name)] as [string, string],
    contentStyle: {
      background: 'var(--d-card)',
      border: `1px solid var(--d-line)`,
      borderRadius: 4,
      color: 'var(--d-text)',
    },
    labelStyle: { color: 'var(--d-text)', fontWeight: 'var(--fw-semibold)' },
    cursor: { fill: 'var(--d-hover)' },
  };
  if (RANKED.has(report.kind)) {
    const data = rankedData;
    if (!data.length)
      return (
        <div className="dd-empty dd-empty-small">
          <p>No spending in these months.</p>
          <p className="why">
            Nothing was spent from the accounts, categories and payees chosen. More months, or All in a filter, may find
            some.
          </p>
        </div>
      );
    return (
      <ResponsiveContainer width="100%" height={Math.max(120, data.length * 30 + 20)}>
        <BarChart key={entrance.run} data={data} layout="vertical" margin={{ left: 10, right: 80 }} barCategoryGap={8}>
          <SheenDefs uid={uid} colors={CHART_COLORS} />
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="label" width={170} tick={axis} axisLine={false} tickLine={false} />
          <Tooltip {...tooltip} labelFormatter={(l) => String(l)} />
          <Bar
            dataKey="amount"
            name="Spent"
            fill={sheenFill(uid, 'viz1')}
            radius={[0, 4, 4, 0]}
            barSize={16}
            isAnimationActive={entrance.play}
            animationDuration={entrance.ms}
            animationEasing={REPORT_ENTER_EASE}
          >
            <LabelList
              dataKey="amount"
              position="right"
              className="money"
              formatter={(v: unknown) => money(Number(v))}
              style={{ fill: 'var(--d-text)', fontSize: 'var(--fs-caption)' }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );
  }
  const data = monthlyData;
  const common = { data, margin: { left: 10, right: 20, top: 5 } };
  const xAxis = <XAxis dataKey="label" tick={axis} axisLine={{ stroke: 'var(--d-line)' }} tickLine={false} />;
  const yAxis = (
    <YAxis tick={axis} axisLine={false} tickLine={false} width={80} tickFormatter={(v: number) => money(v)} />
  );
  const grid = <CartesianGrid vertical={false} stroke={'var(--d-line)'} />;
  // Its Y axis is money (dd-money-y), so Hide amounts blurs its ticks (chrome.css), as it does every .money.
  return (
    <ResponsiveContainer className="dd-money-y" width="100%" height={300}>
      {report.kind === 'net-worth' ? (
        <LineChart key={entrance.run} {...common}>
          {grid}
          {xAxis}
          {yAxis}
          <Tooltip {...tooltip} />
          <Line
            dataKey="net"
            name="Net worth"
            stroke="var(--d-viz-1)"
            strokeWidth={2}
            dot={{ r: 4, fill: 'var(--d-viz-1)', stroke: 'var(--d-card)', strokeWidth: 2 }}
            isAnimationActive={entrance.play}
            animationDuration={entrance.ms}
            animationEasing={REPORT_ENTER_EASE}
          />
        </LineChart>
      ) : report.kind === 'income-expense' ? (
        <BarChart key={entrance.run} {...common} barGap={2}>
          <SheenDefs uid={uid} colors={CHART_COLORS} />
          {grid}
          {xAxis}
          {yAxis}
          <Tooltip {...tooltip} />
          <Legend
            wrapperStyle={{ fontSize: 'var(--fs-caption)' }}
            formatter={(name: unknown) => <span style={{ color: 'var(--d-text)' }}>{String(name)}</span>}
          />
          <Bar
            dataKey="income"
            name="Income"
            fill={sheenFill(uid, 'viz1')}
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
            isAnimationActive={entrance.play}
            animationDuration={entrance.ms}
            animationEasing={REPORT_ENTER_EASE}
          />
          <Bar
            dataKey="expenses"
            name="Spending"
            fill={sheenFill(uid, 'viz2')}
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
            isAnimationActive={entrance.play}
            animationDuration={entrance.ms}
            animationEasing={REPORT_ENTER_EASE}
          />
        </BarChart>
      ) : (
        <BarChart key={entrance.run} {...common}>
          <SheenDefs uid={uid} colors={CHART_COLORS} />
          {grid}
          {xAxis}
          {yAxis}
          <Tooltip {...tooltip} />
          <Bar
            dataKey="spending"
            name="Spending"
            fill={sheenFill(uid, 'viz1')}
            radius={[4, 4, 0, 0]}
            maxBarSize={36}
            isAnimationActive={entrance.play}
            animationDuration={entrance.ms}
            animationEasing={REPORT_ENTER_EASE}
          />
        </BarChart>
      )}
    </ResponsiveContainer>
  );
}

/** Desktop's grid: a row per category, payee or account (with its group's), a column a month, then the average and total. */
function ReportTable({ report }: { report: Report }) {
  const { currency } = useView();
  const totals = report.columns.includes('Total');
  const rows: { row: ReportRow; depth: number; key: string }[] = [];
  const walk = (r: ReportRow, depth: number, key: string) => {
    rows.push({ row: r, depth, key });
    r.children.forEach((c, i) => {
      walk(c, depth + 1, `${key}/${i}`);
    });
  };
  report.rows.forEach((r, i) => {
    walk(r, 0, String(i));
  });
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
    rows.unshift(
      { row: sum('Total Assets', report.assets), depth: 0, key: 'assets' },
      { row: sum('Total Liabilities', report.liabilities), depth: 0, key: 'liabilities' },
    );
  }
  const money = (n: number) => (currency.sign(n) === 0 ? currency.plain(0) : currency.plain(n));
  return (
    <Stack className="dd-surface" style={{ overflowX: 'auto', flexShrink: 0 }}>
      <table className={`${table} dd-report-table`} style={{ tableLayout: 'auto' }}>
        <thead>
          <tr>
            <th style={{ minWidth: 180 }}>{report.columns.find((c) => c !== 'Master Category') ?? ''}</th>
            {report.months.map((m) => (
              <th key={m} className="num">
                {shortMonthName(m, currency.dates)}
              </th>
            ))}
            {totals && <th className="num">Average</th>}
            {totals && <th className="num">Total</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ row, depth, key }) => (
            <tr key={key} style={{ fontWeight: row.kind === 'line' ? undefined : 'var(--fw-semibold)' }}>
              <td style={{ paddingInlineStart: 8 + depth * 16 }}>{row.label || '(no payee)'}</td>
              {report.months.map((m, k) => (
                <td key={m} className="num">
                  {row.labelOnly ? '' : <span className="money">{money(row.values[k])}</span>}
                </td>
              ))}
              {totals && (
                <td className="num">{row.labelOnly ? '' : <span className="money">{money(row.average)}</span>}</td>
              )}
              {totals && (
                <td className="num">{row.labelOnly ? '' : <span className="money">{money(row.total)}</span>}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </Stack>
  );
}
