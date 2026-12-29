// What the desktop's colour roles (src/desktop/look.css) must keep apart, in each theme, beyond text contrast: a
// change of accent or of a fill can pass every contrast check and still break a look. A navy accent,
// lightened to read on a dark page, is a pale lavender that passes for text, and a picked row in another hue than the
// sidebar's chosen page looks like a second meaning of "chosen": these rules fail on both. Dark's accent is a fuller
// periwinkle, which passes. Dark's red figures sit on their pill (PILLED_IN_DARK).
//
// One set of rules, run twice: test/desktop/theme-roles.test.ts on the tokens as written, and the Desktop/Theme roles
// story on the colours the browser draws, both themes side by side. Plain functions on colours, no imports but the maths.
import { ratio, type Rgba, rgbaToOklch } from './colour';

/** One theme's colours, by role name (--d-accent…). */
export type Look = Record<string, Rgba>;
export interface Finding {
  rule: string;
  detail: string;
}

/** What you can press: a link or a bare button's ink, a primary button's fill, a focus ring, a control that is on. */
export const PRESSABLE = ['--d-accent', '--d-accent-fill', '--d-focus', '--d-control-on'] as const;
/** Plain text, which a pressable colour must never be taken for. */
export const TEXT = ['--d-text', '--d-text-2', '--d-muted'] as const;
/** Colours that mean something other than "press here": money, warnings. None may be taken for the accent. */
export const MEANING = [
  '--d-neg-text',
  '--d-neg-fg',
  '--d-inflow',
  '--d-pos-fg',
  '--d-atb-fg',
  '--d-avail-pos-fg',
  '--d-credit-fg',
  '--d-warn-fg',
] as const;
/** Red in dark, which is never drawn bare as a figure: it sits on --d-neg-bg (budget.css, a red figure in dark), so a
 *  fill and not only its hue tells it from the accent, and it is not held apart from the accent by colour. Words in it
 *  (an error, "overspent") say what they are. */
export const PILLED_IN_DARK = ['--d-neg-text', '--d-neg-fg'] as const;
/** What is chosen: a selected row, the row being entered, a chip or option that is on; and the budget's picked row. */
export const CHOSEN = ['--d-selected', '--d-pick-bg'] as const;
/** Where a chosen fill sits (a row on its card, a chip or month on the page) and a row under the pointer, which it
 *  must stand off. Not the bands: group rows and table heads are never chosen. */
export const SURFACES = ['--d-page', '--d-card', '--d-hover'] as const;
/** Fills that carry money's meaning, which a chosen fill must never be taken for. */
export const MONEY_FILLS = [
  '--d-neg-bg',
  '--d-pos-bg',
  '--d-credit-bg',
  '--d-avail-pos-bg',
  '--d-avail-neg-bg',
  '--d-warn-bg',
  '--d-atb-bg',
] as const;
/** The sidebar's chosen page: the theme's own "chosen" colour, which a chosen fill keeps to. */
export const SIDE_CHOSEN = '--d-side-chosen';
/** Inks drawn on a chosen fill: text, the accent, money. */
export const ON_CHOSEN = ['--d-text', '--d-text-2', '--d-accent', '--d-neg-text', '--d-inflow'] as const;

/** Every role the rules read. */
export const ROLES = [
  ...new Set([...PRESSABLE, ...TEXT, ...MEANING, ...CHOSEN, ...SURFACES, ...MONEY_FILLS, SIDE_CHOSEN, ...ON_CHOSEN]),
];

/** The thresholds, in OKLCH chroma, OKLab distance (ΔE, 0–1 scale), degrees of hue and WCAG 2 ratio. */
export const LIMITS = {
  /** A pressable colour is a colour: a tint this faint reads as grey or as text. */
  pressableChroma: 0.1,
  /** How far a pressable colour stands from money's colours. Duty Orange would sit 0.067 off the old dark red figures. */
  apart: 0.12,
  /** Or, nearer than `apart` to a text colour, how much more colourful it is. Lightness ΔE alone misjudges this: navy's
   *  dark lavender sat 0.112 off the cream captions and read as text (0.045 more chroma); the coral after it sat 0.105 off them
   *  and read as a colour (0.095 more). */
  textChromaGap: 0.08,
  /** A chosen fill shows on the surfaces it sits on. */
  chosenShows: 1.1,
  /** A chosen fill stands off money's fills: this far apart, or this many degrees of hue (two pale washes are close
   *  in ΔE yet read apart by hue; the old peach pick sat on the warning's own hue). */
  chosenApart: 0.05,
  chosenHueApart: 60,
  /** A chosen fill is the sidebar's chosen hue, within this. Below this chroma a colour has no hue to match. */
  hueWithin: 30,
  hueChroma: 0.02,
  /** Text on a chosen fill (WCAG 2 AA). */
  text: 4.5,
} as const;

