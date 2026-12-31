// The desktop's colours (src/desktop/look.css's roles) against WCAG 2.2 AA, both themes. The desktop has its own look
// and its own components: every colour is drawn from its --d-* tokens, so no page
// keeps a colour of its own, and the phone's tokens are left alone. Every money figure must read on every surface a
// budget or register row can sit on: a wrong-looking or unreadable figure outranks any other finding.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { definitions, parse, parseSelectors, readStyles, resolveTokens } from '../support/css.mjs';
import { apca, linearSrgb, oklch, over, ratio, rgba, scheme } from '../support/contrast';
import { listed } from '../support/listed';

type Tokens = Record<string, string | null>;
const ROOT = new URL('../..', import.meta.url).pathname;
const DARK = ":root[data-theme='dark']";

/** The `:root` tokens of a sheet in each theme. A dark-theme rule outranks `:root` by specificity, wherever it sits. */
function themes(sheet: string): { light: Tokens; dark: Tokens } {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const rule of parse(readStyles(ROOT, sheet).css)) {
    if (rule.kind !== 'style' || rule.contexts.length) continue;
    const selectors = parseSelectors(rule.selector);
    if (selectors.includes(':root')) Object.assign(light, definitions(rule));
    if (selectors.includes(DARK)) Object.assign(dark, definitions(rule));
  }
  // A role holds both themes as light-dark(); each theme reads its own side.
  const side = (tokens: Tokens, theme: 'light' | 'dark'): Tokens =>
    Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, v === null ? null : scheme(v, theme)]));
  return { light: side(resolveTokens(light), 'light'), dark: side(resolveTokens({ ...light, ...dark }), 'dark') };
}

const desktop = themes('src/desktop/theme.css');
const phone = themes('src/styles.css');

/** Where a budget or register figure is drawn: the page, a row, a group row, a selected or hovered row, a card. */
const SURFACES = [
  ...new Set([
    '--d-page',
    '--d-card',
    '--d-card',
    '--d-card',
    '--d-band',
    '--d-group-band',
    '--d-accent-soft',
    '--d-selected',
    '--d-pick-bg',
    '--d-hover',
    '--d-card',
  ]),
];
/** Text and money drawn on them. A zero is a figure too. */
const TEXT = [
  ...new Set([
    '--d-text',
    '--d-text',
    '--d-text',
    '--d-accent',
    '--d-inflow',
    '--d-neg-text',
    '--d-text',
    '--d-neg-text',
    '--d-text-2',
    '--d-zero-text',
    '--d-text',
    '--d-inflow',
    '--d-neg-text',
  ]),
];

for (const theme of ['light', 'dark'] as const) {
  describe(`desktop colour contrast, ${theme}`, () => {
    const check = listed('every one holds');
    for (const bg of SURFACES)
      for (const fg of TEXT)
        check(`${fg} on ${bg} is at least 4.5:1`, () => {
          expect(ratio(rgba(fg, desktop[theme]), rgba(bg, desktop[theme]))).toBeGreaterThanOrEqual(4.5);
        });
  });

  describe(`desktop colours are its own look's, ${theme}`, () => {
    it("the desktop's look leaves the phone's tokens alone", () => {
      expect(Object.keys(phone[theme]).filter((k) => k.startsWith('--d-'))).toEqual([]);
    });
  });
}

describe('money.negative.onBand', () => {
  const check = listed('every one holds');
  for (const theme of ['light', 'dark'] as const)
    for (const bg of ['--pr-row', '--pr-band', '--ios-grouped-bg', '--ios-tint-soft'])
      check(`reads on the phone's ${bg}, ${theme}`, () => {
        expect(ratio(rgba('--money-neg-on-band', phone[theme]), rgba(bg, phone[theme]))).toBeGreaterThanOrEqual(4.5);
      });
});

/**
 * What a sheet's rule sets `prop` to, as written: the last such declaration of the rule for exactly `selector`. The
 * page's own look (src/desktop/budget/budget.css, through theme.css) beside the phone's.
 */
function drawn(sheet: string, selector: string, prop: string): string {
  // A fill may be written as the shorthand or as background-color (which keeps the kit's state layer): either counts.
  const props = prop === 'background' ? ['background', 'background-color'] : [prop];
  const value = parse(readStyles(ROOT, sheet).css)
    .flatMap((r) =>
      r.kind === 'style' && !r.contexts.length && r.selector === selector
        ? r.declarations.filter((d) => props.includes(d.prop))
        : [],
    )
    .at(-1)?.value;
  if (!value) throw new Error(`${sheet}: ${selector} sets no ${prop}`);
  return value;
}
const DESKTOP = 'src/desktop/theme.css';

