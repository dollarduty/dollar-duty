// Contrast between colours read from the stylesheet, WCAG 2 and APCA: a token's name or a var() of one is resolved
// first, and a translucent colour is laid over what is under it. Shared by the phone's and the desktop's contrast tests.
// The desktop's tokens are OKLCH (src/desktop/look.css), and a role may be light-dark() of two: pick a theme's side with
// `scheme` before reading it.
import { parseColour, type Rgba } from '../../src/theme/colour';
import { resolveValue } from './css.mjs';

// The maths lives with the palette (src/theme/colour.ts), so the generator and these tests agree on every number.
export { apca, linearSrgb, oklch, over, ratio, type Rgba } from '../../src/theme/colour';

/** A colour as #rgb, #rrggbb, rgb(), rgba() or oklch(); a token's name, or a var() of one, is looked up first. */
export function rgba(paint: string, tokens: Record<string, string | null>): Rgba {
  const named = paint.startsWith('--')
    ? tokens[paint]
    : paint.includes('var(')
      ? resolveValue(paint, tokens as Record<string, string>)
      : paint;
  const value = named?.trim().toLowerCase();
  if (!value) throw new Error(`${paint} is not defined`);
  const colour = parseColour(value);
  if (colour) return colour;
  // A colour let through by mixing it with nothing: the same colour, that much less opaque.
  const glass = /^color-mix\(in srgb, (.+) ([\d.]+)%, transparent\)$/.exec(value);
  if (glass) {
    const [r, g, b, a] = rgba(glass[1], tokens);
    return [r, g, b, (a * Number(glass[2])) / 100];
  }
  throw new Error(`${paint} is ${value}, not a plain colour`);
}

/**
 * One theme's side of every light-dark() in `value`: the first argument for light, the second for dark. Nested calls
 * and commas inside other functions (oklch(… / a), var(--x, y)) are kept whole.
 */
export function scheme(value: string, theme: 'light' | 'dark'): string {
  const at = value.indexOf('light-dark(');
  if (at < 0) return value;
  const open = at + 'light-dark('.length;
  let depth = 0;
  let comma = -1;
  for (let i = open; i < value.length; i++) {
    const c = value[i];
    if (c === '(') depth++;
    else if (c === ')') {
      if (depth === 0) {
        const pick = theme === 'light' ? value.slice(open, comma) : value.slice(comma + 1, i);
        return scheme(value.slice(0, at) + pick.trim() + value.slice(i + 1), theme);
      }
      depth--;
    } else if (c === ',' && depth === 0) comma = i;
  }
  throw new Error(`unbalanced light-dark() in ${value}`);
}
