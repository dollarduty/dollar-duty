// A category's progress bar matches new YNAB's, measured off app.ynab.com on 2026-12-11 (.ynab-new-budget-bar-v2):
// 4px high with round ends, a warm beige track rgb(243,238,226) ringed 1px in rgb(236,231,218), a funded fill
// rgb(119,186,33), an underfunded one rgb(246,201,29), spending in each one's paler tint with a 1-in-6px stripe, an
// overspent fill rgb(191,46,59), and a weekly target's weeks 4px apart. The same on phone and desktop.
import { describe, expect, it } from 'vitest';
import { parseColour, rgbaToOklch } from '../../src/theme/colour';
import { derivePhone } from '../../src/theme/derive';
import { PALETTE } from '../../src/theme/palette';
import { parse, parseSelectors, readStyles, resolveTokens, type Rule } from '../support/css.mjs';

const ROOT = new URL('../..', import.meta.url).pathname;
type Style = Extract<Rule, { kind: 'style' }>;
const sheet = (file: string) => parse(readStyles(ROOT, file).css).filter((r): r is Style => r.kind === 'style' && !r.contexts.length);
const DESKTOP = sheet('src/desktop/theme.css');
const PHONE = sheet('src/styles/budget-tab/plan-rows.css');
const decl = (rules: Style[], selector: string, prop: string) =>
  rules
    .filter((r) => parseSelectors(r.selector).includes(selector))
    .flatMap((r) => r.declarations.filter((d) => d.prop === prop))
    .at(-1)?.value;
const rootDecls = new Map(DESKTOP.filter((r) => parseSelectors(r.selector).includes(':root')).flatMap((r) => r.declarations.map((d) => [d.prop, d.value] as const)));
/** A desktop role's light side, as the ramp step it names. */
const lightSide = (role: string) => {
  const m = /^light-dark\(var\((--[\w-]+)\),/.exec(rootDecls.get(role) ?? '');
  return m ? rootDecls.get(m[1]) : undefined;
};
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

describe("the category bar matches nYNAB's", () => {
  it('is a 4px capsule ringed on its track, on both views', () => {
    for (const [rules, bar] of [[DESKTOP, '.dd-bar'], [PHONE, '.cat-bar']] as const) {
      expect(decl(rules, bar, 'height')).toBe('4px');
      expect(decl(rules, bar, 'border-radius')).toBe('2px');
      expect(decl(rules, bar, 'box-shadow')).toMatch(/^inset 0 0 0 1px var\(--(d|pr)-bar-ring\)$/);
    }
  });

  it("cuts a weekly target's weeks 4px apart, on both views", () => {
    expect(decl(DESKTOP, '.dd-bar > .dd-bar-tick', 'width')).toBe('4px');
    expect(decl(PHONE, '.cat-bar > .cat-bar-tick', 'width')).toBe('4px');
  });

  it("stripes spending 5px of the tint to 1px paler, as YNAB's", () => {
    expect(decl(DESKTOP, '.dd-bar-spent', 'background')).toContain('0 5px');
    expect(decl(PHONE, '.cat-bar-spent', 'background')).toContain('0 5px');
    expect(decl(DESKTOP, '.dd-bar-over', 'background')).toContain('0 5px');
    expect(decl(PHONE, '.cat-bar-over', 'background')).toContain('0 5px');
  });

  it('draws what a target needs as a wash, not an outlined box', () => {
    expect(decl(DESKTOP, '.dd-bar-needed', 'box-shadow')).toBeUndefined();
    expect(decl(PHONE, '.cat-bar-needed', 'box-shadow')).toBeUndefined();
  });

  it("paints YNAB's colours in light", () => {
    const pairs: [string, string, string][] = [
      ['--d-bar-track', '--pr-bar-track', '#f3eee2'],
      ['--d-bar-ring', '--pr-bar-ring', '#ece7da'],
      ['--d-bar-spent', '--pr-bar-fill', '#77ba21'],
      ['--d-bar-spent-soft', '--pr-bar-spent', '#aee865'],
      ['--d-bar-short', '--pr-bar-short', '#f6c91d'],
      ['--d-bar-short-soft', '--pr-bar-short-spent', '#fbe48e'],
      ['--d-bar-over', '--pr-bar-over', '#bf2e3b'],
    ];
    for (const [desk, ph, ynab] of pairs) {
      expect(near(lightSide(desk), ynab), desk).toBeLessThan(0.01);
      expect(near(phone[ph], ynab), ph).toBeLessThan(0.01);
    }
  });
});
