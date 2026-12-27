// Income Breakdown's Sankey (desktop/reports/IncomeBreakdownReport.tsx): a pure read of desktop's Income v. Expense
// report (engine/budget/reports/reports.ts), so every figure is the report's own and reads the same on YNAB 4 and new-YNAB's
// rules. Payees and positive categories (refunds) flow into Budget, Budget flows to master categories and their
// subcategories, and the difference flows to a Net gain or Net loss node. Adapted from Toolkit for YNAB's Income
// Breakdown (github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/toolkit-reports/pages/income-breakdown/component.tsx, MIT):
// its five display options, its positive-categories-as-income rule and its net loss/gain node. The layout below only
// places the nodes and flows; the arithmetic is incomeBreakdown().
import { INCOME_SOURCES, type Report, type ReportItem, type ReportRow } from '../../engine/budget/reports';
import { roundAmount } from '../../engine/budget/model';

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

export interface BreakdownLabel {
  x: number;
  y1: number;
  y2: number;
  anchor: 'start' | 'middle' | 'end';
  maxWidth: number;
}

export interface PositionedNode extends BreakdownNode {
  x: number;
  y: number;
  width: number;
  height: number;
  label: BreakdownLabel;
}

export interface PositionedLink extends BreakdownLink {
  d: string;
}

export interface BreakdownLayout {
  width: number;
  height: number;
  nodes: PositionedNode[];
  links: PositionedLink[];
}

const NODE_WIDTH = 14;
const TOP = 58;
const BOTTOM = 22;
const NODE_GAP = 12;
const LABEL_STEP = 32;
const LABEL_HEIGHT = 28;
const COLUMNS: BreakdownColumn[] = ['source', 'budget', 'master', 'sub'];
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Places the graph's nodes in columns (sources, Budget, master categories and Net gain, subcategories) and builds each
 * flow as a ribbon between them. `rtl` mirrors the columns and labels: the flow still reads from income to spending.
 */
