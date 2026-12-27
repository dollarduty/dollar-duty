// The desktop's pointer (2026-12-04): everything you can press shows the hand, as YNAB's does: links, buttons, chips,
// menu items, tabs, a list's options, checkboxes and switches, and the rows that open something. Not when it is off.
// (Until then controls kept the Mac's arrow and only a link in the content showed the hand.) The rule is given at no
// specificity, so no control rule may take the hand back with `cursor: default`; a control drawn with `all: unset`,
// which takes the cursor too, sets the hand itself. The bar controls are also checked drawn, in the browser
// (budget.stories.tsx, BarControlsSayPress).
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles, type Rule } from '../support/css.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const STYLE = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style' && !r.contexts.length);

/** What the rules listing exactly `selector` set `cursor` to; the last such declaration. */
function cursor(selector: string): string | undefined {
  return STYLE.flatMap((r) => (parseSelectors(r.selector).includes(selector) ? r.declarations.filter((d) => d.prop === 'cursor') : [])).at(-1)?.value;
}
/** The selectors of every rule that sets `cursor: default`. */
const arrows = STYLE.filter((r) => r.declarations.some((d) => d.prop === 'cursor' && d.value === 'default')).map((r) => r.selector);
/** The `:where()` rule giving the hand: the selector list inside it. */
const hand = STYLE.find((r) => r.selector.startsWith(':where(') && r.declarations.some((d) => d.prop === 'cursor' && d.value === 'pointer'))?.selector ?? '';

describe('the pointer on desktop', () => {
  it.each(['a[href]', 'button', '[role=\'button\']', '[role=\'menuitem\']', '[role=\'tab\']', '[role=\'option\']', '[role=\'checkbox\']', '[role=\'switch\']', 'label:has(input[type=\'checkbox\'], input[type=\'radio\'])'])(
    'the hand on %s',
    (selector) => {
      expect(hand).toContain(selector);
    },
  );
  it('not on a control that is off', () => {
    const off = STYLE.find((r) => r.selector.startsWith(':where(:disabled'));
    expect(off?.declarations.find((d) => d.prop === 'cursor')?.value).toBe('default');
    expect(STYLE.indexOf(off as Style), 'after the hand, so it wins at the same specificity').toBeGreaterThan(STYLE.findIndex((r) => r.selector === hand));
  });
  it('no control takes the arrow back (only one that is off)', () => {
    expect(arrows.filter((s) => !/:disabled|\[data-disabled\]|aria-disabled/.test(s))).toEqual([]);
  });
  it.each(['.k-btn', '.k-btn.k-chip', '.k-menu-item', '.dd-side a'])('%s leaves it to the hand', (selector) => {
    expect(cursor(selector)).toBeUndefined();
  });
  it.each(['.dd-tab', '.dd-atb', '.dd-rows-control button', '.dd-fold-all', '.dd-sort'])('%s, drawn with all: unset, sets the hand', (selector) => {
    expect(cursor(selector)).toBe('pointer');
  });
});
