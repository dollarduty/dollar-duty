// Every text and control colour the app pairs, in both themes, against WCAG 2.2 AA: 4.5:1 for text, 3:1 for large text
// and for the parts of a control a person must see (1.4.3, 1.4.11). The colours are read from the stylesheet as the
// browser would resolve them (test/support/css.mjs), and a translucent colour is laid over what is under it, so
// a changed token cannot slip past. A pair that fails today is listed in KNOWN_FAILURES under its
// finding; fixing it means deleting it there, and this test then holds it. A pair that fails by choice is in
// ACCEPTED, held at the ratio it has.
import { describe, expect, it } from 'vitest';
import { definitions, parse, parseSelectors, readStyles, resolveTokens } from '../support/css.mjs';
import { over, ratio, rgba } from '../support/contrast';
import { listed } from '../support/listed';

type Theme = 'light' | 'dark';

const all = parse(readStyles(new URL('../..', import.meta.url).pathname).css);
const styleRules = (inside: (c: string) => boolean) =>
  all.filter(
    (r): r is Extract<typeof r, { kind: 'style' }> =>
      r.kind === 'style' && r.contexts.every((c) => c.startsWith('@layer') || inside(c)),
  );
const rules = styleRules(() => false);
/** The same, with Increase Contrast's overrides (iOS Settings > Accessibility > Display; CSS prefers-contrast: more). */
const MORE = '@media (prefers-contrast: more)';
const moreRules = styleRules((c) => c === MORE).filter((r) => !rules.includes(r));

/**
 * The `:root` tokens of each theme, resolved; the dark block overrides the light one, as its selector does. With
 * Increase Contrast, its blocks override those in turn, light under dark as the cascade has them.
 */
function themes(more = false): Record<Theme, Record<string, string | null>> {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const rule of more ? [...rules, ...moreRules] : rules) {
    if (rule.selector === ':root') Object.assign(light, definitions(rule));
    if (rule.selector === ":root[data-theme='dark']") Object.assign(dark, definitions(rule));
  }
  return { light: resolveTokens(light), dark: resolveTokens({ ...light, ...dark }) };
}

/**
 * What the stylesheet sets `prop` to (its last word), so a pair checks what the CSS draws. Given several selectors,
 * most specific first, the first that sets `prop` wins, as it would on an element all of them match.
 */
function drawn(selectors: string | string[], prop: string): string {
  for (const selector of [selectors].flat()) {
    const value = rules
      .filter((r) => parseSelectors(r.selector).includes(selector))
      .flatMap((r) => r.declarations.filter((d) => d.prop === prop))
      .at(-1)?.value;
    if (value) return value;
  }
  throw new Error(`${[selectors].flat().join(' or ')} sets no ${prop}`);
}

/**
 * A colour drawn on a stack of others: `on` is listed bottom first, and the bottom one must be opaque. `min` is 4.5 for
 * text, 3 for large text and a control's edges; the Budget list's bands keep the tolerances
 * they were accepted with.
 */
interface Pair {
  name: string;
  fg: string;
  /** The opacity the text is drawn at, as a number, when its element sets one. */
  opacity?: string;
  on: string[];
  min: number;
}

const TEXT = 4.5;
const LARGE = 3;

