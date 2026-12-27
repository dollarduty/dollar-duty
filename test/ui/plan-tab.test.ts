// @vitest-environment happy-dom
// What the Budget tab draws from the three numbers desktop shows for a category in a month (budgeted, activity,
// available): which categories are in view under a filter, what a progress bar says, and which month opens. The
// tab is mounted the way the app mounts it and read off the page.
import { act } from '../support/render';
import { runs } from '../support/runs';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchListeners } from '../support/listeners';
import { category, mountPlan, monthOf } from '../support/plan';
import { clearPhone } from '../support/provider';
import { UNCATEGORIZED } from '../../src/engine/core/schema';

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

let open: ReturnType<typeof mountPlan>[] = [];
const mount = (...args: Parameters<typeof mountPlan>) => open[open.push(mountPlan(...args)) - 1];
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 18) }));
afterEach(() => {
  for (const m of open) m.unmount();
  open = [];
  data.clear();
  clearPhone();
  vi.useRealTimers();
});

/** One category in "Bills" with the given month's cents, and the bar the tab draws for it. */
function bar(row: [number, number, number]) {
  const plan = mount({
    categories: [category('A1', 'Bills')],
    months: [monthOf('2026-10', { A1: row })],
    prefs: { bars: true },
  });
  const el = plan.root.querySelector('.cat-bar')!;
  const grow = (part: string) => Number(el.querySelector<HTMLElement>(`.cat-bar-${part}`)?.style.flexGrow ?? 0);
  // Each figure is isolated for right-to-left text (\u2068…\u2069); the words are compared without the marks.
  const words = (s: string | null | undefined) => s?.replace(/[\u2068\u2069]/g, '') ?? null;
  return {
    tone: [...el.classList].find((c) => c.startsWith('t-')),
    parts: { spent: grow('spent'), available: grow('available'), over: grow('over') },
    label: words(el.getAttribute('aria-label')),
    caption: words(plan.root.querySelector('.cat-bar-caption')?.textContent),
  };
}

describe('progress bar', () => {
  it('is what was spent, striped, beside what is left', () => {
    const b = bar([3_000_000, -2_800_000, 200_000]);
    expect(b).toMatchObject({ tone: 't-funded', parts: { spent: 28_000, available: 2_000, over: 0 } });
    expect(b.label).toBe('Spent $28,000.00 · $2,000.00 left');
    expect(b.caption).toBe('Spent $28,000.00 of $30,000.00');
  });
  it('counts money carried over from earlier months', () => {
    // 100 budgeted, 400 carried in, 250 spent: 250 of 500
    expect(bar([10_000, -25_000, 25_000])).toMatchObject({
      parts: { spent: 250, available: 250 },
      caption: 'Spent $250.00 of $500.00',
    });
  });
  it('is all money left for a category nothing was spent from, and bare track for one with nothing', () => {
    expect(bar([2_000_000, 0, 2_000_000])).toMatchObject({ parts: { spent: 0, available: 20_000 }, caption: null });
    expect(bar([0, 0, 0])).toMatchObject({
      parts: { spent: 0, available: 0, over: 0 },
      label: 'Nothing assigned or spent',
      caption: null,
    });
  });
  it('splits an overspent bar into what was funded and what was not', () => {
    // The YNAB screenshot's Utilities: 26,000 spent of 10,000.
    const b = bar([1_000_000, -2_600_000, -1_600_000]);
    expect(b).toMatchObject({ tone: 't-over', parts: { spent: 10_000, available: 0, over: 16_000 } });
    expect(b.caption).toBe('Overspent · $26,000.00 of $10,000.00');
    // Nothing budgeted or carried in: none of it was funded, so it is all overspent.
    expect(bar([0, -50_000, -50_000])).toMatchObject({ tone: 't-over', parts: { spent: 0, over: 500 } });
    // Overspent by carrying a negative balance in, with nothing spent this month.
    expect(bar([0, 0, -3_000])).toMatchObject({ tone: 't-over', parts: { spent: 0, over: 30 }, caption: 'Overspent' });
  });
  it('shows money a refund brought in as money left', () => {
    expect(bar([0, 4_000, 4_000])).toMatchObject({ parts: { spent: 0, available: 40 }, caption: null });
  });
});

