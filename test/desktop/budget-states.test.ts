// A picked row on the Plan screen, measured against YNAB's (2026-11-28): the tint alone marks it, and the pointer deepens
// it. Its text reads in both, and the tint is not the hue of an overspent pill or of the accent.
import { describe, expect, it } from 'vitest';
import { definitions, parse, parseSelectors, readStyles, type Rule, resolveTokens } from '../support/css.mjs';
import { over, ratio, rgba, scheme } from '../support/contrast';
import { listed } from '../support/listed';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const ALL = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style');
const STYLE = ALL.filter((r) => !r.contexts.length);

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
    const check = listed('every one holds');
    const t = desktop[theme];
    const tint = rgba('--d-pick-bg', t);
    const ink = rgba('--d-pick-ink', t);
    const hovered = over([ink[0], ink[1], ink[2], ink[3] * 0.08], tint);
    for (const [where, bg] of [
      ['at rest', tint],
      ['under the pointer', hovered],
    ] as const)
      for (const fg of ['--d-text', '--d-text-2', '--d-zero-fg', '--d-neg-text'])
        check(`${fg} is at least 4.5:1 ${where}`, () =>
          expect(ratio(over(rgba(fg, t), bg), bg)).toBeGreaterThanOrEqual(4.5),
        );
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
