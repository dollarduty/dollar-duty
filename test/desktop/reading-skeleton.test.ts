// The placeholder over a budget being read: it stays a moment once shown, and it is drawn as the budget page is (rows
// to fill a tall window, the layout the reader last chose), with only the budget's own words and figures as bars.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUDGET_SIZES_KEY, BUDGETED_WORD_KEY, holdFor, LEAST_SHOWN_MS, parseBudgetSizes, parseSidebarShape, rememberedBudgetedWord, SHOW_AFTER_MS, SIDEBAR_SHAPE_KEY, skeletonRows } from '../../src/desktop/model/reading-skeleton';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('how long the placeholder stays', () => {
  it('is not held when the read ended before it showed', () => {
    expect(holdFor(0)).toBe(0);
    expect(holdFor(SHOW_AFTER_MS - 1)).toBe(0);
  });
  it('is held to its least time once shown, then let go', () => {
    expect(holdFor(SHOW_AFTER_MS)).toBe(LEAST_SHOWN_MS);
    expect(holdFor(SHOW_AFTER_MS + 100)).toBe(LEAST_SHOWN_MS - 100);
    expect(holdFor(SHOW_AFTER_MS + LEAST_SHOWN_MS)).toBe(0);
    expect(holdFor(60_000)).toBe(0);
  });
});

describe('the rows it draws', () => {
  it('start with a group, mix groups and categories, and are the same every time', () => {
    const rows = skeletonRows(30, 2);
    expect(rows).toHaveLength(30);
    expect(rows[0]?.group).toBe(true);
    expect(rows.filter((r) => r.group).length).toBeGreaterThan(3);
    expect(rows.filter((r) => !r.group).length).toBeGreaterThan(15);
    expect(skeletonRows(30, 2)).toEqual(rows);
  });
  it('give each month its Assigned and Activity bar, of unequal widths', () => {
    const rows = skeletonRows(30, 3);
    expect(rows.every((r) => r.figures.length === 3)).toBe(true);
    const widths = new Set(rows.flatMap((r) => r.figures.flat()));
    expect(widths.size).toBeGreaterThan(3);
    expect(Math.max(...widths)).toBeLessThanOrEqual(70);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(30);
  });
});

