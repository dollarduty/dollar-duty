// The rules that make every colour from the palette (src/theme/derive.ts) keep their promise for any palette, not just
// today's: every text colour reads on every surface it is drawn on, in both themes and under Increase Contrast; the
// desktop's ramps stay on their lightness ladder inside sRGB, so its roles keep their contrast; and a palette that
// leaves no readable choice is refused, never shipped.
import { describe, expect, it } from 'vitest';
import { inGamut, oklch } from '../../src/theme/colour';
import { derivePhone, deriveDesktop, type Tokens } from '../../src/theme/derive';
import { FIXED, PALETTE, type Palette, paletteOf } from '../../src/theme/palette';
import { definitions, parse, readStyles, resolveTokens } from '../support/css.mjs';
import { CONTRAST_FILE, LOOK_FILE, lookCss } from '../../tools/theme/render';
import { over, ratio, rgba, scheme } from '../support/contrast';
import { listed } from '../support/listed';

const ROOT = new URL('../..', import.meta.url).pathname;

/** Two palettes as unlike today's as a brand might pick: cool and quiet, and loud. */
const OTHERS: Record<string, Palette> = {
  'cool blue': paletteOf(
    { cream: '#e8eef6', navy: '#0f1b2d', orange: '#ea580c', accent: '#2563eb', sage: '#7fa3a0' },
    { positive: '#5ad1a0', negative: '#e5484d', amber: '#d9a400' },
  ),
  loud: paletteOf(
    { cream: '#fff3c4', navy: '#2a0f3d', orange: '#ff2d55', accent: '#7c3aed', sage: '#a0c060' },
    { positive: '#39ff14', negative: '#ff0000', amber: '#ffb000' },
  ),
};
const PALETTES: Record<string, Palette> = { today: PALETTE, ...OTHERS };

/** Each theme's tokens as the cascade gives them, var()s resolved, with or without Increase Contrast. */
function themes(p: Palette, more: boolean): Record<'light' | 'dark', Record<string, string | null>> {
  const b = derivePhone(p);
  const obj = (...maps: Tokens[]) => Object.fromEntries(maps.flatMap((m) => [...m]));
  const light = more ? obj(b.light, b.moreLight) : obj(b.light);
  const dark = more ? obj(b.light, b.moreLight, b.dark, b.moreDark) : obj(b.light, b.dark);
  return { light: resolveTokens(light), dark: resolveTokens(dark) };
}

/** The pairs every palette must read, token by token: text, then what it sits on (bottom first), then the ratio. */
const T = 'text';
const PAIRS: [fg: string, on: string[], min: typeof T | number][] = [
  ...['--ios-grouped-cell', '--ios-grouped-bg', '--ios-sheet-bg', '--ios-card'].flatMap(
    (bg): [string, string[], typeof T][] => [
      ['--ios-label', [bg], T],
      ['--ios-secondary-label', [bg], T],
      ['--ios-tint', [bg], T],
    ],
  ),
  ['--ios-red', ['--ios-grouped-cell'], T],
  ['--ios-inflow', ['--ios-grouped-cell'], T],
  ['--ios-label', ['--ios-grouped-cell', '--ios-fill-tertiary'], T],
  ['--ios-on-tint', ['--ios-tint'], T],
  ['--ios-on-inflow', ['--ios-inflow'], T],
  ['--ios-on-inflow', ['--ios-cleared'], T],
  ['--ios-warn-text', ['--ios-warn-bg'], T],
  ['--ios-label', ['--ios-tint-soft'], T],
  ['--pr-text', ['--pr-row'], T],
  ['--pr-text', ['--pr-band'], T],
  ['--pr-text-2', ['--pr-row'], T],
  ['--pr-text-2', ['--pr-band'], T],
  ['--pr-text-2', ['--pr-row', '--ios-fill'], T],
  ['--pr-muted', ['--pr-row'], T],
  ['--pr-pos-fg', ['--pr-pos-bg'], T],
  ['--pr-neg-fg', ['--pr-neg-bg'], T],
  ['--pr-credit-fg', ['--pr-credit-bg'], T],
  ['--pr-atb-fg', ['--pr-atb-bg'], T],
  ['#ffffff', ['--ios-red-fill'], T],
  ['--pr-bar-over', ['--pr-row'], 3],
  ['--pr-bar-credit', ['--pr-row'], 3],
  ['--pr-band', ['--pr-row'], 1.2],
  ['--pr-band-line', ['--pr-row'], 1.25],
  ...['--pr-row', '--pr-band', '--ios-grouped-bg', '--ios-tint-soft'].map((bg): [string, string[], typeof T] => [
    '--money-neg-on-band',
    [bg],
    T,
  ]),
];

