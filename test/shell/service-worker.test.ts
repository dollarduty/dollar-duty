// The offline worker (service-worker/worker.js), run in a fake worker scope: its fetch handler against a fake cache and
// network. Cloudflare answers any missing path with index.html and 200 (wrangler.jsonc, not_found_handling), so a page
// from the previous build that asks for an asset the new build removed is answered with HTML.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { DESKTOP_PAGES } from '../../src/desktop/model/routes';

const ORIGIN = 'https://dollar-duty.example';

interface FakeRequest {
  url: string;
  method: string;
  mode: string;
}

/** Loads the worker with `network` answering every fetch; returns its fetch handler and what it put in the cache. */
function loadWorker(network: (request: FakeRequest) => Response) {
  const stored = new Map<string, Response>();
  /** The previous build's cache. */
  const previous = new Map<string, Response>();
  const key = (r: FakeRequest | string) => new URL(typeof r === 'string' ? r : r.url, `${ORIGIN}/`).href;
  const cache = {
    match: async (r: FakeRequest | string) => stored.get(key(r))?.clone(),
    put: async (r: FakeRequest, response: Response) => void stored.set(key(r), response),
    addAll: async () => {},
  };
  const listeners = new Map<string, (event: unknown) => void>();
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  };
  const source = readFileSync(new URL('../../service-worker/worker.js', import.meta.url), 'utf8')
    .replace("'__CACHE__'", "'dollar-duty-test'")
    .replace('__PRECACHE__', '[]')
    .replace('__DESKTOP_PAGES__', JSON.stringify(DESKTOP_PAGES));
  runInNewContext(source, {
    self,
    caches: {
      open: async () => cache,
      match: async (r: FakeRequest) => previous.get(key(r))?.clone(),
      keys: async () => [],
      delete: async () => true,
    },
    fetch: async (r: FakeRequest) => network(r),
    URL,
    Response,
  });
  const onFetch = listeners.get('fetch')!;
  async function get(path: string, mode: string) {
    const request = { url: `${ORIGIN}${path}`, method: 'GET', mode };
    let answer: Promise<Response> | undefined;
    onFetch({
      request,
      respondWith: (p: Promise<Response>) => {
        answer = p;
      },
    });
    return answer;
  }
  return {
    get,
    seedPrevious: (path: string, r: Response) => void previous.set(`${ORIGIN}${path}`, r),
    cached: (path: string) => stored.has(`${ORIGIN}${path}`),
    seed: (path: string, r: Response) => void stored.set(`${ORIGIN}${path}`, r),
  };
}

const html = () =>
  new Response('<!doctype html><title>Dollar Duty</title>', {
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });

it("doesn't keep the HTML page as a script the new build removed", async () => {
  const worker = loadWorker(html);
  await worker.get('/assets/gone-1a2b3c.js', 'cors');
  expect(worker.cached('/assets/gone-1a2b3c.js')).toBe(false);
});

// Reopen in one tab lets the new worker in for every tab; one still on the old build loads its pages on demand.
it("serves a tab of the previous build that build's own files", async () => {
  const worker = loadWorker(html);
  worker.seedPrevious(
    '/assets/reports-old.js',
    new Response('old', { headers: { 'content-type': 'text/javascript' } }),
  );
  expect(await (await worker.get('/assets/reports-old.js', 'cors'))!.text()).toBe('old');
});

it('keeps an asset that is what was asked for', async () => {
  const worker = loadWorker(() => new Response('export {}', { headers: { 'content-type': 'text/javascript' } }));
  await worker.get('/assets/app-1a2b3c.js', 'cors');
  expect(worker.cached('/assets/app-1a2b3c.js')).toBe(true);
});

it('keeps the page a navigation fetched', async () => {
  const worker = loadWorker(html);
  await worker.get('/', 'navigate');
  expect(worker.cached('/')).toBe(true);
});

// The demo opened offline for the first time reads its budget from these: left out, it stalled on "Still reading".
it("precaches the demo budget's files, so the demo opens offline", async () => {
  const { serviceWorker } = await import('../../build/service-worker');
  const demo = '/repo/src/adapters/browser/demo-budget/data1~D830554C/devices/A.ydevice?raw';
  const bundle = {
    'assets/index-1a2b.js': { type: 'chunk', code: 'app', facadeModuleId: '/repo/src/main.tsx' },
    'assets/A-3c4d.js': { type: 'chunk', code: 'demo', facadeModuleId: demo },
  };
  let sw = '';
  const plugin = serviceWorker() as unknown as {
    generateBundle(this: unknown, options: unknown, bundle: unknown): void;
  };
  const emitFile = (f: { source: string }) => {
    sw = f.source;
  };
  plugin.generateBundle.call({ emitFile }, {}, bundle);
  expect(sw).toContain('"./assets/index-1a2b.js"');
  expect(sw).toContain('"./assets/A-3c4d.js"');
});

