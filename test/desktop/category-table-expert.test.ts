// The category table beside YNAB's, as an expert reviewing it found it (2026-11-29), and what changed:
// - overspent pills told cash from credit by colour alone; each now carries a mark (a card, or "!") and says it in words;
// - Uncategorized's yellow pill said "overspent on a credit card", which no category was; it now says what it is;
// - a cash-overspent category's bar was amber when its overspending was owed on a card; YNAB draws it red either way;
// - a picked row was the accent's peach, the overspent pills' hue; it is now YNAB's lavender (budget-states.test.ts);
// - Undo, Redo and Recent Moves were icons alone; they carry their words where the names' column has the room;
// - the Activity figure's address listed the whole month in a new tab; it now carries the category's search;
// - the inspector's month figures ignored a filter; under one they add up the categories it lists (selection.ts).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse, parseSelectors, readStyles, type Rule } from '../support/css.mjs';
import { CASH_OVERSPENT_TIP, pillTip, UNCATEGORIZED_CREDIT_TIP } from '../../src/desktop/model/pill';
import { pickedTotals } from '../../src/desktop/model/selection';
import { currencyOf } from '../../src/engine/core/currency';
import { type Month, UNCATEGORIZED } from '../../src/engine/budget';

const usd = currencyOf('en_US', 'USD', 'en_US');
const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const ALL = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style');
const source = (file: string) => readFileSync(`${ROOT}${file}`, 'utf8');

describe("an overspent pill's words", () => {
  it('says cash overspending in words, not by red alone', () => {
    expect(pillTip(usd, -100, false, false, undefined)).toEqual([CASH_OVERSPENT_TIP]);
  });
  it('says overspending owed on a card', () => {
    expect(pillTip(usd, -100, false, true, undefined)[0]).toMatch(/^Overspent on a credit card/);
  });
  it("says Uncategorized's card spending is uncategorized, not overspent", () => {
    expect(pillTip(usd, -35, false, true, undefined, true)).toEqual([UNCATEGORIZED_CREDIT_TIP]);
    expect(UNCATEGORIZED_CREDIT_TIP).not.toMatch(/overspent/i);
  });
  it("leaves YNAB4's kept overspending to its arrow's words", () => {
    expect(pillTip(usd, -100, true, false, undefined)).toEqual(['Overspending stays in this category next month']);
  });
  it('says nothing more for money there', () => {
    expect(pillTip(usd, 100, false, false, undefined)).toEqual([]);
  });
});

describe("an overspent category's bar", () => {
  it('is red whichever way the overspending is owed: no amber override for a card', () => {
    const credit = ALL.filter((r) => parseSelectors(r.selector).includes('.dd-bar.credit'));
    expect(credit.flatMap((r) => r.declarations.map((d) => d.prop))).not.toContain('--d-bar-over');
  });
});

describe('Undo, Redo and Recent Moves', () => {
  // 2026-12-04: their words showed while the names' column was wide and went when the inspector opened and narrowed it,
  // so the toolbar changed with the inspector. Icons alone at every width now, named by their tooltips and labels.
  it('are icons alone at every width, the inspector open or shut', () => {
    expect(ALL.filter((r) => parseSelectors(r.selector).includes('.dd-tool-text'))).toEqual([]);
  });
});

describe("the Activity figure's address", () => {
  it("carries the category's search, so a new tab lists its transactions alone", () => {
    expect(source('src/desktop/budget/ActivityPopover.tsx')).toMatch(/href=\{hrefFor\(\{ page: 'accounts', accountId: 'all', search: open\.categorySearch\(categoryId\)/);
  });
});

describe("the inspector's month figures under a filter", () => {
  const month = {
    month: '2026-11',
    categories: { a: [0, -100, -100], b: [40, -60, -20], c: [500, -10, 600], [UNCATEGORIZED]: [0, -35, -35] },
  } as unknown as Month;
  it("add up the categories listed, as YNAB's Overspent summary does", () => {
    expect(pickedTotals(month, [UNCATEGORIZED, 'a', 'b'], usd)).toEqual({ budgeted: 40, activity: -195, available: -155, start: 0 });
  });
});

// The page stayed blank for its first 300 ms while the sidebar already drew its bars; the placeholder is now mounted from
// the first frame (no timer gates it) and fades in after a short delay, so a quick read still never flashes it hard.
describe('while the budget is read', () => {
  it('draws the placeholder at once, not after a wait', () => {
    expect(source('src/desktop/app/Reading.tsx')).toMatch(/page === 'budget' \? <Skeleton \/>/);
    expect(source('src/desktop/app/Reading.tsx')).not.toMatch(/shown && <Skeleton/);
  });
  it('fades it in, unless motion is reduced', () => {
    const css = parse(readStyles(ROOT, 'src/desktop/app/reading.css').css).filter((r): r is Style => r.kind === 'style');
    const fade = css.filter((r) => parseSelectors(r.selector).includes('.dd-skel-page') && r.contexts.some((c) => c.includes('prefers-reduced-motion: no-preference')));
    expect(fade.flatMap((r) => r.declarations.map((d) => d.value))).toContain('dd-skel-in 200ms ease-out 150ms both');
  });
});