describe('filters', () => {
  const categories = [
    category('A1', 'Bills', 'Rent'),
    category('A2', 'Bills', 'Power'),
    category('A3', 'Fun', 'Movies'),
    category('A4', 'Fun', 'Books'),
  ];
  const rows = { A1: [3_000_000, -2_800_000, 200_000], A2: [0, -500, -500], A3: [0, 0, 0], A4: [500, 0, 500] } as {
    [id: string]: [number, number, number];
  };
  const names = (filter: string) =>
    mount({ categories, months: [monthOf('2026-10', rows)], prefs: { filter } }).groups();

  it('match desktop numbers', () => {
    expect(names('all')).toEqual([
      ['Bills', ['Rent', 'Power']],
      ['Fun', ['Movies', 'Books']],
    ]);
    expect(names('overspent')).toEqual([['Bills', ['Power']]]);
    expect(names('available')).toEqual([
      ['Bills', ['Rent']],
      ['Fun', ['Books']],
    ]);
    expect(names('budgeted')).toEqual([
      ['Bills', ['Rent']],
      ['Fun', ['Books']],
    ]);
    expect(names('activity')).toEqual([['Bills', ['Rent', 'Power']]]);
  });

  it('says which view is on, and when it leaves nothing to show', () => {
    const plan = mount({ categories, months: [monthOf('2026-10', { A1: [0, 0, 0] })], prefs: { filter: 'overspent' } });
    expect(plan.root.querySelector('.filter-note')!.textContent).toBe('Overspent · nothing to show this month');
  });
});

describe('groups under a filter', () => {
  const categories = [
    category('A1', 'Bills'),
    category('A2', 'Bills'),
    category('A3', 'Fun'),
    { ...category('A4', 'Income'), income: true },
  ];
  const month = fc.record({
    A1: fc.tuple(
      fc.integer({ min: -100000, max: 100000 }),
      fc.integer({ min: -100000, max: 100000 }),
      fc.integer({ min: -100000, max: 100000 }),
    ),
    A2: fc.tuple(
      fc.integer({ min: -100000, max: 100000 }),
      fc.integer({ min: -100000, max: 100000 }),
      fc.integer({ min: -100000, max: 100000 }),
    ),
    A3: fc.tuple(
      fc.integer({ min: -100000, max: 100000 }),
      fc.integer({ min: -100000, max: 100000 }),
      fc.integer({ min: -100000, max: 100000 }),
    ),
  });
  /** A group header's Budgeted and Balance as drawn. */
  const totals = (plan: ReturnType<typeof mountPlan>) =>
    new Map(
      [...plan.root.querySelectorAll('section')].map((s) => [
        s.querySelector('.cat-group-title')!.textContent!,
        [...s.querySelectorAll('.cat-group .col')]
          .map((c) => c.textContent!.replace(c.querySelector('.col-label')!.textContent!, ''))
          .join(' / '),
      ]),
    );

  it('leaves out Income and keeps every other category in its group', () => {
    const plan = mount({ categories, months: [monthOf('2026-10', { A1: [0, 0, 0], A2: [0, 0, 0], A3: [0, 0, 0] })] });
    expect(plan.groups()).toEqual([
      ['Bills', ['Category A1', 'Category A2']],
      ['Fun', ['Category A3']],
    ]);
  });

  it('group totals are the same under every filter; rows are a subset in order', () => {
    fc.assert(
      fc.property(month, (rows) => {
        const all = mountPlan({ categories, months: [monthOf('2026-10', rows)], prefs: { filter: 'all' } });
        const everything = new Map(all.groups());
        const want = totals(all);
        all.unmount();
        for (const filter of ['overspent', 'available', 'budgeted', 'activity']) {
          const plan = mountPlan({ categories, months: [monthOf('2026-10', rows)], prefs: { filter } });
          for (const [group, shown] of plan.groups()) {
            const order = everything.get(group)!;
            expect(shown.every((n) => order.includes(n))).toBe(true);
            expect(shown).toEqual(order.filter((n) => shown.includes(n)));
            expect(totals(plan).get(group)).toBe(want.get(group));
          }
          plan.unmount();
        }
      }),
      { numRuns: runs(60) },
    );
  }, 60_000);

  it('only "all" keeps a group with no rows', () => {
    const plan = mount({ categories, months: [monthOf('2026-10', {})], prefs: { filter: 'all' } });
    expect(plan.groups().map(([g]) => g)).toEqual(['Bills', 'Fun']);
    expect(mount({ categories, months: [monthOf('2026-10', {})], prefs: { filter: 'overspent' } }).groups()).toEqual(
      [],
    );
    expect(
      mount({ categories, months: [monthOf('2026-10', { A3: [0, 0, -500] })], prefs: { filter: 'overspent' } })
        .groups()
        .map(([g]) => g),
    ).toEqual(['Fun']);
  });

  it('shows no overspent badge on a group header, whatever the filter', () => {
    // A1 overspent (carried in, nothing spent); A2 spent but funded.
    const rows = { A1: [0, 0, -500], A2: [0, -100, -0.4] } as { [id: string]: [number, number, number] };
    for (const filter of ['all', 'activity'])
      expect(
        mount({ categories, months: [monthOf('2026-10', rows)], prefs: { filter } }).root.querySelector(
          'section .cat-group .over-count',
        ),
      ).toBeNull();
    expect(mount({ categories, months: [monthOf('2026-10', rows)], prefs: { filter: 'activity' } }).groups()).toEqual([
      ['Bills', ['Category A2']],
    ]);
  });
});