/** Loads the worker with its install and activate listeners, over fake caches that record what they were asked to do. */
function loadLifecycle(seed: Record<string, Record<string, string>> = {}) {
  const stores = new Map<string, Map<string, string>>();
  for (const [name, entries] of Object.entries(seed)) stores.set(name, new Map(Object.entries(entries)));
  let skipWaitingCalls = 0;
  let claimCalls = 0;
  const listeners = new Map<string, (event: unknown) => void>();
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
    skipWaiting: () => {
      skipWaitingCalls += 1;
    },
    clients: {
      claim: async () => {
        claimCalls += 1;
      },
    },
  };
  const cacheFor = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      addAll: async (items: string[]) => {
        for (const item of items) store.set(item, item);
      },
      match: async (r: string) => (store.has(r) ? new Response(store.get(r)) : undefined),
      put: async (r: string, resp: Response) => void store.set(r, await resp.text()),
    };
  };
  const source = readFileSync(new URL('../../service-worker/worker.js', import.meta.url), 'utf8')
    .replace("'__CACHE__'", "'dollar-duty-new'")
    .replace('__PRECACHE__', '[]')
    .replace('__DESKTOP_PAGES__', JSON.stringify(DESKTOP_PAGES));
  runInNewContext(source, {
    self,
    caches: {
      open: async (name: string) => cacheFor(name),
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    fetch: async () => new Response(''),
    URL,
    Response,
  });
  const drive = (type: string, data?: unknown) => {
    const listener = listeners.get(type)!;
    let task: Promise<unknown> = Promise.resolve();
    listener({
      data,
      waitUntil: (p: Promise<unknown>) => {
        task = p;
      },
    });
    return task;
  };
  return {
    install: () => drive('install'),
    activate: () => drive('activate'),
    message: (data: unknown) => drive('message', data),
    names: () => [...stores.keys()].sort(),
    value: (name: string, key: string) => stores.get(name)?.get(key),
    skipWaitingCalls: () => skipWaitingCalls,
    claimCalls: () => claimCalls,
  };
}

it('a new build waits for the next launch and keeps the previous cache for one activation', async () => {
  const worker = loadLifecycle({
    'dollar-duty-old': {},
    'dollar-duty-older': {},
    'dollar-duty-active': { active: 'dollar-duty-old' },
  });
  await worker.install();
  expect(worker.skipWaitingCalls()).toBe(0);
  await worker.activate();
  expect(worker.claimCalls()).toBe(0);
  // The previous build is kept for one activation; anything older than it goes.
  expect(worker.names()).toEqual(['dollar-duty-active', 'dollar-duty-new', 'dollar-duty-old']);
  expect(worker.value('dollar-duty-active', 'active')).toBe('dollar-duty-new');
});

it('takes over when Reopen asks, and only then', async () => {
  const worker = loadLifecycle();
  await worker.install();
  await worker.message('something else');
  expect(worker.skipWaitingCalls()).toBe(0);
  await worker.message('take-over');
  expect(worker.skipWaitingCalls()).toBe(1);
});

it("the first Dollar Duty build deletes the caches of the app's earlier name", async () => {
  const worker = loadLifecycle({
    'budget4-0123456789abcdef': {},
    'budget4-active': { active: 'budget4-0123456789abcdef' },
  });
  await worker.install();
  await worker.activate();
  expect(worker.names()).toEqual(['dollar-duty-active', 'dollar-duty-new']);
});

it('offline, a desktop page opens the desktop view kept, not the phone page', async () => {
  const worker = loadWorker(() => {
    throw new TypeError('offline');
  });
  worker.seed('/', new Response('phone', { headers: { 'content-type': 'text/html' } }));
  worker.seed('/desktop/', new Response('desktop', { headers: { 'content-type': 'text/html' } }));
  expect(await (await worker.get('/desktop/', 'navigate'))?.text()).toBe('desktop');
  expect(await (await worker.get('/desktop/?demo', 'navigate'))?.text()).toBe('desktop');
  // The desktop's own pages, with and without a query.
  expect(await (await worker.get('/budget', 'navigate'))?.text()).toBe('desktop');
  expect(await (await worker.get('/accounts/A1?q=x', 'navigate'))?.text()).toBe('desktop');
  expect(await (await worker.get('/reports?demo', 'navigate'))?.text()).toBe('desktop');
  expect(await (await worker.get('/?demo', 'navigate'))?.text()).toBe('phone');
  // A path that only starts like a desktop page is the phone's.
  expect(await (await worker.get('/budgets', 'navigate'))?.text()).toBe('phone');
});

it("one worker keeps both views: the desktop's page and bundles beside the phone's and the demo's, without the maps", async () => {
  const { serviceWorker } = await import('../../build/service-worker');
  const bundle = {
    'index.html': { type: 'asset', source: '<html>' },
    'desktop/index.html': { type: 'asset', source: '<html>' },
    'assets/index-1a2b.js': { type: 'chunk', code: 'phone', facadeModuleId: '/repo/src/main.tsx' },
    'assets/index-9z.js': { type: 'chunk', code: 'desktop', facadeModuleId: '/repo/src/desktop/main.tsx' },
    'assets/index-9z.js.map': { type: 'asset', source: '{}' },
    'assets/A-3c4d.js': { type: 'chunk', code: 'demo', facadeModuleId: '/repo/src/adapters/browser/demo-budget/x' },
  };
  let sw = '';
  const plugin = serviceWorker() as unknown as {
    generateBundle(this: unknown, options: unknown, bundle: unknown): void;
  };
  plugin.generateBundle.call({ emitFile: (f: { source: string }) => (sw = f.source) }, {}, bundle);
  for (const kept of ['./', './desktop/', './assets/index-1a2b.js', './assets/index-9z.js'])
    expect(sw).toContain(`"${kept}"`);
  expect(sw).not.toContain('.map"');
  expect(sw).toContain('"./assets/A-3c4d.js"');
});
