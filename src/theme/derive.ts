// Every theme colour from the palette (src/theme/palette.ts): the phone's tokens (src/styles/tokens-shared.css and
// the Increase Contrast block in src/styles/ios/contrast.css) and the desktop's ramps (src/desktop/look.css). Pure
// functions; tools/theme/make.ts writes what they return, and test/theme/generated.test.ts holds the files to it.
//
// The rules, in short:
// - Light is the desktop's light theme in both views (FIXED.desktopLight, desktopLime, desktopRed): white cells on a
//   cool grey page, cream bands, lime and salmon money. Dark is the brand's own: the page Ink Black and what sits on
//   it navy stepped up in lightness. Pressed, band and line colours are a fixed step from them.
// - A text or figure colour starts at a fixed step from its anchor (the tint from the navy `accent`, or dark's coral, red from `negative`,
//   inflow from `positive`, …) and is then moved, darker in light and lighter in dark, until it reads on every surface
//   it is drawn on (look-rules.ts names them): 4.5:1, or 7:1 under Increase Contrast. If it cannot, derive throws and
//   names the pair, so a palette never ships an unreadable figure.
// - The desktop's ramps keep their names and lightness ladder (look.css's roles pick steps by name); each ramp takes
//   its hue from its anchor and its chroma as a share of the anchor's, clipped into sRGB.
import {
  clip,
  css,
  cssOklch,
  inGamut,
  type Oklch,
  oklch,
  oklchToRgba,
  over,
  parseColour,
  ratio,
  type Rgba,
  rgbaToOklch,
} from './colour';
import { CONTRAST, type Palette } from './palette';

export type Theme = 'light' | 'dark';
/** Custom properties in order, name → value. */
export type Tokens = Map<string, string>;

const lch = (hex: string): Oklch => {
  const c = parseColour(hex);
  if (!c) throw new Error(`palette: ${hex} is not a colour`);
  return rgbaToOklch(c);
};
/** The anchor's hue, `dL` lighter, its chroma times `k`. */
const tone = ([L, C, H]: Oklch, dL: number, k = 1): Oklch => clip([L + dL, C * k, H, 1]);
/** The anchor's hue at lightness `L`, its chroma times `k`. */
const at = ([, C, H]: Oklch, L: number, k = 1): Oklch => clip([Math.min(1, Math.max(0, L)), C * k, H, 1]);
const alpha = ([L, C, H]: Oklch, a: number): Oklch => [L, C, H, a];
/** Mixed in OKLab: `t` of `b` into `a`. */
function mix(a: Oklch, b: Oklch, t: number): Oklch {
  const lab = ([L, C, H]: Oklch) => [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];
  const [L1, a1, b1] = lab(a);
  const [L2, a2, b2] = lab(b);
  const [L, A, B] = [L1 + (L2 - L1) * t, a1 + (a2 - a1) * t, b1 + (b2 - b1) * t];
  return clip([L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360, 1]);
}
const out = (c: Oklch): string => css(oklchToRgba(c));
/** The colour as the browser draws it: what `out` writes, read back. */
const paint = (c: Oklch): Rgba => parseColour(out(c)) as Rgba;
/** Layers laid bottom first; the bottom one opaque. */
const stack = (...layers: Oklch[]): Rgba =>
  layers.slice(1).reduce((under, top) => over(paint(top), under), paint(layers[0]));

/** One requirement on a candidate colour: what it is, the ratio it gets, the ratio it needs. */
type Need = [what: string, got: number, min: number];
/** `c` as text on `bg` (laid over it when translucent). */
const textOn =
  (what: string, bg: Rgba, min: number) =>
  (c: Rgba): Need => [what, ratio(over(c, bg), bg), min];

/**
 * The colour `make(t)` nearest `from` that meets every need, stepping `t` by `dir` (toward more contrast). Throws,
 * naming what fails, when even the far end does not.
 */
function solve(
  name: string,
  make: (t: number) => Oklch,
  from: number,
  dir: 1 | -1,
  needs: ((c: Rgba) => Need)[],
): Oklch {
  const fails = (c: Oklch) => needs.map((n) => n(paint(c))).filter(([, got, min]) => got < min);
  for (let t = Math.min(1, Math.max(0, from)); t >= -1e-9 && t <= 1 + 1e-9; t += dir * 0.002) {
    const c = make(Math.min(1, Math.max(0, t)));
    if (fails(c).length === 0) return c;
  }
  const worst = fails(make(dir > 0 ? 1 : 0)).map(
    ([what, got, min]) => `${what} is ${got.toFixed(2)}:1, needs ${min}:1`,
  );
  throw new Error(`palette: no ${name} reads: ${worst.join('; ')}`);
}

