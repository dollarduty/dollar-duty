// THE PLACE TO CHANGE THE APP'S COLOURS. BRAND, MONEY and MORE hold one base for each family of colour; every other colour
// in both views, light and dark, normal and Increase Contrast, is a shade of one of them (`shade`, below) or is derived
// from them by src/theme/derive.ts. So one edit to a base changes its whole family everywhere: a red pill, its ink, the
// overspent bar, a red figure and a debts chart all follow MONEY.negative. After an edit, run `npm run theme`: it rewrites
// src/styles/tokens-shared.css, src/styles/ios/contrast.css and the generated block in src/desktop/look.css. The icon, the
// launch pictures and the landing page's are drawn from here too: `npm run icon`, `launch`, `hero` and `landing`.
//
// Text colours are never taken as written: derive.ts moves each one's lightness until it reads (WCAG 2 AA, 7:1 under
// Increase Contrast) on every surface it is drawn on, and throws, naming the pair, if a palette leaves no way to.
// test/theme/generated.test.ts fails until `npm run theme` has run, and if any shipped file writes a colour of its own;
// test/theme/one-place.test.ts changes each base in turn and holds the app to follow it.
import { clip, css, oklchToRgba, parseColour, rgbaToOklch } from './colour';

/** The brand (brand/palette/palette.md). */
export const BRAND = {
  /** Paper Cream: text in dark, and the brand pictures (the light page is MORE.mist). */
  cream: '#f1e6cf',
  /** Ink Black: text, and the dark page. */
  navy: '#111111',
  /** Duty Orange: the brand's mark and pictures, light's warnings and the second chart series. Never on
   *  something you can press in light (2026-12-04: the accent moved to navy); dark's coral accent is of its hue. */
  orange: '#e2531b',
  /** The accent, in both views: everything you can press, the focus ring and a control that is on. Dark
   *  takes MORE.coral instead, in both views. What is chosen is a soft fill of it in light, Note Sage in dark
   *  (--d-selected, --d-pick-bg).
   *  A brighter tint of the sidebar's navy, as YNAB's one blue: apart from the red and amber money pills (picked in the
   *  Clear actions playground, 2026-12-04). Links and buttons take a deeper or lighter step of its hue that reads. */
  accent: '#4b4fcc',
  /** Note Sage: quiet fills only, never text (the desktop's chosen page in its sidebar). */
  sage: '#8da18a',
} as const;

/** What money means: what is left and money in, money owed and over, and money carried from last month. */
export const MONEY = {
  /** The Budget tab's green pill, and the hue of every green figure. */
  positive: '#9cdb48',
  /** The overspent bar, and the hue of every red figure. */
  negative: '#d93a35',
  /** Amber: money brought in from last month, and warnings. */
  amber: '#c27c0e',
} as const;

/** The other bases: neutrals, dark's accent, and the charts' hues. */
export const MORE = {
  /** Cards, cells, the desktop's page, and words on a filled colour. */
  white: '#ffffff',
  /** Shadows, dims and masks. */
  black: '#000000',
  /** The warm grey of light's text, lines and bands. Its own colour is a caption's. */
  stone: '#6a655c',
  /** Light's page: a cool grey whose slight blue ties it to the navy sidebar. */
  mist: '#edf0f3',
  /** The cool shadow under light's floating cards. */
  dusk: '#1d2433',
  /**
   * The accent in dark, in both views (the desktop's u ramp, the phone's tint): everything you can press there. A coral,
   * picked 2026-12-07 over the saturated blue (a navy tint light enough to read on Ink Black is a pale lavender that
   * passes for text). It is drawn at full colour (derive.ts, u), so it stays apart from the cream text; dark's red figures
   * are deeper and redder on the phone and sit on their pill on the desktop, and dark's warnings are amber, so none is
   * taken for it. test/desktop/theme-roles.test.ts and test/theme/phone-accent.test.ts hold this.
   */
  coral: '#ea9072',
  /** The desktop's first chart series (its second is Duty Orange). */
  blue: '#2978d6',
  /** Income in the phone's Reports, and a banknote. */
  income: '#2f9e6e',
  /** The fifth piece of a split in the phone's Reports. */
  sky: '#2e8fb3',
  /** The Spending report's ring and bars, in this order: seven hues checked for colour-blind separation on the card in
   *  light and in dark. The first is also where the Auto-Assign button's gradient starts. */
  violet: '#7c66e8',
  teal: '#12b0b5',
  tangerine: '#f0844a',
  azure: '#3d82f0',
  gold: '#d4980f',
  brown: '#8a4b2a',
  leaf: '#2fae62',
} as const;

