// The right view on every screen, where both views share one origin (a local build; on dollarduty.org
// each view is its own host, test/shell/view-choice.test.ts). Signed out, every device gets the landing page at the main page, and
// the desktop sends itself back there. Signed in, the main page sends a computer with a mouse and a wide screen on to
// the desktop; a phone, a touch iPad and a narrow screen stay on the phone; the device's own choice wins either way; a
// link with a query or a hash is never moved; and a link that names its view (?view=) keeps the choice it names.
// The redirect is only in a build (the dev server leaves it out), so this builds both views and serves them,
// as offline-shell.test.ts does. WebKit by default; E2E_BROWSER=chromium runs it in Chromium.
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { preview, type PreviewServer } from 'vite';
import { type Browser, type BrowserContextOptions, chromium, devices, type Page, webkit } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { TOKEN_KEY } from '../../src/adapters/dropbox';

const run = promisify(execFile);

let outDir = '';
let server: PreviewServer;
let browser: Browser;
let base = '';

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'dollar-duty-views-'));
  const vite = (args: string[]) =>
    run(
      process.execPath,
      ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'error', '--outDir', outDir, ...args],
      { env: { ...process.env, NODE_ENV: 'production' } },
    );
  await vite(['--emptyOutDir']);
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  base = server.resolvedUrls!.local[0];
  browser = await (process.env.E2E_BROWSER === 'chromium' ? chromium : webkit).launch();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
  await rm(outDir, { recursive: true, force: true });
});

const MAC: BrowserContextOptions = { viewport: { width: 1440, height: 900 }, screen: { width: 1440, height: 900 } };
const NARROW: BrowserContextOptions = { viewport: { width: 900, height: 700 }, screen: { width: 900, height: 700 } };
const IPHONE = devices['iPhone 15'];
const IPAD = devices['iPad Pro 11 landscape'];

/** A Dropbox sign-in as the app keeps it; Dropbox itself is never reached (open blocks it). */
const TOKEN = JSON.stringify({
  accessToken: 'a',
  refreshToken: 'r',
  expiresAt: 4_102_444_800_000,
  appKey: 'k',
  accountId: 'dbid:x',
});

/** Opens `path` on a device (signed in unless `signedIn` is false, with `saved` as its kept choice, if any) and returns the page once it has settled. */
async function open(device: BrowserContextOptions, path: string, saved?: string, signedIn = true): Promise<Page> {
  const context = await browser.newContext({ ...device, reducedMotion: 'reduce' });
  await context.route(/dropbox(api)?\.com/, (route) => route.abort());
  if (saved) await context.addInitScript((v) => localStorage.setItem('dd.view', v), saved);
  if (signedIn) await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [TOKEN_KEY, TOKEN]);
  const page = await context.newPage();
  await page.goto(`${base}${path}`);
  await page.waitForLoadState('load');
  return page;
}

// The phone's page (its root, landing page or budgets); the desktop (there is no budget chooser now: a signed-in desktop
// opens the last budget, or a first one, at once).
const phoneShown = (page: Page) => page.locator('.app').first().waitFor({ state: 'visible', timeout: 15_000 });
const landingShown = (page: Page) =>
  page.getByRole('heading', { name: /^Every dollar has a job/ }).waitFor({ state: 'visible', timeout: 15_000 });
// Dropbox is blocked here, so the desktop shows why it can't sync, with Try again; the path (/budget) says it is the desktop.
const desktopShown = (page: Page) =>
  page.getByRole('button', { name: 'Try again' }).waitFor({ state: 'visible', timeout: 15_000 });
const pathOf = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash;

it('signed out, a computer with a mouse and a wide screen stays on the main page, for the landing page', async () => {
  const page = await open(MAC, '', undefined, false);
  await landingShown(page);
  expect(pathOf(page)).toBe('/');
  await page.context().close();
});

it('signed out, the desktop sends itself back to the landing page', async () => {
  const page = await open(MAC, 'budget', undefined, false);
  await landingShown(page);
  expect(pathOf(page)).toBe('/');
  await page.context().close();
});

it('a computer with a mouse and a wide screen: the main page opens the desktop', async () => {
  const page = await open(MAC, '');
  await desktopShown(page);
  expect(pathOf(page)).toBe('/budget');
  await page.context().close();
}, 30_000);

it('a narrow screen, a phone and a wide touch iPad stay on the phone', async () => {
  for (const device of [NARROW, IPHONE, IPAD]) {
    const page = await open(device, '');
    await phoneShown(page);
    expect(pathOf(page)).toBe('/');
    await page.context().close();
  }
});

it('the device’s own choice wins: a Mac that chose the phone stays, a phone that chose the desktop goes', async () => {
  const mac = await open(MAC, '', 'phone');
  await phoneShown(mac);
  expect(pathOf(mac)).toBe('/');
  await mac.context().close();
  const phone = await open(IPHONE, '', 'desktop');
  await desktopShown(phone);
  expect(pathOf(phone)).toBe('/budget');
  await phone.context().close();
}, 30_000);

it('a deep link is never moved: the demo, a hash, Dropbox’s sign-in return', async () => {
  for (const path of ['?demo', '#x', '?code=abc&state=x']) {
    const page = await open(MAC, path);
    await page.waitForTimeout(500);
    expect(pathOf(page).startsWith('/budget'), path).toBe(false);
    await page.context().close();
  }
}, 30_000);
