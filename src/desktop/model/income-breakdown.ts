// Where Income Breakdown's Sankey (desktop/reports/IncomeBreakdownReport.tsx) puts its nodes, flows and labels. The
// figures are the engine's (engine/budget/charts/income-breakdown.ts); nothing here adds up money.
import type { BreakdownColumn, BreakdownLink, BreakdownNode, IncomeBreakdown } from '../../engine/budget/charts';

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
const LABEL_HEIGHT = 28;
/** The least height a node takes in its column, however thin its bar: with the gap, room for its two-line label beside it. */
const SLOT_MIN = 20;
const COLUMNS: BreakdownColumn[] = ['source', 'budget', 'master', 'sub'];
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The most pixels a unit of money can take in a column `room` high (its gaps left out) with every node given its slot:
 * the thin ones take SLOT_MIN, and the others share what is left by their values.
 */
function scaleFor(values: readonly number[], room: number): number {
  let wide = values.filter((v) => v > 0);
  while (wide.length) {
    const ky = (room - SLOT_MIN * (values.length - wide.length)) / wide.reduce((s, v) => s + v, 0);
    const still = wide.filter((v) => v * ky >= SLOT_MIN);
    if (still.length === wide.length) return Math.max(0, ky);
    wide = still;
  }
  return 0;
}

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

  // One scale for every column, so a bar's height and a flow's width are always in proportion to the money.
  const ky = Math.min(
    ...active.map((c) => {
      const values = (byColumn.get(c) ?? []).map((n) => n.value);
      return scaleFor(values, plotHeight - NODE_GAP * (values.length - 1));
    }),
  );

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
    const slots = heights.map((h) => Math.max(SLOT_MIN, h));
    const total = slots.reduce((s, h) => s + h, 0) + NODE_GAP * (nodes.length - 1);
    let y = TOP + Math.max(0, (plotHeight - total) / 2);
    for (const [i, n] of nodes.entries()) {
      interim.push({
        node: n,
        rx: colX.get(column) ?? 0,
        ry: y + (slots[i] - heights[i]) / 2,
        height: heights[i],
        label: { x: 0, y1: 0, y2: 0, anchor: 'start', maxWidth: 0 },
      });
      y += slots[i] + NODE_GAP;
    }
  }

  // Labels: Budget's sits above its bar; the outer columns' labels use the page's edge gutters; a middle column's label
  // uses the gap before the next column. Each is level with its bar's middle, and the slots keep them apart.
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
    for (const item of items) {
      const top = item.ry + item.height / 2 - LABEL_HEIGHT / 2;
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