const PAIRS: Pair[] = [
  // Lists and sheets.
  ...['--ios-grouped-cell', '--ios-grouped-bg', '--ios-sheet-bg', '--ios-card'].flatMap((bg) => [
    { name: `label on ${bg}`, fg: '--ios-label', on: [bg], min: TEXT },
    { name: `secondary label on ${bg}`, fg: '--ios-secondary-label', on: [bg], min: TEXT },
    { name: `tint (a link, a bar button) on ${bg}`, fg: '--ios-tint', on: [bg], min: TEXT },
  ]),
  // The landing page's hero: a navy of its own in each theme.
  {
    name: 'the hero’s headline and links on its navy',
    fg: drawn('.landing-hero-words', '--landing-text'),
    on: ['var(--hero-bg)'],
    min: TEXT,
  },
  {
    name: 'the money’s word in the hero’s headline (large, bold)',
    fg: drawn('.landing', '--landing-accent'),
    on: ['var(--hero-bg)'],
    min: LARGE,
  },
  {
    name: 'the hero’s lead on its navy',
    fg: drawn('.landing-hero-words', '--landing-text-2'),
    on: ['var(--hero-bg)'],
    min: TEXT,
  },
  {
    name: 'the top bar’s links over the hero',
    fg: drawn('.landing-nav[data-over-hero]', '--landing-text'),
    on: ['var(--hero-bg)', drawn('.landing-nav[data-over-hero]', 'background')],
    min: TEXT,
  },
  // The lightest thing that passes behind that glass: the picture of the app, white in light. Only in passing, so it
  // clears 4.5 with room to spare but isn't held to Increase Contrast's 7.
  {
    name: 'the top bar’s links over the hero’s picture',
    fg: drawn('.landing-nav[data-over-hero]', '--landing-text'),
    on: ['--ios-grouped-cell', drawn('.landing-nav[data-over-hero]', 'background')],
    min: 5.5,
  },
  {
    name: 'the top bar’s button over the hero',
    fg: drawn('.landing-nav[data-over-hero]', '--landing-on-ink'),
    on: [drawn('.landing-nav[data-over-hero]', '--landing-ink')],
    min: TEXT,
  },
  {
    name: 'a key typed in the hero’s field',
    fg: drawn('.landing-key input', 'color'),
    on: [drawn('.key-field input', 'background')],
    min: TEXT,
  },
  {
    name: 'the hero’s filled button',
    fg: drawn('.landing-hero-words', '--landing-on-ink'),
    on: [drawn('.landing-hero-words', '--landing-ink')],
    min: TEXT,
  },
  { name: 'red (Delete, an overspent figure) on a cell', fg: '--ios-red', on: ['--ios-grouped-cell'], min: TEXT },
  { name: 'the error banner’s words on its red', fg: '--ios-error-fg', on: ['--ios-error-bg'], min: TEXT },
  { name: 'inflow on a cell', fg: '--ios-inflow', on: ['--ios-grouped-cell'], min: TEXT },
  {
    name: 'label on a fill (Move Money, a filter chip)',
    fg: '--ios-label',
    on: ['--ios-grouped-cell', '--ios-fill-tertiary'],
    min: TEXT,
  },
  { name: 'on-tint on tint (a filled button)', fg: '--ios-on-tint', on: ['--ios-tint'], min: TEXT },
  { name: 'on-inflow on inflow', fg: '--ios-on-inflow', on: ['--ios-inflow'], min: TEXT },
  { name: 'the C on a cleared dot', fg: '--ios-on-inflow', on: ['--ios-cleared'], min: TEXT },
  {
    name: 'a cleared dot, or a reconciled padlock, on a cell',
    fg: '--ios-cleared',
    on: ['--ios-grouped-cell'],
    min: LARGE,
  },
  { name: 'warning text on its band', fg: '--ios-warn-text', on: ['--ios-warn-bg'], min: TEXT },
  { name: 'label on the tint-soft edit field', fg: '--ios-label', on: ['--ios-tint-soft'], min: TEXT },
  // UI-29: the line at the end of a register, "No older transactions", as activity.css draws it.
  ...['--ios-grouped-bg', '--ios-grouped-cell'].map((bg) => ({
    name: `the end of a list on ${bg}`,
    fg: drawn('.list-end', 'color'),
    on: [bg],
    min: TEXT,
  })),
  // As shell.css draws them.
  { name: 'the tab badge', fg: drawn('.badge', 'color'), on: [drawn('.badge', 'background')], min: TEXT },
  // The toast is glass over whatever is under it: the screen's background, or a Budget list row.
  ...['--ios-grouped-bg', '--pr-row'].flatMap((under) => [
    {
      name: `the toast over ${under}`,
      fg: drawn('.toast', 'color'),
      on: [under, drawn('.toast', 'background-color')],
      min: TEXT,
    },
    {
      name: `the toast action, on its fill on the toast over ${under}`,
      fg: drawn('.toast-action', 'color'),
      on: [under, drawn('.toast', 'background-color'), drawn('.toast-action', 'background')],
      min: TEXT,
    },
  ]),
  // The Budget list (plan-rows.css).
  ...['--pr-row', '--pr-band'].flatMap((bg) => [
    { name: `plan text on ${bg}`, fg: '--pr-text', on: [bg], min: TEXT },
    { name: `plan secondary text on ${bg}`, fg: '--pr-text-2', on: [bg], min: TEXT },
  ]),
  { name: 'plan muted text on a row', fg: '--pr-muted', on: ['--pr-row'], min: TEXT },
  { name: 'a positive Balance pill', fg: '--pr-pos-fg', on: ['--pr-pos-bg'], min: TEXT },
  { name: 'a negative Balance pill', fg: '--pr-neg-fg', on: ['--pr-neg-bg'], min: TEXT },
  { name: 'a credit Balance pill', fg: '--pr-credit-fg', on: ['--pr-credit-bg'], min: TEXT },
  {
    name: 'the Cover count on its badge',
    fg: drawn('.cover-count', 'color'),
    on: [drawn('.cover-count', 'background')],
    min: TEXT,
  },
  {
    name: 'the Cover action on its tint-soft pill',
    fg: drawn('.cover-action', 'color'),
    on: [drawn('.cover-action', 'background')],
    min: TEXT,
  },
  {
    name: 'a zero Balance pill',
    fg: drawn('.avail.zero', 'color'),
    on: ['--pr-row', drawn('.avail.zero', 'background')],
    min: TEXT,
  },
  { name: 'the Available to Budget pill', fg: '--pr-atb-fg', on: ['--pr-atb-bg'], min: TEXT },
  {
    name: "a red summary pill's label",
    fg: drawn('.atb.neg', 'color'),
    opacity: drawn(['.atb.neg .atb-label', '.atb-label'], 'opacity'),
    on: [drawn('.atb.neg', 'background')],
    min: TEXT,
  },
  { name: 'an overspent bar on a row', fg: '--pr-bar-over', on: ['--pr-row'], min: LARGE },
  { name: 'a group band against its rows', fg: '--pr-band', on: ['--pr-row'], min: 1.2 },
  { name: "a group band's rule against its rows", fg: '--pr-band-line', on: ['--pr-row'], min: 1.25 },
];

