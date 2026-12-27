// The phone view on every iPhone and iPad size, in portrait and landscape and while turning between them
// (responsive/devices.ts). Each screen is held to the rules in responsive/rules.ts, and every cell's screenshot goes
// into a contact sheet, reports/responsive/index.html, for a person to scan. Pass or fail comes from the rules, never
// from comparing pixels.
//
//   npm run test:responsive            every device, light and dark
//   npm run test:responsive:quick      three devices, light only
//
// WebKit has no notch, so the safe areas are put in by rewriting env(safe-area-inset-*) in the app's code as it is
// served, to a CSS variable set per device and orientation. What emulation cannot show is in docs/responsive-manual.md.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type ViteDevServer } from 'vite';
import { type Browser, type BrowserContext, type Page, webkit } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEVICES, type Insets, ORIENTATIONS, type Orientation, type Shape } from './responsive/devices';
import { audit, type Violation } from './responsive/rules';

const QUICK = process.env.RESPONSIVE === 'quick';
const devices = DEVICES.filter((d) => !QUICK || d.quick);
const themes = QUICK ? (['light'] as const) : (['light', 'dark'] as const);
const OUT = process.env.RESPONSIVE_OUT ?? 'reports/responsive';

let server: ViteDevServer;
let browser: Browser;
let base = '';

type Accepted = Violation & { reason: string };
type Cell = {
  device: string;
  orientation: Orientation;
  theme: string;
  dir: string;
  screen: string;
  shot: string;
  violations: Violation[];
  accepted: Accepted[];
  errors: string[];
};

/**
 * Findings looked at and left as they are, each with why. One matches on its rule, what it names, and where; anything
 * else fails. Each shows in the contact sheet as accepted, so it stays in sight.
 */
const ACCEPTED: { rule: string; what: RegExp; devices?: string[]; orientation?: Orientation; reason: string }[] = [
  {
    rule: 'safe-area',
    what: /add-fab/,
    reason:
      'The dock floats into the bottom inset as iOS 26’s tab bar does (shell.css: max(10px, inset − 12px)); where the inset is small (a phone in landscape, an iPad) the + ends 10pt from the edge, 2–3pt into the band this rule keeps clear. Check on the device that a tap on it never starts the home gesture (docs/responsive-manual.md).',
  },
];

function judge(vs: Violation[], device: string, orientation: Orientation) {
  const violations: Violation[] = [];
  const accepted: Accepted[] = [];
  for (const v of vs) {
    const a = ACCEPTED.find(
      (a) =>
        a.rule === v.rule &&
        a.what.test(v.what) &&
        (!a.devices || a.devices.includes(device)) &&
        (!a.orientation || a.orientation === orientation),
    );
    if (a) accepted.push({ ...v, reason: a.reason });
    else violations.push(v);
  }
  return { violations, accepted };
}
const cells: Cell[] = [];

beforeAll(async () => {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(`${OUT}/shots`, { recursive: true });
  server = await createServer({
    configFile: 'vite.config.ts',
    server: { port: 0, host: '127.0.0.1' },
    logLevel: 'error',
  });
  await server.listen();
  const address = server.httpServer?.address() as { port: number } | undefined;
  base = `http://127.0.0.1:${address?.port}`;
  browser = await webkit.launch();
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
  await writeFile(`${OUT}/results.json`, JSON.stringify(cells, null, 2));
  await writeFile(`${OUT}/index.html`, contactSheet(cells));
}, 60_000);

const SAFE = /env\(\s*safe-area-inset-(top|right|bottom|left)\s*\)/g;

