// The Recent Moves clock on a category's Assigned cell is shown under the pointer, as YNAB's. It was also shown while
// the cell held any focus (:focus-within), and a clicked clock takes focus back when its popover shuts, so it stayed lit
// on that row while the pointer went on down the table. The same went for the row's tint across months.
// Each now shows for the pointer, or for focus the keyboard put there (:focus-visible), never for focus a
// click left behind.
import { describe, expect, it } from 'vitest';
import { parse, parseSelectors, readStyles, type Rule } from '../support/css.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const ALL = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style');

/** Every selector that gives `prop` a value, for an element whose selector ends in `target`. */
function showing(target: RegExp, prop: string, value?: string): string[] {
  return ALL.flatMap((r) =>
    r.declarations.some((d) => d.prop === prop && (value === undefined || d.value === value)) ? parseSelectors(r.selector).filter((s) => target.test(s)) : [],
  );
}

describe('a control shown on hover goes when the pointer leaves, though a click left focus in it', () => {
  const cases = [
    { what: 'the Recent Moves clock', target: /\.dd-moves-mark$/, prop: 'opacity', value: '1' },
    { what: "a category row's tint across months", target: /tr\.dd-cat[^ ]* > :is\(td, th\)$/, prop: '--d-layer', value: 'var(--d-layer-hover)' },
  ];
  for (const c of cases) {
    it(`${c.what} is shown by hover and keyboard focus only`, () => {
      const selectors = showing(c.target, c.prop, c.value);
      expect(selectors.length).toBeGreaterThan(0);
      expect(selectors.filter((s) => s.includes(':focus-within'))).toEqual([]);
      expect(selectors.some((s) => s.includes(':hover'))).toBe(true);
      expect(selectors.some((s) => s.includes(':focus-visible'))).toBe(true);
    });
  }
});
