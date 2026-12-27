// What the Reports tab keeps while it is open: the month and category of the phone's own reports, desktop's reports with
// the filters each was left with, and Spending's lens, comparison and the row opened in it.
import { useMemo, useState } from 'react';
import type { BudgetView } from '../../../engine/budget/session';
import type { Category } from '../../../engine/budget/model';
import type { Compare, Lens, ReportFilter, ReportKind } from '../../../engine/budget/reports';
import { useOpenBudget, useUiMemory } from '../../context';
import { reportPresets } from './report-filters';
import { useSpending } from './spending-page';

const SPENDING: ReportKind = 'spending-by-category';

export function useReports(view: BudgetView) {
  const budget = useOpenBudget();
  // The month the Budget tab shows: the one picked there, else this month or the latest before it.
  const picked = useUiMemory().pickedMonth.get(view.path);
  const month =
    picked ??
    [...view.months].reverse().find((m) => m.month <= view.today.slice(0, 7))?.month ??
    view.months.at(-1)?.month ??
    view.today.slice(0, 7);
  const [shown, setShown] = useState(month);
  const spendable = view.categories.filter((c) => !c.income);
  const [category, setCategory] = useState<Category | undefined>(spendable[0]);

  // Each of desktop's reports keeps its own filters while the tab is open, as its report model does.
  const choices = useMemo(() => budget.reportChoices(), [budget, view]);
  const presets = useMemo(() => (choices ? reportPresets(choices.months, view.today) : []), [choices, view.today]);
  const [kind, setKind] = useState<ReportKind>(SPENDING);
  const [filters, setFilters] = useState<Partial<Record<ReportKind, ReportFilter>>>({});
  const filter: ReportFilter | null =
    filters[kind] ??
    (choices && { from: choices.from, to: choices.to, accounts: null, categories: null, payees: null });
  const setFilter = (f: ReportFilter) => setFilters((all) => ({ ...all, [kind]: f }));
  const report = useMemo(
    () => (filter ? budget.report(kind, filter) : null),
    [
      budget,
      view,
      kind,
      filter?.from,
      filter?.to,
      filter?.accounts,
      filter?.categories,
      filter?.payees,
      filter?.without,
    ],
  );
  // Spending: its lens, its comparison, the group opened and the row picked, while the tab is open. It opens on this
  // month, as the desktop's does; its filter is kept in Spending By Category's place.
  const [by, setBy] = useState<Lens>('category');
  const [vs, setVs] = useState<Compare | null>(null);
  const [inside, setInside] = useState<{ key: string; label: string } | null>(null);
  const [rowKey, setRowKey] = useState<string | null>(null);
  const thisMonth = choices
    ? choices.months.includes(view.today.slice(0, 7))
      ? view.today.slice(0, 7)
      : choices.to
    : '';
  const spendFilter: ReportFilter | null =
    filters[SPENDING] ??
    (choices && { from: thisMonth, to: thisMonth, accounts: null, categories: null, payees: null });
  const spendingKind: ReportKind = by === 'payee' ? 'spending-by-payee' : SPENDING;
  const spending = useSpending(
    view,
    spendFilter ?? { from: '', to: '', accounts: null, categories: null, payees: null },
    choices,
    by,
    vs,
    inside?.key ?? null,
  );
  const pickedRow = spending?.figs.find((f) => f.row.key === rowKey) ?? null;

  return {
    month,
    shown,
    setShown,
    category,
    setCategory,
    choices,
    presets,
    /** One of desktop's reports, on the filter it was left with. */
    kind,
    setKind,
    filter,
    setFilter,
    report,
    /** Spending, by category, group or payee. */
    by,
    setBy,
    setVs,
    inside,
    setInside,
    setRowKey,
    spendFilter,
    setSpendFilter: (f: ReportFilter) => setFilters((all) => ({ ...all, [SPENDING]: f })),
    spendingKind,
    spending,
    pickedRow,
  };
}

export type Reports = ReturnType<typeof useReports>;
