// The offline worker for a build (service-worker/worker.js), one for both views (the phone's page at ./, the desktop's
// at ./desktop/). It precaches every file the build emits but the landing page's pictures and the source maps, plus the files in public/, so the app opens with no signal even after a single visit online, when the bundles
// were loaded before the worker was installed. Its cache is named by a hash of those files, so each release replaces the last one whole.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { DESKTOP_PAGES } from '../src/desktop/model/routes';

/** A picture of the landing page (src/assets/landing), as the bundle emits it. */
export const isLandingPicture = (file: { type: string; originalFileNames?: readonly string[] }) =>
  file.type === 'asset' &&
  !!file.originalFileNames?.some((name) => name.replaceAll('\\', '/').includes('src/assets/landing/'));

export function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    // After Vite's own plugins, which drop the empty scripts of pages that are only styles: a file listed here that the
    // build doesn't have stops the worker installing, wherever a missing path is answered with 404.
    enforce: 'post',
    generateBundle(_options, bundle) {
      const publicDir = new URL('../public/', import.meta.url);
      const sources = new Map<string, string | Uint8Array>();
      for (const [name, file] of Object.entries(bundle)) {
        // The source maps are for a person debugging, who is online.
        if (name.endsWith('.map')) continue;
        // The pages are kept by the addresses they are answered at, below.
        if (name.endsWith('.html')) continue;
        // The demo budget's files (src/adapters/browser/demo-budget, some 13 KB) are kept too: left out, a demo opened
        // offline, or after a release renamed them, could not read its budget and stalled on "Still reading".
        // The landing page's pictures (some 3 MB) show to someone not signed in, online; a signed-in phone never needs
        // them, so the cache leaves them out (offline, the page shows their alt text).
        if (isLandingPicture(file)) continue;
        sources.set(name, file.type === 'asset' ? file.source : file.code);
      }
      // Only public/'s own files: its folders (the iOS launch images in splash/) are read once, when the app is added to
      // the Home Screen, and would only weigh down every phone's cache.
      for (const entry of readdirSync(publicDir, { withFileTypes: true }))
        if (entry.isFile()) sources.set(entry.name, readFileSync(new URL(entry.name, publicDir)));

      const sorted = [...sources].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      const names = sorted.map(([name]) => name);
      const hash = createHash('sha256');
      for (const [name, source] of sorted) hash.update(name).update(source);
      const digest = hash.digest('hex').slice(0, 16);

      // The two pages by the addresses the worker answers navigations with (worker.js): ./ and ./desktop/.
      const precache = ['./', './desktop/', ...names.map((name) => `./${name}`)];
      const template = readFileSync(new URL('../service-worker/worker.js', import.meta.url), 'utf8');
      const source = template
        .replace('__CACHE__', `dollar-duty-${digest}`)
        .replace('__PRECACHE__', JSON.stringify(precache))
        .replace('__DESKTOP_PAGES__', JSON.stringify(DESKTOP_PAGES));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}