/** The pills and the primary button: their text on their own fill (a pill's is --dd-pill, which .dd-avail paints), both themes. */
describe("the Budget page's pills read", () => {
  const check = listed('every one holds');
  // A met target's mark is a disc in the pill's ink with its tick cut out of it (BalancePill.tsx TargetMark): the tick
  // is a symbol, so 3:1 on the disc (WCAG 1.4.11). Cut in the card's colour it vanished in dark, where both are dark.
  check("a met target's tick shows on its disc, in every pill and both themes", () => {
    const source = readFileSync(`${ROOT}src/desktop/budget/BalancePill.tsx`, 'utf8');
    const tick = /stroke="var\((--[\w-]+)\)"/.exec(source)?.[1] ?? '';
    for (const theme of ['light', 'dark'] as const)
      for (const kind of ['pos', 'zero', 'under']) {
        const t = desktop[theme];
        const selector = `.dd-avail.${kind}`;
        const paint = tick === '--dd-pill' ? drawn(DESKTOP, selector, '--dd-pill') : tick;
        const disc = rgba(drawn(DESKTOP, selector, 'color'), t);
        expect(ratio(rgba(paint, t), disc), `${kind}, ${theme}`).toBeGreaterThanOrEqual(3);
      }
  });
  const pairs: [string, string][] = [
    // An overspent Available is a pill, and a positive one too (lime in light; in dark its fill is the card's, below).
    ['.dd-avail.neg', 'an overspent Available pill'],
    ['.dd-avail.pos', 'a positive Available pill'],
  ];
  for (const theme of ['light', 'dark'] as const) {
    for (const [selector, name] of pairs)
      check(`${name} is at least 4.5:1, ${theme}`, () => {
        const t = desktop[theme];
        expect(
          ratio(rgba(drawn(DESKTOP, selector, 'color'), t), rgba(drawn(DESKTOP, selector, '--dd-pill'), t)),
        ).toBeGreaterThanOrEqual(4.5);
      });
    check(`a primary button's label is at least 4.5:1, ${theme}`, () => {
      const t = desktop[theme];
      expect(ratio(rgba('--d-on-accent', t), rgba('--d-accent-fill', t))).toBeGreaterThanOrEqual(4.5);
    });
    check(`an empty table's line is at least 4.5:1 on its card, ${theme}`, () => {
      const t = desktop[theme];
      expect(ratio(rgba(drawn(DESKTOP, '.dd-empty', 'color'), t), rgba('--d-card', t))).toBeGreaterThanOrEqual(4.5);
    });
    check(`the budget's "No categories match" is at least 4.5:1 on the page, ${theme}`, () => {
      const t = desktop[theme];
      expect(
        ratio(
          rgba(drawn(DESKTOP, '.dd-empty', 'color'), t),
          rgba(drawn(DESKTOP, 'table.dd-budget tr.dd-empty-row > :is(td, th)', 'background'), t),
        ),
      ).toBeGreaterThanOrEqual(4.5);
    });
    check(`a tab not chosen is at least 4.5:1 on the page, ${theme}`, () => {
      const t = desktop[theme];
      expect(ratio(rgba(drawn(DESKTOP, '.dd-tab', 'color'), t), rgba('--d-page', t))).toBeGreaterThanOrEqual(4.5);
    });
    check(`a column heading is at least 4.5:1 on the grey band, ${theme}`, () => {
      const t = desktop[theme];
      expect(ratio(rgba('--d-text-2', t), rgba('--d-band', t))).toBeGreaterThanOrEqual(4.5);
    });
    for (const bg of [
      '--d-page',
      '--d-card',
      '--d-band',
      '--d-hover',
      '--d-accent-soft',
      '--d-selected',
      '--d-pick-bg',
    ])
      check(`the accent as text on ${bg} is at least 4.5:1, ${theme}`, () => {
        const t = desktop[theme];
        expect(ratio(rgba('--d-accent', t), rgba(bg, t))).toBeGreaterThanOrEqual(4.5);
      });
  }
});