export function layoutIncomeBreakdown(graph: IncomeBreakdown, width: number, rtl = false): BreakdownLayout {
  const safeWidth = Math.max(360, width);
  if (!graph.links.length) return { width: safeWidth, height: 0, nodes: [], links: [] };

  const byColumn = new Map(COLUMNS.map((c) => [c, graph.nodes.filter((n) => n.column === c)]));
  const active = COLUMNS.filter((c) => (byColumn.get(c)?.length ?? 0) > 0);
  const maxCount = Math.max(...active.map((c) => byColumn.get(c)?.length ?? 0));
  const height = Math.max(360, TOP + BOTTOM + maxCount * 44);
  const plotHeight = height - TOP - BOTTOM;

  const first = active[0];
  const last = active[active.length - 1];
  const gutterStart = first === 'budget' ? 24 : Math.min(230, Math.max(120, safeWidth * 0.19));
  const gutterEnd = last === 'budget' ? 24 : Math.min(250, Math.max(130, safeWidth * 0.21));
  const firstX = gutterStart;
  const lastX = safeWidth - gutterEnd - NODE_WIDTH;
  const step = active.length > 1 ? (lastX - firstX) / (active.length - 1) : 0;
  const colX = new Map(active.map((c, i) => [c, active.length > 1 ? firstX + i * step : (safeWidth - NODE_WIDTH) / 2]));

  let ky = Number.POSITIVE_INFINITY;
  for (const column of active) {
    const nodes = byColumn.get(column) ?? [];
    const sum = nodes.reduce((s, n) => s + n.value, 0);
    if (sum <= 0) continue;
    ky = Math.min(ky, (plotHeight - NODE_GAP * (nodes.length - 1)) / sum);
  }
  if (!Number.isFinite(ky) || ky <= 0) ky = 0;

  interface Interim {
    node: BreakdownNode;
    rx: number;
    ry: number;
    height: number;
    label: BreakdownLabel;
  }
  const interim: Interim[] = [];
  for (const column of active) {
    const nodes = byColumn.get(column) ?? [];
    const heights = nodes.map((n) => Math.max(0, n.value * ky));
    const total = heights.reduce((s, h) => s + h, 0) + NODE_GAP * (nodes.length - 1);
    let y = TOP + Math.max(0, (plotHeight - total) / 2);
    for (const [i, n] of nodes.entries()) {
      interim.push({
        node: n,
        rx: colX.get(column) ?? 0,
        ry: y,
        height: heights[i],
        label: { x: 0, y1: 0, y2: 0, anchor: 'start', maxWidth: 0 },
      });
      y += heights[i] + NODE_GAP;
    }
  }

  // Labels: Budget's sits above its bar; the outer columns' labels use the page's edge gutters; a middle column's label
  // uses the gap before the next column. Labels in one column never overlap each other.
  const colIndex = new Map(active.map((c, i) => [c, i]));
  for (const column of active) {
    const items = interim.filter((n) => n.node.column === column);
    if (column === 'budget') {
      for (const item of items) {
        const top = Math.max(4, item.ry - 34);
        item.label = { x: item.rx + NODE_WIDTH / 2, y1: top + 12, y2: top + 26, anchor: 'middle', maxWidth: 160 };
      }
      continue;
    }
    const index = colIndex.get(column) ?? 0;
    const nextX = index + 1 < active.length ? (colX.get(active[index + 1]) ?? 0) : null;
    const placed = [...items]
      .map((item) => ({
        item,
        top: Math.max(4, Math.min(height - LABEL_HEIGHT - 4, item.ry + item.height / 2 - LABEL_HEIGHT / 2)),
      }))
      .sort((a, b) => a.top - b.top || a.item.node.id.localeCompare(b.item.node.id));
    for (let i = 1; i < placed.length; i++) placed[i].top = Math.max(placed[i].top, placed[i - 1].top + LABEL_STEP);
    let limit = height - LABEL_HEIGHT - 4;
    for (let i = placed.length - 1; i >= 0; i--) {
      placed[i].top = Math.min(placed[i].top, limit);
      limit = placed[i].top - LABEL_STEP;
    }
    if (placed.length && placed[0].top < 4) {
      const shift = 4 - placed[0].top;
      for (const p of placed) p.top += shift;
    }
    for (const { item, top } of placed) {
      if (index === 0) {
        item.label = {
          x: item.rx - 8,
          y1: top + 12,
          y2: top + 26,
          anchor: 'end',
          maxWidth: Math.max(48, item.rx - 16),
        };
      } else if (nextX === null) {
        item.label = {
          x: item.rx + NODE_WIDTH + 8,
          y1: top + 12,
          y2: top + 26,
          anchor: 'start',
          maxWidth: Math.max(48, safeWidth - (item.rx + NODE_WIDTH + 8) - 12),
        };
      } else {
        item.label = {
          x: item.rx + NODE_WIDTH + 8,
          y1: top + 12,
          y2: top + 26,
          anchor: 'start',
          maxWidth: Math.max(40, nextX - (item.rx + NODE_WIDTH + 8) - 12),
        };
      }
    }
  }

  const nodes: PositionedNode[] = interim.map((item) => {
    const flip = (anchor: BreakdownLabel['anchor']): BreakdownLabel['anchor'] =>
      anchor === 'start' ? 'end' : anchor === 'end' ? 'start' : 'middle';
    return {
      ...item.node,
      x: r2(rtl ? safeWidth - item.rx - NODE_WIDTH : item.rx),
      y: r2(item.ry),
      width: NODE_WIDTH,
      height: r2(item.height),
      label: {
        x: r2(rtl ? safeWidth - item.label.x : item.label.x),
        y1: r2(item.label.y1),
        y2: r2(item.label.y2),
        anchor: rtl ? flip(item.label.anchor) : item.label.anchor,
        maxWidth: r2(item.label.maxWidth),
      },
    };
  });
  const at = new Map(nodes.map((n) => [n.id, n]));
  const outgoing = new Map<string, BreakdownLink[]>();
  const incoming = new Map<string, BreakdownLink[]>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    incoming.set(n.id, []);
  }
  for (const l of graph.links) {
    outgoing.get(l.source)?.push(l);
    incoming.get(l.target)?.push(l);
  }
  const byNodeX = (id: string) => at.get(id)?.x ?? 0;
  const byNodeY = (id: string) => at.get(id)?.y ?? 0;
  for (const list of outgoing.values())
    list.sort(
      (a, b) =>
        byNodeY(a.target) - byNodeY(b.target) || byNodeX(a.target) - byNodeX(b.target) || a.id.localeCompare(b.id),
    );
  for (const list of incoming.values())
    list.sort(
      (a, b) =>
        byNodeY(a.source) - byNodeY(b.source) || byNodeX(a.source) - byNodeX(b.source) || a.id.localeCompare(b.id),
    );

  const sourceY = new Map<string, number>();
  const targetY = new Map<string, number>();
  for (const n of nodes) {
    const out = outgoing.get(n.id) ?? [];
    const outHeight = out.reduce((s, l) => s + l.value * ky, 0);
    let y = n.y + Math.max(0, (n.height - outHeight) / 2);
    for (const l of out) {
      sourceY.set(l.id, y);
      y += l.value * ky;
    }
    const inc = incoming.get(n.id) ?? [];
    const inHeight = inc.reduce((s, l) => s + l.value * ky, 0);
    y = n.y + Math.max(0, (n.height - inHeight) / 2);
    for (const l of inc) {
      targetY.set(l.id, y);
      y += l.value * ky;
    }
  }

  const links: PositionedLink[] = graph.links.map((l) => {
    const source = at.get(l.source) as PositionedNode;
    const target = at.get(l.target) as PositionedNode;
    const sx = rtl ? source.x : source.x + source.width;
    const tx = rtl ? target.x + target.width : target.x;
    const mx = (sx + tx) / 2;
    const sy0 = sourceY.get(l.id) ?? source.y;
    const ty0 = targetY.get(l.id) ?? target.y;
    const sy1 = sy0 + l.value * ky;
    const ty1 = ty0 + l.value * ky;
    const d = `M ${r2(sx)} ${r2(sy0)} C ${r2(mx)} ${r2(sy0)} ${r2(mx)} ${r2(ty0)} ${r2(tx)} ${r2(ty0)} L ${r2(tx)} ${r2(ty1)} C ${r2(mx)} ${r2(ty1)} ${r2(mx)} ${r2(sy1)} ${r2(sx)} ${r2(sy1)} Z`;
    return { ...l, d };
  });

  return { width: safeWidth, height, nodes, links };
}
