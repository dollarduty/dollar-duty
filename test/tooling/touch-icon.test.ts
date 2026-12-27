// iOS 27 cannot fetch the Home Screen icon by its address (build/touch-icon.ts), so the pages as served carry the picture.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { expect, it } from 'vitest';

const root = fileURLToPath(new URL('../..', import.meta.url));

it('serves both pages with the Home Screen icons in them, not linked', async () => {
  const server = await createServer({
    root,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    for (const page of ['index.html', 'desktop/index.html']) {
      const html = await server.transformIndexHtml(`/${page}`, readFileSync(`${root}/${page}`, 'utf8'));
      const pictures = [...html.matchAll(/<link rel="apple-touch-icon"[^>]*href="([^"]*)"/g)].map(([, href]) => href);
      expect(pictures.length, page).toBeGreaterThan(0);
      const files = ['apple-touch-icon.png', 'apple-touch-icon-dark.png'].map((file) =>
        readFileSync(`${root}/public/${file}`),
      );
      expect(
        pictures.map((href) => files.findIndex((file) => href === `data:image/png;base64,${file.toString('base64')}`)),
        page,
      ).toEqual([0, 1]);
    }
  } finally {
    await server.close();
  }
}, 30_000);