/** Where the Budget page draws text of its own, on what, both themes. Translucent fills are laid over what is under them. */
describe("the Budget page's own text reads", () => {
  const check = listed('every one holds');
  const pairs: { name: string; fg: string; on: string[]; min?: number }[] = [
    {
      name: 'Available to Budget, positive',
      fg: drawn(DESKTOP, '.dd-atb.pos', 'color'),
      on: [drawn(DESKTOP, '.dd-atb.pos', 'background')],
    },
    {
      name: 'Overbudgeted',
      fg: drawn(DESKTOP, '.dd-atb.neg', 'color'),
      on: [drawn(DESKTOP, '.dd-atb.neg', 'background')],
    },
    {
      name: 'Available to Budget, zero',
      fg: drawn(DESKTOP, '.dd-atb.zero', 'color'),
      on: [drawn(DESKTOP, '.dd-atb.zero', 'background')],
    },
    ...['--d-card', '--d-hover'].flatMap((row) => [
      { name: `a zero Available on ${row}`, fg: drawn(DESKTOP, '.dd-avail.zero', 'color'), on: [row] },
      { name: `a bar's caption on ${row}`, fg: drawn(DESKTOP, '.dd-bar-caption', 'color'), on: [row] },
    ]),
    ...['pos', 'zero', 'neg', 'neg.credit', 'under'].map((kind) => ({
      name: `an Available pill, ${kind}`,
      fg: drawn(DESKTOP, `.dd-avail.${kind}`, 'color'),
      on: ['--d-card', drawn(DESKTOP, `.dd-avail.${kind}`, '--dd-pill')],
    })),
    // The month card's big Available to Budget on the card's band, its label, and the strip's Today on the band.
    {
      name: "a month card's Available to Budget",
      fg: drawn(DESKTOP, '.dd-atb-figure.pos .amount', 'color'),
      on: [drawn(DESKTOP, '.dd-month-card', 'background'), drawn(DESKTOP, '.dd-atb.dd-atb-figure.pos', 'background')],
    },
    {
      name: "a month card's Overbudgeted",
      fg: drawn(DESKTOP, '.dd-atb-figure.neg .amount', 'color'),
      on: [drawn(DESKTOP, '.dd-month-card', 'background')],
    },
    {
      name: "a month card's label",
      fg: drawn(DESKTOP, '.dd-atb-figure .label', 'color'),
      on: [drawn(DESKTOP, '.dd-month-card', 'background')],
    },
    { name: 'a month not on show in the strip', fg: drawn(DESKTOP, '.dd-strip-month', 'color'), on: ['--d-page'] },
    { name: "a switch's button not chosen", fg: drawn(DESKTOP, '.dd-rows-control button', 'color'), on: ['--d-card'] },
    {
      name: "a switch's chosen button",
      fg: drawn(DESKTOP, '.dd-rows-control button', 'color'),
      on: ['--d-card', drawn(DESKTOP, ".dd-rows-control button[aria-pressed='true']", 'background')],
    },
    // The rows' switch has icons only: 3:1 (WCAG 1.4.11).
    {
      name: "a rows' switch icon on its tray",
      fg: drawn(DESKTOP, '.dd-rows-control.dd-rows-tray button', 'color'),
      on: [drawn(DESKTOP, '.dd-rows-control.dd-rows-tray', 'background')],
      min: 3,
    },
    {
      name: "the rows' switch's chosen icon",
      fg: drawn(DESKTOP, '.dd-rows-control.dd-rows-tray button', 'color'),
      on: [drawn(DESKTOP, ".dd-rows-control.dd-rows-tray button[aria-pressed='true']", 'background')],
      min: 3,
    },
    // The target editor's has words on the same tray: 4.5:1.
    {
      name: "a target switch's word on its tray",
      fg: drawn(DESKTOP, '.dd-target-form .dd-target-often button', 'color'),
      on: [drawn(DESKTOP, '.dd-rows-control.dd-rows-tray', 'background')],
    },
    {
      name: "the target switch's chosen word",
      fg: drawn(DESKTOP, '.dd-target-form .dd-target-often button', 'color'),
      on: [drawn(DESKTOP, ".dd-rows-control.dd-rows-tray button[aria-pressed='true']", 'background')],
    },
    {
      name: 'a shown month in the strip',
      fg: drawn(DESKTOP, '.dd-strip-month[data-shown]', 'color'),
      on: ['--d-page', drawn(DESKTOP, '.dd-strip-month[data-shown]', 'background')],
    },
    // 2026-12-05: this month is the accent ink, shown or not.
    {
      name: 'this month in the strip, not shown',
      fg: drawn(DESKTOP, ".dd-strip-month[aria-current='date']", 'color'),
      on: ['--d-page'],
    },
    {
      name: 'this month in the strip, shown',
      fg: drawn(DESKTOP, ".dd-strip-month[aria-current='date']", 'color'),
      on: ['--d-page', drawn(DESKTOP, '.dd-strip-month[data-shown]', 'background')],
    },
    {
      name: 'this month in the month picker, shown',
      fg: drawn(DESKTOP, ".dd-month-cell[aria-current='date']", 'color'),
      on: ['--d-card', drawn(DESKTOP, '.dd-month-cell[data-shown]', 'background')],
    },
    {
      name: "a column's name",
      fg: drawn(DESKTOP, '.dd-col-label', 'color'),
      on: [drawn(DESKTOP, 'table.dd-budget thead.dd-head :is(th, td).dd-col-head', 'background')],
    },
  ];
  // An empty checkbox is its edge alone: 3:1 (WCAG 1.4.11) in dark. Light's edge is soft on purpose (look.css), so there
  // only a ticked box is held to it. Dark's line is its edge step unmixed.
  check("an empty checkbox's edge is at least 3:1 on a card, dark", () => {
    const t = desktop.dark;
    expect(ratio(rgba('--d-check-edge', t), rgba('--d-card', t))).toBeGreaterThanOrEqual(3);
  });
  for (const theme of ['light', 'dark'] as const)
    check(`a ticked checkbox and its tick are at least 3:1, ${theme}`, () => {
      const t = desktop[theme];
      expect(ratio(rgba('--d-control-on', t), rgba('--d-card', t))).toBeGreaterThanOrEqual(3);
      expect(ratio(rgba('--d-on-accent', t), rgba('--d-control-on', t))).toBeGreaterThanOrEqual(3);
    });
  for (const theme of ['light', 'dark'] as const)
    for (const { name, fg, on, min = 4.5 } of pairs)
      check(`${name} is at least ${min}:1, ${theme}`, () => {
        const t = desktop[theme];
        const [base, ...layers] = on.map((c) => rgba(c, t));
        expect(base[3], `${on[0]} must be opaque`).toBe(1);
        const bg = layers.reduce((under, top) => over(top, under), base);
        expect(
          ratio(over(rgba(fg.replace(/^light-dark\((.+), (.+)\)$/, theme === 'light' ? '$1' : '$2'), t), bg), bg),
        ).toBeGreaterThanOrEqual(min);
      });
});

