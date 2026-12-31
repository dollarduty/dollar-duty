import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { isDesktopPath } from './src/desktop/model/routes';
import { demoDropbox } from './build/demo-dropbox';
import { firstPaintValues } from './build/first-paint';
import { releaseKey } from './build/release-key';
import { serviceWorker } from './build/service-worker';
import { serverWords } from './build/server-words';
import { touchIcons } from './build/touch-icon';

// One app, one build, one dev server: the phone's page (index.html, src/main.tsx) at / and the desktop's
// (desktop/index.html, src/desktop/main.tsx) at its own paths (/budget, /accounts/…; src/desktop/model/routes.ts).

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
// The site's version is its release day; the npm package has a number of its own (npm/package.json).
const { version } = JSON.parse(readFileSync(here('./package.json'), 'utf8')) as { version: string };
let commit = process.env.APP_COMMIT ?? 'unknown';
try {
  commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
    .toString()
    .trim();
} catch {}

// Relative paths by default, so the phone's build works from any folder on any web server.
const BASE = process.env.BASE_PATH ?? './';
// The desktop and the docs are served at deep paths (/accounts/<id>), so they link their files from the site's root.
const ROOT_BASE = process.env.BASE_PATH ?? '/';
const DESKTOP_PAGE = 'desktop/index.html';
const ROOTED = [DESKTOP_PAGE, 'docs.html'];

/** Serves the desktop's one page at each of its paths, and its manifest, as a host of the built app must. */
function desktopPages(): Plugin {
  const manifest = here('./src/desktop/manifest.webmanifest');
  const route = (
    req: { url?: string },
    res: { setHeader(k: string, v: string): void; end(b: Buffer): void },
    next: () => void,
  ) => {
    const [path, query] = (req.url ?? '').split('?');
    const ask = query === undefined ? '' : `?${query}`;
    if (isDesktopPath(path)) req.url = `/${DESKTOP_PAGE}${ask}`;
    else if (/^\/(privacy\/?|docs(\/.*)?)$/.test(path)) req.url = `/${path.split('/')[1]}.html${ask}`;
    else if (path === '/desktop/manifest.webmanifest') {
      res.setHeader('Content-Type', 'application/manifest+json');
      return res.end(readFileSync(manifest));
    }
    next();
  };
  return {
    name: 'desktop-pages',
    configureServer: (server) => void server.middlewares.use(route),
    configurePreviewServer: (server) => void server.middlewares.use(route),
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'desktop/manifest.webmanifest',
        source: readFileSync(manifest, 'utf8'),
      });
    },
  };
}

export default defineConfig({
  base: BASE,
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_COMMIT__: JSON.stringify(commit),
    __APP_BUILT__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  plugins: [
    releaseKey(),
    desktopPages(),
    demoDropbox(),
    serverWords(),
    react(),
    firstPaintValues(),
    touchIcons(),
    serviceWorker(),
  ],
  experimental: {
    renderBuiltUrl: (filename: string, { hostId, hostType }: { hostId: string; hostType: string }) =>
      hostType === 'html' && ROOTED.some((page) => hostId.replaceAll('\\', '/').endsWith(page))
        ? `${ROOT_BASE}${filename}`
        : undefined,
  },
  build: {
    sourcemap: true,
    rollupOptions: {
      input: {
        index: here('./index.html'),
        desktop: here(`./${DESKTOP_PAGE}`),
        privacy: here('./privacy.html'),
        docs: here('./docs.html'),
      },
      output: {
        // React changes less often than the app, so both pages share it, cached apart; react-aria is the desktop's alone.
        manualChunks: (id: string) =>
          /node_modules\/(react|react-dom|scheduler)\//.test(id)
            ? 'react'
            : /node_modules\/(react-aria|react-aria-components|react-stately|@react-aria|@react-stately|@react-types|@internationalized)\//.test(
                  id,
                )
              ? 'react-aria'
              : undefined,
      },
    },
  },
});
