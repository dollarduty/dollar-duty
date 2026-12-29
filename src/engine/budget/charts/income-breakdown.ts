// Income Breakdown's figures (desktop/reports/IncomeBreakdownReport.tsx draws them): a pure read of desktop's Income v.
// Expense report (engine/budget/reports/reports.ts), so every figure is the report's own and reads the same on YNAB 4 and new-YNAB's
// rules. Payees and positive categories (refunds) flow into Budget, Budget flows to master categories and their
// subcategories, and the difference flows to a Net gain or Net loss node. Adapted from Toolkit for YNAB's Income
// Breakdown (github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/toolkit-reports/pages/income-breakdown/component.tsx, MIT):
// its five display options, its positive-categories-as-income rule and its net loss/gain node. Nothing here knows where
// a node is drawn.
import { roundAmount } from '../../core/currency';
import { INCOME_SOURCES, type Report, type ReportItem, type ReportRow } from '../reports';

export interface IncomeBreakdownOptions {
  showIncome: boolean;
  showExpense: boolean;
  showSubcategories: boolean;
  showNet: boolean;
  groupPositive: boolean;
}

export const INCOME_BREAKDOWN_DEFAULTS: IncomeBreakdownOptions = {
  showIncome: true,
  showExpense: true,
  showSubcategories: true,
  showNet: true,
  groupPositive: false,
};

export type BreakdownColumn = 'source' | 'budget' | 'master' | 'sub';
export type BreakdownKind = 'income' | 'positive' | 'budget' | 'expense' | 'sub' | 'loss' | 'gain';
export type BreakdownLinkKind = Exclude<BreakdownKind, 'budget'>;

export interface BreakdownNode {
  id: string;
  name: string;
  kind: BreakdownKind;
  column: BreakdownColumn;
  value: number;
  /** The master category's key: a master and its subcategories and flows share its colour. */
  categoryKey?: string;
  /** The report rows its value adds up; none for Budget and Net, which no transactions are behind. */
  rows?: RowRef[];
  /** What selects it, in the address: the same whatever its place in the graph. */
  pick?: string;
}

/** A row of the report: an income payee's or a category's key in its group, or a group written as one row. */
export interface RowRef {
  group: string;
  key?: string;
}

export interface BreakdownLink {
  id: string;
  source: string;
  target: string;
  value: number;
  kind: BreakdownLinkKind;
  /** The flow's share of income (money in) or spending (money out), 0–1. */
  share: number;
  shareOf: 'income' | 'spending';
  categoryKey?: string;
}

export interface IncomeBreakdown {
  nodes: BreakdownNode[];
  links: BreakdownLink[];
  totalIncome: number;
  totalExpense: number;
  /** Income less spending, rounded to the currency. */
  net: number;
}

const EMPTY: IncomeBreakdown = { nodes: [], links: [], totalIncome: 0, totalExpense: 0, net: 0 };
const NO_PAYEE = '[No Payee]';
/** The spending-side node for income payees that net below zero. */
const NEGATIVE_INCOME = 'Negative income';
const NEGATIVE_KEY = '__negative-income__';

interface SourceRow {
  name: string;
  amount: number;
  row: RowRef;
}

interface MasterRow {
  key: string;
  name: string;
  spending: number;
  subs: SourceRow[];
  rows: RowRef[];
}

const byAmountThenName = (a: SourceRow, b: SourceRow) =>
  b.amount - a.amount || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const bySpendingThenName = (a: MasterRow, b: MasterRow) =>
  b.spending - a.spending || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/**
 * The Income Breakdown graph for an Income v. Expense report over the range and filters chosen. Toolkit's rule is kept:
 * positive expense categories (refunds) count as income into Budget. Payees that net below zero flow out of Budget, so
 * Net always equals the report's Net Income.
 */