it("the strip's shown months keep the other months' ink: their fill alone tells them", () => {
  expect(drawn(DESKTOP, '.dd-strip-month[data-shown]', 'color')).toBe(drawn(DESKTOP, '.dd-strip-month', 'color'));
});

/** The register's own text, both themes: its header (on the card in light, the page in dark), and the C marker on every
 * row it sits on. */
describe("the register's own text reads", () => {
  const check = listed('every one holds');
  const ROWS = ['--d-card', '--d-hover', '--d-accent-soft'];
  const HEADER: [string, string][] = [
    ['the account name', '.dd-reg-head h1'],
    ['a header balance', '.dd-balances .fig strong'],
    ['a negative header balance', '.dd-balances .fig strong.neg'],
    ['a positive header balance', '.dd-balances .fig strong.pos'],
    ["a balance's caption", '.dd-balances .cap'],
  ];
  const pairs: { name: string; fg: string; on: string[]; min?: number }[] = [
    ...HEADER.flatMap(([name, selector]) =>
      ['--d-page', '--d-card'].map((bg) => ({
        name: `${name} on ${bg}`,
        fg: drawn(DESKTOP, selector, 'color'),
        on: [bg],
      })),
    ),
    // Every page table's headings (ui/page-table.ts): the second text colour on the card.
    { name: 'a column heading', fg: '--d-text-2', on: ['--d-card'] },
    ...ROWS.flatMap((row) => [
      { name: `an uncleared C on ${row}`, fg: drawn(DESKTOP, '.dd-cleared', 'color'), on: [row] },
      {
        name: `a cleared C on ${row}`,
        fg: drawn(DESKTOP, '.dd-cleared.on', 'color'),
        on: [row, drawn(DESKTOP, '.dd-cleared.on', 'background')],
      },
      // The marker itself, as a control's edge: 3:1 against the row (WCAG 1.4.11).
      { name: `an uncleared C's ring on ${row}`, fg: '--d-text-2', on: [row], min: 3 },
      { name: `an inflow on ${row}`, fg: drawn(DESKTOP, 'table.dd-register td.inflow', 'color'), on: [row] },
      { name: `a cleared C's fill on ${row}`, fg: drawn(DESKTOP, '.dd-cleared.on', 'background'), on: [row], min: 3 },
      // A reconciled row's padlock, a symbol that carries the state: 3:1 (WCAG 1.4.11).
      { name: `a reconciled padlock on ${row}`, fg: drawn(DESKTOP, '.dd-cleared.locked', 'color'), on: [row], min: 3 },
    ]),
  ];
  for (const theme of ['light', 'dark'] as const)
    for (const { name, fg, on, min = 4.5 } of pairs)
      check(`${name} is at least ${min}:1, ${theme}`, () => {
        const t = desktop[theme];
        const [base, ...layers] = on.map((c) => rgba(c, t));
        expect(base[3], `${on[0]} must be opaque`).toBe(1);
        const bg = layers.reduce((under, top) => over(top, under), base);
        expect(ratio(over(rgba(fg, t), bg), bg)).toBeGreaterThanOrEqual(min);
      });
});

