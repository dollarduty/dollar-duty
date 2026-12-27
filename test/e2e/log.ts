// The browser checks' log: reports/e2e/e2e.log, one timestamped line per event, so a slow or stuck run can be read
// afterwards. Each page's console output, uncaught errors and failed requests land here, tagged with the check.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from 'playwright';

const FILE = 'reports/e2e/e2e.log';
const t0 = Date.now();

export function resetLog() {
  mkdirSync('reports/e2e', { recursive: true });
  writeFileSync(FILE, '');
}

export function log(tag: string, message: string) {
  const line = `+${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s [${tag}] ${message}`;
  appendFileSync(FILE, `${line}\n`);
  console.log(line);
}

/** Console messages, uncaught errors and failed requests of a page, until it closes. */
export function watchPage(page: Page, tag: string) {
  page.on('console', (m) => log(tag, `console.${m.type()}: ${m.text().slice(0, 400)}`));
  page.on('pageerror', (e) => log(tag, `pageerror: ${e.message}`));
  page.on('requestfailed', (r) => log(tag, `requestfailed: ${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('crash', () => log(tag, 'PAGE CRASHED'));
}
