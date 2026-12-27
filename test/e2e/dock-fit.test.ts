// The floating dock at the foot of the phone view: it shrinks on a narrow screen and expands to fill the content
// column on a wide one, and at every width the four tabs keep a finger-sized target and their labels clear the glass
// edges and the chosen tab's pill.
import { createServer, type ViteDevServer } from 'vite';
import { webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';

let server: ViteDevServer;
let browser: Browser;
let base = '';

beforeAll(async () => {
  server = await createServer({ logLevel: 'silent', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  base = server.resolvedUrls!.local[0];
  browser = await webkit.launch();
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

const measure = (page: Page) =>
  page.evaluate(() => {
    const dock = document.querySelector<HTMLElement>('.dock')!;
    const tabbar = document.querySelector<HTMLElement>('.tabbar')!;
    const fab = dock.querySelector<HTMLElement>('.add-fab')!;
    const selected = tabbar.querySelector<HTMLElement>('button.on')!;
    const buttons = [...tabbar.querySelectorAll<HTMLElement>('button')];
    const box = (el: Element) => el.getBoundingClientRect();
    const textBox = (button: HTMLElement) => {
      const node = [...button.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      const range = document.createRange();
      range.selectNodeContents(node!);
      return range.getBoundingClientRect();
    };
    // How far a rounded corner reaches in from the side, `d` px up from the box's edge.
    const cornerIn = (radius: number, d: number) => {
      if (d <= 0) return radius;
      if (d >= radius) return 0;
      return radius - Math.sqrt(Math.max(0, radius * radius - (radius - d) * (radius - d)));
    };
    const radius = Math.min(
      parseFloat(getComputedStyle(tabbar, '::before').borderTopLeftRadius) || 0,
      selected.offsetWidth / 2,
      selected.offsetHeight / 2,
    );
    const outer = box(dock);
    const bar = box(tabbar);
    const on = box(selected);
    const gaps = buttons.map((b) => {
      const bb = box(b);
      const text = textBox(b);
      const icon = box(b.querySelector('.field-icon')!);
      // The pill is the chosen button's box; the label must clear its curved bottom corners and its straight sides.
      const labelSide = Math.min(text.left - bb.left, bb.right - text.right);
      const labelBottom = bb.bottom - text.bottom;
      const labelClear = labelSide - cornerIn(radius, labelBottom);
      const iconSide = Math.min(icon.left - bb.left, bb.right - icon.right);
      const iconTop = icon.top - bb.top;
      return {
        label: b.textContent?.trim() ?? '',
        labelSide,
        labelBottom,
        labelClear,
        iconTop,
        iconClear: iconSide - cornerIn(radius, iconTop),
      };
    });
    return {
      width: innerWidth,
      dockLeft: outer.left,
      dockRight: outer.right,
      dockWidth: outer.width,
      barHeight: bar.height,
      tabbarWidth: bar.width,
      tabbarScrollWidth: tabbar.scrollWidth,
      tabbarClientWidth: tabbar.clientWidth,
      fabWidth: box(fab).width,
      selectedLeft: on.left - bar.left,
      selectedRight: bar.right - on.right,
      selectedTop: on.top - bar.top,
      selectedBottom: bar.bottom - on.bottom,
      selectedHeight: on.height,
      pillRadius: radius,
      buttonWidths: buttons.map((b) => box(b).width),
      minButtonHeight: Math.min(...buttons.map((b) => box(b).height)),
      labelFont: parseFloat(getComputedStyle(buttons[0]).fontSize),
      iconWidth: parseFloat(getComputedStyle(buttons[0].querySelector('.field-icon')!).width),
      gaps,
    };
  });

it('fits a smaller, roomier dock at 360x640 with its labels clear of the glass and the pill', async () => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(`${base}?demo`);
  await page.locator('.tabbar button', { hasText: 'Reports' }).click({ timeout: 30_000 });
  await page.locator('.tabbar button.on').waitFor();
  await page.waitForTimeout(200);
  const m = await measure(page);
  const told = JSON.stringify(m);
  // The dock lines up with the content column's 16px side padding.
  expect(m.dockWidth, told).toBeCloseTo(360 - 32, 1);
  expect(m.dockLeft, told).toBeCloseTo(16, 1);
  expect(m.width - m.dockRight, told).toBeCloseTo(16, 1);
  expect(m.tabbarScrollWidth, told).toBeLessThanOrEqual(m.tabbarClientWidth + 1);
  // The bar has all of the dock's width: the + sits above the bar's end.
  expect(m.tabbarWidth, told).toBeCloseTo(m.dockWidth, 1);
  // The chosen tab's pill sits inside the glass, with room on every side, and keeps its capsule shape.
  expect(m.selectedLeft, told).toBeGreaterThanOrEqual(5.5);
  expect(m.selectedRight, told).toBeGreaterThanOrEqual(5.5);
  expect(m.selectedTop, told).toBeGreaterThanOrEqual(3.5);
  expect(m.selectedBottom, told).toBeGreaterThanOrEqual(3.5);
  expect(Math.abs(m.pillRadius - m.selectedHeight / 2), told).toBeLessThan(1);
  // Every tab has the same width and still fits a finger.
  for (const width of m.buttonWidths) expect(width, told).toBeGreaterThanOrEqual(44);
  expect(Math.max(...m.buttonWidths) - Math.min(...m.buttonWidths), told).toBeLessThanOrEqual(1);
  expect(m.minButtonHeight, told).toBeGreaterThanOrEqual(44);
  // Labels clear the pill's curved edge and the glass edges; icons too.
  for (const g of m.gaps) {
    expect(g.labelSide, `${g.label}: ${told}`).toBeGreaterThanOrEqual(5);
    expect(g.labelBottom, `${g.label}: ${told}`).toBeGreaterThanOrEqual(4);
    expect(g.labelClear, `${g.label}: ${told}`).toBeGreaterThanOrEqual(2);
    expect(g.iconTop, `${g.label}: ${told}`).toBeGreaterThanOrEqual(4);
    expect(g.iconClear, `${g.label}: ${told}`).toBeGreaterThanOrEqual(4);
  }
  await context.close();
}, 60_000);

it('keeps every tab a finger target and its label clear of the pill on a 320px screen', async () => {
  const context = await browser.newContext({
    viewport: { width: 320, height: 568 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(`${base}?demo`);
  await page.locator('.tabbar button', { hasText: 'Accounts' }).click({ timeout: 30_000 });
  await page.locator('.tabbar button.on').waitFor();
  await page.waitForTimeout(200);
  const m = await measure(page);
  const told = JSON.stringify(m);
  expect(m.dockWidth, told).toBeCloseTo(320 - 32, 1);
  expect(m.tabbarScrollWidth, told).toBeLessThanOrEqual(m.tabbarClientWidth + 1);
  expect(m.dockLeft, told).toBeGreaterThanOrEqual(10);
  expect(m.width - m.dockRight, told).toBeGreaterThanOrEqual(10);
  for (const width of m.buttonWidths) expect(width, told).toBeGreaterThanOrEqual(43.5);
  expect(m.minButtonHeight, told).toBeGreaterThanOrEqual(43.5);
  expect(m.fabWidth, told).toBeGreaterThanOrEqual(43.5);
  expect(Math.abs(m.pillRadius - m.selectedHeight / 2), told).toBeLessThan(1);
  for (const g of m.gaps) {
    expect(g.labelClear, `${g.label}: ${told}`).toBeGreaterThanOrEqual(1);
    expect(g.iconClear, `${g.label}: ${told}`).toBeGreaterThanOrEqual(4);
  }
  await context.close();
}, 60_000);

it('shrinks and expands with the screen, filling the 520px column when it is wider', async () => {
  const context = await browser.newContext({
    viewport: { width: 393, height: 798 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(`${base}?demo`);
  await page.locator('.tabbar button', { hasText: 'Accounts' }).click({ timeout: 30_000 });
  await page.locator('.tabbar button.on').waitFor();
  const seen: { width: number; dock: number; height: number; tab: number; font: number; icon: number }[] = [];
  for (const width of [393, 430, 520, 744, 1032]) {
    await page.setViewportSize({ width, height: width >= 700 ? 900 : 798 });
    await page.waitForTimeout(250);
    const m = await measure(page);
    const told = JSON.stringify(m);
    // The dock spans the content column: 16px inside the screen up to 520px wide, then the column's own width.
    expect(m.dockWidth, told).toBeCloseTo(Math.min(width, 520) - 32, 1);
    expect(m.dockLeft, told).toBeCloseTo((width - m.dockWidth) / 2, 1);
    // The bar has all of it: the + sits above the bar's end.
    expect(m.tabbarWidth, told).toBeCloseTo(m.dockWidth, 1);
    expect(m.tabbarScrollWidth, told).toBeLessThanOrEqual(m.tabbarClientWidth + 1);
    expect(Math.max(...m.buttonWidths) - Math.min(...m.buttonWidths), told).toBeLessThanOrEqual(1);
    for (const w of m.buttonWidths) expect(w, told).toBeGreaterThanOrEqual(44);
    expect(m.minButtonHeight, told).toBeGreaterThanOrEqual(44);
    for (const g of m.gaps) {
      expect(g.labelClear, `${g.label}: ${told}`).toBeGreaterThanOrEqual(4);
      expect(g.iconClear, `${g.label}: ${told}`).toBeGreaterThanOrEqual(4);
    }
    seen.push({ width, dock: m.dockWidth, height: m.barHeight, tab: m.buttonWidths[0], font: m.labelFont, icon: m.iconWidth });
  }
  const [w393, w430, w520, w744, w1032] = seen;
  // Between a phone and the column's width the dock, its tabs and its contents grow with the screen.
  for (const [small, large] of [[w393, w430], [w430, w520]]) {
    for (const part of ['height', 'tab', 'font', 'icon'] as const) expect(large[part], `${part}: ${JSON.stringify(seen)}`).toBeGreaterThan(small[part]);
  }
  // Once the column has all the room it takes, wider screens leave the dock there rather than stretch it further.
  for (const wide of [w744, w1032]) {
    for (const part of ['dock', 'height', 'tab', 'font', 'icon'] as const) expect(Math.abs(wide[part] - w520[part]), `${part}: ${JSON.stringify(seen)}`).toBeLessThan(1);
  }
  await context.close();
}, 90_000);