export function incomeBreakdown(
  report: Report,
  options: IncomeBreakdownOptions = INCOME_BREAKDOWN_DEFAULTS,
  digits = 2,
): IncomeBreakdown {
  if (report.kind !== 'income-expense' || report.months.length === 0) return EMPTY;
  const add = (a: number, b: number) => roundAmount(a + b, digits);
  const incomeGroup = report.rows.find((r) => r.kind === 'group' && r.label === 'All Income Sources');

  const refOf = (group: ReportRow, line?: ReportRow): RowRef => ({
    group: group === incomeGroup ? INCOME_SOURCES : (group.key ?? ''),
    ...(line && { key: line.key ?? '' }),
  });
  const payees: SourceRow[] = [];
  // A payee whose income nets below zero (a paycheck reversed) takes money out: it flows out of Budget, so Net is the
  // report's Net Income. On YNAB 4's rules it counts as spending; where the report nets income, it comes off Income.
  const negativeIncome: SourceRow[] = [];
  if (incomeGroup) {
    for (const child of incomeGroup.children) {
      if (child.kind !== 'line') continue;
      if (child.total > 0)
        payees.push({ name: child.label || NO_PAYEE, amount: child.total, row: refOf(incomeGroup, child) });
      else if (child.total < 0)
        negativeIncome.push({ name: child.label || NO_PAYEE, amount: -child.total, row: refOf(incomeGroup, child) });
    }
  }

  const positives: SourceRow[] = [];
  const masters: MasterRow[] = [];
  if (negativeIncome.length) {
    masters.push({
      key: NEGATIVE_KEY,
      name: NEGATIVE_INCOME,
      spending: negativeIncome.reduce((s, p) => add(s, p.amount), 0),
      subs: negativeIncome,
      rows: negativeIncome.map((p) => p.row),
    });
  }
  for (const group of report.rows) {
    if (group.kind !== 'group' || group === incomeGroup) continue;
    const lines = group.children.filter((c) => c.kind === 'line');
    if (!lines.length) {
      // Uncategorized and Hidden Categories are one row with no children: the group stands for its categories together.
      if (group.total > 0) positives.push({ name: group.label, amount: group.total, row: refOf(group) });
      else if (group.total < 0)
        masters.push({
          key: group.key ?? group.label,
          name: group.label,
          spending: -group.total,
          subs: [],
          rows: [refOf(group)],
        });
      continue;
    }
    const key = group.key ?? group.label;
    const subs: SourceRow[] = [];
    let spending = 0;
    for (const child of lines) {
      if (child.total > 0) positives.push({ name: child.label, amount: child.total, row: refOf(group, child) });
      else if (child.total < 0) {
        const amount = -child.total;
        spending = add(spending, amount);
        subs.push({ name: child.label, amount, row: refOf(group, child) });
      }
    }
    if (spending > 0) masters.push({ key, name: group.label, spending, subs, rows: subs.map((s) => s.row) });
  }

  payees.sort(byAmountThenName);
  positives.sort(byAmountThenName);
  masters.sort(bySpendingThenName);
  for (const master of masters) master.subs.sort(byAmountThenName);

  const netted = report.netsIncome ? negativeIncome.reduce((s, p) => add(s, p.amount), 0) : 0;
  const totalIncome = roundAmount(
    add(
      payees.reduce((s, p) => add(s, p.amount), 0),
      positives.reduce((s, p) => add(s, p.amount), 0),
    ) - netted,
    digits,
  );
  const totalExpense = roundAmount(masters.reduce((s, m) => add(s, m.spending), 0) - netted, digits);
  const net = roundAmount(totalIncome - totalExpense, digits);

  const used = new Set<string>(['budget']);
  const uid = (base: string) => {
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}#${n}`;
    used.add(id);
    return id;
  };
  const node = (
    base: string,
    name: string,
    kind: BreakdownKind,
    column: BreakdownColumn,
    value: number,
    categoryKey?: string,
    behind?: { rows: RowRef[]; pick: string },
  ): BreakdownNode => ({
    id: uid(base),
    name,
    kind,
    column,
    value,
    ...(categoryKey !== undefined && { categoryKey }),
    ...behind,
  });
  const one = (r: RowRef) => ({
    rows: [r],
    pick: r.key === undefined ? `group:${r.group}` : `row:${r.group}/${r.key}`,
  });
  const link = (
    source: string,
    target: string,
    value: number,
    kind: BreakdownLinkKind,
    categoryKey?: string,
  ): BreakdownLink => {
    // Netted income's own flows are a share of income, not of spending.
    const incomeSide =
      kind === 'income' ||
      kind === 'positive' ||
      kind === 'gain' ||
      (!!report.netsIncome && categoryKey === NEGATIVE_KEY);
    const base = incomeSide ? totalIncome : totalExpense;
    return {
      id: `${source}->${target}`,
      source,
      target,
      value,
      kind,
      share: base > 0 ? value / base : 0,
      shareOf: incomeSide ? 'income' : 'spending',
      ...(categoryKey !== undefined && { categoryKey }),
    };
  };

  const sources: BreakdownNode[] = [];
  const links: BreakdownLink[] = [];
  if (options.showIncome) {
    for (const [i, payee] of payees.entries()) {
      const n = node(`income:${i}`, payee.name, 'income', 'source', payee.amount, undefined, one(payee.row));
      sources.push(n);
      links.push(link(n.id, 'budget', n.value, 'income'));
    }
    if (options.groupPositive && positives.length) {
      const amount = positives.reduce((s, p) => add(s, p.amount), 0);
      const n = node('positive:all', 'Positive categories', 'positive', 'source', amount, undefined, {
        rows: positives.map((p) => p.row),
        pick: 'positive',
      });
      sources.push(n);
      links.push(link(n.id, 'budget', n.value, 'positive'));
    } else {
      for (const [i, p] of positives.entries()) {
        const n = node(`positive:${i}`, p.name, 'positive', 'source', p.amount, undefined, one(p.row));
        sources.push(n);
        links.push(link(n.id, 'budget', n.value, 'positive'));
      }
    }
  }

  if (options.showNet && (options.showExpense || options.showIncome) && net < 0) {
    const n = node('net:loss', 'Net loss', 'loss', 'source', -net);
    sources.push(n);
    links.push(link(n.id, 'budget', n.value, 'loss'));
  }

  const expenseNodes: BreakdownNode[] = [];
  if (options.showExpense) {
    for (const [i, master] of masters.entries()) {
      // Netted income goes with the income flows.
      if (report.netsIncome && master.key === NEGATIVE_KEY && !options.showIncome) continue;
      const m = node(`master:${i}`, master.name, 'expense', 'master', master.spending, master.key, {
        rows: master.rows,
        pick: `group:${master.key}`,
      });
      expenseNodes.push(m);
      links.push(link('budget', m.id, m.value, 'expense', master.key));
      if (options.showSubcategories) {
        for (const [j, sub] of master.subs.entries()) {
          const s = node(`sub:${i}:${j}`, sub.name, 'sub', 'sub', sub.amount, master.key, one(sub.row));
          expenseNodes.push(s);
          links.push(link(m.id, s.id, s.value, 'sub', master.key));
        }
      }
    }
  }

  const gainNode =
    options.showNet && (options.showExpense || options.showIncome) && net > 0
      ? node('net:gain', 'Net gain', 'gain', 'master', net)
      : null;
  if (gainNode) links.push(link('budget', gainNode.id, gainNode.value, 'gain'));

  if (!links.length) return { ...EMPTY, totalIncome, totalExpense, net };

  let inflow = 0;
  let outflow = 0;
  for (const l of links) {
    if (l.target === 'budget') inflow = add(inflow, l.value);
    if (l.source === 'budget') outflow = add(outflow, l.value);
  }
  const budget: BreakdownNode = {
    id: 'budget',
    name: 'Budget',
    kind: 'budget',
    column: 'budget',
    value: Math.max(inflow, outflow),
  };
  return {
    nodes: [...sources, budget, ...expenseNodes, ...(gainNode ? [gainNode] : [])],
    links,
    totalIncome,
    totalExpense,
    net,
  };
}

