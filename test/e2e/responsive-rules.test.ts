// The responsive checks' rules (responsive/rules.ts) catch what they say they catch, and pass what is fine: each runs
// on a small page built to break it, in WebKit. A rule that stops seeing its bug would let the matrix go green.
import { type Browser, type Page, webkit } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Insets } from './responsive/devices';
import { audit } from './responsive/rules';

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await webkit.launch();
  page = await (
    await browser.newContext({ viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true })
  ).newPage();
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

const none: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const BASE =
  '<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;font:16px system-ui} .money{unicode-bidi:isolate;direction:ltr} button{width:44px;height:44px}</style>';

async function rules(html: string, insets: Insets = none) {
  await page.setContent(`${BASE}${html}`);
  return (await page.evaluate(audit, insets)).map((v) => `${v.rule}: ${v.what}`);
}

it('passes a page with nothing wrong', async () => {
  expect(await rules('<button aria-label="ok">+</button><span class="money">$12.00</span>')).toEqual([]);
});

it('overflow: a box past the side, and the page scrolling sideways', async () => {
  const found = await rules('<div style="width:500px;height:10px" class="wide"></div>');
  expect(found).toContain('overflow: the page');
  expect(found.some((f) => f.startsWith('overflow: div.wide'))).toBe(true);
  // Inside something that clips it, it is not past the screen.
  expect(await rules('<div style="overflow:hidden"><div style="width:500px;height:10px"></div></div>')).toEqual([]);
});

it('target: a control under 44pt, unless a ::after widens where it takes a tap', async () => {
  expect(await rules('<button style="width:30px;height:30px" aria-label="small">x</button>')).toEqual([
    'target: button "small"',
  ]);
  expect(
    await rules(
      '<style>.hit{position:relative;width:38px;height:38px}.hit::after{content:"";position:absolute;inset:-3px}</style><button class="hit" aria-label="ok">x</button>',
    ),
  ).toEqual([]);
});

it('covered: a fixed control a tap at its centre cannot reach', async () => {
  const found = await rules(
    '<button style="position:fixed;top:0;left:0" aria-label="under">x</button><div class="lid" style="position:fixed;top:0;left:0;width:60px;height:60px;background:red"></div>',
  );
  expect(found).toContain('covered: button "under"');
  // Under an open sheet, only the sheet is judged.
  expect(
    await rules(
      '<button style="position:fixed;top:0;left:0" aria-label="under">x</button><div role="dialog" style="position:fixed;inset:0;background:#fff"><button aria-label="in">y</button></div>',
    ),
  ).toEqual([]);
});

it('safe-area: a control or text in the notch’s side band, and a control in the home indicator’s swipe zone', async () => {
  const landscape: Insets = { top: 0, right: 59, bottom: 21, left: 59 };
  const found = await rules(
    '<p style="margin:0 0 0 10px">Groceries</p><button style="position:fixed;bottom:2px;left:200px" aria-label="low">x</button>',
    landscape,
  );
  expect(found).toContain('safe-area: p "Groceries"');
  expect(found).toContain('safe-area: button "low"');
  expect(await rules('<p style="margin:0 70px">Groceries</p>', landscape)).toEqual([]);
});

it('money-cut: a figure clipped mid-digit, unless its whole figure is in a title', async () => {
  const cut =
    '<div style="width:40px;overflow:hidden;white-space:nowrap"><span class="money">$1,234,567.89</span></div>';
  expect(await rules(cut)).toContain('money-cut: span.money "$1,234,567.89"');
  expect(await rules(cut.replace('<div ', '<div title="$1,234,567.89" '))).toEqual([]);
});

it('money-bidi: a figure that is not isolated left to right', async () => {
  expect(await rules('<span>$5.00</span>')).toEqual(['money-bidi: span "$5.00"']);
});

it('scroll-end: a list whose last control ends under a bar', async () => {
  const found = await rules(
    `<div style="height:300px;overflow:auto" class="list">${'<p style="height:80px;margin:0">row</p>'.repeat(6)}<button aria-label="last">x</button></div>` +
      '<div style="position:fixed;top:250px;left:0;right:0;height:60px;background:#eee"></div>',
  );
  expect(found).toContain('scroll-end: button "last"');
});
