// A deploy across a running app: the worker keeps the previous build's cache for one activation and, because it no
// longer calls skipWaiting(), waits for the next launch. This builds the app twice — a marker in public/ changes each
// time so the second build is a real redeploy — and checks the app still boots and both generations are kept.
import { execFile } from 'node:child_process';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { preview, type PreviewServer } from 'vite';
import { devices, webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';

const run = promisify(execFile);

const MARKER = 'upgrade-marker.txt';
let outDir = '';
let server: PreviewServer;
let browser: Browser;

async function build(dir = outDir) {
  await run(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'error', '--outDir', dir, '--emptyOutDir'],
    {
      env: { ...process.env, NODE_ENV: 'production' },
    },
  );
}

/** Builds another release into `outDir` (the served folder), replacing what the page already loaded. */
async function redeploy(release = 'second') {
  const marker = join(process.cwd(), 'public', MARKER);
  await writeFile(marker, release);
  try {
    const next = await mkdtemp(join(tmpdir(), 'dollar-duty-upgrade-next-'));
    await build(next);
    await cp(next, outDir, { recursive: true, force: true });
    await rm(next, { recursive: true, force: true });
  } finally {
    await rm(marker, { force: true });
  }
}

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'dollar-duty-upgrade-'));
  const marker = join(process.cwd(), 'public', MARKER);
  await writeFile(marker, 'first');
  try {
    await build();
  } finally {
    await rm(marker, { force: true });
  }
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  browser = await webkit.launch();
}, 240_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
  await rm(outDir, { recursive: true, force: true });
});

/** The state of this page's active service worker: 'activated' once it is serving the app, or null before it is. */
function workerState(page: Page) {
  return page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? null);
}

/** The build caches (`dollar-duty-<hash>`), not the `dollar-duty-active` record, sorted by name. */
function buildCaches(page: Page) {
  return page.evaluate(async () =>
    (await caches.keys()).filter((k) => k.startsWith('dollar-duty-') && k !== 'dollar-duty-active').sort(),
  );
}

it('boots after a redeploy and keeps the previous build for one activation', async () => {
  const base = server.resolvedUrls!.local[0];
  const context = await browser.newContext({ ...devices['iPhone 15'], reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await page.goto(base);
    await expect.poll(() => workerState(page), { timeout: 15_000, interval: 250 }).toBe('activated');
    await page.getByRole('heading', { name: /^Every dollar has a job/ }).waitFor({ state: 'visible', timeout: 10_000 });
    const first = await buildCaches(page);
    expect(first.length).toBe(1);

    // A redeploy. The browser installs the new worker on reload, which waits for the next launch (no skipWaiting).
    await redeploy();
    await page.reload();
    await page.getByRole('heading', { name: /^Every dollar has a job/ }).waitFor({ state: 'visible', timeout: 10_000 });
    await expect.poll(async () => (await buildCaches(page)).length, { timeout: 20_000, interval: 250 }).toBe(2);
    // The first build is kept beside the second, not replaced in place.
    expect(await buildCaches(page)).toContain(first[0]);
  } finally {
    await context.close();
  }
}, 180_000);

// A reload alone never lets a waiting worker in (the page is still open while it reloads), so Reopen has to ask it to.
for (const [view, path, device] of [
  ['phone', 'demo', devices['iPhone 15']],
  ['desktop', 'demo/budget', { viewport: { width: 1280, height: 800 } }],
] as const) {
  it(`Reopen finishes a waiting update and its notice goes away (${view})`, async () => {
    const base = server.resolvedUrls!.local[0];
    const context = await browser.newContext({ ...device, reducedMotion: 'reduce' });
    const waiting = (page: Page) =>
      page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
    try {
      const page = await context.newPage();
      await page.goto(base + path);
      await expect.poll(() => workerState(page), { timeout: 15_000, interval: 250 }).toBe('activated');
      await redeploy(`reopen-${view}`);
      await page.reload();
      const reopen = page.getByRole('button', { name: 'Reopen' });
      await expect.poll(() => waiting(page), { timeout: 20_000, interval: 250 }).toBe(true);
      await reopen.waitFor({ state: 'visible', timeout: 10_000 });

      const loaded = page.waitForEvent('load', { timeout: 10_000 });
      await reopen.click();
      await loaded;
      await expect.poll(() => workerState(page), { timeout: 10_000, interval: 250 }).toBe('activated');
      // Long enough for the notice to come back, as it did when the new build was still waiting.
      await page.waitForTimeout(2_000);
      expect(await waiting(page)).toBe(false);
      expect(await reopen.count()).toBe(0);
    } finally {
      await context.close();
    }
  }, 180_000);
}
