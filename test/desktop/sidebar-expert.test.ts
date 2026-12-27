// The sidebar's Hide amounts, for someone looking over a shoulder: it blurs every figure, and the menu shows it is on.
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles } from '../support/css.mjs';
import { accountItems } from '../../src/desktop/model/menubar';

const ROOT = new URL('../..', import.meta.url).pathname;
const STYLE = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r) => r.kind === 'style');

/** What the rules listing exactly `selector` (outside any @media) set `prop` to; the last such declaration. */
function value(selector: string, prop: string): string | undefined {
  return STYLE.flatMap((r) =>
    !r.contexts.length && parseSelectors(r.selector).includes(selector)
      ? r.declarations.filter((d) => d.prop === prop)
      : [],
  ).at(-1)?.value;
}

describe('the sidebar, strictly better than YNAB’s', () => {
  it('Hide amounts blurs every figure, and the account’s menu lists it ticked while on', () => {
    // Every .money is blurred by styles/money.css, for both views; a chart's SVG text by the desktop's own rule.
    expect(
      value(
        ':root[data-hide-amounts] :is(.dd-money-y .recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value, .recharts-tooltip-item-value)',
        'filter',
      ),
    ).toMatch(/^blur\(/);
    const item = (amountsHidden: boolean) =>
      accountItems({ amountsHidden }).find((i) => typeof i === 'object' && 'name' in i && i.name === 'amounts');
    expect(item(false)).toMatchObject({ text: 'Hide amounts', icon: undefined });
    expect(item(true)).toMatchObject({ text: 'Hide amounts', icon: '✓' });
  });
});
