// The phone and the desktop press in one colour: the navy's tint in light, the periwinkle in dark (MORE.darkAccent). In dark
// nothing that means something else on the phone, a red figure or a chart's other pieces, may be taken for it.
import { describe, expect, it } from 'vitest';
import { parseColour, type Rgba, rgbaToOklch } from '../../src/theme/colour';
import { deriveDesktop, derivePhone, type Tokens } from '../../src/theme/derive';
import { deltaE } from '../../src/theme/look-rules';
import { PALETTE } from '../../src/theme/palette';

const colour = (tokens: Tokens, name: string): Rgba => {
  const c = parseColour(tokens.get(name) ?? '');
  if (!c) throw new Error(`${name} is no colour: ${tokens.get(name)}`);
  return c;
};
const hue = (c: Rgba) => rgbaToOklch(c)[2];
const phone = derivePhone(PALETTE);
const desktop = deriveDesktop(PALETTE);

describe("the phone's accent", () => {
  it.each([
    ['light', '--d-i-52'],
    ['dark', '--d-u-79'],
    ['moreDark', '--d-u-79'],
  ] as const)('is of the desktop’s hue in %s', (theme, accent) => {
    // Increase Contrast writes only what differs from its theme.
    const tint = colour(phone[theme].has('--ios-tint') ? phone[theme] : phone.dark, '--ios-tint');
    expect(Math.abs(hue(tint) - hue(colour(desktop, accent)))).toBeLessThan(4);
  });

  // --money-neg-on-dark is written once, at the root, with light's.
  it.each(['--ios-red', '--money-neg-on-dark', '--reflect-t2', '--reflect-t3', '--reflect-t4', '--reflect-t5'])(
    'is told apart from %s in dark',
    (other) => {
      const apart = deltaE(
        colour(phone.dark, '--ios-tint'),
        colour(other === '--money-neg-on-dark' ? phone.light : phone.dark, other),
      );
      expect(apart).toBeGreaterThan(0.08);
    },
  );
});