describe('the Uncategorized row', () => {
  it('sits first while there is uncategorised money, and is read-only', () => {
    const plan = mountPlan({
      categories: [category('A1', 'Bills')],
      months: [monthOf('2026-10', { A1: [0, 0, 0], [UNCATEGORIZED]: [0, -3500, -3500] })],
    });
    const section = plan.root.querySelector('section')!;
    expect(section.querySelector('.cat-group-title')!.textContent).toBe('Uncategorized Transactions');
    // A read-only row is a div, not a button, so it cannot open the budget keypad.
    expect(section.querySelector('.cat-row')!.tagName).toBe('DIV');
    expect(section.textContent).toContain('Uncategorized');
  });

  it('is absent when there is no uncategorised money', () => {
    const plan = mountPlan({ categories: [category('A1', 'Bills')], months: [monthOf('2026-10', { A1: [0, 0, 0] })] });
    expect(plan.root.querySelector('section .cat-group-title')!.textContent).toBe('Bills');
  });
});

describe('the Hidden Categories group', () => {
  it('sits last, with each hidden category tappable as a normal budget row', () => {
    const plan = mountPlan({
      categories: [category('A1', 'Bills')],
      hiddenCategories: [
        { id: 'hc1', name: 'Everyday Expenses: Groceries', group: 'Hidden Categories', income: false },
      ],
      months: [monthOf('2026-10', { A1: [0, 0, 0], hc1: [0, -1000, -1000] })],
    });
    const sections = [...plan.root.querySelectorAll('section')];
    const row = sections.at(-1)!.querySelector('.cat-row')!;
    expect(row.textContent).toContain('Everyday Expenses: Groceries');
    expect(row.tagName).toBe('BUTTON');
  });

  const hidden = (id: string) => ({ id, name: `Old ${id}`, group: 'Hidden Categories', income: false });
  const withHidden = (rows: Record<string, [number, number, number]>, prefs = {}) =>
    mount({
      categories: [category('A1', 'Bills')],
      hiddenCategories: [hidden('hc1'), hidden('hc2')],
      months: [monthOf('2026-10', { A1: [0, 0, 0], ...rows })],
      prefs,
    });

  it('has the groups’ own columns and its chevron first, but reads quieter than a group', () => {
    const plan = withHidden({ hc1: [500, 0, 4000], hc2: [0, 0, 475] });
    const [group, header] = [...plan.root.querySelectorAll('.cats section')].map(
      (s) => s.querySelector('button[aria-expanded]')!,
    );
    expect(header.querySelector('.cat-group-title')!.textContent).toBe('2 hidden categories');
    expect([...header.children].map((c) => c.tagName)).toEqual([...group.children].map((c) => c.tagName));
    expect(header.firstElementChild!.classList).toContain('chevron');
    expect([...header.querySelectorAll('.col-label')].map((l) => l.textContent)).toEqual(
      [...group.querySelectorAll('.col-label')].map((l) => l.textContent),
    );
    expect([...header.querySelectorAll('.col .money')].map((m) => m.textContent)).toEqual(['$5.00', '$44.75']);
    expect([header, group].map((h) => h.classList.contains('quiet'))).toEqual([true, false]);
  });

  it('folds and opens in place when the line is tapped', async () => {
    const plan = withHidden({});
    const line = () => plan.root.querySelector<HTMLElement>('.cats-hidden button[aria-expanded]')!;
    const was = line().getAttribute('aria-expanded');
    await act(() => line().click());
    expect(line().getAttribute('aria-expanded')).toBe(was === 'true' ? 'false' : 'true');
  });

  it('is absent when nothing is hidden', () => {
    const plan = mountPlan({ categories: [category('A1', 'Bills')], months: [monthOf('2026-10', { A1: [0, 0, 0] })] });
    expect([...plan.root.querySelectorAll('.cat-group-title')].map((t) => t.textContent)).toEqual(['Bills']);
    expect(plan.root.querySelector('.cats-hidden')).toBeNull();
  });
});

