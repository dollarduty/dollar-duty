// The palette is the one place the app's colours are chosen (src/theme/palette.ts). The files npm run theme writes
// must be what it writes today, so a palette change without `npm run theme`, or a hand edit to a generated colour, fails
// here; and no shipped file may write a colour of its own, which a palette change would miss.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXED, PALETTE } from '../../src/theme/palette';
import {
  CONTRAST_FILE,
  contrastCss,
  END,
  LOOK_FILE,
  lookCss,
  PAGE_COLOUR_FILES,
  pageColour,
  START,
  TOKENS_FILE,
  tokensShared,
} from '../../tools/theme/render';

const ROOT = new URL('../..', import.meta.url).pathname;
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8');
const STALE = 'out of date: run `npm run theme` (and edit src/theme/palette.ts, not the generated file)';

describe('the generated colours are the palette’s', () => {
  it(TOKENS_FILE, () => expect(read(TOKENS_FILE) === tokensShared(PALETTE), STALE).toBe(true));
  it(CONTRAST_FILE, () => expect(read(CONTRAST_FILE) === contrastCss(PALETTE), STALE).toBe(true));
  it(LOOK_FILE, () => expect(read(LOOK_FILE) === lookCss(PALETTE, read(LOOK_FILE)), STALE).toBe(true));
  for (const file of Object.keys(PAGE_COLOUR_FILES))
    it(file, () => expect(read(file) === pageColour(file, read(file)), STALE).toBe(true));
});

// A light launch of the desktop opens on its white page, not the phone's cream: no cream flash before the first paint.
it('the desktop’s launch screen and bar are its own light page colour', () => {
  expect(read('desktop/index.html')).toContain(`<meta name="theme-color" content="${FIXED.desktopFrame.page}" />`);
  const m = JSON.parse(read('src/desktop/manifest.webmanifest'));
  expect([m.background_color, m.theme_color]).toEqual([FIXED.desktopFrame.page, FIXED.desktopFrame.page]);
});

/**
 * What draws no colour of the app's: the palette and its maths, the files npm run theme writes, and the stories,
 * playgrounds and fixtures, which are never shipped. look.css is held to its generated block, so a role takes a step.
 */
const EXEMPT = /^src\/theme\/|\.stories\.tsx$|\/(?:stories|playground|fixtures)\//;
const TOKEN_FILES = [TOKENS_FILE, CONTRAST_FILE];
const LITERAL = /#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\(\s*[\d.]/gi;
/** A colour by name in a stylesheet's value. In a mask, black is what shows, not a colour; the sheen lightens and darkens. */
const NAMED =
  /\b(?:white|black|red|pink|magenta|purple|violet|orange|yellow|green|blue|navy|gr[ae]y|silver|gold|brown|crimson|salmon|coral|tomato|orchid|plum|maroon|teal)\b(?!-|\()/gi;
const NOT_A_COLOUR = /^\s*(?:(?:-webkit-)?mask(?:-image)?|--save-fade|--dd-sheen|--note-glyph)\s*:/;

/** The file with its comments blanked, line for line, and look.css without its generated block. */
function shipped(name: string): string {
  let text = read(name);
  if (name === LOOK_FILE) text = text.slice(0, text.indexOf(START)) + text.slice(text.indexOf(END));
  const blank = (m: string) => m.replace(/[^\n]/g, '');
  text = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  return name.endsWith('.css') ? text : text.replace(/(^|\s)\/\/.*$/gm, '$1');
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return /\.(?:css|tsx?)$/.test(e.name) ? [relative(ROOT, path)] : [];
  });
}

describe('no shipped file writes a colour the palette does not make', () => {
  const files = sources(join(ROOT, 'src')).filter((name) => !EXEMPT.test(name) && !TOKEN_FILES.includes(name));
  it('no hex value or colour function, in styles or in code', () => {
    const found = files.flatMap((name) =>
      shipped(name)
        .split('\n')
        .flatMap((line, i) => [...line.matchAll(LITERAL)].map(([m]) => `${name}:${i + 1} ${m}`)),
    );
    expect(found).toEqual([]);
  });
  it('no colour by name in a stylesheet', () => {
    const found = files
      .filter((name) => name.endsWith('.css'))
      .flatMap((name) =>
        // A declaration at a time, since a mask runs over several lines.
        [...shipped(name).matchAll(/(?:^|[;{])\s*([-\w]+\s*:[^;{}]*)(?=[;}])/g)]
          .map(([, d]) => d)
          .filter((d) => !NOT_A_COLOUR.test(d))
          .flatMap((d) =>
            [
              ...d
                .slice(d.indexOf(':'))
                .replace(/var\([^)]*\)|--[-\w]+|(["']).*?\1/g, '')
                .matchAll(NAMED),
            ].map(([m]) => `${name} ${m} in ${d.trim()}`),
          ),
      );
    expect(found).toEqual([]);
  });
});
