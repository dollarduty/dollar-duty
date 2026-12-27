// Tracing a category from its name across several months' figures on a flat surface, the eye slipped to the next row.
// The row under the pointer, or holding the keyboard's focus, or shown in the inspector, is lit from its name to its
// last month, as one row: the month gaps stay page-coloured (they are borders, not backgrounds), so each month still
// reads as its own panel. It is lit as the menu bar and the sidebar are: the kit's state layer (kit.css), a wash of the
// text colour over each cell's card, in at once and fading out.
import { describe, expect, it } from 'vitest';
import { definitions, parse, parseSelectors, readStyles, type Rule, resolveTokens } from '../support/css.mjs';
import { over, ratio, rgba, scheme } from '../support/contrast';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const ALL = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style');
const STYLE = ALL.filter((r) => !r.contexts.length);

/** The last value a selector is given for `prop`, among rules outside any @media. */
function value(selector: string, prop: string): string | undefined {
  return STYLE.filter((r) => parseSelectors(r.selector).includes(selector))
    .flatMap((r) => r.declarations.filter((d) => d.prop === prop))
    .at(-1)?.value;
}

const ROW = 'table.dd-budget tr.dd-cat';
// One month is three figures beside the name, too close to lose the row, so the pointer lights it only when several
// months are shown, where the eye has the width of the table to cross. YNAB's plan page lights no row on hover.
const MULTI = "table.dd-budget:not([data-months='1']) tr.dd-cat";
const CELL = `${ROW} > :is(td, th)`;
// A picked row ([data-selected]) is marked by the accent's tint alone at rest, and lit only under the pointer or focus,
// so picked and picked-and-pointed differ (budget-states.test.ts); forced colours still line all three.
const STATES = [':hover', ':has(:focus-visible)'];
const LINED = [...STATES, '[data-selected]'];

describe("a category's row is lit across every month, as the menu bar and sidebar are", () => {
  it("every cell carries the kit's layer, in the text colour, fading out", () => {
    expect(value(CELL, '--k-layer-ink')).toBe('var(--d-text)');
    expect(value(CELL, 'background-image')).toMatch(/color-mix\(in oklch, var\(--k-layer-ink\) var\(--d-layer\), transparent\)/);
    expect(value(CELL, 'transition')).toMatch(/--d-layer var\(--d-dur-quick\) var\(--d-ease-out\)/);
  });

  for (const state of STATES) {
    const selector = `${MULTI}${state} > :is(td, th)`;
    it(`${selector}: the hover depth, at once, and no fill of its own`, () => {
      expect(value(selector, '--d-layer')).toBe('var(--d-layer-hover)');
      expect(value(selector, 'transition-duration')).toBe('0s');
      const filled = STYLE.filter((r) => parseSelectors(r.selector).some((s) => s.startsWith(`${ROW}${state} >`)) && r.declarations.some((d) => d.prop.startsWith('background')));
      expect(filled.map((r) => r.selector)).toEqual([]);
    });
    it(`${state} lights no row when one month is shown`, () => {
      const any = STYLE.filter((r) => parseSelectors(r.selector).includes(`${ROW}${state} > :is(td, th)`) && r.declarations.some((d) => d.prop === '--d-layer'));
      expect(any.map((r) => r.selector)).toEqual([]);
    });
  }

  it("no cell of a category's row sets the background shorthand, which would wipe the layer", () => {
    const wipes = STYLE.filter((r) => parseSelectors(r.selector).some((s) => s.startsWith(CELL)) && r.declarations.some((d) => d.prop === 'background'));
    expect(wipes.map((r) => r.selector)).toEqual([]);
  });

  it('forced colours, which drop the layer, line the lit row in Highlight', () => {
    const forced = ALL.filter((r) => r.contexts.some((c) => c.includes('forced-colors')));
    for (const state of LINED) {
      const lined = forced.some((r) => parseSelectors(r.selector).includes(`${ROW}${state}`) && r.declarations.some((d) => d.prop === 'outline' && d.value.includes('Highlight')));
      expect(lined, state).toBe(true);
    }
  });

  it('not a master category, whose band is its own', () => {
    expect(STYLE.some((r) => /tr\.dd-group(:hover|:focus-within|\[data-selected\])/.test(r.selector) && r.declarations.some((d) => d.prop.startsWith('background') || d.prop === '--d-layer'))).toBe(false);
  });
});

/** The `:root` tokens in each theme, as state-layer.test.ts reads them. */
function themes() {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const rule of STYLE) {
    const selectors = parseSelectors(rule.selector);
    if (selectors.includes(':root')) Object.assign(light, definitions(rule));
    if (selectors.includes(":root[data-theme='dark']")) Object.assign(dark, definitions(rule));
  }
  const side = (tokens: Record<string, string | null>, theme: 'light' | 'dark') =>
    Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, v === null ? null : scheme(v, theme)]));
  return { light: side(resolveTokens(light), 'light'), dark: side(resolveTokens({ ...light, ...dark }), 'dark') };
}
const desktop = themes();

for (const theme of ['light', 'dark'] as const)
  describe(`a lit row's text still reads, ${theme}`, () => {
    const t = desktop[theme];
    const card = rgba('--d-card', t);
    const ink = rgba('--d-text', t);
    const lit = over([ink[0], ink[1], ink[2], ink[3] * 0.08], card);
    // A name or figure, a zero Available, a bar's caption: the text drawn straight on the row.
    for (const fg of ['--d-text', '--d-zero-fg', '--d-muted'])
      it(`${fg} is at least 4.5:1 on the card under the 8% layer`, () => {
        expect(ratio(over(rgba(fg, t), lit), lit)).toBeGreaterThanOrEqual(4.5);
      });
  });