it('ends with the categories, with no Total row: the month’s summary says it', () => {
  const plan = mount({
    categories: [category('A1', 'Bills'), category('A2', 'Fun')],
    months: [monthOf('2026-10', { A1: [10000, -2500, 7500], A2: [5000, 0, 5000] })],
  });
  expect(plan.groups().map(([g]) => g)).toEqual(['Bills', 'Fun']);
  expect(plan.root.querySelector('.cats')!.textContent).not.toMatch(/Total|\$150\.00|\$125\.00/);
});

describe('touches on the list', () => {
  it('are listened to only while the tab is on show, and once', async () => {
    const watch = watchListeners();
    try {
      const plan = mount({
        categories: [category('A1', 'Bills')],
        months: [monthOf('2026-09', { A1: [0, 0, 0] }), monthOf('2026-10', { A1: [0, 0, 0] })],
      });
      await plan.show(true);
      const scroller = () => plan.root.querySelector('.tab-scroller')!;
      const first = scroller();
      const listening = watch.on(first).length;
      expect(listening).toBeGreaterThan(0);
      await plan.show(false);
      expect(watch.on(first)).toEqual([]);
      await plan.show(true);
      await plan.show(true);
      expect(watch.on(scroller())).toHaveLength(listening);
    } finally {
      watch.stop();
    }
  });
});

describe('which month opens', () => {
  const months = fc
    .uniqueArray(fc.constantFrom('2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'), { maxLength: 6 })
    .map((ms) => ms.sort());
  const now = fc.constantFrom([2026, 4], [2026, 7], [2026, 9], [2026, 11]);
  const categories = [category('A1', 'Bills')];
  const open = (ms: string[]) => mountPlan({ categories, months: ms.map((m) => monthOf(m, { A1: [0, 0, 0] })) });

  it('is this month if the budget has it, else the latest before it, else the first, else nothing', () => {
    fc.assert(
      fc.property(months, now, (ms, [y, m]) => {
        vi.setSystemTime(new Date(y, m, 18));
        const thisMonth = `${y}-${String(m + 1).padStart(2, '0')}`;
        const plan = open(ms);
        const upToNow = ms.filter((x) => x <= thisMonth);
        expect(plan.shown()).toBe(ms.length ? (upToNow.length ? upToNow[upToNow.length - 1] : ms[0]) : null);
        plan.unmount();
      }),
    );
  }, 60_000);

  it("is the one picked from the list of the budget's months", async () => {
    await fc.assert(
      fc.asyncProperty(
        months.filter((ms) => ms.length > 0),
        fc.nat(),
        async (ms, pick) => {
          const plan = open(ms);
          const want = ms[pick % ms.length];
          // The title opens a popover on the page with the year's twelve months; the budget's months are all in 2026.
          await act(() => plan.root.querySelector<HTMLButtonElement>('.budget-bar .month-picker')!.click());
          const cells = [
            ...document.querySelectorAll<HTMLButtonElement>(
              '.month-pop-page:not([aria-hidden="true"]) .month-pop-month',
            ),
          ];
          await act(() => cells[Number(want.slice(5)) - 1].click());
          expect(plan.shown()).toBe(want);
          plan.unmount();
        },
      ),
    );
  }, 60_000);

  it('lays the months either side beside it, across the turn of a year', async () => {
    // They come once the screen is still (months-beside.test.ts).
    const still = () => act(() => new Promise((r) => setTimeout(r, 80)));
    vi.setSystemTime(new Date(2026, 11, 18));
    const december = mountPlan({
      categories,
      months: ['2026-11', '2026-12', '2027-01', '2027-03'].map((m) => monthOf(m, { A1: [0, 0, 0] })),
    });
    expect(december.shown()).toBe('2026-12');
    await still();
    expect(december.pages()).toEqual(['before', 'shown', 'after']);
    december.unmount();
    vi.setSystemTime(new Date(2027, 0, 18));
    const january = mountPlan({
      categories,
      months: ['2026-11', '2026-12', '2027-01', '2027-03'].map((m) => monthOf(m, { A1: [0, 0, 0] })),
    });
    expect(january.shown()).toBe('2027-01');
    await still();
    // No month sits between January and March in the budget, so none is laid out after it.
    expect(january.pages()).toEqual(['before', 'shown']);
  });
});