describe('the placeholder is the budget page, not a different layout', () => {
  const tsx = read('src/desktop/app/Reading.tsx');
  const css = read('src/desktop/app/reading.css');
  it('follows the months, the inspector and Compact rows the reader chose', () => {
    expect(tsx).toContain('dd.desktop.budgetMonths');
    expect(tsx).toContain('dd.desktop.inspector');
    expect(tsx).toContain('dd.desktop.budgetCompact');
  });
  it('draws the words that never change as words, and the inspector docked beside the page', () => {
    for (const w of ['Category', 'Activity', 'Available']) expect(tsx).toContain(w);
    expect(tsx).toContain('<aside className="dd-panel dd-inspector"');
  });
  it("is drawn in the budget page's own classes, so every line and control is where the page's is", () => {
    for (const c of ['dd-budget-wrap', 'dd-budget-page', 'dd-register dd-budget', 'dd-head-cards', 'dd-corner-actions-line', 'dd-month-card', 'dd-head-names', 'dd-rows-control', 'dd-insp-card']) expect(tsx).toContain(c);
    expect(tsx).toContain('<BudgetFilter');
    expect(tsx).toContain('<MonthStrip');
    expect(tsx).toContain('groupHeadBox');
    expect(tsx).toContain('nameBox} ${pickedBox');
  });
  it('can be neither pressed nor focused', () => {
    expect(tsx).toMatch(/className="dd-budget-wrap dd-skel-fade" aria-hidden="true" inert/);
  });
  it('fades in only what was a bar when the budget arrives, so the controls already drawn never blink', () => {
    expect(css).toContain('.dd-arrive:not(:has(.dd-budget))');
    expect(css).toContain('.dd-arrive :is(.dd-budget tbody, .dd-month-hero, .dd-panel-body)');
  });
  it('fades them once: the arrival goes when its fade ends, or every month step (new rows) would fade again', () => {
    expect(read('src/desktop/app/App.tsx')).toMatch(/className=\{settled && !read \? 'dd-arrive' : undefined\} onAnimationEnd=\{\(e\) => e\.animationName === 'dd-arrive' && setRead\(true\)\}/);
  });
  it('sweeps one light across the window, and stills it for Reduce Motion', () => {
    expect(css).toMatch(/\) fixed 0 0/);
    expect(css).toMatch(/prefers-reduced-motion: no-preference\)\s*{\s*\.dd-skel\s*{/);
  });
  it('is shaped for the page being read, not always the budget', () => {
    expect(tsx).toMatch(/page === 'budget' \? <Skeleton \/>/);
    expect(tsx).toContain('<TableSkeleton');
    expect(tsx).toContain('<ReportsSkeleton');
    expect(read('src/desktop/app/App.tsx')).toContain('page={route.page}');
  });
  it('gives every placeholder a row height of its own, so no page collapses its rows', () => {
    expect(css).toMatch(/\.dd-skel-page\s*{\s*--dd-row: 41px/);
  });
  it('keeps the pane at least names plus one month wide, as the page does, so a narrow window cuts months off, not the figures', () => {
    expect(css).toMatch(/\.dd-skel-pane\s*{[^}]*min-width: var\(--dd-page-least, 670px\)/);
  });
  it('names the inspector summary lines that are always the same words', () => {
    for (const w of ["'Left over from last month'", "'Budgeted'} this month`", "'Activity', 'Available']"]) expect(tsx).toContain(w);
  });
  it('draws Payees, Schedules and Accounts with the words and widths of their own column heads', () => {
    expect(tsx).toMatch(/payees: { heads: \['Name', 'Category', 'Rules', ''\], flex: \[671, 346, 170, 50\]/);
    expect(tsx).toMatch(/heads: \['', '', '', 'Date', 'Payee', 'Category', 'Memo', 'Outflow', 'Inflow', ''\]/);
    for (const w of ['Cleared', 'Uncleared', 'Working Balance', '+ Add Transaction']) expect(tsx).toContain(w);
    expect(tsx).toMatch(/schedules: { heads: \['Payee', 'Account', 'Category', 'Next date', 'Repeats', 'Amount', ''\]/);
    expect(tsx).toContain('Show hidden payees');
  });
  it('keys a table placeholder\'s cells by place, not width: Schedules has two 110-wide columns', () => {
    expect(tsx).not.toMatch(/key=\{w\} className="dd-skel-cell"/);
  });
  it('never wraps a column head\'s word, so a narrow Schedules page does not break "Next date" in two', () => {
    expect(css).toMatch(/\.dd-skel-label\s*{\s*white-space: nowrap/);
  });
});

describe('the word the first column wears', () => {
  it('is remembered only if it is a word the page uses', () => {
    expect(rememberedBudgetedWord('Assigned')).toBe('Assigned');
    expect(rememberedBudgetedWord('Budgeted')).toBe('Budgeted');
    expect(rememberedBudgetedWord('<img src=x>')).toBeNull();
    expect(rememberedBudgetedWord(null)).toBeNull();
  });
  it('is kept by the budget table and read by the placeholder, under the same key', () => {
    expect(read('src/desktop/budget/CategoryTable.tsx')).toContain('localStorage.setItem(BUDGETED_WORD_KEY, words.budgeted)');
    expect(read('src/desktop/app/Reading.tsx')).toContain('rememberedBudgetedWord(remembered(BUDGETED_WORD_KEY))');
    expect(BUDGETED_WORD_KEY).toBe('dd.desktop.budgetedWord');
  });
  it('lets the pane shrink and clip its months, so the docked inspector keeps its full width beside it', () => {
    const css = read('src/desktop/app/reading.css');
    const pane = css.match(/\.dd-skel-pane\s*{[^}]*}/)?.[0] ?? '';
    expect(pane).toMatch(/flex: 1 1 0/);
    expect(pane).toMatch(/overflow: hidden/);
    expect(css).toMatch(/\.dd-skel-panel\s*{[^}]*flex: none[^}]*width: 340px/);
  });
});

describe('the sidebar placeholder', () => {
  it('draws only known group titles and small counts from what was stored', () => {
    const ok = JSON.stringify([{ title: 'Cash', rows: 3 }, { title: 'Closed', rows: 0 }]);
    expect(parseSidebarShape(ok)).toEqual([{ title: 'Cash', rows: 3 }, { title: 'Closed', rows: 0 }]);
    expect(parseSidebarShape(JSON.stringify([{ title: '<b>x</b>', rows: 2 }]))).toBeNull();
    expect(parseSidebarShape(JSON.stringify([{ title: 'Cash', rows: -1 }]))).toBeNull();
    expect(parseSidebarShape(JSON.stringify([{ title: 'Cash', rows: 1.5 }]))).toBeNull();
    expect(parseSidebarShape(JSON.stringify([{ title: 'Cash', rows: 400 }]))?.[0]?.rows).toBe(12);
    expect(parseSidebarShape('not json')).toBeNull();
    expect(parseSidebarShape(null)).toBeNull();
  });
  it('is kept by the sidebar with titles and counts only, and read by it under the same key', () => {
    const side = read('src/desktop/app/Sidebar.tsx');
    expect(side).toContain('localStorage.setItem(SIDEBAR_SHAPE_KEY, shape)');
    expect(side).toContain('<SidebarSkeleton shape={seen} />');
    expect(side).toMatch(/title: g\.name, n: g\.accounts\.length/);
    expect(SIDEBAR_SHAPE_KEY).toBe('dd.desktop.sidebarShape');
  });
  it('fades in after a short delay, ease-out, together with the page placeholder', () => {
    const css = read('src/desktop/app/reading.css');
    expect(css).toMatch(/\.dd-skel-page,\s*\.dd-skel-fade\s*{\s*animation: dd-skel-in 200ms ease-out 150ms both/);
    expect(read('src/desktop/app/Sidebar.tsx')).toContain('className="dd-skel-fade"');
  });
});

describe('the columns come from the page\'s own sizing', () => {
  it('uses the page\'s functions on what the page measured last, not numbers of its own', () => {
    const tsx = read('src/desktop/app/Reading.tsx');
    for (const f of ['namesWidth(sizes?.chips ?? liveChips, sizes?.actions ?? 0, width)', 'figureWidth(width, count, names)', 'tableMinWidth(1, FIGURE_MIN, names)', 'columnWidths(figure)', 'storedPanelWidth(remembered(SIDE_PANEL_WIDTH_KEY))']) expect(tsx).toContain(f);
  });
  it('is kept by the budget page and read by the placeholder, under the same key', () => {
    expect(read('src/desktop/budget/BudgetPage.tsx')).toContain('localStorage.setItem(BUDGET_SIZES_KEY, JSON.stringify({ chips: chipsWidth, actions: actionsWidth, dates:');
    expect(read('src/desktop/app/Reading.tsx')).toContain('parseBudgetSizes(remembered(BUDGET_SIZES_KEY))');
    expect(BUDGET_SIZES_KEY).toBe('dd.desktop.budgetSizes');
  });
});

describe('the sizes the page measured last', () => {
  it('are read back as stored', () => {
    expect(parseBudgetSizes('{"chips":248,"actions":208.2,"dates":"en-US-u-nu-latn","more":true}')).toEqual({ chips: 248, actions: 208.2, dates: 'en-US-u-nu-latn', more: true });
    expect(parseBudgetSizes('{"chips":200,"actions":0,"least":90,"dates":"de"}')).toEqual({ chips: 200, actions: 0, dates: 'de', more: false });
  });
  it('are nothing when missing, damaged or out of range', () => {
    expect(parseBudgetSizes(null)).toBeNull();
    expect(parseBudgetSizes('not json')).toBeNull();
    expect(parseBudgetSizes('null')).toBeNull();
    expect(parseBudgetSizes('{"chips":-1,"actions":0,"least":90,"dates":"en"}')).toBeNull();
    expect(parseBudgetSizes('{"chips":200,"actions":1e9,"dates":"en"}')).toBeNull();
    expect(parseBudgetSizes('{"chips":"200","actions":0,"least":90,"dates":"en"}')).toBeNull();
  });
  it('never carry a stored locale that is not one, since it names the months', () => {
    expect(parseBudgetSizes('{"chips":200,"actions":0,"least":90,"dates":"<img src=x>"}')).toBeNull();
    expect(parseBudgetSizes('{"chips":200,"actions":0,"least":90,"dates":""}')).toBeNull();
  });
});