/**
 * The sidebar and title bar, both themes: the sidebar is the page itself, and every name and figure
 * in it reads on the page and on the chosen row; the title bar's Undo, Redo and History read on the page. A hovered or
 * pressed row is the kit's state layer, which test/desktop/state-layer.test.ts reads.
 */
describe('the sidebar and title bar read', () => {
  const check = listed('every one holds');
  const ON = ['--d-side', drawn(DESKTOP, ".dd-side a[aria-current='page']", 'background-color')];
  const TEXT: [string, string][] = [
    ['a page', drawn(DESKTOP, '.dd-nav :is(a, button)', 'color')],
    ['an account', drawn(DESKTOP, '.dd-acct', 'color')],
    ['a group total', drawn(DESKTOP, '.dd-acct.head', 'color')],
    ['Phone view', drawn(DESKTOP, '.dd-side-quiet', 'color')],
    ['Add account', drawn(DESKTOP, 'button.dd-side-add', 'color')],
  ];
  const pairs = [
    ...TEXT.flatMap(([name, fg]) => ON.map((bg) => ({ name: `${name} on ${bg}`, fg, on: ['--d-page', bg] }))),
    // 2026-12-04: the bars' controls are the accent, on the page, the corner's card and a selected control's soft fill.
    {
      name: "the title bar's controls",
      fg: drawn(DESKTOP, '.dd-titlebar :is(.dd-quiet, .k-icon-btn):not([data-disabled], :disabled)', 'color'),
      on: ['--d-page'],
    },
    { name: 'the budget name', fg: drawn(DESKTOP, '.dd-titlebar .dd-budget-name', 'color'), on: ['--d-page'] },
    { name: 'Add group', fg: drawn(DESKTOP, '.dd-corner-add', 'color'), on: ['--d-card'] },
    {
      name: 'a filter chip',
      fg: drawn(DESKTOP, 'button.dd-filter-chip-body', 'color'),
      on: ['--d-page', '--d-selected'],
    },
    { name: "a quiet chip's ×", fg: drawn(DESKTOP, '.dd-filter-chip-x', 'color'), on: ['--d-page', '--d-zero-bg'] },
    { name: 'a selected control', fg: '--d-accent', on: ['--d-page', '--d-accent-soft'] },
  ];
  for (const theme of ['light', 'dark'] as const) {
    for (const { name, fg, on } of pairs)
      check(`${name} is at least 4.5:1, ${theme}`, () => {
        const t = desktop[theme];
        const [base, ...layers] = on.map((c) => rgba(c, t));
        const bg = layers.reduce((under, top) => over(top, under), base);
        expect(ratio(over(rgba(fg, t), bg), bg)).toBeGreaterThanOrEqual(4.5);
      });
    // The app's name at the head: Dollar in the sidebar's text, Duty in the brand's orange, both large (3:1).
    for (const fg of ['--d-side-text', '--d-side-brand'])
      check(`the app's name, ${fg}, is at least 3:1, ${theme}`, () => {
        const t = desktop[theme];
        expect(ratio(rgba(fg, t), rgba('--d-side', t))).toBeGreaterThanOrEqual(3);
      });
    // A page's icon: the quiet one on the sidebar and a hovered row, the chosen one on its fill (WCAG 1.4.11, 3:1).
    for (const [fg, bg] of [
      ['--d-side-text-2', '--d-side'],
      ['--d-side-text-2', '--d-side-row'],
      ['--d-side-text', '--d-side-chosen'],
    ])
      check(`a page's icon, ${fg} on ${bg}, is at least 3:1, ${theme}`, () => {
        const t = desktop[theme];
        expect(ratio(rgba(fg, t), rgba(bg, t))).toBeGreaterThanOrEqual(3);
      });
  }
});

