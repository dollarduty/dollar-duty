// The Home Screen icon goes into the page itself. On iOS 27 the Add to Home Screen sheet loads the icon in a process that
// iOS denies DNS (every request fails with NoAuth, seen on 27.2 beta, 24B5099f), so an icon named by its address
// never arrives and iOS draws the app's first letter instead. An icon written into the link needs no request.
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** `html` with each apple-touch-icon link's picture, a file in public/, in place of its address. */
export function inlineTouchIcons(html: string): string {
  return html.replace(/(<link rel="apple-touch-icon"[^>]*href=")\/([\w-]+\.png)"/g, (_, link: string, file: string) => {
    const picture = readFileSync(new URL(`../public/${file}`, import.meta.url)).toString('base64');
    return `${link}data:image/png;base64,${picture}"`;
  });
}

export function touchIcons(): Plugin {
  // Before Vite rewrites the page's addresses for the build's base.
  return { name: 'touch-icons', transformIndexHtml: { order: 'pre', handler: inlineTouchIcons } };
}
