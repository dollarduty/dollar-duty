// Where Income Breakdown's Sankey puts its bars, labels and flows, mirrored in right-to-left too, and its address. Its
// figures are test/budget/income-breakdown.test.ts's. Made-up figures only.
import { describe, expect, test } from 'vitest';
import type { IncomeBreakdown } from '../../src/engine/budget/charts';
import { layoutIncomeBreakdown } from '../../src/desktop/model/income-breakdown';
import { hrefOf, parseRoute } from '../../src/desktop/model/routes';

/** A paycheck into Budget, all of it spent on one group's categories. */
function graphOf(categories: (readonly [string, number])[]): IncomeBreakdown {
  const total = categories.reduce((s, [, value]) => s + value, 0);
  const flow = { share: 1, shareOf: 'spending' } as const;
  return {
    nodes: [
      { id: 'pay', name: 'Employer', kind: 'income', column: 'source', value: total },
      { id: 'budget', name: 'Budget', kind: 'budget', column: 'budget', value: total },
      { id: 'bills', name: 'Bills', kind: 'expense', column: 'master', value: total },
      ...categories.map(([name, value]) => ({ id: name, name, kind: 'sub', column: 'sub', value }) as const),
    ],
    links: [
      { id: 'in', source: 'pay', target: 'budget', value: total, kind: 'income', share: 1, shareOf: 'income' },
      { id: 'out', source: 'budget', target: 'bills', value: total, kind: 'expense', ...flow },
      ...categories.map(
        ([name, value]) => ({ id: `to ${name}`, source: 'bills', target: name, value, kind: 'sub', ...flow }) as const,
      ),
    ],
    totalIncome: total,
    totalExpense: total,
    net: 0,
  };
}

describe('income breakdown layout', () => {
  test('places the columns in reading order and mirrors them, with their labels, in right-to-left', () => {
    const graph = graphOf([
      ['Rent', 600],
      ['Fuel', 100],
    ]);
    const ltr = layoutIncomeBreakdown(graph, 1000, false);
    const rtl = layoutIncomeBreakdown(graph, 1000, true);
    const columnX = (layout: typeof ltr, column: string) => {
      const n = layout.nodes.find((x) => x.column === column);
      return n?.x ?? Number.NaN;
    };
    expect(columnX(ltr, 'source')).toBeLessThan(columnX(ltr, 'budget'));
    expect(columnX(ltr, 'budget')).toBeLessThan(columnX(ltr, 'master'));
    expect(columnX(ltr, 'master')).toBeLessThan(columnX(ltr, 'sub'));
    expect(columnX(rtl, 'source')).toBeGreaterThan(columnX(rtl, 'budget'));
    expect(columnX(rtl, 'budget')).toBeGreaterThan(columnX(rtl, 'master'));
    expect(columnX(rtl, 'master')).toBeGreaterThan(columnX(rtl, 'sub'));
    expect(ltr.height).toBeGreaterThanOrEqual(360);
    expect(rtl.height).toBe(ltr.height);

    for (const node of ltr.nodes) {
      const mirrored = rtl.nodes.find((n) => n.id === node.id)!;
      expect(mirrored.x).toBeCloseTo(1000 - node.x - node.width, 6);
      expect(mirrored.y).toBeCloseTo(node.y, 6);
      expect(mirrored.height).toBeCloseTo(node.height, 6);
      expect(mirrored.label.anchor).toBe(
        node.label.anchor === 'start' ? 'end' : node.label.anchor === 'end' ? 'start' : 'middle',
      );
    }
    expect(ltr.nodes.find((n) => n.kind === 'income')?.label.anchor).toBe('end');
    expect(ltr.nodes.find((n) => n.kind === 'sub')?.label.anchor).toBe('start');
    expect(ltr.nodes.find((n) => n.kind === 'budget')?.label.anchor).toBe('middle');

    // A flow's ribbon leaves the source's edge facing Budget, which swaps sides in right-to-left.
    const source = ltr.nodes.find((n) => n.kind === 'income')!;
    const link = ltr.links.find((l) => l.source === source.id)!;
    const rtlSource = rtl.nodes.find((n) => n.id === source.id)!;
    const rtlLink = rtl.links.find((l) => l.id === link.id)!;
    const startX = (d: string) => Number(/^M (-?[\d.]+)/.exec(d)?.[1]);
    expect(startX(link.d)).toBeCloseTo(source.x + source.width, 1);
    expect(startX(rtlLink.d)).toBeCloseTo(rtlSource.x, 1);
    expect(link.d).not.toBe(rtlLink.d);
  });

  // Without a slot of its own, each thin bar's label was pushed further down than the last, away from its bar.
  test.each([1, 12, 40])('labels stay level with their bars where %i categories are thin', (thin) => {
    const graph = graphOf([
      ['Rent', 5000],
      ...Array.from({ length: thin }, (_, i) => [`Thin ${i}`, 1 + i / 10] as const),
    ]);
    const { nodes, links, height } = layoutIncomeBreakdown(graph, 1000);
    for (const node of nodes.filter((n) => n.column !== 'budget')) {
      const middle = node.y + node.height / 2;
      // The label's two lines: the name's baseline 12px into its 28px, the figure's 26px.
      expect(Math.abs(node.label.y1 - 12 + 14 - middle), node.name).toBeLessThan(3);
      expect(node.y, node.name).toBeGreaterThanOrEqual(0);
      expect(Math.max(node.y + node.height, node.label.y2), node.name).toBeLessThanOrEqual(height);
    }
    for (const column of ['source', 'master', 'sub']) {
      const tops = nodes.filter((n) => n.column === column).map((n) => n.label.y1);
      for (let i = 1; i < tops.length; i++) expect(tops[i] - tops[i - 1]).toBeGreaterThanOrEqual(28);
    }
    // One scale for all: a bar's height and a flow's width at each end are its money, thin or not.
    const rent = nodes.find((n) => n.name === 'Rent')!;
    const scale = rent.height / rent.value;
    expect(scale).toBeGreaterThan(0);
    for (const node of nodes) expect(Math.abs(node.height - node.value * scale), node.name).toBeLessThan(0.05);
    for (const link of links) {
      const ys = [...link.d.matchAll(/(-?[\d.]+) (-?[\d.]+)(?= [CLZ])/g)].map((m) => Number(m[2]));
      expect(Math.abs(ys[ys.length - 1] - ys[0] - link.value * scale), link.id).toBeLessThan(0.05);
    }
  });
});

describe('income breakdown route', () => {
  test('the tab survives a reload and a shared link', () => {
    const route = { page: 'reports' as const, tab: 'income-breakdown' as const };
    const [path, query] = hrefOf(route).split('?');
    expect(path).toBe('/reports/income-breakdown');
    expect(parseRoute(path, query)).toEqual(route);
  });
});
