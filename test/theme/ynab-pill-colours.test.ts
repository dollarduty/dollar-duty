// Money pills in light match new YNAB's, measured off app.ynab.com on 2026-12-11: Ready to Assign's figure and label
// in black ink (not our dark green) on its lime box, a funded pill rgb(174,232,101), an underfunded one rgb(248,214,85),
// and a zero one warm beige rgb(243,238,226). The red pill, every pill in dark and the figures on them are new YNAB's
// iPhone app's (its Display Options screen, 2026-12-26, read as sRGB). The same on phone and desktop, but for the zero
// pill in light: the desktop's is its page's cool grey.
import { describe, expect, it } from 'vitest';
import { parseColour, rgbaToOklch } from '../../src/theme/colour';
import { derivePhone } from '../../src/theme/derive';
import { PALETTE } from '../../src/theme/palette';
import { parse, parseSelectors, readStyles, resolveTokens, type Rule } from '../support/css.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const STYLE = parse(readStyles(ROOT, 'src/desktop/theme.css').css).filter(
  (r): r is Style => r.kind === 'style' && !r.contexts.length,
);
const decl = (selector: string, prop: string) =>
  STYLE.filter((r) => parseSelectors(r.selector).includes(selector))
    .flatMap((r) => r.declarations.filter((d) => d.prop === prop))
    .at(-1)?.value;
/** One side of a desktop role, as the ramp step it names. */
const rootDecls = new Map(
  STYLE.filter((r) => parseSelectors(r.selector).includes(':root')).flatMap((r) =>
    r.declarations.map((d) => [d.prop, d.value] as const),
  ),
);
const side = (role: string, theme: 'light' | 'dark') => {
  const m = /^light-dark\(var\((--[\w-]+)\), var\((--[\w-]+)\)\)$/.exec(rootDecls.get(role) ?? '');
  return m ? rootDecls.get(m[theme === 'light' ? 1 : 2]) : undefined;
};
const lightSide = (role: string) => side(role, 'light');
/** Distance in OKLCH lightness and chroma-weighted a/b, enough to tell YNAB's yellow from our pale amber. */
const near = (a: string | null | undefined, b: string) => {
  const read = (v: string | null | undefined) => {
    const c = parseColour(v ?? '');
    if (!c) throw new Error(`not a colour: ${v}`);
    return rgbaToOklch(c);
  };
  const [L1, C1, H1] = read(a);
  const [L2, C2, H2] = read(b);
  const ab = (C: number, H: number) => [C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
  const [a1, b1] = ab(C1, H1);
  const [a2, b2] = ab(C2, H2);
  return Math.hypot(L1 - L2, a1 - a2, b1 - b2);
};

const phone = resolveTokens(Object.fromEntries(derivePhone(PALETTE).light));

describe("light money pills match nYNAB's", () => {
  it('draws Ready to Assign in the text ink on both views', () => {
    expect(decl('.dd-atb-figure.pos .amount', 'color')).toBe('var(--d-atb-fg)');
    expect(decl('.dd-atb-figure.pos .label', 'color')).toBe('var(--d-atb-fg)');
    expect(lightSide('--d-atb-fg')).toBe(lightSide('--d-text'));
    expect(phone['--pr-atb-fg']).toBe(phone['--pr-text']);
  });

  it("gives Ready to Assign YNAB's lime box on both views", () => {
    expect(near(lightSide('--d-atb-figure-bg'), '#c2f680')).toBeLessThan(0.01);
    expect(near(phone['--pr-box-lime'], '#c2f680')).toBeLessThan(0.01);
  });

  it("fills funded and underfunded pills in YNAB's colours, and a zero one in the desktop's grey", () => {
    expect(near(lightSide('--d-avail-pos-bg'), '#aee865')).toBeLessThan(0.01);
    expect(near(phone['--pr-pos-bg'], '#aee865')).toBeLessThan(0.01);
    expect(near(lightSide('--d-credit-bg'), '#f8d655')).toBeLessThan(0.01);
    expect(near(phone['--pr-credit-bg'], '#f8d655')).toBeLessThan(0.01);
    expect(decl('.dd-avail.zero', '--dd-pill')).toBe('var(--d-zero-pill)');
    expect(lightSide('--d-zero-pill')).toBe(lightSide('--d-page'));
    expect(near(phone['--pr-zero-bg'], '#f3eee2')).toBeLessThan(0.01);
  });
});

// [pill, desktop fill, desktop ink, phone fill, phone ink, then YNAB's fill and ink in each theme]
const PILLS = [
  {
    kind: 'pos',
    bg: '--d-avail-pos-bg',
    ink: '--d-avail-pos-ink',
    phone: 'pos',
    light: ['#aee865', '#073500'],
    dark: ['#77b922', '#0b2b00'],
  },
  {
    kind: 'under',
    bg: '--d-credit-bg',
    ink: '--d-credit-ink',
    phone: 'credit',
    light: ['#f7d755', '#332100'],
    dark: ['#f4c81d', '#2b2000'],
  },
  {
    kind: 'neg.credit',
    bg: '--d-credit-bg',
    ink: '--d-credit-ink',
    phone: 'credit',
    light: ['#f7d755', '#332100'],
    dark: ['#f4c81d', '#2b2000'],
  },
  {
    kind: 'neg',
    bg: '--d-avail-neg-bg',
    ink: '--d-avail-neg-ink',
    phone: 'neg',
    light: ['#faaea4', '#490308'],
    dark: ['#bf2f3d', '#ffffff'],
  },
] as const;

describe.each(['light', 'dark'] as const)("Available pills in %s are the YNAB app's", (theme) => {
  const tokens = resolveTokens(Object.fromEntries(derivePhone(PALETTE)[theme]));
  it.each(PILLS)('$kind', ({ kind, bg, ink, phone: name, ...ynab }) => {
    const [fill, figure] = ynab[theme];
    expect(decl(`.dd-avail.${kind}`, '--dd-pill')).toBe(`var(${bg})`);
    expect(decl(`.dd-avail.${kind}`, 'color')).toBe(`var(${ink})`);
    expect(near(side(bg, theme), fill)).toBeLessThan(0.01);
    expect(near(side(ink, theme), figure)).toBeLessThan(0.01);
    expect(near(tokens[`--pr-${name}-bg`], fill)).toBeLessThan(0.01);
    expect(near(tokens[`--pr-${name}-fg`], figure)).toBeLessThan(0.01);
  });
});

it("an owed balance's pill in the dark sidebar is the same red as an overspent one", () => {
  expect(side('--d-side-neg-pill', 'dark')).toBe(side('--d-avail-neg-bg', 'dark'));
  expect(side('--d-side-neg-pill-fg', 'dark')).toBe(side('--d-avail-neg-ink', 'dark'));
});