/** Focus (WCAG 2.4.11 and 1.4.11): every ring is the accent, and the accent stands 3:1 off the page, cards and bands. */
describe('a focus ring is the accent, and shows', () => {
  const check = listed('every one holds');
  it('the browser ring takes the accent', () => {
    expect(drawn(DESKTOP, ':focus-visible', 'outline-color')).toBe('var(--d-focus)');
  });
  for (const theme of ['light', 'dark'] as const)
    for (const bg of ['--d-page', '--d-card', '--d-band', '--d-hover'])
      check(`the ring is at least 3:1 on ${bg}, ${theme}`, () => {
        const t = desktop[theme];
        expect(ratio(rgba('--d-focus', t), rgba(bg, t))).toBeGreaterThanOrEqual(3);
      });
  // 2026-12-04: the accent is navy, and the light sidebar is navy: there the ring is the sidebar's own colour.
  for (const theme of ['light', 'dark'] as const)
    for (const bg of ['--d-side', '--d-side-row', '--d-side-chosen'])
      check(`the sidebar's ring is at least 3:1 on ${bg}, ${theme}`, () => {
        const t = desktop[theme];
        expect(ratio(rgba('--d-side-focus', t), rgba(bg, t))).toBeGreaterThanOrEqual(3);
      });
  it('the sidebar takes its own ring', () => {
    expect(drawn(DESKTOP, '.dd-side', '--d-focus')).toBe('var(--d-side-focus)');
  });
});

/*
 * The token file itself: OKLCH ramps inside sRGB, roles that are each light-dark() of two ramp steps,
 * APCA beside WCAG 2 for every text role on every surface it sits on, a system colour for every role in forced colours,
 * and every var() the desktop reads defined.
 */
const LOOK = parse(readStyles(ROOT, 'src/desktop/look.css').css).filter((r) => r.kind === 'style');
const rootOf = (contexts: (c: string[]) => boolean): Record<string, string> =>
  Object.assign(
    {},
    ...LOOK.filter((r) => contexts(r.contexts) && parseSelectors(r.selector).includes(':root')).map(definitions),
  );