/** A phone-shaped page on the demo budget, with the device's safe areas standing in for env(). */
async function open(
  shape: Shape,
  theme: 'light' | 'dark',
  dir: 'ltr' | 'rtl' = 'ltr',
): Promise<{ context: BrowserContext; page: Page; errors: string[] }> {
  const context = await browser.newContext({
    viewport: { width: shape.width, height: shape.height },
    screen: { width: Math.max(shape.width, shape.height), height: Math.min(shape.width, shape.height) },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 1,
    colorScheme: theme,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  await context.route(`${base}/**`, async (route) => {
    const type = route.request().resourceType();
    if (!['script', 'stylesheet', 'document', 'fetch', 'other'].includes(type)) return route.continue();
    const response = await route.fetch();
    const ct = response.headers()['content-type'] ?? '';
    if (!/javascript|css|html/.test(ct)) return route.fulfill({ response });
    const body = (await response.text()).replace(SAFE, 'var(--test-sai-$1, 0px)');
    return route.fulfill({ response, body });
  });
  await context.addInitScript((d) => {
    addEventListener('DOMContentLoaded', () => {
      if (d === 'rtl') document.documentElement.dir = 'rtl';
    });
  }, dir);
  const page = await context.newPage();
  const errors: string[] = [];
  // "ResizeObserver loop completed with undelivered notifications" is the browser saying some observers' callbacks ran
  // on into the next frame, not a failure; the turning checks catch any bar that moves because of it.
  page.on('pageerror', (e) => {
    if (!/ResizeObserver loop/.test(String(e))) errors.push(String(e).slice(0, 200));
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|dropbox/i.test(m.text())) errors.push(m.text().slice(0, 200));
  });
  return { context, page, errors };
}

const setInsets = (page: Page, i: Insets) =>
  page.evaluate((i) => {
    const s = document.documentElement.style;
    for (const [k, v] of Object.entries(i)) s.setProperty(`--test-sai-${k}`, `${v}px`);
  }, i);

async function home(page: Page, shape: Shape) {
  await page.goto(`${base}/?demo`);
  await setInsets(page, shape.insets);
  await page.getByRole('button', { name: 'More' }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(250);
}

/** The middle month's list, the one that scrolls. */
const scroller = (page: Page) => page.locator('.tab-scroller').first();
const scrollBudget = (page: Page, at: number) =>
  scroller(page).evaluate((s, at) => {
    s.scrollTop = (s.scrollHeight - s.clientHeight) * at;
  }, at);
const dock = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).last();

/** Each screen the phone view has, opened from the Budget tab as a person would. */
const SCREENS: { id: string; go: (page: Page) => Promise<unknown> }[] = [
  { id: 'budget', go: async () => undefined },
  { id: 'budget-middle', go: (p) => scrollBudget(p, 0.5) },
  { id: 'budget-end', go: (p) => scrollBudget(p, 1) },
  { id: 'category', go: (p) => p.locator('.budget-page:not(.before):not(.after) .cat-row').nth(1).click() },
  { id: 'more-menu', go: (p) => p.getByRole('button', { name: 'More' }).click() },
  { id: 'views', go: (p) => p.getByRole('button', { name: 'Views' }).click() },
  { id: 'month-picker', go: (p) => p.getByRole('button', { name: /change month$/ }).click() },
  { id: 'activity', go: (p) => dock(p, 'Activity').click() },
  { id: 'accounts', go: (p) => dock(p, 'Accounts').click() },
  {
    id: 'account',
    go: async (p) => {
      await dock(p, 'Accounts').click();
      await p
        .getByRole('button', { name: /^Checking/ })
        .first()
        .click();
    },
  },
  { id: 'reports', go: (p) => dock(p, 'Reports').click() },
  { id: 'add-transaction', go: (p) => p.getByRole('button', { name: 'Add Transaction' }).click() },
  {
    id: 'settings',
    go: async (p) => {
      await p.getByRole('button', { name: 'More' }).click();
      await p
        .getByRole('menuitem', { name: /^Settings/ })
        .or(p.getByRole('button', { name: /^Settings/ }))
        .first()
        .click();
    },
  },
];

async function check(page: Page, shape: Shape): Promise<Violation[]> {
  return page.evaluate(audit, shape.insets);
}

async function cell(
  page: Page,
  errors: string[],
  meta: Omit<Cell, 'shot' | 'violations' | 'accepted' | 'errors'>,
  shape: Shape,
) {
  const shot = `shots/${meta.device}-${meta.orientation}-${meta.theme}${meta.dir === 'rtl' ? '-rtl' : ''}-${meta.screen}.png`;
  await page.waitForTimeout(350);
  const { violations, accepted } = judge(await check(page, shape), meta.device, meta.orientation);
  await page.screenshot({ path: `${OUT}/${shot}` });
  const c = { ...meta, shot, violations, accepted, errors: [...errors] };
  cells.push(c);
  return c;
}

const summary = (vs: Violation[]) => vs.map((v) => `${v.rule}: ${v.what} — ${v.detail}`);

for (const device of devices) {
  describe(device.name, () => {
    for (const orientation of ORIENTATIONS) {
      const shape = device[orientation];
      for (const theme of themes) {
        for (const screen of SCREENS) {
          it(`${orientation}, ${theme}: ${screen.id}`, async () => {
            const { context, page, errors } = await open(shape, theme);
            try {
              await home(page, shape);
              await screen.go(page);
              const c = await cell(
                page,
                errors,
                { device: device.id, orientation, theme, dir: 'ltr', screen: screen.id },
                shape,
              );
              expect(summary(c.violations)).toEqual([]);
              expect(c.errors).toEqual([]);
            } finally {
              await context.close();
            }
          }, 60_000);
        }
      }
    }
  });
}

// Right to left, on the smallest and the largest device.
for (const device of DEVICES.filter((d) => d.id === 'se' || d.id === 'ipad-pro').filter((d) => !QUICK || d.quick)) {
  describe(`${device.name}, right to left`, () => {
    for (const orientation of ORIENTATIONS) {
      for (const screen of SCREENS.filter((s) =>
        ['budget', 'category', 'accounts', 'account', 'add-transaction'].includes(s.id),
      )) {
        it(`${orientation}: ${screen.id}`, async () => {
          const shape = device[orientation];
          const { context, page, errors } = await open(shape, 'light', 'rtl');
          try {
            await home(page, shape);
            await screen.go(page);
            const c = await cell(
              page,
              errors,
              { device: device.id, orientation, theme: 'light', dir: 'rtl', screen: screen.id },
              shape,
            );
            expect(summary(c.violations)).toEqual([]);
          } finally {
            await context.close();
          }
        }, 60_000);
      }
    }
  });
}

// Turning. iOS sends a resize as the width changes, then orientationchange, then a resize that settles it; on the way
// back to portrait it reports a false 59 px top safe area for about 300 ms (hold-safe-top.ts). This plays that on the
// phones, where it was seen (iPhone 15, a Dynamic Island inset); an iPad has no such inset and none was seen there.
type Sample = { t: number; title: number; dock: number };
async function turn(page: Page, to: Shape, falseTop: boolean) {
  await page.evaluate(() => {
    const w = window as unknown as { __samples: Sample[]; __sampling: boolean };
    w.__samples = [];
    w.__sampling = true;
    const top = (sel: string) => document.querySelector(sel)?.getBoundingClientRect().top ?? Number.NaN;
    const sample = () => w.__samples.push({ t: performance.now(), title: top('.month-picker'), dock: top('.dock') });
    const tick = () => {
      if (!w.__sampling) return;
      sample();
      requestAnimationFrame(tick);
    };
    // Where the bars are before the turn begins: the first frame after it may already have moved them.
    sample();
    requestAnimationFrame(tick);
  });
  // The insets change in the same frame as the size, as on iOS: the page puts them in from its own resize event.
  await page.evaluate(
    (i) => {
      addEventListener(
        'resize',
        () => {
          for (const [k, v] of Object.entries(i))
            document.documentElement.style.setProperty(`--test-sai-${k}`, `${v}px`);
        },
        { once: true },
      );
    },
    falseTop ? { ...to.insets, top: 59 } : to.insets,
  );
  await page.setViewportSize({ width: to.width, height: to.height });
  await page.waitForTimeout(300);
  await setInsets(page, to.insets);
  await page.evaluate(() => {
    dispatchEvent(new Event('orientationchange'));
    dispatchEvent(new Event('resize'));
  });
  await page.waitForTimeout(700);
  return page.evaluate(() => {
    const w = window as unknown as { __samples: Sample[]; __sampling: boolean };
    w.__sampling = false;
    return w.__samples;
  });
}

/** Positions a bar took that were neither where it started nor where it settled: a jump while turning. */
function jumps(samples: Sample[], key: 'title' | 'dock') {
  const values = samples.map((s) => Math.round(s[key])).filter((v) => !Number.isNaN(v));
  if (values.length < 2) return [];
  const first = values[0];
  const last = values[values.length - 1];
  return [...new Set(values.filter((v) => v !== first && v !== last))];
}

const pageScroll = (page: Page) =>
  page.evaluate(() => ({
    window: Math.round(scrollY),
    root: Math.round(document.scrollingElement?.scrollTop ?? 0),
    visual: Math.round(visualViewport?.offsetTop ?? 0),
  }));

/** The category row at the top of the list, just under its sticky bars. */
const topRow = (page: Page) =>
  page.evaluate(() => {
    const s = document.querySelector('.tab-scroller')!.getBoundingClientRect();
    const rows = [...document.querySelectorAll('.budget-page:not(.before):not(.after) .cat-row')];
    const row = rows.find((r) => r.getBoundingClientRect().top >= s.top + 120);
    return row ? ((row as HTMLElement).innerText.split('\n')[0] ?? '').trim() : '';
  });
const rowShown = (page: Page, name: string) =>
  page.evaluate((name) => {
    const row = [...document.querySelectorAll('.budget-page:not(.before):not(.after) .cat-row')].find((r) =>
      (r as HTMLElement).innerText.startsWith(name),
    );
    if (!row) return false;
    const r = row.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight;
  }, name);

for (const device of devices.filter(
  (d) => d.portrait.width !== d.landscape.width || d.portrait.height !== d.landscape.height,
)) {
  describe(`${device.name}, turning`, () => {
    it('mid-scroll on the Budget: the list keeps its place, the page is not left scrolled, the bars hold still, taps land', async () => {
      const { context, page, errors } = await open(device.portrait, 'light');
      const problems: string[] = [];
      try {
        await home(page, device.portrait);
        await scrollBudget(page, 0.4);
        await page.waitForTimeout(200);
        const anchor = await topRow(page);
        for (const [to, falseTop, label] of [
          [device.landscape, false, 'to landscape'],
          [device.portrait, device.kind === 'phone', 'back to portrait'],
        ] as const) {
          const samples = await turn(page, to, falseTop);
          for (const key of ['title', 'dock'] as const) {
            const j = jumps(samples, key);
            if (j.length)
              problems.push(
                `${label}: the ${key === 'title' ? 'month title' : 'tab bar'} passed through ${j.join(', ')} before settling`,
              );
          }
          const scrolled = await pageScroll(page);
          if (scrolled.window || scrolled.root || scrolled.visual)
            problems.push(`${label}: the locked page was left scrolled ${JSON.stringify(scrolled)}`);
          if (anchor && !(await rowShown(page, anchor)))
            problems.push(`${label}: "${anchor}", at the top before the turn, is off screen after it`);
          const vs = judge(
            await check(page, to),
            device.id,
            to === device.portrait ? 'portrait' : 'landscape',
          ).violations.filter((v) => v.rule === 'covered' || v.rule === 'overflow');
          problems.push(...summary(vs).map((s) => `${label}: ${s}`));
        }
        await page.screenshot({ path: `${OUT}/shots/${device.id}-turn-budget.png` });
        cells.push({
          device: device.id,
          orientation: 'portrait',
          theme: 'light',
          dir: 'ltr',
          screen: 'turn: budget mid-scroll',
          shot: `shots/${device.id}-turn-budget.png`,
          violations: problems.map((p) => ({ rule: 'turn', what: 'Budget', detail: p })),
          accepted: [],
          errors: [...errors],
        });
        expect(problems).toEqual([]);
        expect(errors).toEqual([]);
      } finally {
        await context.close();
      }
    }, 60_000);

    for (const [id, opener] of [
      ['category', SCREENS.find((s) => s.id === 'category')!.go],
      ['more-menu', SCREENS.find((s) => s.id === 'more-menu')!.go],
      ['add-transaction', SCREENS.find((s) => s.id === 'add-transaction')!.go],
    ] as const) {
      it(`with ${id} open: it stays whole and usable through a turn and back`, async () => {
        const { context, page, errors } = await open(device.portrait, 'light');
        const problems: string[] = [];
        try {
          await home(page, device.portrait);
          await opener(page);
          await page.waitForTimeout(400);
          for (const [to, falseTop, label] of [
            [device.landscape, false, 'to landscape'],
            [device.portrait, device.kind === 'phone', 'back to portrait'],
          ] as const) {
            await turn(page, to, falseTop);
            const vs = judge(
              await check(page, to),
              device.id,
              to === device.portrait ? 'portrait' : 'landscape',
            ).violations.filter((v) => ['covered', 'overflow', 'safe-area', 'scroll-end'].includes(v.rule));
            problems.push(...summary(vs).map((s) => `${label}: ${s}`));
            const scrolled = await pageScroll(page);
            if (scrolled.window || scrolled.root || scrolled.visual)
              problems.push(`${label}: the locked page was left scrolled ${JSON.stringify(scrolled)}`);
          }
          const shot = `shots/${device.id}-turn-${id}.png`;
          await page.screenshot({ path: `${OUT}/${shot}` });
          cells.push({
            device: device.id,
            orientation: 'portrait',
            theme: 'light',
            dir: 'ltr',
            screen: `turn: ${id}`,
            shot,
            violations: problems.map((p) => ({ rule: 'turn', what: id, detail: p })),
            accepted: [],
            errors: [...errors],
          });
          expect(problems).toEqual([]);
          expect(errors).toEqual([]);
        } finally {
          await context.close();
        }
      }, 60_000);
    }
  });
}

function contactSheet(all: Cell[]) {
  const esc = (s: string) =>
    s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
  const failing = all.filter((c) => c.violations.length || c.errors.length).length;
  const byRule = new Map<string, number>();
  for (const c of all) for (const v of c.violations) byRule.set(v.rule, (byRule.get(v.rule) ?? 0) + 1);
  const groups = new Map<string, Cell[]>();
  for (const c of all) groups.set(c.screen, [...(groups.get(c.screen) ?? []), c]);
  const card = (c: Cell) => {
    const bad = c.violations.length + c.errors.length;
    const list = [
      ...c.violations.map((v) => `<li><b>${esc(v.rule)}</b> ${esc(v.what)} — ${esc(v.detail)}</li>`),
      ...c.errors.map((e) => `<li><b>error</b> ${esc(e)}</li>`),
      ...c.accepted.map(
        (v) =>
          `<li class="accepted"><b>accepted: ${esc(v.rule)}</b> ${esc(v.what)} — ${esc(v.detail)}. <i>${esc(v.reason)}</i></li>`,
      ),
    ].join('');
    return `<figure class="${bad ? 'bad' : 'ok'}"><a href="${c.shot}"><img loading="lazy" src="${c.shot}" alt=""></a><figcaption>${esc(c.device)} · ${c.orientation} · ${c.theme}${c.dir === 'rtl' ? ' · rtl' : ''} <span>${bad ? `${bad} issue${bad > 1 ? 's' : ''}` : 'ok'}</span></figcaption>${list ? `<details><summary>issues</summary><ul>${list}</ul></details>` : ''}</figure>`;
  };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Phone view: every size</title><style>
body{font:14px/1.4 -apple-system,system-ui,sans-serif;margin:24px;color:#222;background:#f6f6f4}
h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 8px}p{margin:0 0 12px;color:#555}
.row{display:flex;gap:12px;overflow-x:auto;align-items:flex-start;padding-bottom:8px}
figure{margin:0;flex:none;width:200px;background:#fff;border:1px solid #ddd;border-radius:8px;padding:6px}
figure.bad{border-color:#d33;box-shadow:0 0 0 1px #d33}
img{width:100%;max-height:360px;object-fit:contain;object-position:top;display:block;background:#eee}
figcaption{font-size:12px;margin-top:4px;display:flex;justify-content:space-between;gap:4px}
figure.bad span{color:#c00;font-weight:600}figure.ok span{color:#280}
details{font-size:11px}.accepted{color:#777}ul{padding-left:14px;margin:4px 0}li{margin-bottom:3px;word-break:break-word}
</style></head><body><h1>Phone view: every size</h1><p>${all.length} cells, ${failing} with issues, ${all.filter((c) => c.accepted.length).length} with accepted findings.${byRule.size ? ` ${[...byRule].map(([r, n]) => `${esc(r)} ${n}`).join(' · ')}.` : ''} Generated ${new Date().toISOString()}.</p>
${[...groups].map(([screen, cs]) => `<h2>${esc(screen)}</h2><div class="row">${cs.map(card).join('')}</div>`).join('\n')}
</body></html>`;
}
