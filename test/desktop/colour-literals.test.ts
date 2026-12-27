// The token rule: the desktop draws every colour from a role in src/desktop/look.css, so a theme, Increase
// Contrast or forced colours reaches everything it draws. A hex value or a colour function anywhere else in src/desktop,
// the kit included, is a colour no theme can change.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../..', import.meta.url).pathname;
const DESKTOP = join(ROOT, 'src/desktop');
/** The one file that may hold colour values. */
const TOKENS = 'src/desktop/look.css';
const LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\(/g;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.(css|tsx?)$/.test(e.name) ? [path] : [];
  });
}

describe('no colour literal outside the token file', () => {
  it('src/desktop draws colours only from look.css roles', () => {
    const found: string[] = [];
    for (const file of sources(DESKTOP)) {
      const name = relative(ROOT, file);
      if (name === TOKENS) continue;
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          for (const m of line.matchAll(LITERAL)) found.push(`${name}:${i + 1} ${m[0]}`);
        });
    }
    expect(found).toEqual([]);
  });
});
