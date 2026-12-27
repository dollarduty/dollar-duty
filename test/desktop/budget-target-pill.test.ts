// A category whose target falls short this month has an amber Available pill, as new YNAB marks one, in the colour the
// credit-overspending pill already uses (its contrast with the ink is held by theme-contrast.test.ts); and the row's words for it
// are the shared ones the phone will use too.
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles, type Rule } from '../support/css.mjs';
import { TARGET_WORDS } from '../../src/engine/budget';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const STYLE = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style' && !r.contexts.length);
const decl = (selector: string, prop: string) =>
  STYLE.filter((r) => parseSelectors(r.selector).includes(selector))
    .flatMap((r) => r.declarations.filter((d) => d.prop === prop))
    .at(-1)?.value;

describe('an underfunded target on the budget page', () => {
  it('has an amber pill, in the credit pill’s tested colours', () => {
    // The pill's colour is set as --dd-pill, which .dd-avail paints and its hover deepens; its ink is a dark one of its hue.
    expect(decl('.dd-avail.under', '--dd-pill')).toBe('var(--d-credit-bg)');
    expect(decl('.dd-avail.under', 'color')).toBe('var(--d-credit-ink)');
  });

  it('says how much more is needed, in words the phone shares', () => {
    expect(TARGET_WORDS.needed('$29.51')).toBe('$29.51 more needed');
    expect(TARGET_WORDS.pill('$29.51')).toBe('Underfunded: $29.51 more needed this month');
  });
});
