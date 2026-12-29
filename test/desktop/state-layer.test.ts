// One state spec for the desktop's controls (the state matrix, src/desktop/stories/state-matrix): a control under the
// pointer, pressed or open draws one layer of its own text colour over whatever it sits on (8%, then 14%), focus is one
// 2px outline, quiet controls share one height and one corner. The layer lives once in kit.css; this keeps every
// control on it, and keeps it readable and visible in both themes.
import { describe, expect, it } from 'vitest';
import { definitions, parse, parseSelectors, readStyles, resolveTokens } from '../support/css.mjs';
import { rgbaToOklch } from '../../src/theme/colour';
import { over, ratio, type Rgba, rgba, scheme } from '../support/contrast';
import { listed } from '../support/listed';

type Tokens = Record<string, string | null>;
const ROOT = new URL('../..', import.meta.url).pathname;
const DESKTOP = 'src/desktop/theme.css';
const DARK = ":root[data-theme='dark']";
const RULES = parse(readStyles(ROOT, DESKTOP).css);
const STYLE = RULES.filter((r) => r.kind === 'style');

/** The `:root` tokens in each theme, as theme-contrast.test.ts reads them. */
function themes(): { light: Tokens; dark: Tokens } {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const rule of STYLE) {
    if (rule.contexts.length) continue;
    const selectors = parseSelectors(rule.selector);
    if (selectors.includes(':root')) Object.assign(light, definitions(rule));
    if (selectors.includes(DARK)) Object.assign(dark, definitions(rule));
  }
  const side = (tokens: Tokens, theme: 'light' | 'dark'): Tokens =>
    Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, v === null ? null : scheme(v, theme)]));
  return { light: side(resolveTokens(light), 'light'), dark: side(resolveTokens({ ...light, ...dark }), 'dark') };
}
const desktop = themes();

/** A selector's compounds, split on its combinators outside brackets and parentheses. */
function compounds(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && (c === ' ' || c === '>' || c === '+' || c === '~')) {
      out.push(selector.slice(start, i));
      start = i + 1;
    }
  }
  out.push(selector.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Classes that take the layer, and a link in the sidebar. */
const LAYERED =
  /\.(k-btn(-normal|-primary|-bare)?|k-chip|k-menu-item|k-layer|dd-account|dd-side-quiet|dd-bar-btn|dd-budget-name|dd-name-btn)(?![\w-])/;
const STATE =
  /:hover|:active|\[data-hovered\]|\[data-pressed\]|\[data-focused\]|\[data-open\]|\[aria-expanded='true'\]/;

/** The rule's selectors whose subject (its last compound) is a layered control, pseudo-elements left out. */
function layered(selector: string): string[] {
  return parseSelectors(selector).filter((s) => {
    if (s.includes('::')) return false;
    const parts = compounds(s);
    const last = parts.at(-1) ?? '';
    return (
      LAYERED.test(last) || (/^a(?![\w-])/.test(last) && parts.slice(0, -1).some((p) => /\.dd-side(?![\w-])/.test(p)))
    );
  });
}

describe('only the layer draws a state', () => {
  const offences: string[] = [];
  const wipes: string[] = [];
  for (const rule of STYLE) {
    const subjects = layered(rule.selector);
    if (!subjects.length) continue;
    const stated = subjects.filter((s) => STATE.test(compounds(s).at(-1) ?? ''));
    for (const d of rule.declarations) {
      if (stated.length && /^(background(-.+)?|box-shadow|transform)$/.test(d.prop))
        offences.push(`${stated.join(', ')} { ${d.prop}: ${d.value} }`);
      // The shorthand (or `all`) resets the layer's background-image under it.
      if (d.prop === 'background' || d.prop === 'all') wipes.push(`${subjects.join(', ')} { ${d.prop}: ${d.value} }`);
    }
  }
  it('no hover, pressed or open rule on a layered control sets a background, a shadow or a transform', () => {
    expect(offences).toEqual([]);
  });
  it('no layered control sets the background shorthand or `all`, which would wipe the layer', () => {
    expect(wipes).toEqual([]);
  });
  it('an open fold hovers as a folded one does: only what opens a popup (aria-haspopup) is layered while open', () => {
    const drawn = STYLE.filter((r) => r.declarations.some((d) => d.prop === '--d-layer')).map((r) => r.selector);
    expect(drawn.some((s) => s.includes("[aria-haspopup][aria-expanded='true']"))).toBe(true);
    expect(drawn.filter((s) => /(?<!\[aria-haspopup\])\[aria-expanded/.test(s))).toEqual([]);
  });
});

/** `fg` laid at `pct` over the surface `on` (an opaque base, then any fills over it). */
function surface(on: string[], t: Tokens): Rgba {
  const [base, ...fills] = on.map((c) => rgba(c, t));
  return fills.reduce((under, top) => over(top, under), base);
}
const layer = (fg: Rgba, under: Rgba, pct: number): Rgba => over([fg[0], fg[1], fg[2], fg[3] * pct], under);
const lightness = (c: Rgba) => rgbaToOklch(c)[0];

/** A control's text (also its layer's colour) on each surface it is layered over. */
const TEXT: { fg: string; on: string[]; min?: number; layerOf?: string; depths?: [number, number] }[] = [
  { fg: '--d-text', on: ['--d-page'] },
  { fg: '--d-text', on: ['--d-card'] },
  { fg: '--d-side-text', on: ['--d-side'] },
  { fg: '--d-side-text', on: ['--d-side', '--d-side-chosen'] },
  { fg: '--d-warn-fg', on: ['--d-page', '--d-warn-bg'] },
  { fg: '--d-neg-fg', on: ['--d-page', '--d-neg-bg'] },
  // A filled button: a dark ink, deeper (--d-accent-layer at --d-layer-hover-fill and -press-fill).
  { fg: '--d-on-accent', on: ['--d-accent-fill'], layerOf: '--d-accent-layer', depths: [0.12, 0.2] },
  // A page's icon on a hovered or pressed sidebar row, whose layer is the row's text colour.
  { fg: '--d-side-text-2', on: ['--d-side'], min: 3, layerOf: '--d-side-text', depths: [0, 0.14] },
];

for (const theme of ['light', 'dark'] as const)
  describe(`the layer reads and shows, ${theme}`, () => {
    const check = listed('every one holds');
    const t = desktop[theme];
    for (const { fg, on, min = 4.5, layerOf = fg, depths } of TEXT) {
      const where = on.join(' + ');
      const [h, p] = depths ?? [0.08, 0.14];
      check(`${fg} is at least ${min}:1 on ${where} under the ${p * 100}% layer of ${layerOf}`, () => {
        const bg = layer(rgba(layerOf, t), surface(on, t), p);
        expect(ratio(over(rgba(fg, t), bg), bg)).toBeGreaterThanOrEqual(min);
      });
      if (!h) continue;
      check(`the layer on ${where} steps 0.03 in lightness at ${h * 100}%, and 0.02 more at ${p * 100}%`, () => {
        const bare = surface(on, t);
        const hover = layer(rgba(layerOf, t), bare, h);
        const press = layer(rgba(layerOf, t), bare, p);
        expect(Math.abs(lightness(hover) - lightness(bare))).toBeGreaterThanOrEqual(0.03);
        expect(Math.abs(lightness(press) - lightness(hover))).toBeGreaterThanOrEqual(0.02);
      });
    }
  });