/**
 * The items (reportItems, 'income-expense') behind a node, signed as the node counts them, so they add up to its value:
 * money in is positive in a flow into Budget, money out in a flow out of it.
 */
export function itemsBehind(node: BreakdownNode, items: readonly ReportItem[]): ReportItem[] {
  const rows = node.rows ?? [];
  const mine = items.filter((i) => rows.some((r) => r.group === i.group && (r.key === undefined || r.key === i.key)));
  return node.column === 'source' ? mine.map((i) => ({ ...i, amount: i.amount === 0 ? 0 : -i.amount })) : mine;
}

/** The node a flow is about: the end that is not Budget, or the category under its group. */
export const nodeOfLink = (link: Pick<BreakdownLink, 'source' | 'target'>): string =>
  link.target === 'budget' ? link.source : link.target;

/** How many of an open group's categories are drawn before the rest become one Other. */
const OPEN_SHOWN = 7;
/** What selects a group's Other, in the address. */
export const otherPick = (categoryKey: string | undefined) => `other:${categoryKey ?? ''}`;

/**
 * The graph with its groups closed, but for the one `selected` is or is in: that one shows its largest categories and
 * one Other for the rest, which `selected` opens too when it is that Other or a category in it.
 */
export function foldBreakdown(graph: IncomeBreakdown, selected: string | undefined, digits: number): IncomeBreakdown {
  const open = graph.nodes.find(
    (n) => n.categoryKey !== undefined && (n.pick === selected || otherPick(n.categoryKey) === selected),
  )?.categoryKey;
  const subs = open === undefined ? [] : graph.nodes.filter((n) => n.kind === 'sub' && n.categoryKey === open);
  const rest = subs.length > OPEN_SHOWN + 1 ? subs.slice(OPEN_SHOWN) : [];
  const small = selected === otherPick(open) || rest.some((n) => n.pick === selected) ? [] : rest;
  const smallIds = new Set(small.map((n) => n.id));
  const shown = new Set(subs.filter((n) => !smallIds.has(n.id)).map((n) => n.id));
  const nodes = graph.nodes.filter((n) => n.kind !== 'sub' || shown.has(n.id));
  const links = graph.links.filter((l) => l.kind !== 'sub' || shown.has(l.target));
  const smallLinks = graph.links.filter((l) => smallIds.has(l.target));
  if (open !== undefined && smallLinks.length) {
    const id = `sub-other:${open}`;
    const value = small.reduce((s, n) => roundAmount(s + n.value, digits), 0);
    nodes.push({
      id,
      name: `Other (${small.length})`,
      kind: 'sub',
      column: 'sub',
      value,
      categoryKey: open,
      rows: small.flatMap((n) => n.rows ?? []),
      pick: otherPick(open),
    });
    links.push({
      ...smallLinks[0],
      id: `${smallLinks[0].source}->${id}`,
      target: id,
      value,
      share: smallLinks.reduce((s, l) => s + l.share, 0),
    });
  }
  return { ...graph, nodes, links };
}