/** Someone else's colours, the same whatever the brand. */
const THEIRS = {
  /** iOS's system colours. The tab badge keeps iOS's own red by choice (UI-17). */
  ios: {
    green: { light: '#34c759', dark: '#30d158' },
    /** The dark tab badge. In light the badge is the red text colour, which is iOS's red there anyway. */
    badge: '#ff453a',
    /** A switch that is off: iOS's systemFill. */
    switchOff: 'rgba(120, 120, 128, 0.32)',
  },
  /** The six flags a YNAB 4 budget can hold. The names are the budget's; the shades are this app's own choice. */
  flags: { Red: '#e5484d', Orange: '#f76b15', Yellow: '#e2b000', Green: '#30a46c', Blue: '#3e63dd', Purple: '#8e4ec6' },
  /** A Mac window's three buttons, for the window drawn round a screenshot on the landing page. */
  mac: { close: '#ff5f57', minimise: '#febc2e', zoom: '#28c840' },
} as const;

/**
 * A shade of a base, as a hex: `toward` white (above 0) or black (below), as the share of the way there; `chroma` as a
 * share of the base's; `turn` in degrees of hue. Shares, so a shade keeps its place in the family when its base changes.
 */
export function shade(base: string, toward: number, chroma: number, turn = 0): string {
  const c = parseColour(base);
  if (!c) throw new Error(`palette: ${base} is not a colour`);
  const [L, C, H] = rgbaToOklch(c);
  return css(oklchToRgba(clip([toward > 0 ? L + (1 - L) * toward : L * (1 + toward), C * chroma, (H + turn + 360) % 360, 1])));
}

export type Brand = Record<keyof typeof BRAND, string>;
export type Money = Record<keyof typeof MONEY, string>;
export type More = Record<keyof typeof MORE, string>;

