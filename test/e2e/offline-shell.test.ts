// The app must open with no signal after one visit online, the way the Home Screen app does. The worker registers only
// in production, so this builds the app for production and serves that build, then runs it in WebKit (the engine
// behind iOS Safari). It has its own file, not run.test.ts, because it serves a production build rather than the dev
// server, and it isn't timing-sensitive, so running it alongside the others is harmless.
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { preview, type PreviewServer } from 'vite';
import { devices, webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';

const run = promisify(execFile);

let outDir = '';
let server: PreviewServer;
let browser: Browser;

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'dollar-duty-offline-'));
  // A child process, not vite's build(): vitest sets NODE_ENV=test, which would build without the worker's registration.
  await run(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'error', '--outDir', outDir, '--emptyOutDir'],
    {
      env: { ...process.env, NODE_ENV: 'production' },
    },
  );
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  browser = await webkit.launch();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
  await rm(outDir, { recursive: true, force: true });
});

/** The state of this page's service worker: 'activated' once it is serving the app, or null before it is registered. */
function workerState(page: Page) {
  return page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? null);
}

it('opens offline after one visit online', async () => {
  const base = server.resolvedUrls!.local[0];
  const context = await browser.newContext({ ...devices['iPhone 15'], reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await page.goto(base);
    await expect.poll(() => workerState(page), { timeout: 15_000, interval: 250 }).toBe('activated');
    await context.setOffline(true);
    // A cold start in a new tab, so nothing from the first visit is still on screen. A load the worker can't answer
    // may fail outright; what counts is whether the app then opens.
    const relaunched = await context.newPage();
    await relaunched.goto(base, { timeout: 15_000 }).catch(() => {});
    await relaunched
      .getByRole('heading', { name: /^Every dollar has a job/ })
      .waitFor({ state: 'visible', timeout: 10_000 });
  } finally {
    await context.close();
  }
}, 120_000);

// The desktop view installed as its own app opens with no network after one visit, as the phone's does.
it('the desktop view opens offline after one visit online, with its own manifest', async () => {
  const base = server.resolvedUrls!.local[0];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    // Signed out, /budget goes to the landing page (desktop/main.tsx); the demo is signed in, so it keeps the desktop's page.
    await page.goto(`${base}budget?demo`);
    await page.getByRole('navigation', { name: 'Sidebar' }).waitFor({ state: 'visible', timeout: 15_000 });
    const manifest = await page.evaluate(async () => {
      const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
      return link ? { at: link.href, json: await (await fetch(link.href)).json() } : null;
    });
    expect(new URL(manifest!.at).pathname).toBe('/desktop/manifest.webmanifest');
    expect(new URL(manifest!.json.start_url, manifest!.at).pathname).toBe('/budget');
    expect(manifest!.json.display_override).toEqual(['window-controls-overlay']);
    await expect.poll(() => workerState(page), { timeout: 15_000, interval: 250 }).toBe('activated');
    await context.setOffline(true);
    const relaunched = await context.newPage();
    await relaunched.goto(`${base}budget?demo`, { timeout: 15_000 }).catch(() => {});
    await relaunched.getByRole('navigation', { name: 'Sidebar' }).waitFor({ state: 'visible', timeout: 10_000 });
  } finally {
    await context.close();
  }
}, 120_000);
