// What the Worker answers (worker/index.ts), both views on one origin, over a fake asset store that says
// which file it was asked for. And wrangler.jsonc runs the Worker first on exactly the paths it answers.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DESKTOP_PAGES } from '../../src/desktop/model/routes';
import { route } from '../../worker/index';

/** The asset store: answers with the path it was asked for. */
const assets = { fetch: async (r: Request) => new Response(new URL(r.url).pathname) };

/** What `url` gets: "asset <path>" for a file, "→ <status> <location>" for a redirect. */
async function answer(url: string, navigate = true): Promise<string> {
  const r = await route(new Request(url, { headers: navigate ? { 'Sec-Fetch-Mode': 'navigate' } : {} }), assets);
  if (r.status >= 300 && r.status < 400) return `→ ${r.status} ${r.headers.get('Location')}`;
  return `asset ${await r.text()}`;
}

describe('the site, both views on one origin', () => {
  it("serves the desktop's page at each of its pages, query and all", async () => {
    for (const path of [
      '/budget',
      '/accounts',
      '/accounts/A1',
      '/reports',
      '/schedules',
      '/payees',
      '/settings',
      '/accounts?q=Rent&from=2026-10&to=2026-10',
      '/budget?code=abc',
    ]) {
      expect(await answer(`https://dollarduty.org${path}`)).toBe('asset /desktop/');
    }
  });

  it("serves the phone's app at /, which is the landing page signed out, and each view's manifest as its own file", async () => {
    expect(await answer('https://dollarduty.org/')).toBe('asset /');
    expect(await answer('https://dollarduty.org/', false)).toBe('asset /');
    expect(await answer('https://dollarduty.org/?code=abc')).toBe('asset /');
    // index.html's inline script picks which one the page links (test/shell/view-choice.test.ts).
    expect(await answer('https://dollarduty.org/manifest.webmanifest', false)).toBe('asset /manifest.webmanifest');
    expect(await answer('https://dollarduty.org/desktop/manifest.webmanifest', false)).toBe(
      'asset /desktop/manifest.webmanifest',
    );
  });

  it('moves a page opened at the old /desktop/ to /budget, but gives the offline worker the page itself', async () => {
    expect(await answer('https://dollarduty.org/desktop/')).toBe('→ 301 https://dollarduty.org/budget');
    expect(await answer('https://dollarduty.org/desktop/?demo')).toBe('→ 301 https://dollarduty.org/budget?demo');
    expect(await answer('https://dollarduty.org/desktop/', false)).toBe('asset /desktop/');
  });

  it('serves the privacy page at /privacy and /privacy/', async () => {
    expect(await answer('https://dollarduty.org/privacy')).toBe('asset /privacy');
    expect(await answer('https://dollarduty.org/privacy/', true)).toBe('asset /privacy');
    expect(await answer('https://dollarduty.org/privacy', false)).toBe('asset /privacy');
  });

  it('leaves every other file alone', async () => {
    expect(await answer('https://dollarduty.org/assets/index-1a.js', false)).toBe('asset /assets/index-1a.js');
    expect(await answer('https://dollarduty.org/budgets')).toBe('asset /budgets');
  });

  it('answers a local server (wrangler dev) the same', async () => {
    expect(await answer('http://localhost:8787/')).toBe('asset /');
    expect(await answer('http://localhost:8787/budget')).toBe('asset /desktop/');
    expect(await answer('http://localhost:8787/manifest.webmanifest', false)).toBe('asset /manifest.webmanifest');
    expect(await answer('http://localhost:8787/demo')).toBe('asset /');
    expect(await answer('http://localhost:8787/demo/budget')).toBe('asset /desktop/');
  });
});

describe('the demo, under /demo', () => {
  it("serves the phone's demo at /demo and the desktop's at the desktop's pages under /demo", async () => {
    // A computer at /demo is moved on to /demo/budget by index.html's inline script, which knows the device.
    expect(await answer('https://dollarduty.org/demo')).toBe('asset /');
    expect(await answer('https://dollarduty.org/demo?rows=100')).toBe('asset /');
    expect(await answer('https://dollarduty.org/demo/')).toBe('→ 301 https://dollarduty.org/demo');
    expect(await answer('https://dollarduty.org/demo/', false)).toBe('asset /');
    expect(await answer('https://dollarduty.org/demo/budget')).toBe('asset /desktop/');
    expect(await answer('https://dollarduty.org/demo/accounts/A1?q=x')).toBe('asset /desktop/');
  });

  it("moves the phone's old demo address to /demo", async () => {
    expect(await answer('https://dollarduty.org/?demo')).toBe('→ 301 https://dollarduty.org/demo');
    expect(await answer('https://dollarduty.org/?demo&rows=100')).toBe('→ 301 https://dollarduty.org/demo?rows=100');
  });
});

describe('the old demo host', () => {
  it('sends every link on the old demo host to the same page under /demo', async () => {
    expect(await answer('https://demo.dollarduty.org/')).toBe('→ 301 https://dollarduty.org/demo/budget');
    expect(await answer('https://demo.dollarduty.org/budget')).toBe('→ 301 https://dollarduty.org/demo/budget');
    expect(await answer('https://demo.dollarduty.org/accounts/x?q=a')).toBe(
      '→ 301 https://dollarduty.org/demo/accounts/x?q=a',
    );
    expect(await answer('https://demo.dollarduty.org/manifest.webmanifest', false)).toBe(
      '→ 301 https://dollarduty.org/demo/budget',
    );
  });
});

describe('wrangler.jsonc', () => {
  // JSONC: drop the comments (none of its strings hold "//").
  const config = JSON.parse(
    readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\/\/[^"\n]*$/gm, ''),
  ) as {
    workers_dev: boolean;
    routes: { pattern: string; custom_domain: boolean }[];
    assets: { run_worker_first: string[] };
  };

  it('runs the Worker first on every path it answers', () => {
    const first = config.assets.run_worker_first;
    for (const path of ['/feedback', '/', '/privacy', '/privacy/', '/desktop', '/desktop/', '/demo', '/demo/*'])
      expect(first).toContain(path);
    // Each manifest is a plain file now: the page picks which it links.
    expect(first).not.toContain('/manifest.webmanifest');
    for (const page of DESKTOP_PAGES) {
      expect(first).toContain(`/${page}`);
      expect(first).toContain(`/${page}/*`);
    }
  });

  it('serves the site and the old demo host that sends its links on, and not the workers.dev URL', () => {
    expect(config.workers_dev).toBe(false);
    expect(config.routes.map((r) => r.pattern).sort()).toEqual(['demo.dollarduty.org', 'dollarduty.org']);
  });
});
