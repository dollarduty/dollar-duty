// Increase Contrast from the toolbar. The app's tokens for it sit in a `@media (prefers-contrast: more)` block
// (src/styles/ios/contrast.css), which only the browser's own setting turns on; this is the same block without the
// media query, on while <html> has data-sb-contrast. Light's block is kept out of dark, as dark's own tokens outrank it
// in the app.
import source from '../src/styles/ios/contrast.css?raw';

const MEDIA = '@media (prefers-contrast: more)';

export function contrastCss(): string {
  const start = source.indexOf(MEDIA);
  if (start < 0) throw new Error(`contrast.css has no ${MEDIA} block`);
  const open = source.indexOf('{', start);
  let depth = 0;
  let close = open;
  for (; close < source.length; close++) {
    if (source[close] === '{') depth++;
    else if (source[close] === '}' && --depth === 0) break;
  }
  return source
    .slice(open + 1, close)
    .replace(/:root\[data-theme='dark'\]/g, ":root[data-sb-contrast][data-theme='dark']")
    .replace(/:root(?=\s*\{)/g, ":root[data-sb-contrast]:not([data-theme='dark'])");
}