const lab = (c: Rgba): [number, number, number] => {
  const [L, C, H] = rgbaToOklch(c);
  const h = (H * Math.PI) / 180;
  return [L, C * Math.cos(h), C * Math.sin(h)];
};
/** OKLab distance: how different two colours look, lightness and colour together. */
export const deltaE = (a: Rgba, b: Rgba): number => {
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
export const chroma = (c: Rgba): number => rgbaToOklch(c)[1];
const hueGap = (a: Rgba, b: Rgba): number => {
  const d = Math.abs(rgbaToOklch(a)[2] - rgbaToOklch(b)[2]) % 360;
  return d > 180 ? 360 - d : d;
};
const f = (n: number) => n.toFixed(3);

/** Every rule a theme's colours break; none when the look holds. */
export function checkLook(look: Look, theme: 'light' | 'dark'): Finding[] {
  const found: Finding[] = [];
  const get = (role: string): Rgba => {
    const c = look[role];
    if (!c) throw new Error(`${role} has no colour`);
    return c;
  };
  for (const p of ['--d-accent', '--d-accent-fill'] as const) {
    const c = chroma(get(p));
    if (c < LIMITS.pressableChroma)
      found.push({
        rule: 'pressable is a colour',
        detail: `${p} has chroma ${f(c)}, under ${LIMITS.pressableChroma}: it reads as grey or text`,
      });
  }
  for (const p of PRESSABLE)
    for (const t of TEXT) {
      const d = deltaE(get(p), get(t));
      const gap = chroma(get(p)) - chroma(get(t));
      if (d < LIMITS.apart && gap < LIMITS.textChromaGap)
        found.push({
          rule: 'pressable is not text',
          detail: `${p} is ${f(d)} from ${t}, under ${LIMITS.apart}, and only ${f(gap)} more colourful, under ${LIMITS.textChromaGap}`,
        });
    }
  for (const p of ['--d-accent', '--d-accent-fill'] as const)
    for (const m of MEANING) {
      if (theme === 'dark' && (PILLED_IN_DARK as readonly string[]).includes(m)) continue;
      const d = deltaE(get(p), get(m));
      if (d < LIMITS.apart)
        found.push({
          rule: 'nothing else looks pressable',
          detail: `${m} is ${f(d)} from ${p}, under ${LIMITS.apart}`,
        });
    }
  for (const c of CHOSEN) {
    for (const s of SURFACES) {
      const r = ratio(get(c), get(s));
      if (r < LIMITS.chosenShows)
        found.push({
          rule: 'chosen shows',
          detail: `${c} is ${r.toFixed(2)}:1 on ${s}, under ${LIMITS.chosenShows}:1`,
        });
    }
    for (const m of MONEY_FILLS) {
      const [a, b] = [get(c), get(m)];
      const d = deltaE(a, b);
      const hued =
        chroma(a) >= LIMITS.hueChroma && chroma(b) >= LIMITS.hueChroma && hueGap(a, b) >= LIMITS.chosenHueApart;
      if (d < LIMITS.chosenApart && !hued)
        found.push({
          rule: 'chosen is not money',
          detail: `${c} is ${f(d)} from ${m}, under ${LIMITS.chosenApart}, and near its hue`,
        });
    }
    const [mine, side] = [get(c), get(SIDE_CHOSEN)];
    if (chroma(mine) >= LIMITS.hueChroma && chroma(side) >= LIMITS.hueChroma && hueGap(mine, side) > LIMITS.hueWithin)
      found.push({
        rule: "chosen is the sidebar's chosen colour",
        detail: `${c} is ${hueGap(mine, side).toFixed(0)}° of hue from ${SIDE_CHOSEN}, over ${LIMITS.hueWithin}°`,
      });
    for (const t of ON_CHOSEN) {
      const r = ratio(get(t), mine);
      if (r < LIMITS.text)
        found.push({
          rule: 'text reads on chosen',
          detail: `${t} is ${r.toFixed(2)}:1 on ${c}, under ${LIMITS.text}:1`,
        });
    }
  }
  return found;
}
