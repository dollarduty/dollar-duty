// One edit to a base in src/theme/palette.ts is the whole change: its family follows in both views and in the artwork,
// every role still finds its colour, and nothing stops reading. And no colour of the app is a pink or a magenta.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clip, css, oklchToRgba, parseColour, rgbaToOklch } from '../../src/theme/colour';
import { deriveDesktop, derivePhone } from '../../src/theme/derive';
import { BRAND, MONEY, MORE, PALETTE, type Palette, paletteOf } from '../../src/theme/palette';
import { CONTRAST_FILE, LOOK_FILE, lookCss, TOKENS_FILE } from '../../tools/theme/render';
import { listed } from '../support/listed';

const read = (file: string) => readFileSync(join(new URL('../..', import.meta.url).pathname, file), 'utf8');

/** Every colour a palette makes, by name: phone.light --x, desktop --d-x, art launch.light.paper. */
function made(p: Palette): Map<string, string> {
  const all = new Map<string, string>();
  for (const [block, tokens] of Object.entries(derivePhone(p)))
    for (const [name, value] of tokens) all.set(`${block} ${name}`, value);
  for (const [name, value] of deriveDesktop(p)) all.set(name, value);
  const walk = (path: string, v: unknown): void => {
    if (typeof v === 'string') all.set(`art ${path}`, v);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(path ? `${path}.${k}` : k, x);
  };
  walk('', p.fixed);
  return all;
}

type Base = keyof typeof BRAND | keyof typeof MONEY | keyof typeof MORE;
const swap = (base: Base, to: string): Palette => {
  const put = <T extends object>(set: T): T => (base in set ? { ...set, [base]: to } : set);
  return paletteOf(put(BRAND), put(MONEY), put(MORE));
};
/** The colour a little lighter or darker and turned, as someone choosing another would (black by enough to be a colour). */
const nudge = (hex: string, turn: number): string => {
  const [L, C, H] = rgbaToOklch(parseColour(hex) ?? [0, 0, 0, 1]);
  return css(oklchToRgba(clip([L > 0.5 ? L - 0.02 : L + (L < 0.05 ? 0.15 : 0.02), C, (H + turn) % 360, 1])));
};

/** What must follow each base: a sample from each place its family is drawn. */
const FAMILY: Record<Base, string[]> = {
  cream: ['dark --ios-label', '--d-n-93', 'art launch.light.paper'],
  navy: ['dark --ios-grouped-bg', '--d-n-page', '--d-n-card'],
  orange: ['light --brand-orange', '--d-o-52', '--d-viz-2', 'art launch.light.duty'],
  accent: [
    'light --ios-tint',
    'light --hero-bg',
    'light --ios-magic',
    '--d-i-48',
    '--d-b-side',
    '--d-v-wash',
    'art landingSketch',
  ],
  sage: ['light --brand-sage', 'dark --ios-tint-soft', '--d-s-31'],
  positive: [
    'light --pr-pos-bg',
    'dark --pr-pos-bg',
    'light --ios-inflow',
    'light --pr-bar-fill',
    '--d-l-pill',
    '--d-g-44',
    'light --reflect-age',
  ],
  negative: [
    'light --ios-red',
    'dark --ios-red',
    'light --pr-neg-bg',
    'dark --pr-neg-bg',
    'light --pr-bar-over',
    'light --ios-error-bg',
    'light --reflect-debts',
    '--d-r-74',
    '--d-p-pill',
    '--d-p-bar',
    '--d-p-text',
  ],
  amber: [
    'light --pr-credit-bg',
    'dark --pr-credit-bg',
    'light --ios-warn-text',
    'light --money-carried',
    '--d-a-84',
    '--d-y-pill',
    'light --reflect-t3',
  ],
  white: ['light --ios-white', 'light --ios-grouped-cell', '--d-n-white', '--d-f-page'],
  black: ['light --ios-black', 'light --ios-dim'],
  stone: ['light --pr-text', 'light --pr-line', '--d-c-text', '--d-f-card-line', '--d-viz-0'],
  mist: ['light --ios-grouped-bg', '--d-c-page'],
  dusk: ['light --ios-dusk'],
  darkAccent: ['dark --ios-tint', '--d-u-79'],
  blue: ['--d-viz-1'],
  income: ['light --reflect-t2', 'dark --reflect-t2', 'light --reflect-income-text', 'art launch.light.guy.note'],
  sky: ['light --reflect-t5', 'dark --reflect-t5'],
  violet: ['--d-viz-3', 'light --ios-magic'],
  teal: ['--d-viz-4'],
  tangerine: ['--d-viz-5'],
  azure: ['--d-viz-6'],
  gold: ['--d-viz-7'],
  brown: ['--d-viz-8'],
  leaf: ['--d-viz-9'],
};

describe('one edit to a base moves its whole family', () => {
  const check = listed('every one holds');
  const now = made(PALETTE);
  for (const [base, hex] of Object.entries({ ...BRAND, ...MONEY, ...MORE }) as [Base, string][])
    for (const turn of [15, 40, 180])
      check(`${base}, turned ${turn}°`, () => {
        const next = made(swap(base, nudge(hex, turn)));
        // The dark and Increase Contrast blocks list only what differs from light, so only the full sets are compared.
        const full = (m: Map<string, string>) => [...m.keys()].filter((name) => !/^(?:dark|more\w+) /.test(name));
        expect(full(next), 'a colour lost or gained its name, so a role would miss it').toEqual(full(now));
        for (const name of FAMILY[base]) expect(now.has(name), `${name} is not a colour`).toBe(true);
        expect(FAMILY[base].filter((name) => next.get(name) === now.get(name))).toEqual([]);
      });

  it('every step a desktop role takes is made, whatever the palette', () => {
    const sheet = lookCss(swap('negative', '#a01020'), read(LOOK_FILE));
    const set = new Set([...sheet.matchAll(/^\s*(--d-[\w-]+)\s*:/gm)].map((m) => m[1]));
    const used = [...sheet.matchAll(/var\((--d-[\w-]+)\)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(50);
    expect(used.filter((name) => !set.has(name))).toEqual([]);
  });
});

// The user asked for every pink and magenta out of both views (2026-12-26). A hue from magenta round to rose, with colour
// enough to see; a red starts past it. YNAB 4's own purple flag is outside it.
describe('no colour is a pink or a magenta', () => {
  const check = listed('every one holds');
  const pink = (colour: string): boolean => {
    const c = parseColour(colour);
    if (!c) return false;
    const [L, C, H] = rgbaToOklch(c);
    return C > 0.03 && L > 0.2 && (H > 312 || H < 17);
  };
  it('knows one', () =>
    expect(['#e0409a', '#f7a8c4', '#c2185b', '#d93a35', '#7c66e8', '#faaea4'].map(pink)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ]));
  for (const file of [TOKENS_FILE, CONTRAST_FILE, LOOK_FILE])
    check(file, () => {
      const colours = [
        ...read(file)
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .matchAll(/#[\da-f]{3,8}\b|(?:rgba?|oklch)\([^()]*\)/gi),
      ].map(([m]) => m);
      expect(colours.length).toBeGreaterThan(20);
      expect(colours.filter(pink)).toEqual([]);
    });
  it('the artwork', () =>
    expect([...made(PALETTE)].filter(([name, v]) => name.startsWith('art ') && pink(v))).toEqual([]));
});
