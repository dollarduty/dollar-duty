// One `vite build` makes both views (vite.config.ts): the phone's page at index.html, linking its files relative to
// itself so the release works from any folder, and the desktop's at desktop/index.html, linking its files from the
// site's root because the Worker serves it at deep paths (/accounts/<id>). One offline worker keeps both pages and all
// their files, the demo budget's among them, but not the landing page's pictures or the source maps. It is the suite's
// only production build: the check that no story or fixture ships lives here too, not in a build of its own.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';

let out = '';
const read = (file: string) => readFileSync(join(out, file), 'utf8');
/** The files a page links: its scripts, preloads, stylesheets and icons, but for the pictures it holds itself (build/touch-icon.ts). */
const linked = (html: string) =>
  [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)]
    .map(([, url]) => url)
    .filter((url) => !url.startsWith('data:'));
const precache = () => JSON.parse(/const PRECACHE = (\[.*?\]);/s.exec(read('sw.js'))?.[1] ?? '[]') as string[];

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), 'dd-one-build-'));
  // A child process, not vite's build(): vitest sets NODE_ENV=test, and the app gets the production build.
  execFileSync(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'error', '--outDir', out, '--emptyOutDir'],
    {
      // The default base: a BASE_PATH in the shell would change what this checks.
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'BASE_PATH')),
        NODE_ENV: 'production',
      },
      stdio: 'pipe',
    },
  );
}, 180_000);

afterAll(() => {
  if (out) rmSync(out, { recursive: true, force: true });
});

it('builds both pages and the desktop manifest', () => {
  for (const file of ['index.html', 'desktop/index.html', 'desktop/manifest.webmanifest', 'sw.js'])
    expect(existsSync(join(out, file)), file).toBe(true);
});

it("links the phone's files relative to its page", () => {
  const urls = linked(read('index.html')).filter((u) => !/^https?:/.test(u));
  expect(urls.some((u) => /assets\/.*\.js$/.test(u))).toBe(true);
  for (const url of urls) expect(url, url).toMatch(/^\.\//);
});

it("links the desktop's files from the site's root", () => {
  const urls = linked(read('desktop/index.html'));
  expect(urls.some((u) => /^\/assets\/.*\.js$/.test(u))).toBe(true);
  for (const url of urls) expect(url, url).toMatch(/^\//);
});

it("keeps the desktop's react-aria off the phone's page", () => {
  const phone = linked(read('index.html'));
  expect(phone.some((u) => /react-aria/.test(u))).toBe(false);
  expect(linked(read('desktop/index.html')).some((u) => /react-aria/.test(u))).toBe(true);
});

it('precaches no file the build does not have, which would stop the worker installing', () => {
  for (const file of precache()) expect(existsSync(join(out, file)), file).toBe(true);
});

it("precaches both pages, every file they link and the demo budget's, but no source map", () => {
  const kept = new Set(precache());
  expect(kept.has('./')).toBe(true);
  expect(kept.has('./desktop/')).toBe(true);
  for (const page of ['index.html', 'desktop/index.html']) {
    for (const url of linked(read(page)).filter((u) => /\/assets\//.test(u)))
      expect(kept.has(`./${url.replace(/^\.?\//, '')}`), `${page}: ${url}`).toBe(true);
  }
  expect([...kept].filter((name) => name.endsWith('.map'))).toEqual([]);
  // The demo budget's chunks, known by their source maps: the demo opened offline reads its budget from them.
  const demo = readdirSync(join(out, 'assets')).filter(
    (f) =>
      f.endsWith('.js') &&
      existsSync(join(out, 'assets', `${f}.map`)) &&
      (JSON.parse(read(`assets/${f}.map`)).sources as string[]).every((src) => src.includes('/demo-budget/')),
  );
  expect(demo.length).toBeGreaterThan(0);
  for (const file of demo) expect(kept.has(`./assets/${file}`), file).toBe(true);
});

// The import rule (test/architecture.test.ts) keeps the app from reaching a story; this checks what the build actually
// ships, so a story or a fixture budget can never ride along to a phone through a path the rule cannot see (a glob
// import, a plugin, a config).
it('ships no story and no fixture', () => {
  const all = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? all(join(dir, e.name)) : [join(dir, e.name)],
    );
  const shipped = all(out).map((f) => relative(out, f));
  expect(shipped.some((f) => f.endsWith('.js'))).toBe(true);
  expect(shipped.filter((f) => /stories|fixture|storybook/i.test(f))).toEqual([]);
  const leaks = shipped.filter(
    (f) => /\.(js|html|css)$/.test(f) && /@storybook|storybook\/|\.stories\b|ui\/fixtures/.test(read(f)),
  );
  expect(leaks).toEqual([]);
});