/** The pairs that fail today, by theme and name, each under its finding. */
const KNOWN_FAILURES: Record<string, string> = {};

/**
 * Pairs that fail AA by choice, each with the floor it must keep so it cannot quietly get worse. UI-17: iOS's own dark
 * red, #ff453a, is kept as the system draws it (decided 2026-11-04) for the tab badge, so its white text sits just
 * under 4.5:1. Red text on a navy cell takes a lighter red and passes. UI-25: the light group band stays as the white
 * budget surfaces drew it (decided 2026-11-21), 1.10:1 on its rows; its edge line still parts the groups at 1.32:1.
 */
const ACCEPTED: Record<string, { finding: string; floor: number }> = {
  'dark: the tab badge': { finding: 'UI-17', floor: 3.4 },
  // One set of greys for both views (2026-12-24): the band is lifted off its rows, not black under them.
  'dark: a group band against its rows': { finding: 'one dark', floor: 1.1 },
  'light: a group band against its rows': { finding: 'UI-25', floor: 1.09 },
};

const tokens = themes();
const moreTokens = themes(true);

for (const theme of ['light', 'dark'] as const) {
  describe(`colour contrast, ${theme}`, () => {
    const check = listed('every one holds');
    for (const { name, fg, opacity, on, min } of PAIRS) {
      const known = KNOWN_FAILURES[`${theme}: ${name}`];
      const accepted = ACCEPTED[`${theme}: ${name}`];
      const floor = accepted?.floor ?? min;
      check(
        `${name} is at least ${floor}:1${known ? ` (fails: ${known})` : accepted ? ` (accepted: ${accepted.finding})` : ''}`,
        () => {
          const [base, ...layers] = on.map((p) => rgba(p, tokens[theme]));
          expect(base[3], `${on[0]} must be opaque`).toBe(1);
          const bg = layers.reduce((under, top) => over(top, under), base);
          const [r0, g0, b0, a0] = rgba(fg, tokens[theme]);
          const r = ratio(over([r0, g0, b0, a0 * Number(opacity ?? 1)], bg), bg);
          // A known failure must still fail: once it passes, its entry goes, so it cannot quietly regress later.
          if (known) expect(r, `${known} is fixed: delete it from KNOWN_FAILURES`).toBeLessThan(min);
          else expect(r).toBeGreaterThanOrEqual(floor);
        },
      );
    }
  });
}

/**
 * Increase Contrast: every pair passes with no exception accepted (UI-17's dark red included), and text reaches 7:1,
 * WCAG's enhanced contrast (1.4.6), which is what a person who turns it on is asking for.
 */
const ENHANCED = 7;
for (const theme of ['light', 'dark'] as const) {
  describe(`colour contrast, ${theme}, Increase Contrast`, () => {
    const check = listed('every one holds');
    it('sets its own tokens', () => {
      expect(moreRules.length, `no ${MORE} block in the stylesheet`).toBeGreaterThan(0);
    });
    for (const { name, fg, opacity, on, min } of PAIRS) {
      const floor = min === TEXT ? ENHANCED : min;
      check(`${name} is at least ${floor}:1`, () => {
        const [base, ...layers] = on.map((p) => rgba(p, moreTokens[theme]));
        const bg = layers.reduce((under, top) => over(top, under), base);
        const [r0, g0, b0, a0] = rgba(fg, moreTokens[theme]);
        expect(ratio(over([r0, g0, b0, a0 * Number(opacity ?? 1)], bg), bg)).toBeGreaterThanOrEqual(floor);
      });
    }
  });
}