/** A pill: text `fg` on fill `bg`. The text moves first; if it cannot read, the fill moves away from it and it tries again. */
function pill(
  name: string,
  bg: (L: number) => Oklch,
  bgFrom: number,
  bgDir: 1 | -1,
  fg: (L: number) => Oklch,
  fgFrom: number,
  fgDir: 1 | -1,
  min: number,
): [Oklch, Oklch] {
  let last: unknown;
  for (let L = bgFrom; L >= 0 && L <= 1; L += bgDir * 0.01) {
    const fill = bg(L);
    try {
      return [fill, solve(`${name} text`, fg, fgFrom, fgDir, [textOn(`${name} text on its fill`, paint(fill), min)])];
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

interface Anchors {
  cream: Oklch;
  navy: Oklch;
  orange: Oklch;
  accent: Oklch;
  darkAccent: Oklch;
  sage: Oklch;
  positive: Oklch;
  negative: Oklch;
  amber: Oklch;
}
const anchors = (p: Palette): Anchors => ({
  cream: lch(p.brand.cream),
  navy: lch(p.brand.navy),
  orange: lch(p.brand.orange),
  accent: lch(p.brand.accent),
  darkAccent: lch(p.fixed.coral),
  sage: lch(p.brand.sage),
  positive: lch(p.money.positive),
  negative: lch(p.money.negative),
  amber: lch(p.money.amber),
});

/**
 * Dark's surfaces, as steps of lightness above the page (Ink Black), for both views, so neither is darker than the other
 * (test/theme/one-dark.test.ts): the desktop's sidebar, a card, a band, a line, a control's edge and one that is off.
 */
const DARK_LIFT = { page: 0, side: 0.017, card: 0.04, band: 0.079, line: 0.122, edge: 0.172, off: 0.262 } as const;

/** One theme's phone tokens, every one as a value (none inherited); `more` is Increase Contrast. */
function phoneTheme(p: Palette, theme: Theme, more: boolean): Tokens {
  const a = anchors(p);
  const { cream, navy, sage, positive, amber, negative } = a;
  const [WHITE, BLACK] = [lch(p.fixed.white), lch(p.fixed.black)];
  const light = theme === 'light';
  // Dark takes the desktop's own dark accent, a coral. Its red keeps its hue and stays deeper and at full colour, so it never reads as it.
  const accent = light ? a.accent : a.darkAccent;
  const T = more ? CONTRAST.enhanced : CONTRAST.text;
  const LARGE = CONTRAST.large;
  /** Toward more contrast: darker text in light, lighter in dark. */
  const away: 1 | -1 = light ? -1 : 1;

  // The light theme is the desktop's (FIXED.desktopLight, desktopLime, desktopRed): white cells on its cool grey page,
  // cream group bands, its lines and its text, so a change there reaches both views. Dark is the brand's own.
  const D = p.fixed.desktopLight;
  const dk = {
    page: lch(D.page),
    band: lch(D.band),
    line: lch(D.line),
    cardLine: lch(D.cardLine),
    chosen: lch(D.chosen),
    track: lch(D.track),
    text: lch(D.text),
    text2: lch(D.text2),
    muted: lch(D.muted),
  };
  /** The text colours' anchor: the desktop's text in light, the brand's cream in dark. */
  const ink = light ? dk.text : cream;

  // Surfaces.
  const page = light ? dk.page : navy;
  const cell = light ? WHITE : tone(navy, 0.087, 1.17);
  const pressed = light ? dk.chosen : tone(navy, 0.165, 1.24);
  const raised = light ? WHITE : tone(navy, DARK_LIFT.card, 1.1); // sheets' rows, cards, the Budget list's rows
  const sheet = light ? page : raised;
  const row = raised;
  const S = [cell, page, sheet, raised].map(paint);
  const surfaces = (what: string, min: number) =>
    S.map((bg, i) => textOn(`${what} on ${['a cell', 'the page', 'a sheet', 'a card'][i]}`, bg, min));
  // Light's band is the desktop's cream as it is; Increase Contrast darkens it until it stands off its rows.
  const band = light
    ? solve('group band', (L) => at(dk.band, L), dk.band[0], -1, [
        (c) => ['a group band against its rows', ratio(c, paint(row)), more ? 1.2 : 1],
      ])
    : solve('group band', (L) => at(page, L), page[0] + DARK_LIFT.band, away, [
        (c) => ['a group band against its rows', ratio(c, paint(row)), more ? 1.2 : 1.1],
      ]);
  const bandLine = light
    ? solve('group band rule', (L) => at(dk.cardLine, L), dk.cardLine[0] + (more ? -0.137 : 0), -1, [
        (c) => ["a group band's rule against its rows", ratio(c, paint(row)), 1.25],
      ])
    : solve(
        'group band rule',
        (L) => at(page, L, more ? 1.07 : 1.24),
        page[0] + (more ? 0.326 : DARK_LIFT.line),
        away,
        [(c) => ["a group band's rule against its rows", ratio(c, paint(row)), 1.25]],
      );
  const line = light
    ? tone(dk.line, more ? -0.146 : 0, more ? 1.2 : 1)
    : tone(navy, more ? 0.264 : DARK_LIFT.line, 1.07);
  const fill = light ? at(dk.band, 0.511, 1.88) : at(navy, 0.668, 1.09);
  const fillSecondary = alpha(fill, light ? 0.18 : 0.3);
  const fillTertiary = alpha(fill, light ? 0.11 : 0.18);
  const tintSoft = light ? mix(WHITE, accent, 0.17) : mix(raised, sage, 0.16); // dark picks in Note Sage, as the desktop's does

  // Text.
  const label = solve('label', (L) => at(ink, L), ink[0], away, [
    ...surfaces('label', T),
    textOn('label on a fill', stack(cell, fillTertiary), T),
    textOn('label on the tint-soft field', paint(tintSoft), T),
    textOn('plan text on a row', paint(row), T),
    textOn('plan text on a band', paint(band), T),
  ]);
  const secondary = light
    ? solve('secondary label', (L) => at(dk.text2, L), dk.text2[0], -1, surfaces('secondary label', T))
    : solve('secondary label', (t) => alpha(cream, t), 0.64, 1, surfaces('secondary label', T));
  const tertiary = alpha(ink, more ? (light ? 0.6 : 0.58) : 0.3);
  const separator = light
    ? alpha(dk.text, more ? 0.6 : 0.16)
    : alpha(at(navy, more ? 0.719 : 0.636), more ? 0.8 : 0.45);
  const text2Needs = (what: string) => [
    textOn(`${what} on a row`, paint(row), T),
    textOn(`${what} on a band`, paint(band), T),
    textOn(`${what} on a zero pill`, stack(row, fillSecondary), T),
  ];
  const text2 = light
    ? solve('plan secondary text', (L) => at(dk.text2, L), dk.text2[0], -1, text2Needs('plan secondary text'))
    : solve('plan secondary text', (L) => at(cream, L, 0.79), cream[0] - 0.068, 1, text2Needs('plan secondary text'));
  const muted = light
    ? solve('plan muted text', (L) => at(dk.muted, L), dk.muted[0], -1, [
        textOn('plan muted text on a row', paint(row), T),
      ])
    : solve('plan muted text', (L) => at(cream, L, 0.67), cream[0] - 0.206, 1, [
        textOn('plan muted text on a row', paint(row), T),
      ]);

  // The accent: a link or bar button on every surface, and the label of a filled button on it.
  const onTint = light ? WHITE : navy;
  const tint = solve('tint', (L) => at(accent, L, light ? 0.81 : 1), accent[0], away, [
    ...surfaces('tint', T),
    (c) => ['on-tint on tint (a filled button)', ratio(paint(onTint), c), T],
  ]);

  // Money: red for owed and over, green for in and left, amber for carried.
  const white = paint(WHITE);
  // Light money is the desktop's: its lime pills and bar, its salmon pills, overspent bar and red figures.
  const lime = p.fixed.desktopLime;
  const reds = p.fixed.desktopRed;
  const redText = lch(reds.text);
  const red = light
    ? solve('red', (L) => at(redText, L), redText[0], -1, [
        textOn('red on a cell', paint(cell), T),
        (c) => ['white on red (the tab badge, a red summary pill)', ratio(white, c), T],
      ])
    : solve('red', (L) => at(negative, L, 1.1), negative[0] + 0.07, 1, [textOn('red on a cell', paint(cell), T)]);
  // The error banner's own red: the palette's negative hue, dark enough for white words in both themes (the dark
  // theme's red text is lighter, to stand off a cell).
  const errorBg = solve('error banner', (L) => at(negative, L, 0.9), light ? 0.5 : 0.43, -1, [
    (c) => ['white on the error banner', ratio(white, c), T],
  ]);
  const [negBg, negFg] = light
    ? pill(
        'a negative Balance pill',
        (L) => at(lch(reds.pill), L),
        lch(reds.pill)[0],
        1,
        (L) => at(lch(reds.pillText), L),
        lch(reds.pillText)[0],
        -1,
        T,
      )
    : [
        solve('negative Balance pill', (L) => at(lch(reds.bar), L), lch(reds.bar)[0], -1, [
          (c) => ['white on a negative Balance pill', ratio(white, c), T],
        ]),
        WHITE,
      ];
  // A pill is YNAB's own fill, in dark its bar's, under a dark ink of its hue (FIXED.desktopLime).
  const posPill = lch(light ? lime.pill : lime.bar);
  const posInk = lch(light ? lime.pillInk : lime.pillInkDark);
  const [posBg, posFg] = pill(
    'a positive Balance pill',
    (L) => at(posPill, L),
    posPill[0],
    1,
    (L) => at(posInk, L),
    posInk[0],
    -1,
    T,
  );
  const onInflow = light ? WHITE : posFg;
  const inflowNeeds = [
    textOn('inflow on a cell', paint(cell), T),
    (c: Rgba): Need => ['on-inflow on inflow (the toast)', ratio(paint(onInflow), c), T],
    (c: Rgba): Need => {
      const action = over(paint(alpha(BLACK, 0.15)), c);
      return ['the toast action, on its fill on the toast', ratio(paint(onInflow), action), T];
    },
  ];
  const inflow = light
    ? solve('inflow', (L) => at(positive, L, 0.72), positive[0] - 0.336, -1, inflowNeeds)
    : solve('inflow', (L) => at(positive, L), positive[0], 1, inflowNeeds);
  // The cleared mark's fill: a step lighter than inflow in light and a step dimmer in dark, so a register's column of
  // marks sits back from its green figures in both themes. Its C (onInflow) reads on it, and the fill is a 3:1 edge on
  // its cell (WCAG 1.4.11).
  const cleared = solve(
    'cleared',
    (L) => at(positive, L, light ? 0.72 : 1),
    inflow[0] + (light ? 0.06 : -0.1),
    light ? -1 : 1,
    [
      (c) => ['the C on a cleared mark', ratio(paint(onInflow), c), T],
      (c) => ['a cleared mark on a cell', ratio(c, paint(cell)), LARGE],
    ],
  );
  const overHue = light ? lch(reds.bar) : negative;
  const barOver = solve(
    'overspent bar',
    (L) => at(overHue, L, light ? 1 : 0.98),
    overHue[0] + (light ? 0 : 0.038),
    away,
    [textOn('an overspent bar on a row', paint(row), LARGE)],
  );
  const moneyNegOnBand = solve(
    'red money on a band',
    (L) => (light ? at(redText, L) : at(negative, L, 1.1)),
    light ? redText[0] : negative[0] + 0.07,
    away,
    [
      ...[row, band, page, tintSoft].map((bg, i) =>
        textOn(`red money on ${['a row', 'a band', 'the page', 'the tint-soft field'][i]}`, paint(bg), T),
      ),
    ],
  );
  // New YNAB's credit overspending: owed on the card, not taken from next month. Amber, as YNAB draws it yellow.
  // Turned toward yellow, so it never reads as the red pill's peach.
  const yellow: Oklch = [amber[0], amber[1], (amber[2] + 22) % 360, 1];
  const yellows = p.fixed.desktopAmber;
  const amberPill = lch(light ? yellows.pill : yellows.bar);
  const amberInk = lch(light ? yellows.pillInk : yellows.pillInkDark);
  const [creditBg, creditFg] = pill(
    'a credit-overspent Balance pill',
    (L) => at(amberPill, L),
    amberPill[0],
    1,
    (L) => at(amberInk, L),
    amberInk[0],
    -1,
    T,
  );
  const barCredit = solve('credit-overspent bar', (L) => at(yellow, L, 1), light ? 0.8 : 0.85, away, [
    textOn('a credit-overspent bar on a row', paint(row), LARGE),
  ]);
  const warnBg = light ? at(amber, 0.97, 0.25) : at(amber, navy[0] + 0.044, 0.33);
  const warnText = solve(
    'warning text',
    (L) => at(amber, L, light ? 0.72 : 0.86),
    amber[0] + (light ? -0.172 : 0.24),
    away,
    [textOn('warning text on its band', paint(warnBg), T)],
  );

  const ios = p.fixed.ios;
  const { magic } = p.fixed;
  const glassEdge = light ? alpha(dk.text, 0.07) : alpha(cream, 0.1);
  const t = new Map<string, string>();
  const set = (name: string, c: Oklch | string) => t.set(name, typeof c === 'string' ? c : out(c));
  // White, black and the cool shadow, for what a sheet draws in them whatever the theme: a knob, a mask, a drop shadow.
  set('--ios-white', WHITE);
  set('--ios-black', BLACK);
  set('--ios-dusk', lch(p.fixed.dusk));
  set('--brand-orange', p.brand.orange.toLowerCase());
  set('--brand-sage', p.brand.sage.toLowerCase());
  // The desktop's navy (its light sidebar), for what the phone's pages draw in it: the landing page's buttons and bands.
  set('--brand-navy', p.fixed.desktopSidebar.side.toLowerCase());
  set('--brand-navy-2', p.fixed.desktopSidebar.hover.toLowerCase());
  set('--brand-on-navy', p.fixed.desktopLight.band.toLowerCase());
  // The landing page's hero: the desktop's navy in light, that navy at night in dark, each with its theme's own cream.
  const hero = lch(light ? p.fixed.desktopSidebar.side : p.fixed.landingNight);
  const onHero = light ? lch(p.fixed.desktopLight.band) : label;
  set('--hero-bg', hero);
  set('--hero-text', onHero);
  set('--hero-text-2', mix(onHero, hero, light ? 0.2 : 0.28));
  set('--brand-sketch', p.fixed.landingSketch.toLowerCase());
  set('--ios-tint', tint);
  set('--ios-label', label);
  set('--ios-secondary-label', secondary);
  set('--ios-tertiary-label', tertiary);
  set('--ios-separator', separator);
  set('--ios-grouped-bg', page);
  set('--ios-grouped-cell', cell);
  set('--ios-grouped-cell-pressed', pressed);
  set('--ios-fill', fillSecondary);
  set('--ios-fill-tertiary', fillTertiary);
  set('--ios-red', red);
  set('--ios-error-bg', errorBg);
  set('--ios-error-fg', WHITE);
  set('--ios-red-fill', light ? 'var(--ios-red)' : 'var(--pr-neg-bg)');
  set('--ios-badge-bg', light ? 'var(--ios-red)' : more ? 'var(--pr-neg-bg)' : ios.badge);
  set('--ios-green', light ? ios.green.light : ios.green.dark);
  for (const [name, hex] of Object.entries(p.fixed.reflect))
    set(`--reflect-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, light ? hex.light : hex.dark);
  set('--ios-dim', alpha(BLACK, light ? 0.25 : 0.48));
  set('--ios-glass', light ? alpha(WHITE, 0.72) : alpha(tone(navy, 0.048, 1.13), 0.72));
  set('--ios-glass-edge', glassEdge);
  set(
    '--ios-glass-fill',
    light
      ? `linear-gradient(160deg, ${out(alpha(WHITE, 0.88))}, ${out(alpha(WHITE, 0.54))})`
      : `linear-gradient(160deg, ${out(alpha(at(navy, 0.6, 0.85), 0.42))}, ${out(alpha(tone(navy, 0.07, 1.15), 0.58))})`,
  );
  set(
    '--ios-glass-shadow',
    light
      ? `inset 0 1px 0.5px ${out(alpha(WHITE, 0.95))}, inset 0 -1px 1px ${out(alpha(BLACK, 0.05))}, inset 0 0 0 0.5px var(--ios-glass-edge), 0 4px 14px ${out(alpha(BLACK, 0.12))}`
      : `inset 0 1px 0.5px ${out(alpha(WHITE, 0.34))}, inset 0 -1px 1px ${out(alpha(WHITE, 0.06))}, inset 0 0 0 0.5px var(--ios-glass-edge), 0 4px 14px ${out(alpha(BLACK, 0.4))}`,
  );
  set('--ios-sheet-bg', sheet);
  set('--ios-press-glow', alpha(WHITE, light ? 0.5 : 0.16));
  set('--pr-band', band);
  set('--pr-band-line', bandLine);
  set('--pr-row', row);
  set('--pr-line', line);
  set('--pr-text', label);
  set('--pr-text-2', text2);
  set('--pr-muted', muted);
  set('--pr-pos-bg', posBg);
  set('--pr-pos-fg', posFg);
  set('--pr-neg-bg', negBg);
  set('--pr-neg-fg', negFg);
  set('--pr-credit-bg', creditBg);
  set('--pr-credit-fg', creditFg);
  // A category's bar: in light new YNAB's, a warm beige track ringed a step darker, its green, its yellow
  // while a target falls short, and each one's paler tint for what was spent from it. Dark keeps the derived colours.
  set('--pr-bar-track', light ? lch(p.fixed.desktopFrame.scheduledHead) : pressed);
  set('--pr-bar-ring', light ? dk.track : pressed);
  set('--pr-bar-fill', light ? lch(lime.bar) : tone(positive, -0.104));
  set('--pr-bar-spent', light ? lch(lime.pill) : tone(positive, -0.378, 0.63));
  set('--pr-bar-short', light ? lch(p.fixed.desktopAmber.bar) : barCredit);
  set('--pr-bar-short-spent', light ? lch(p.fixed.desktopAmber.barSpent) : at(yellow, 0.42, 0.75));
  set('--pr-bar-over', barOver);
  set('--pr-bar-credit', barCredit);
  set('--pr-edit-bg', tintSoft);
  set('--ios-card', raised);
  set('--ios-tint-soft', tintSoft);
  set('--ios-magic', `linear-gradient(135deg, ${magic[0]}, ${magic[1]})`);
  set('--ios-on-magic', WHITE);
  set('--ios-switch-off', ios.switchOff);
  set('--ios-segment-on', light ? WHITE : tone(navy, 0.218, 1.26));
  set('--ios-on-tint', onTint);
  set('--ios-inflow', inflow);
  set('--ios-on-inflow', onInflow);
  set('--ios-cleared', cleared);
  set('--ios-inflow-soft', light ? tone(positive, 0.133, 0.21) : at(positive, navy[0] + 0.048, 0.36));
  set('--ios-warn-bg', warnBg);
  set('--ios-warn-text', warnText);
  set('--ios-shadow', 'none');
  // Ready to Assign's box: in light new YNAB's own lime, paler than a pill's; in dark the green pill's fill.
  set('--pr-box-lime', light ? lch(lime.atb) : posBg);
  set('--pr-atb-bg', 'var(--pr-box-lime)');
  // A zero Available: in light new YNAB's warm beige (the desktop's zero pill); in dark the grey fill.
  set('--pr-zero-bg', light ? lch(p.fixed.desktopFrame.scheduledHead) : 'var(--ios-fill)');
  set('--pr-atb-fg', light ? label : 'var(--pr-pos-fg)');
  set('--ios-glass-on', light ? tintSoft : alpha(cream, 0.1));
  set('--ios-keypad-bg', raised);
  set('--ios-key-bg', light ? page : cell);
  set('--money-neg-on-band', light ? moneyNegOnBand : 'var(--money-neg-on-dark)');
  // Red money on a surface that is dark in both themes: the dark theme's red money.
  set(
    '--money-neg-on-dark',
    light ? (phoneTheme(p, 'dark', more).get('--money-neg-on-dark') as string) : moneyNegOnBand,
  );
  // Money brought in from last month (the balance sheet's bar).
  set('--money-carried', light ? amber : tone(amber, 0.162));
  for (const [flag, hex] of Object.entries(p.fixed.flags)) set(`--flag-${flag.toLowerCase()}`, hex);
  for (const [button, hex] of Object.entries(p.fixed.mac)) set(`--mac-${button}`, hex);
  return t;
}

/** What each block of the phone's stylesheets sets: dark only where it differs from what it would inherit. */
export interface PhoneBlocks {
  light: Tokens;
  dark: Tokens;
  /** Increase Contrast, `@media (prefers-contrast: more)`: light's changes, then dark's. */
  moreLight: Tokens;
  moreDark: Tokens;
}

const diff = (want: Tokens, has: Map<string, string>): Tokens =>
  new Map([...want].filter(([k, v]) => has.get(k) !== v));

export function derivePhone(p: Palette): PhoneBlocks {
  const light = phoneTheme(p, 'light', false);
  const darkAll = phoneTheme(p, 'dark', false);
  const moreLightAll = phoneTheme(p, 'light', true);
  const moreDarkAll = phoneTheme(p, 'dark', true);
  // Only what a theme block lists: tokens set in :root alone (the brand, the flags) are the same in both.
  const ROOT_ONLY =
    /^--(ios-white$|ios-black$|ios-dusk$|brand-|flag-|money-neg-on-dark$|ios-on-magic$|ios-switch-off$|pr-atb-bg$)/;
  const dark = diff(new Map([...darkAll].filter(([k]) => !ROOT_ONLY.test(k))), light);
  const moreLight = diff(moreLightAll, light);
  // The cascade dark sees under Increase Contrast: light, then light's Increase Contrast, then dark (which outranks
  // the media block's :root by specificity), then dark's Increase Contrast.
  const moreDark = diff(
    new Map([...moreDarkAll].filter(([k]) => !ROOT_ONLY.test(k))),
    new Map([...light, ...moreLight, ...dark]),
  );
  return { light, dark, moreLight, moreDark };
}

/**
 * The desktop's ramps, and its colours that name a thing rather than a level. Each step: [lightness, chroma as a share
 * of the anchor's, hue offset from the anchor's]. The shares are the desktop's look, measured from the
 * steps it was designed with; the anchors are the palette's.
 */
const RAMPS: Record<string, { anchor: keyof Anchors; steps: [L: number, share: number, dH?: number][] }> = {
  // Neutral, light: Paper Cream (93) and steps of it, leaning warm.
  n: {
    anchor: 'cream',
    steps: [
      [98, 0.424, 2.5],
      [97, 0.636, 2.5],
      [95, 0.818, 0.5],
      [93, 1, -0.5],
      [91, 1.091, -1.5],
      [89, 1.152, -2.5],
      [84, 1.03, -3.5],
      [80, 0.909, -3.5],
      [72, 0.667, -5.5],
    ],
  },
  // Duty Orange: warnings. Nothing you can press.
  o: {
    anchor: 'orange',
    steps: ladder([0.132, 0.28, 0.481, 0.661, 0.852, 0.868, 0.889, 0.831, 0.772, 0.714, 0.651, 0.302, 0.217, 0.185]),
  },
  // The accent (navy): everything you can press in light, what is selected there, focus. The orange's shares, on the navy's hue.
  i: {
    anchor: 'accent',
    steps: ladder([0.132, 0.28, 0.481, 0.661, 0.852, 0.868, 0.889, 0.831, 0.772, 0.714, 0.651, 0.302, 0.217, 0.185]),
  },
  // The dark accent (a coral, MORE.coral): everything you can press in dark. The orange's shares, but its
  // full colour at 79 and 74, where links and buttons read, so the accent is the coral as picked, not a pale peach.
  u: {
    anchor: 'darkAccent',
    steps: ladder([0.132, 0.28, 0.6, 1.15, 1, 0.868, 0.889, 0.831, 0.772, 0.714, 0.651, 0.302, 0.217, 0.185]),
  },
  // 36 is the dark sidebar's chosen row (--d-side-chosen).
  s: {
    anchor: 'sage',
    steps: [
      [93, 0.55],
      [31, 0.7],
      [36, 0.75],
    ],
  },
  g: {
    anchor: 'positive',
    steps: ladder([0.161, 0.366, 0.581, 0.656, 0.737, 0.806, 0.731, 0.699, 0.667, 0.634, 0.57, 0.285, 0.263, 0.161]),
  },
  // Amber: warnings in dark, and a figure or bar short of its target (a pill's yellow is YNAB's own, FIXED.desktopAmber).
  // Turned toward yellow, so it never reads as the red pill's peach. 70 is a category bar's fill in dark while its target
  // falls short (light's is new YNAB's own yellow, FIXED.desktopAmber.bar).
  a: {
    anchor: 'amber',
    steps: [
      [90, 0.75, 22],
      [42, 0.75, 22],
      [32, 0.6, 22],
      [95, 0.3, 22],
      [84, 1, 22],
      [70, 0.9, 22],
    ],
  },
  // A red figure in dark sits on its pill, so it never reads as the coral dark accent.
  r: {
    anchor: 'negative',
    steps: ladder([0.122, 0.259, 0.437, 0.604, 0.761, 0.904, 0.959, 0.934, 0.909, 0.863, 0.746, 0.365, 0.289, 0.203]),
  },
};
/** The lightness ladder the green, red, orange and both accent ramps share (theme-contrast.test.ts holds them to one). */
function ladder(shares: number[]): [number, number][] {
  return [95, 90, 84, 79, 74, 68, 60, 56, 52, 48, 44, 31, 26, 18].map((L, i) => [L, shares[i]]);
}

/** oklch() inside sRGB after rounding: chroma is trimmed a thousandth at a time until it is. */
function step(c: Oklch, digits = { L: 1, C: 3, H: 1 }): string {
  let [L, C, H] = c;
  for (;;) {
    const text = `oklch(${+(L * 100).toFixed(digits.L)}% ${+C.toFixed(digits.C)} ${+H.toFixed(digits.H)})`;
    const back: Oklch = [+(L * 100).toFixed(digits.L) / 100, +C.toFixed(digits.C), +H.toFixed(digits.H), 1];
    if (inGamut(back) || C <= 0) return text;
    C = Math.max(0, C - 10 ** -digits.C);
    [L, H] = [back[0], back[2]];
  }
}

export function deriveDesktop(p: Palette): Tokens {
  const a = anchors(p);
  const t: Tokens = new Map();
  for (const [letter, { anchor, steps }] of Object.entries(RAMPS)) {
    const [, C, H] = a[anchor];
    for (const [L, share, dH = 0] of steps)
      t.set(`--d-${letter}-${Math.round(L)}`, step(clip([L / 100, C * share, (H + dH + 360) % 360, 1])));
  }
  // The palette's named shades, each by what it is for on its own letter (--d-l-pill), so a base can move without a role
  // losing its step. Text among them is moved until it reads (4.5:1) on every surface it sits on.
  const { desktopLight: g, desktopFrame: F, desktopLime: lime, desktopAmber: yellow, desktopRed: red, white } = p.fixed;
  const read = (s: string): Oklch => oklch(s) as Oklch;
  const kebab = (key: string) => key.replace(/[A-Z]|\d/g, (c) => `-${c.toLowerCase()}`);
  const named = (letter: string, colours: Record<string, string>) => {
    for (const [what, hex] of Object.entries(colours))
      t.set(`--d-${letter}-${kebab(what)}`, step(read(step(lch(hex)))));
  };
  /** `from` moved darker (or lighter) until it reads on each of `under`. */
  const text = (what: string, from: string, under: string[], dir: 1 | -1 = -1): string => {
    const c = lch(from);
    const reads = under.map((bg, i) => textOn(`${what} on its surface ${i + 1}`, paint(lch(bg)), CONTRAST.text));
    return out(solve(what, (L) => read(step(clip([L, c[1], c[2], 1]))), c[0], dir, reads));
  };
  const [, navyC, navyH] = a.navy;
  t.set('--d-n-white', step(lch(white)));
  for (const [what, lift] of Object.entries(DARK_LIFT))
    t.set(`--d-n-${what}`, step(clip([Math.min(1, a.navy[0] + lift), navyC, navyH, 1])));
  const light = [g.page, g.band, g.hover, g.chosen, white, F.band, F.sideHover];
  named('c', {
    ...g,
    text: text('desktop text', g.text, light),
    text2: text('desktop second text', g.text2, light),
    muted: text('desktop caption', g.muted, light),
  });
  named('b', p.fixed.desktopSidebar);
  named('l', {
    ...lime,
    pillInk: text('a green pill', lime.pillInk, [lime.pill]),
    pillInkDark: text('a green pill in dark', lime.pillInkDark, [lime.bar]),
    pillText: text('a green figure', lime.pillText, [white, F.band, lime.atb]),
  });
  named('y', {
    ...yellow,
    pillInk: text('a yellow pill', yellow.pillInk, [yellow.pill]),
    pillInkDark: text('a yellow pill in dark', yellow.pillInkDark, [yellow.bar]),
  });
  named('p', {
    ...red,
    pillText: text('a red pill', red.pillText, [red.pill]),
    text: text('a red figure', red.text, light),
    bar: text('a red pill in dark, under white,', red.bar, [white]),
  });
  named('v', p.fixed.desktopPick);
  named('f', F);
  const { orange, cream } = a;
  for (const [n, hue] of Object.entries(p.fixed.chart))
    t.set(`--d-viz-${n}`, `light-dark(${step(lch(hue.light))}, ${step(lch(hue.dark))})`);
  t.set(
    '--d-viz-2',
    `light-dark(${step(clip([0.671, orange[1] * 0.926, orange[2], 1]))}, ${step(clip([0.622, orange[1] * 0.915, orange[2], 1]))})`,
  );
  for (const [flag, hex] of Object.entries(p.fixed.flags))
    t.set(`--d-flag-${flag.toLowerCase()}`, step(lch(hex), { L: 2, C: 4, H: 2 }));
  const shadow = (light: number, dark: number) =>
    `light-dark(${cssOklch([0.22, 0.005, +cream[2].toFixed(1), light])}, ${cssOklch([0, 0, 0, dark])})`;
  t.set('--d-scrim', shadow(0.38, 0.6));
  t.set('--d-shade', shadow(0.12, 0.5));
  t.set('--d-shade-soft', shadow(0.05, 0.3));
  return t;
}
