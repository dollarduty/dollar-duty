// A computer signs in from the landing page: Dropbox is asked to send the person back to / (site.ts SIGN_IN_RETURN, the
// one redirect URI), the code it sends back is exchanged with that same address, or Dropbox refuses the exchange, and
// the page goes on to the desktop at /budget, signed in. Dropbox is stood in for.
import { createServer, type ViteDevServer } from 'vite';
import { type Browser, chromium, webkit } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';

let server: ViteDevServer;
let browser: Browser;
let base = '';

beforeAll(async () => {
  server = await createServer({
    configFile: 'vite.config.ts',
    server: { port: 0, host: '127.0.0.1' },
    logLevel: 'error',
  });
  await server.listen();
  const address = server.httpServer?.address() as { port: number } | undefined;
  base = `http://127.0.0.1:${address?.port}`;
  const engine = process.env.E2E_BROWSER === 'chromium' ? chromium : webkit;
  browser = await engine.launch(process.env.E2E_EXECUTABLE ? { executablePath: process.env.E2E_EXECUTABLE } : {});
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

it('signs in from the landing page, comes back to /, and goes on to the desktop, the code exchanged with /', async () => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const exchanged: URLSearchParams[] = [];
  await page.route('https://www.dropbox.com/oauth2/authorize**', (r) => {
    const back = new URL(r.request().url()).searchParams.get('redirect_uri');
    return r.fulfill({
      contentType: 'text/html',
      body: `<script>location.replace(${JSON.stringify(`${back}?code=the-code`)})</script>`,
    });
  });
  await page.route('https://api.dropboxapi.com/oauth2/token', (r) => {
    exchanged.push(new URLSearchParams(r.request().postData() ?? ''));
    return r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 3600, account_id: 'dbid:x' }),
    });
  });
  await page.route('https://api.dropboxapi.com/2/**', (r) =>
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ entries: [], cursor: 'c', has_more: false }) }),
  );
  // An empty YNAB folder gets the sample as a first budget (Budgets.start): its files go here, never to the real Dropbox.
  await page.route('https://content.dropboxapi.com/2/**', (r) =>
    r.fulfill({ contentType: 'application/json', body: JSON.stringify({ rev: '1' }) }),
  );

  await page.goto(`${base}/budget`);
  const key = page.getByLabel('Dropbox app key');
  if (await key.isVisible()) await key.fill('the-key');
  // The landing page offers it in its hero and again at the foot; the hero's is first.
  await page.getByRole('button', { name: 'Open or create a budget' }).first().click();

  // Back on /budget with the code gone from the address, signed in: nothing offers to connect any more.
  await page.waitForURL(`${base}/budget`, { timeout: 30_000 });
  await expect.poll(() => exchanged.length, { timeout: 30_000 }).toBe(1);
  await expect
    .poll(() => page.getByRole('button', { name: 'Open or create a budget' }).count(), { timeout: 30_000 })
    .toBe(0);
  expect(await page.getByText('Dropbox signed this device out').count()).toBe(0);
  expect(exchanged.map((p) => [p.get('code'), p.get('redirect_uri')])).toEqual([['the-code', `${base}/`]]);
  expect(errors).toEqual([]);
}, 60_000);
