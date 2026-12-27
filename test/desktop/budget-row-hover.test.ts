// The budget row under the pointer, or holding the focus, is lit from its name to its last month with the kit's state
// layer (kit.css), a wash of the text colour over each cell's card. Every text on it still reads.
import { describe, expect } from 'vitest';
import { definitions, parse, parseSelectors, readStyles, type Rule, resolveTokens } from '../support/css.mjs';
import { over, ratio, rgba, scheme } from '../support/contrast';
import { listed } from '../support/listed';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const ALL = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter((r): r is Style => r.kind === 'style');
const STYLE = ALL.filter((r) => !r.contexts.length);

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
    const check = listed('every one holds');
    const t = desktop[theme];
    const card = rgba('--d-card', t);
    const ink = rgba('--d-text', t);
    const lit = over([ink[0], ink[1], ink[2], ink[3] * 0.08], card);
    // A name or figure, a zero Available, a bar's caption: the text drawn straight on the row.
    for (const fg of ['--d-text', '--d-zero-fg', '--d-muted'])
      check(`${fg} is at least 4.5:1 on the card under the 8% layer`, () => {
        expect(ratio(over(rgba(fg, t), lit), lit)).toBeGreaterThanOrEqual(4.5);
      });
  });
