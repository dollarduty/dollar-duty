// One dev server (`npm run dev`, vite.config.ts) for both views, on one port: the phone's page at / and the desktop's at
// its own paths (/budget, /accounts/…, /demo/budget) and at /desktop/, as the Worker serves them, plus the desktop's
// manifest. Both are React now, so the desktop runs on the real React the phone does, not on a stand-in.
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';

let server: ViteDevServer;
let base = '';

beforeAll(async () => {
  server = await createServer({
    configFile: 'vite.config.ts',
    server: { port: 0, host: '127.0.0.1' },
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await server.listen();
  base = `http://127.0.0.1:${(server.httpServer?.address() as { port: number } | undefined)?.port}`;
}, 60_000);

afterAll(async () => {
  await server?.close();
});

it.each([
  '/desktop/',
  '/desktop/?demo',
  '/desktop/index.html',
  '/budget',
  '/accounts/A1?demo',
  '/demo/budget?demo=local',
])('serves the desktop page at %s', async (path) => {
  const response = await fetch(base + path);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('/src/desktop/main.tsx');
  expect(html).not.toContain('/src/main.tsx');
});

it.each(['/', '/?demo', '/demo', '/budgets'])('serves the phone page at %s', async (path) => {
  const response = await fetch(base + path);
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain('/src/main.tsx');
  expect(html).not.toContain('/src/desktop/main.tsx');
});

it("serves the desktop's manifest", async () => {
  const response = await fetch(`${base}/desktop/manifest.webmanifest`);
  expect(response.headers.get('content-type')).toContain('application/manifest+json');
  expect(JSON.parse(await response.text())).toHaveProperty('name');
});

it("compiles both views' JSX for React", async () => {
  for (const file of ['/src/main.tsx', '/src/desktop/main.tsx', '/src/ui/kit/form-parts.tsx']) {
    const code = await (await fetch(base + file)).text();
    expect(code, file).toMatch(/react[_/]jsx-dev-runtime/);
    expect(code, file).not.toContain('preact');
  }
});
