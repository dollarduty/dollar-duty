// Runs the in-page checks (test/e2e/*.e2e.ts) in WebKit, the engine behind iOS Safari, against the dev server
// and the sample budget. Each check is reported by name; a missing browser fails the run rather than skipping it. All WebKit checks live in this one file so they
// run one after another: Vitest runs files in parallel, and a second WebKit file slows the timing-sensitive ones.
// One time: `npx playwright install webkit`. Where WebKit can't be installed, E2E_BROWSER=chromium runs them in
// Chromium (E2E_EXECUTABLE names its binary when it isn't Playwright's own): a weaker judge of iOS, but a judge.
import { createServer, type ViteDevServer } from 'vite';
import { chromium, webkit, devices, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { log, resetLog, watchPage } from './log';

interface Summary {
  label: string;
  passed: number;
  failed: number;
  results: {
    name: string;
    ok: boolean;
    error?: string;
    ms?: number;
    sleepMs?: number;
    findMs?: number;
    polls?: number;
  }[];
}

// Locally the checks run with reduced motion, which the app honours for its sheets, calendar and pads: waiting
// out each transition was most of the run (39 s of 52). CI sets E2E_MOTION=full to judge the real animations.
const FULL_MOTION = process.env.E2E_MOTION === 'full';

let server: ViteDevServer;
let browser: Browser;
let base = '';

beforeAll(async () => {
  resetLog();
  const started = Date.now();
  server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  base = `http://127.0.0.1:${(server.httpServer!.address() as { port: number }).port}`;
  const engine = process.env.E2E_BROWSER === 'chromium' ? chromium : webkit;
  browser = await engine.launch(process.env.E2E_EXECUTABLE ? { executablePath: process.env.E2E_EXECUTABLE } : {});
  log('setup', `dev server ${base} and browser ${browser.version()} ready in ${Date.now() - started} ms`);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function runSuite(label: string): Promise<Summary> {
  const context = await browser.newContext({
    ...devices['iPhone 15'],
    reducedMotion: FULL_MOTION ? 'no-preference' : 'reduce',
  });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    watchPage(page, label);
    const started = Date.now();
    await page.goto(`${base}/test/e2e/index.html?demo&e2e=${label}`);
    log(label, `page loaded in ${Date.now() - started} ms`);
    await page.waitForFunction(() => (window as unknown as { __e2e?: unknown }).__e2e !== undefined, undefined, {
      timeout: 120_000,
      polling: 250,
    });
    const summary = (await page.evaluate(() => (window as unknown as { __e2e: Summary }).__e2e)) as Summary;
    log(label, `${summary.passed} passed, ${summary.failed} failed in ${Date.now() - started} ms`);
    for (const r of [...summary.results].sort((a, b) => (b.ms ?? 0) - (a.ms ?? 0)))
      log(
        label,
        `${r.ok ? 'ok  ' : 'FAIL'} ${String(r.ms ?? '?').padStart(6)} ms (sleep ${r.sleepMs ?? '?'}, find ${r.findMs ?? '?'}, ${r.polls ?? '?'} polls)  ${r.name}`,
      );
    if (errors.length)
      summary.results.push({ name: 'no uncaught errors in the page', ok: false, error: errors.join('\n') });
    return summary;
  } finally {
    await context.close();
  }
}

describe.each([
  ['entry', 'transaction sheet'],
  ['budget', 'Budget screen'],
])('in WebKit: %s', (label, what) => {
  it(`every ${what} check passes`, async () => {
    const summary = await runSuite(label);
    expect(summary.results.length).toBeGreaterThan(0);
    const failures = summary.results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.error}`);
    // The names and errors in the message, not only the array: CI's log shortens arrays to "Array(1)".
    expect(failures, `failed checks:\n${failures.join('\n')}`).toEqual([]);
  }, 180_000);
});
