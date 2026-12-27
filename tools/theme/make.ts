// npm run theme: makes the app's colours again from src/theme/palette.ts. Writes the phone's tokens and Increase
// Contrast block, the desktop's ramps, and the page colour in the manifests and desktop/index.html. The landing page's
// screenshots are not: they are retaken by hand (CONTRIBUTING.md).
// Usage: npm run theme            write the stylesheets
//        npm run theme -- --print  print every token instead of writing
import { readFileSync, writeFileSync } from 'node:fs';
import { derivePhone, deriveDesktop } from '../../src/theme/derive';
import { PALETTE } from '../../src/theme/palette';
import {
  CONTRAST_FILE,
  contrastCss,
  LOOK_FILE,
  lookCss,
  PAGE_COLOUR_FILES,
  pageColour,
  TOKENS_FILE,
  tokensShared,
} from './render';

const ROOT = new URL('../../', import.meta.url);
const path = (file: string) => new URL(file, ROOT);

if (process.argv.includes('--print')) {
  for (const [name, tokens] of [
    ...Object.entries(derivePhone(PALETTE)),
    ['desktop', deriveDesktop(PALETTE)] as const,
  ]) {
    console.log(`## ${name}`);
    for (const [k, v] of tokens) console.log(`  ${k.padEnd(28)} ${v}`);
  }
} else {
  const write = (file: string, text: string) => {
    const before = readFileSync(path(file), 'utf8');
    if (before !== text) writeFileSync(path(file), text);
    console.log(`${before === text ? 'unchanged' : 'wrote    '} ${file}`);
  };
  write(TOKENS_FILE, tokensShared(PALETTE));
  write(CONTRAST_FILE, contrastCss(PALETTE));
  write(LOOK_FILE, lookCss(PALETTE, readFileSync(path(LOOK_FILE), 'utf8')));
  for (const file of Object.keys(PAGE_COLOUR_FILES)) write(file, pageColour(file, readFileSync(path(file), 'utf8')));
  console.log('The landing page’s screenshots still show the old colours');
}
