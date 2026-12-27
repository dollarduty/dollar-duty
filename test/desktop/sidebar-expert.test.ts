// The sidebar beside YNAB's, as an expert reviewing both would check it (2026-11-28): a loan is not shown as alarm red,
// the balances keep their place when a scrollbar comes, the groups read as labels over their accounts, the budget's
// name says whose Dropbox it is in, and the amounts can be hidden from someone looking over a shoulder.
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles } from '../support/css.mjs';
import { accountItems } from '../../src/desktop/model/menubar';

const ROOT = new URL('../..', import.meta.url).pathname;
const STYLE = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r) => r.kind === 'style');

/** What the rules listing exactly `selector` (outside any @media) set `prop` to; the last such declaration. */
function value(selector: string, prop: string): string | undefined {
  return STYLE.flatMap((r) => (!r.contexts.length && parseSelectors(r.selector).includes(selector) ? r.declarations.filter((d) => d.prop === prop) : [])).at(-1)?.value;
}

describe('the sidebar, strictly better than YNAB’s', () => {
  it('a loan’s or tracked balance below zero keeps the row’s colour; only money missing is flagged', () => {
    expect(value('.dd-acct .neg', 'color')).toBeUndefined();
    expect(value('.dd-acct .neg.flag', 'color')).toBe('var(--d-side-neg-pill-fg)');
  });

  it('the scrollbar has its room kept, so no balance moves when a group opens', () => {
    expect(value('.dd-side-scroll', 'scrollbar-gutter')).toBe('stable');
    // The room comes out of the end padding, so the figures end the same distance from the edge with or without one.
    expect(value('.dd-side-scroll', 'padding-inline-end')).toContain('--dd-side-gutter');
  });

  it('a group reads as a label over its accounts, and the accounts are the brightest text', () => {
    expect(value('.dd-acct', 'color')).toBe('var(--d-side-text)');
    // Every balance one size, a step under its name, a group's total too (2026-12-05: the head's own --fs-small went).
    expect(value('.dd-acct .money', 'font-size')).toBe('var(--fs-caption)');
    expect(value('.dd-acct.head .name', 'text-transform')).toBe('uppercase');
    expect(value('.dd-acct.head .name', 'font-size')).toBe('var(--fs-caption)');
  });

  it('at the foot, the Dropbox account the budget is in, cut short rather than wrapped', () => {
    expect(value('.dd-account-who', 'text-overflow')).toBe('ellipsis');
    expect(value('.dd-account-who', 'white-space')).toBe('nowrap');
  });

  it('Hide amounts blurs every figure, and the account’s menu lists it ticked while on', () => {
    // Every .money is blurred by styles/money.css, for both views; a chart's SVG text by the desktop's own rule.
    expect(value(':root[data-hide-amounts] :is(.dd-money-y .recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value, .recharts-tooltip-item-value)', 'filter')).toMatch(/^blur\(/);
    const item = (amountsHidden: boolean) => accountItems({ amountsHidden }).find((i) => typeof i === 'object' && 'name' in i && i.name === 'amounts');
    expect(item(false)).toMatchObject({ text: 'Hide amounts', icon: undefined });
    expect(item(true)).toMatchObject({ text: 'Hide amounts', icon: '✓' });
  });
});