/** Every shade the app names. The hex beside each is what today's bases give; the shares were measured from those. */
function shades(brand: Brand, money: Money, more: More) {
  const { accent, cream, orange } = brand;
  const { positive: green, negative: red, amber } = money;
  const { stone, violet, income } = more;
  const side = shade(accent, -0.417, 0.57, -0.4); // #1f2260
  const debts = shade(red, 0.039, 0.823); // #d15249
  const incomeDark = shade(income, 0.29, 1.1, -1); // #4cc38a
  const duty = shade(orange, 0.141, 0.978, 2.9); // #f2682a
  const paper = shade(cream, 0.64, 0.97, 4); // #fff6df
  const paperDark = shade(cream, -0.06, 1.59, 2); // #e3d3ae
  return {
    ...THEIRS,
    ...more,
    /** The Auto-Assign button (white on both ends): violet into the accent, so it stays clear of magenta. */
    magic: [shade(violet, -0.06, 1), accent],
    /**
     * The phone Reports cards' series (reflect.css), after YNAB's Reflect tab: the second to fifth pieces of a split
     * (the first is the tint), income, debts, Age of Money's line and the green its area is mixed from. incomeText is the
     * income colour deep enough to read as text on a white card.
     */
    reflect: {
      t2: { light: income, dark: incomeDark },
      t3: { light: shade(amber, 0.129, 1.055, 2), dark: shade(amber, 0.43, 1.03, 13) }, // #d28a12, #e9b341
      /** Dark's is a periwinkle: a red there would read as the coral tint, the first piece. */
      t4: { light: debts, dark: shade(accent, 0.5, 0.68) }, // #98a6ff
      t5: { light: more.sky, dark: shade(more.sky, 0.4, 1.01, -4) }, // #5fc1e3
      incomeText: { light: shade(income, -0.175, 0.876, -1.7), dark: incomeDark }, // #1d7a50
      debts: { light: debts, dark: shade(red, 0.225, 0.697) }, // #e17469
      age: { light: shade(green, -0.28, 0.813, 2.2), dark: green }, // #5a8f1c
      ageArea: { light: shade(green, -0.28, 0.813, 2.2), dark: shade(green, -0.227, 0.829, 0.4) }, // #6a9c25
    },
    /** The desktop's chart series, in order: viz-1, then viz-3 to viz-9 (the Spending ring), and viz-0, the grey of the
     *  rest. viz-2 is Duty Orange (derive.ts). */
    chart: {
      1: { light: more.blue, dark: shade(more.blue, 0.111, 0.99, -0.3) }, // #3987e5
      3: { light: violet, dark: shade(violet, 0.212, 0.774, 3.6) }, // #9a87ec
      4: { light: more.teal, dark: shade(more.teal, -0.027, 0.893, 1.5) }, // #2fa8ae
      5: { light: more.tangerine, dark: shade(more.tangerine, -0.04, 0.91) }, // #e07f4c
      6: { light: more.azure, dark: shade(more.azure, 0.097, 0.797, 2.4) }, // #5f8fe8
      7: { light: more.gold, dark: shade(more.gold, -0.027, 0.929, 1.4) }, // #c99420
      8: { light: more.brown, dark: shade(more.brown, 0.103, 1.049, 2.8) }, // #9c5a33
      9: { light: more.leaf, dark: shade(more.leaf, -0.014, 0.86, 0.5) }, // #43a868
      0: { light: shade(stone, 0.65, 1.52, 5), dark: shade(stone, -0.05, 1.13, -178) }, // #cdc6b6, #5a5f69
    },
    /**
     * The light theme's neutrals and text, in both views (the desktop's c steps; the phone's light tokens are derived from
     * these too, so an edit here changes both): white cards on a cool grey page, with the cards' group rows and headers in
     * a cream. The page is cool and the cream warm so the two never merge: the same hue a step or two apart in lightness
     * read as one colour. Captions start at `muted` and are darkened until they read on every light surface (derive.ts).
     */
    desktopLight: {
      page: more.mist,
      band: shade(stone, 0.934, 0.911, 6.3), // #f8f4ea
      hover: shade(stone, 0.976, 0.269, 9.1), // #fcfbf8
      /** A row's line, between the cream and the white; also the zero pill's fill. */
      line: shade(stone, 0.88, 0.65, 5), // #eeebe4
      cardLine: shade(stone, 0.81, 1.03, 4), // #e5e0d5
      chipLine: shade(stone, 0.65, 1.52, 5), // #cdc6b6
      /** The month strip's shown months and a pressed bare button. */
      chosen: shade(stone, 0.83, 1.46, 7), // #e9e3d3
      track: shade(stone, 0.854, 1.189, 7), // #ece7da
      text: shade(stone, -0.56, 0.27, 2), // #1c1b19
      text2: shade(stone, -0.13, 0.9, 2), // #57534b
      muted: stone,
    },
    /** The light sidebar (the b steps): nYNAB's navy, the one thing a YNAB user knows the app by. Its text is cream. */
    desktopSidebar: {
      side,
      hover: shade(accent, -0.334, 0.61, -0.1), // #282c70
      chosen: shade(accent, -0.26, 0.65), // #30357f
      /** The chosen page or account, lifted a step brighter than `chosen` so it reads on the navy (--d-side-chosen). */
      chosenLift: shade(accent, -0.1, 0.69), // #434b9c
      line: shade(accent, -0.213, 0.545, 2), // #3a3e7c
    },
    /**
     * Money's pills (the l, y and p steps): nYNAB's lime for money there, as pills under dark text of their own hue. The
     * pill and the Ready to Assign box are new YNAB's own (measured off app.ynab.com, 2026-12-11): the pill a deeper lime
     * than the box. Text on the box is the ink, as YNAB's is; pillText is the desktop's green figure where one stands bare.
     * bar is new YNAB's funded bar (2026-12-11); spent money in it is the pill's lime.
     *
     * A category's pill in dark is its bar's colour: YNAB's iPhone app fills dark's pills with the same green, yellow and
     * red as its bars. pillInk and pillInkDark are the figure on the pill in each theme, and the red pill is the app's
     * salmon under a dark red (all from its Display Options screen, 2026-12-26, read as sRGB: the shots are Display P3).
     */
    desktopLime: {
      pill: shade(green, 0.245, 0.923, -0.4), // #aee865
      pillInk: shade(green, -0.65, 0.5, 11), // #073500
      pillInkDark: shade(green, -0.689, 0.425, 8.6), // #0b2b00
      pillText: shade(green, -0.579, 0.497, 3.9), // #244306
      atb: shade(green, 0.51, 0.84, -1), // #c2f680
      bar: shade(green, -0.126, 1.001, 1.8), // #77ba21
    },
    /**
     * New YNAB's yellow pill (2026-12-11): a target still short this month, and credit overspending, in light. bar and
     * barSpent are its progress bar's yellow and the paler yellow of what was spent from it, measured off app.ynab.com.
     */
    desktopAmber: {
      pill: shade(amber, 0.67, 1.09, 25), // #f8d655
      pillInk: shade(amber, -0.59, 0.4, 9), // #332100
      pillInkDark: shade(amber, -0.613, 0.373, 20.5), // #2b2000
      bar: shade(amber, 0.58, 1.236, 22.3), // #f6c91d
      barSpent: shade(amber, 0.772, 0.796, 25.4), // #fbe48e
    },
    /** bar and barStripe: new YNAB’s overspent bar, a red with a pale stripe (2026-12-11). On the bar's red in dark, white. */
    desktopRed: {
      pill: shade(red, 0.564, 0.463, 0.5), // #faaea4
      pillText: shade(red, -0.56, 0.51, -3), // #490308
      text: shade(red, -0.148, 0.917), // #b42422
      bar: shade(red, -0.094, 0.918, -5.6), // #bf2e3b
      barStripe: shade(red, 0.78, 0.22, -2), // #fdd7d3
    },
    /**
     * A picked row in the budget's table in light (--d-pick-bg): YNAB's lavender wash for its checked rows, a tint of the
     * accent, well apart from the red and amber pills, so a picked row never reads as overspent (2026-11-29: the old orange
     * accent's peach did). Dark picks in Note Sage, as its sidebar marks the chosen page (2026-12-07: the dark lavender read
     * as a muddy purple).
     */
    desktopPick: { wash: shade(accent, 0.86, 0.15, 6) }, // #e4e6fb
    /**
     * The desktop's light frame (the f steps; the phone keeps desktopLight's): one white sheet, as a document is drawn. The
     * page behind the table and the inspector is white like the cards, and the bands, lines, zero pills and the page's
     * bare-button hover are one warm stone grey, less cream than desktopLight's. Picked in the Surface playground (preset
     * All white) on 2026-11-30, replacing the cool grey page whose blue fought the cream.
     */
    desktopFrame: {
      page: more.white,
      band: shade(stone, 0.95, 0.22, -15), // #f8f6f4
      sideHover: shade(stone, 0.917, 0.225, -14.6), // #f3f1ef
      line: shade(stone, 0.886, 0.226, -14.6), // #eeecea
      cardLine: shade(stone, 0.836, 0.301, -4.1), // #e6e4e1
      scheduledHead: shade(stone, 0.9, 1.1, 6), // #f3eee2
    },
    /** The pen lines on the landing page's navy hero (tools/hero): a pale tint of the navy itself, so they sit in it. Never text. */
    landingSketch: shade(accent, 0.583, 0.452, 2.6), // #aeb6f2
    /** That hero in dark: the same navy at night, deep enough not to glow on the Ink Black page, blue enough to stand apart from it. */
    landingNight: shade(accent, -0.556, 0.361, 1.1), // #14163a
    /** The icon's and the launch screen's drawing (tools/icon, tools/launch, src/ui/shell/launch): the sheet behind, the
     *  name's two words and the crew, and the mascot. In dark he is the same drawing in lower light: no white, no cream. */
    launch: {
      light: {
        paper: cream,
        dollar: side,
        duty,
        ink: side,
        guy: { hat: duty, ink: side, money: paper, note: shade(income, 0.176, 1.128, -11.5), white: more.white }, // #55b36a
      },
      dark: {
        paper: shade(accent, -0.501, 0.436), // #181b48
        dollar: paperDark,
        duty: shade(orange, 0.007, 0.888, 3.7), // #d95f26
        ink: shade(accent, 0.5, 0.37, 2), // #a3aadb
        guy: {
          hat: shade(orange, -0.118, 0.81, 2.7), // #b94c1b
          ink: shade(accent, -0.54, 0.4, 1), // #15173f
          money: paperDark,
          note: shade(income, -0.214, 0.778, -9.2), // #317044
          white: shade(stone, 0.636, 1.14, 5.6), // #c9c4b8
        },
      },
    },
    /** Behind the dark icon, top to bottom. */
    iconNight: [shade(accent, -0.411, 0.538, -0.5), shade(accent, -0.614, 0.283, 1.2)], // #20245e, #0f112c
    /** The light on the mascot: along an edge, down a face of the hat or note, on what is polished, and in his eyes. */
    shine: { edge: shade(amber, 0.882, 0.626, 29.7), glow: shade(amber, 0.802, 0.976, 28.8), gleam: shade(amber, 0.917, 0.376, 27), eye: shade(accent, 0.452, 0.745, -8.5) }, // #fff3b0, #ffe97a, #fff6cf, #7fa2ff
  };
}
export type Shades = ReturnType<typeof shades>;

/** A whole palette from its bases: any colours in the bases' slots (the tests and the theme lab try others). */
export interface Palette {
  brand: Brand;
  money: Money;
  fixed: Shades;
}
export const paletteOf = (brand: Brand = BRAND, money: Money = MONEY, more: More = MORE): Palette => ({ brand, money, fixed: shades(brand, money, more) });
export const PALETTE: Palette = paletteOf();
export const FIXED: Shades = PALETTE.fixed;

/** The contrast every derived text colour is held to: the same numbers the contrast tests use. */
export const CONTRAST = {
  /** WCAG 2 AA body text (1.4.3). */
  text: 4.5,
  /** Large text, and the parts of a control a person must see (1.4.3, 1.4.11). */
  large: 3,
  /** Increase Contrast: WCAG's enhanced text contrast (1.4.6). */
  enhanced: 7,
} as const;

/**
 * The page's colour in each theme, which the browser's bar (the theme-color meta) and the launch screen (the manifests'
 * background_color) take too. Light is the desktop's grey page, which both views now share; npm run theme writes it
 * into both manifests and desktop/index.html.
 */
export const PAGE_COLOUR = { light: MORE.mist, dark: BRAND.navy } as const;
