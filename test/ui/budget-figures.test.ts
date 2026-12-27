// @vitest-environment happy-dom
// The Budget screen's own arithmetic: group totals and the amounts changed on this phone before they sync.
// The month numbers come from src/engine/core/math.ts (checked against desktop); these tests check that the screen
// adds them up the way desktop would, in whole cents, and that nothing is lost between the numbers and the glass.
import { runs } from '../support/runs';
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { category, mountPlan, monthOf, MONTH, money } from '../support/plan';

// Node 26 has a localStorage global of its own that refuses to work without a file; the app only needs the web API.
const data = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  },
});
const mounted: ReturnType<typeof mountPlan>[] = [];

interface Case {
  /** [budgeted, activity, available] per category, in cents. */
  cats: [number, number, number][];
  groupOf: number[];
  availableToBudget: number;
  /** Phone-side budget changes: category index → new budgeted, in cents. */
  edits: Map<number, number>;
}

function mount(c: Case, hide = false) {
  const categories = c.cats.map((_, i) => category(`c${i}`, `Group ${c.groupOf[i]}`, `Category ${i}`));
  // The month as the view gives it: amounts budgeted on this phone are already in it, moving Available to Budget.
  const shown = c.cats.map(([budgeted, activity, available], i) => {
    const edit = c.edits.get(i);
    return edit === undefined ? [budgeted, activity, available] : [edit, activity, available + edit - budgeted];
  });
  const delta = c.cats.reduce((sum, [budgeted], i) => sum + (c.edits.has(i) ? c.edits.get(i)! - budgeted : 0), 0);
  const summary = monthOf(MONTH, Object.fromEntries(shown.map((v, i) => [`c${i}`, v as [number, number, number]])), {
    availableToBudget: (c.availableToBudget - delta) / 100,
    waiting: [...c.edits.keys()].map((i) => `c${i}`),
  });
  const plan = mountPlan({ categories, months: [summary], prefs: { hideAmounts: hide } });
  mounted.push(plan);
  return plan.root;
}

/** What the screen says: the Available to Budget figure and each group's Budgeted and Balance. */
function read(root: HTMLElement) {
  const groups = new Map<string, { budgeted: string; balance: string }>();
  for (const s of root.querySelectorAll('section')) {
    // A group header reads "Budgeted <figure> Balance <figure>": the figure is what follows each label.
    const [budgeted, balance] = [...s.querySelectorAll('.cat-group .col')].map((col) =>
      col.textContent!.replace(col.querySelector('.col-label')!.textContent!, ''),
    );
    groups.set(s.querySelector('.cat-group-title')!.textContent!, { budgeted, balance });
  }
  return { atb: root.querySelector('.atb-amount')!.textContent!, groups };
}

/** What desktop would show, adding whole cents. */
function expected(c: Case) {
  const groups = new Map<string, { budgeted: number; balance: number }>();
  let delta = 0;
  c.cats.forEach(([budgeted, _activity, available], i) => {
    const edit = c.edits.get(i);
    const d = edit === undefined ? 0 : edit - budgeted;
    delta += d;
    const g = groups.get(`Group ${c.groupOf[i]}`) ?? { budgeted: 0, balance: 0 };
    g.budgeted += edit ?? budgeted;
    g.balance += available + d;
    groups.set(`Group ${c.groupOf[i]}`, g);
  });
  return { atb: c.availableToBudget - delta, groups };
}

afterEach(() => {
  for (const plan of mounted.splice(0)) plan.unmount();
  data.clear();
});

const amount = fc.integer({ min: -200_000_000, max: 200_000_000 });
const caseArb = fc.integer({ min: 1, max: 12 }).chain((n) =>
  fc.record({
    cats: fc.array(fc.tuple(amount, amount, amount), { minLength: n, maxLength: n }),
    groupOf: fc.array(fc.integer({ min: 0, max: 3 }), { minLength: n, maxLength: n }),
    availableToBudget: amount,
    edits: fc.array(fc.tuple(fc.integer({ min: 0, max: n - 1 }), amount), { maxLength: 6 }).map((e) => new Map(e)),
  }),
);

describe('Budget screen figures', () => {
  it('sums group totals and Available to Budget in whole cents, with and without changes made on this phone', () => {
    fc.assert(
      fc.property(caseArb, (c) => {
        const root = mount(c);
        const got = read(root);
        const want = expected(c);
        expect(got.atb).toBe(money(want.atb));
        expect(got.groups.size).toBe(want.groups.size);
        for (const [name, g] of want.groups)
          expect(got.groups.get(name)).toEqual({ budgeted: money(g.budgeted), balance: money(g.balance) });
        mounted.pop()!.unmount();
      }),
      { numRuns: runs(300) },
    );
  }, 60_000);

  it('adds tenths and hundredths the way whole cents do', () => {
    const c: Case = {
      cats: [
        [10, 0, 10],
        [20, 0, 20],
        [5, 0, 5],
        [100, 0, 1005],
      ],
      groupOf: [0, 0, 0, 0],
      availableToBudget: 0,
      edits: new Map(),
    };
    expect(read(mount(c)).groups.get('Group 0')).toEqual({ budgeted: money(135), balance: money(1040) });
  });

  it('masks every figure when Hide Amounts is on', () => {
    const c: Case = { cats: [[30000, -35000, -5000]], groupOf: [0], availableToBudget: 123456, edits: new Map() };
    // The group and category names in these cases end in a digit; everything else on the screen is a figure,
    // except the month in the bar and the title (a date) and the Cover bar's count of categories.
    const list = mount(c, true).querySelector('.budget-pager')!.cloneNode(true) as HTMLElement;
    for (const count of list.querySelectorAll('.cover-count')) count.textContent = '';
    expect(list.textContent!.replace(/(Group|Category) \d/g, '')).not.toMatch(/\d/);
  });

  it('shows each category figure as given', () => {
    const c: Case = { cats: [[30000, -35000, -5000]], groupOf: [0], availableToBudget: 0, edits: new Map() };
    const root = mount(c);
    expect(root.textContent).toContain('300.00');
    expect(root.textContent).toContain('−$50.00');
  });

  it('draws no Outflows column, and no month totals row', () => {
    const c: Case = {
      cats: [
        [30000, -35000, -5000],
        [10000, -1000, 9000],
      ],
      groupOf: [0, 0],
      availableToBudget: 0,
      edits: new Map(),
    };
    const root = mount(c);
    // A category row shows budgeted and balance, with no outflows between them.
    const row = root.querySelector('.cat-row')!;
    const cells = [...row.querySelectorAll('.cat-budgeted, .cat-avail')];
    expect(cells[0].textContent).toBe('$300.00');
    expect(cells[1].textContent).toBe('−$50.00');
    expect(root.textContent).not.toContain('Outflows');
    expect(root.querySelector('.cat-totals')).toBeNull();
  });
});