for (const [name, p] of Object.entries(PALETTES))
  for (const more of [false, true])
    for (const theme of ['light', 'dark'] as const)
      describe(`${name}, ${theme}${more ? ', Increase Contrast' : ''}: the phone's text reads`, () => {
        const check = listed('every one holds');
        const tokens = themes(p, more)[theme];
        for (const [fg, on, min] of PAIRS) {
          // The group band is accepted at the ratio it has (UI-25, token-contrast.test.ts ACCEPTED).
          const need =
            fg === '--pr-band' && !more ? (theme === 'light' ? 1.09 : 1.1) : min === T ? (more ? 7 : 4.5) : min;
          check(`${fg} on ${on.join(' over ')} is at least ${need}:1`, () => {
            const [base, ...layers] = on.map((t) => rgba(t, tokens));
            const bg = layers.reduce((under, top) => over(top, under), base);
            expect(ratio(over(rgba(fg, tokens), bg), bg)).toBeGreaterThanOrEqual(need);
          });
        }
        // The dark tab badge keeps iOS's own red by choice (UI-17): white on it is held at its floor, not 4.5.
        if (theme === 'dark' && !more)
          it('the tab badge keeps iOS red (UI-17)', () => expect(tokens['--ios-badge-bg']).toBe(FIXED.ios.badge));
        else
          it('white on the tab badge is at least 4.5:1', () => {
            expect(ratio(rgba('#ffffff', tokens), rgba('--ios-badge-bg', tokens))).toBeGreaterThanOrEqual(4.5);
          });
      });

/** The desktop's roles over a palette's ramps: look.css with its generated block made from `p`. */
function desktop(p: Palette, theme: 'light' | 'dark'): Record<string, string | null> {
  const css = lookCss(p, readStyles(ROOT, LOOK_FILE).css);
  const raw: Record<string, string> = {};
  for (const r of parse(css))
    if (r.kind === 'style' && !r.contexts.length && r.selector === ':root') Object.assign(raw, definitions(r));
  return Object.fromEntries(
    Object.entries(resolveTokens(raw)).map(([k, v]) => [k, v === null ? null : scheme(v, theme)]),
  );
}

for (const [name, p] of Object.entries(PALETTES))
  describe(`${name}: the desktop's ramps`, () => {
    const check = listed('every one holds');
    for (const [step, value] of deriveDesktop(p))
      if (/^--d-[a-z]-/.test(step))
        check(`${step} is inside sRGB${/\d$/.test(step) ? ', at its lightness' : ''}`, () => {
          const c = oklch(value);
          expect(c, value).not.toBeNull();
          if (/-\d\d$/.test(step)) expect(Math.round((c?.[0] ?? 0) * 100)).toBe(Number(step.split('-').at(-1)));
          expect(inGamut(c as [number, number, number, number])).toBe(true);
        });
    for (const theme of ['light', 'dark'] as const) {
      const t = desktop(p, theme);
      for (const fg of ['--d-text', '--d-text-2', '--d-accent', '--d-inflow', '--d-neg-text'])
        for (const bg of ['--d-page', '--d-card', '--d-band', '--d-hover'])
          check(`${fg} on ${bg} is at least 4.5:1, ${theme}`, () =>
            expect(ratio(rgba(fg, t), rgba(bg, t))).toBeGreaterThanOrEqual(4.5),
          );
    }
  });

describe('a palette with no readable choice is refused', () => {
  it('names the colour and the pair', () => {
    // A white "navy": the dark theme's page is white, so its light text has nowhere lighter to go.
    const white: Palette = { ...PALETTE, brand: { ...PALETTE.brand, navy: '#ffffff' } };
    expect(() => derivePhone(white)).toThrow(/^palette: no .+ reads: .+ is [\d.]+:1, needs [\d.]+:1/);
  });
});

it('the Increase Contrast block is generated (contrast.css)', () => {
  expect(readStyles(ROOT, CONTRAST_FILE).css).toContain('@media (prefers-contrast: more)');
});