const RAW = rootOf((c) => c.length === 0);
const FORCED = rootOf((c) => c.length === 1 && c[0] === '@media (forced-colors: active)');
/** A ramp's step: at a lightness on its ladder (--d-n-97), or a shade the palette names (--d-l-pill). */
const RAMP = /^--d-([a-z])-(?:(\d+)|[a-z][a-z\d-]*)$/;
/** Colours that name a thing, not a level, so stand outside the ramps; and what is behind a dialog or under a shadow. */
const CATEGORICAL = /^--d-(viz-\d|flag-[a-z]+|scrim|shade|shade-soft)$/;
const isColour = (v: string) => /oklch\(|light-dark\(|#[0-9a-f]{3,8}\b|rgba?\(/i.test(v);

describe('the ramps are OKLCH steps named by their lightness, inside sRGB', () => {
  const check = listed('every one holds');
  const steps = Object.entries(RAW).filter(([k]) => RAMP.test(k));
  it("fifteen ramps: neutral, light's warm neutrals, its flush page surfaces and lines (f), its navy sidebar, its lime and red money, nYNAB's yellow pill and bar (y), light's navy accent (i), dark's coral accent (u), Duty Orange (warnings), green, red, sage, amber (credit overspending), and lavender (a picked row in light)", () => {
    expect([...new Set(steps.map(([k]) => RAMP.exec(k)?.[1]))].sort()).toEqual([
      'a',
      'b',
      'c',
      'f',
      'g',
      'i',
      'l',
      'n',
      'o',
      'p',
      'r',
      's',
      'u',
      'v',
      'y',
    ]);
  });
  for (const [name, value] of steps)
    check(`${name} is oklch()${RAMP.exec(name)?.[2] ? ' at its own lightness' : ''}, in gamut`, () => {
      const c = oklch(value);
      expect(c, `${name} is ${value}`).not.toBeNull();
      const at = RAMP.exec(name)?.[2];
      if (at) expect(Math.round((c?.[0] ?? 0) * 100)).toBe(Number(at));
      for (const channel of linearSrgb(c as [number, number, number, number])) {
        expect(channel).toBeGreaterThanOrEqual(-1e-4);
        expect(channel).toBeLessThanOrEqual(1 + 1e-4);
      }
    });
  it('the green, red, orange and both accent ramps share one lightness ladder', () => {
    const ladder = (h: string) =>
      steps.filter(([k]) => RAMP.exec(k)?.[1] === h).map(([k]) => Number(RAMP.exec(k)?.[2]));
    expect(ladder('g')).toEqual(ladder('o'));
    expect(ladder('r')).toEqual(ladder('o'));
    expect(ladder('i')).toEqual(ladder('o'));
    expect(ladder('u')).toEqual(ladder('o'));
  });
});

describe('every colour role is light-dark() of two ramp steps, another role, or a named colour', () => {
  const check = listed('every one holds');
  const roles = Object.entries(RAW).filter(([k, v]) => !RAMP.test(k) && isColour(v) === true && k.startsWith('--d-'));
  for (const [name, value] of Object.entries(RAW).filter(([k]) => k.startsWith('--d-') && !RAMP.test(k)))
    check(name, () => {
      if (CATEGORICAL.test(name)) return expect(isColour(value), `${name} is ${value}`).toBe(true);
      const pair = /^light-dark\(var\((--d-[a-z]-[a-z\d-]+)\), var\((--d-[a-z]-[a-z\d-]+)\)\)$/.exec(value);
      if (pair) return expect(RAW[pair[1]] && RAW[pair[2]], `${value}: a step is missing`).toBeTruthy();
      // Anything else names other tokens and writes no colour of its own.
      expect(isColour(value), `${name} writes a colour: ${value}`).toBe(false);
    });
  it('there are roles', () => expect(roles.length).toBeGreaterThan(30));
});

describe('forced colours: every colour role is a system colour', () => {
  const check = listed('every one holds');
  const SYSTEM =
    /^(Canvas|CanvasText|LinkText|VisitedText|ActiveText|ButtonFace|ButtonText|ButtonBorder|Field|FieldText|Highlight|HighlightText|SelectedItem|SelectedItemText|Mark|MarkText|GrayText|AccentColor|AccentColorText|transparent)$/;
  // A role that is only another role's name follows it; every role that holds a colour is mapped.
  const own = Object.entries(RAW).filter(([k, v]) => k.startsWith('--d-') && !RAMP.test(k) && isColour(v));
  for (const [name] of own)
    check(name, () => {
      expect(FORCED[name], `${name} has no forced-colours value`).toBeDefined();
      expect(FORCED[name]).toMatch(SYSTEM);
    });
  it('a fill-only state draws a Highlight line instead', () => expect(FORCED['--d-mark']).toBe('Highlight'));
  // The system draws a Canvas backplate behind text that does not opt out, so a label in a background colour
  // (ButtonFace on a ButtonText fill) vanishes into it: the primary button is the system's own button, edged.
  it('a primary button keeps its label: ButtonText on ButtonFace, a ButtonText edge', () => {
    expect([FORCED['--d-on-accent'], FORCED['--d-accent-fill'], FORCED['--d-accent-edge']]).toEqual([
      'ButtonText',
      'ButtonFace',
      'ButtonText',
    ]);
  });
  it("a switch's tray is the page there, not the colour of the icons or words on it", () => {
    const tray = parse(readStyles(ROOT, DESKTOP).css).flatMap((r) =>
      r.kind === 'style' &&
      r.contexts.some((c) => c.includes('forced-colors')) &&
      r.selector === '.dd-rows-control.dd-rows-tray'
        ? r.declarations
        : [],
    );
    expect(tray.find((d) => d.prop === 'background')?.value).toBe('Canvas');
    expect(tray.some((d) => d.prop === 'outline')).toBe(true);
  });
  it('a switch or checkbox that is on shows: Highlight, not the knob or the page', () => {
    expect(FORCED['--d-control-on']).toBe('Highlight');
    expect(FORCED['--d-control-on']).not.toBe(FORCED['--d-knob']);
    expect(drawn(DESKTOP, 'body', 'accent-color')).toBe('var(--d-control-on)');
  });
});

describe('the flags are the phone’s colours', async () => {
  const check = listed('every one holds');
  const { FLAG_COLORS } = await import('../../src/ui/kit/flag-colors');
  for (const [flag, hex] of Object.entries(FLAG_COLORS))
    check(flag, () => {
      const mine = rgba(`--d-flag-${flag.toLowerCase()}`, desktop.light);
      const phone = rgba(hex, {});
      for (const i of [0, 1, 2]) expect(Math.abs(mine[i] - phone[i])).toBeLessThanOrEqual(1);
    });
});

/**
 * APCA (WCAG 3's draft contrast) beside WCAG 2's ratio, both themes: Lc 75 for body text, Lc 60 for every other text
 * (secondary, captions, figures, the accent, a pill's or a button's label), Lc 45 for the focus ring. Its size; the sign
 * only says light on dark.
 */
describe('APCA lightness contrast', () => {
  const check = listed('every one holds');
  const SURFACES_D = [
    '--d-page',
    '--d-card',
    '--d-band',
    '--d-hover',
    '--d-side-hover',
    '--d-nav-active',
    '--d-accent-soft',
    '--d-pick-bg',
  ];
  const pairs: { fg: string; bg: string; min: number }[] = [
    ...SURFACES_D.map((bg) => ({ fg: '--d-text', bg, min: 75 })),
    ...['--d-text-2', '--d-muted', '--d-zero-text', '--d-inflow', '--d-neg-text'].flatMap((fg) =>
      SURFACES_D.map((bg) => ({ fg, bg, min: 60 })),
    ),
    // The accent: dark's coral, before the periwinkle, was Lc 58 on a picked row (2026-12-07). Its links and
    // buttons are medium weight and WCAG 2 holds at 5.4:1 or more; Lc 58 still stops a pale lavender or a dim navy.
    ...SURFACES_D.map((bg) => ({ fg: '--d-accent', bg, min: 58 })),
    ...[
      ['--d-pos-fg', '--d-pos-bg'],
      ['--d-neg-fg', '--d-neg-bg'],
      ['--d-credit-fg', '--d-card'],
      ['--d-zero-fg', '--d-zero-bg'],
      ['--d-warn-fg', '--d-warn-bg'],
      ['--d-atb-fg', '--d-atb-bg'],
      ['--d-avail-pos-fg', '--d-card'],
      ['--d-avail-pos-fg', '--d-atb-figure-bg'],
      ['--d-on-accent', '--d-accent-fill'],
      ['--d-on-inflow', '--d-inflow'],
      ['--d-text', '--d-pos-bg'],
      ['--d-text', '--d-neg-bg'],
      // Available's pills take a dark ink of their own hue, or white on dark's red (budget.css .dd-avail).
      ['--d-credit-ink', '--d-credit-bg'],
      ['--d-avail-neg-ink', '--d-avail-neg-bg'],
    ].map(([fg, bg]) => ({ fg, bg, min: 60 })),
    // Dark's green pill is YNAB's own, whose dark ink is Lc 53 on it (2026-12-26); WCAG 2 holds above.
    { fg: '--d-avail-pos-ink', bg: '--d-avail-pos-bg', min: 53 },
    ...['--d-page', '--d-card', '--d-band', '--d-hover'].map((bg) => ({ fg: '--d-focus', bg, min: 45 })),
    // The sidebar, which is navy in light: its text on it, a hovered row and the chosen page.
    ...['--d-side', '--d-side-row', '--d-side-chosen'].flatMap((bg) => [
      { fg: '--d-side-text', bg, min: 75 },
      { fg: '--d-side-text-2', bg, min: 60 },
    ]),
    // An overdrawn balance's pill in the sidebar: red figures on white in light, as YNAB draws it; pale figures on red in dark.
    { fg: '--d-side-neg-pill-fg', bg: '--d-side-neg-pill', min: 60 },
  ];
  for (const theme of ['light', 'dark'] as const)
    for (const { fg, bg, min } of pairs)
      check(`${fg} on ${bg} is at least Lc ${min}, ${theme}`, () => {
        const t = desktop[theme];
        expect(Math.abs(apca(rgba(fg, t), rgba(bg, t)))).toBeGreaterThanOrEqual(min);
      });
});

/** Every custom property the desktop's pages and kit read is one its stylesheets define: a misspelt role draws nothing. */
describe('the desktop reads only colours it defines', () => {
  const check = listed('every one holds');
  const SRC = `${ROOT}src/desktop`;
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(tsx?|css)$/.test(e.name) ? [`${dir}/${e.name}`] : [],
    );
  // Set by react-aria on the elements it draws, not by a stylesheet: a Popover's --trigger-width is its trigger's width.
  const defined = new Set<string>(['--trigger-width']);
  const read = new Set<string>();
  for (const f of files(SRC)) {
    const text = readFileSync(f, 'utf8');
    // A stylesheet's declaration or @property, or a name a script sets ({ '--dd-row': … }, setProperty('--dd-row', …)).
    for (const m of text.matchAll(
      /(--[a-z][a-z0-9-]*)\s*:|@property\s+(--[a-z][a-z0-9-]*)|['"](--[a-z][a-z0-9-]*)['"]/g,
    ))
      defined.add(m[1] ?? m[2] ?? m[3]);
    for (const m of text.matchAll(/var\((--[a-z][a-z0-9-]*[a-z0-9])/g)) read.add(m[1]);
  }
  it('they read some', () => expect(read.size).toBeGreaterThan(40));
  for (const name of [...read].sort())
    check(name, () => {
      expect(defined.has(name), `${name} is read but never defined`).toBe(true);
    });
});
