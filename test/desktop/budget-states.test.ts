// The Plan screen's states, measured against YNAB's (2026-11-28). Four gaps closed:
// - a picked row and a picked row under the pointer were drawn the same (both the 8% layer of dark ink over the tint,
//   which also greyed the tint); now the tint alone marks it, and the pointer deepens it in the accent's own ink;
// - an Available pill's keyboard ring was a box round its cell; now it follows the pill;
// - a figure that changes is ringed for a moment in the accent (reduced motion: nothing), and the animation never
//   touches the figure itself;
// - Escape from an Assigned field, or Enter on the last row, lands focus back on the figure (CategoryTable).
import { describe, expect, it } from 'vitest';
import { definitions, parse, parseSelectors, readStyles, type Rule, resolveTokens } from '../support/css.mjs';
import { over, ratio, rgba, scheme } from '../support/contrast';
import { readFileSync } from 'node:fs';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const ALL = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style');
const STYLE = ALL.filter((r) => !r.contexts.length);
const decl = (selector: string, prop: string) =>
  STYLE.filter((r) => parseSelectors(r.selector).includes(selector))
    .flatMap((r) => r.declarations.filter((d) => d.prop === prop))
    .at(-1)?.value;

const PICKED = 'table.dd-budget tr.dd-cat[data-selected]';

describe('a picked row', () => {
  it('is its tint at rest: no layer of its own', () => {
    const lit = STYLE.filter((r) => parseSelectors(r.selector).some((s) => s.startsWith(`${PICKED} >`)) && r.declarations.some((d) => d.prop === '--d-layer'));
    expect(lit.map((r) => r.selector)).toEqual([]);
  });
  // 2026-11-29: the accent's peach read as overspent beside the red and amber pills; YNAB's is a lavender wash.
  it("under the pointer its layer is the navy's ink, so the lavender tint deepens rather than greys", () => {
    expect(decl(`${PICKED} > :is(td, th).num`, '--k-layer-ink')).toBe('var(--d-pick-ink)');
    expect(decl(`${PICKED} > :is(td, th).dd-name`, '--k-layer-ink')).toBe('var(--d-pick-ink)');
    expect(decl(`${PICKED} > :is(td, th).num`, 'background-color')).toBe('var(--d-pick-bg)');
  });
});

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
  describe(`a picked row's text reads at rest and under the pointer, ${theme}`, () => {
    const t = desktop[theme];
    const tint = rgba('--d-pick-bg', t);
    const ink = rgba('--d-pick-ink', t);
    const hovered = over([ink[0], ink[1], ink[2], ink[3] * 0.08], tint);
    for (const [where, bg] of [['at rest', tint], ['under the pointer', hovered]] as const)
      for (const fg of ['--d-text', '--d-text-2', '--d-zero-fg', '--d-neg-text'])
        it(`${fg} is at least 4.5:1 ${where}`, () => expect(ratio(over(rgba(fg, t), bg), bg)).toBeGreaterThanOrEqual(4.5));
  });

for (const theme of ['light', 'dark'] as const)
  describe(`a picked row's tint is no pill's colour, ${theme}`, () => {
    const t = desktop[theme];
    // Hue in degrees from sRGB, enough to tell lavender from the peach, red and amber pills.
    const hue = ([r, g, b]: number[]) => {
      const [R, G, B] = [r, g, b].map((v) => v / 255);
      const max = Math.max(R, G, B);
      const min = Math.min(R, G, B);
      const d = max - min;
      if (!d) return 0;
      const h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
      return (h * 60 + 360) % 360;
    };
    // Light: YNAB's lavender wash. Dark: the sidebar's chosen sage (look.css), green well apart from the coral accent.
    const [lo, hi, what] = theme === 'light' ? [200, 290, 'a blue-violet'] : [80, 170, 'a sage green'];
    it(`is ${what}, well apart from the red, amber and accent hues`, () => {
      const h = hue(rgba('--d-pick-bg', t));
      expect(h).toBeGreaterThan(lo);
      expect(h).toBeLessThan(hi);
    });
  });

describe("an Available pill's keyboard ring and its changed mark", () => {
  it('the ring is on the pill, 1px clear, in the focus colour', () => {
    expect(decl('button[data-focus-visible] > .dd-avail', 'outline')).toBe('2px solid var(--d-focus)');
    expect(decl('button[data-focus-visible] > .dd-avail', 'outline-offset')).toBe('1px');
  });
  it('BalanceMenu draws no box ring of its own round the cell', () => {
    expect(readFileSync(`${ROOT}src/desktop/budget/BalanceMenu.tsx`, 'utf8')).not.toMatch(/inset 0 0 0 2px var\(--d-focus\)/);
  });
  it('a changed figure fades a ring over the settle time, which reduced motion makes nothing', () => {
    expect(decl('.dd-avail[data-changed]', 'animation')).toBe('dd-changed-a var(--d-dur-settle) var(--d-ease-out)');
    expect(decl(".dd-avail[data-changed='b']", 'animation-name')).toBe('dd-changed-b');
    const reduced = ALL.filter((r) => r.contexts.some((c) => c.includes('prefers-reduced-motion')) && parseSelectors(r.selector).includes(':root'));
    expect(reduced.some((r) => r.declarations.some((d) => d.prop === '--d-dur-settle' && d.value === '1ms'))).toBe(true);
  });
});
