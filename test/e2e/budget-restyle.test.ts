// The sizes the Budget page measures and keeps on its pane reach the few parts that read them, and restyle nothing else.
// They were inherited by every cell once, so each one written restyled the whole table, 10ms at a time, eight times over
// as the page opened. Chromium only: its trace says how many elements a restyle took.
import { type Browser, chromium, type Page } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';

let server: ViteDevServer;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = await createServer({
    configFile: 'vite.config.ts',
    server: { port: 0, host: '127.0.0.1' },
    logLevel: 'error',
  });
  await server.listen();
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${server.resolvedUrls?.local[0]}budget?demo`);
  await page.locator('[data-budget-cell]').first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

/** The most elements one restyle took while `run` ran in the page. */
async function mostRestyled(run: () => Promise<void>): Promise<number> {
  await browser.startTracing(page, { categories: ['devtools.timeline'] });
  await run();
  const { traceEvents } = JSON.parse((await browser.stopTracing()).toString()) as {
    traceEvents: { name: string; args: { elementCount?: number } }[];
  };
  const counts = traceEvents.flatMap((e) => (e.name === 'UpdateLayoutTree' ? [e.args.elementCount ?? 0] : []));
  expect(counts.length, 'restyles traced').toBeGreaterThan(0);
  return Math.max(...counts);
}

it('a size written on the pane restyles the parts that read it, not the table', async () => {
  const cells = await page.locator('table.dd-budget *').count();
  const most = await mostRestyled(() =>
    page.evaluate(() => {
      const pane = document.querySelector<HTMLElement>('.dd-budget-pane')!;
      const scroller = pane.querySelector<HTMLElement>('.dd-budget-page')!;
      const head = pane.querySelector<HTMLElement>('thead.dd-head')!;
      const write = (el: HTMLElement, name: string) => {
        const was = el.style.getPropertyValue(name);
        for (const value of ['7px', was]) {
          el.style.setProperty(name, value);
          pane.getBoundingClientRect();
        }
      };
      for (const name of ['--dd-pinned', '--dd-gutter', '--dd-hbar', '--dd-own-scrollbar']) write(pane, name);
      write(scroller, '--dd-own-scrollbar');
      write(head, '--dd-head-lift');
    }),
  );
  expect(most).toBeLessThan(cells / 10);
});

it('the parts beside the table still get them, the months scrolling sideways', async () => {
  await page.evaluate(() => localStorage.setItem('dd.desktop.budgetMonths', '3'));
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.reload();
  await page.locator('[data-budget-cell]').first().waitFor();
  await page.waitForTimeout(500);
  const at = await page.evaluate(() => {
    const box = (s: string) => document.querySelector(s)!.getBoundingClientRect();
    const pane = document.querySelector<HTMLElement>('.dd-budget-pane')!;
    pane.style.setProperty('--dd-hbar', '13px');
    const scroller = pane.querySelector('.dd-budget-page')!;
    return {
      sideways: scroller.scrollWidth - scroller.clientWidth,
      head: box('thead.dd-head').height,
      plug: box('.dd-scroll-plug').height,
      padding: Number.parseFloat(getComputedStyle(scroller).scrollPaddingBlockStart),
      corner: box('.dd-corner').right,
      shade: box('.dd-edge-start').left,
      short: box('.dd-budget-pane').bottom - box('.dd-edge-start').bottom,
    };
  });
  expect(at.sideways).toBeGreaterThan(0);
  expect(at.plug).toBeCloseTo(at.head, 0);
  expect(at.padding).toBeCloseTo(at.head, 0);
  expect(at.shade).toBeCloseTo(at.corner, 0);
  expect(at.short).toBeCloseTo(13, 0);
});
