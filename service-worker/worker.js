// The offline worker. It keeps the app available with no signal, so a transaction can be entered anywhere.
// build/service-worker.ts fills in the placeholders for each build: the cache name (a hash of the build's files), the desktop's pages and
// the files to keep (every file the build emits, so the first visit's bundles are kept too).
// Dropbox requests are cross-origin, so they always go to the network.
const CACHE = '__CACHE__';
const PRECACHE = __PRECACHE__;
// The desktop's pages' first path segments (src/desktop/model/routes.ts): /budget, /accounts/…
const DESKTOP_PAGES = __DESKTOP_PAGES__;
// The cache that records which build was active before this one, so the previous release's files are kept for one
// activation after a deploy. A bad deploy then still has a last-good release to fall back to.
const ACTIVE = 'dollar-duty-active';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
  // No skipWaiting() here: the new worker waits until every page of the old build is closed, or until the person taps
  // Reopen on the "Update ready" notice.
});

// Reopen (src/views/update.ts): take over now. The page reloads once this worker is active.
self.addEventListener('message', (event) => {
  if (event.data === 'take-over') self.skipWaiting();
});

// Once the new build is cached, the previous build's cache is kept for one activation; anything older goes, the
// caches of the app's name before Dollar Duty (budget4-*) among them.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const active = await caches.open(ACTIVE);
      const held = await active.match('active');
      const previous = held ? await held.text() : null;
      await active.put('active', new Response(CACHE));
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE && k !== previous && k !== ACTIVE).map((k) => caches.delete(k)));
    })(),
  );
  // No clients.claim(): a page no worker controls stays so until it reloads.
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(respond(event.request));
});

async function respond(request) {
  const cache = await caches.open(CACHE);
  // Built files are named by their content, so a cached copy is never out of date. A page is fetched fresh when
  // possible, so an update shows up as soon as the phone is online.
  if (request.mode !== 'navigate') {
    // Then the previous build's cache: after a Reopen in one tab, another still runs that build and may ask for a file
    // of it that the site no longer has.
    const hit = (await cache.match(request)) || (await caches.match(request));
    if (hit) return hit;
  }
  try {
    const response = await fetch(request);
    // The site answers any missing path with the page and 200 (wrangler.jsonc), so a file an older build asks for and
    // this one removed comes back as HTML. Keeping that would serve the page as that file for as long as the cache lives.
    const page = request.mode !== 'navigate' && /^text\/html/.test(response.headers.get('content-type') ?? '');
    if (response.ok && !page) cache.put(request, response.clone());
    return response;
  } catch {
    // The desktop view's pages fall back to the desktop page kept; every other page to the phone's.
    const { pathname: path } = new URL(request.url);
    // The demo's pages are the same under /demo (/demo/budget); /demo alone is the phone's demo.
    const parts = path.split('/');
    const desktop = DESKTOP_PAGES.includes(parts[1] === 'demo' ? parts[2] : parts[1]) || path.startsWith('/desktop/');
    const page = request.mode === 'navigate' ? await cache.match(desktop ? './desktop/' : './') : undefined;
    return (await cache.match(request)) || page || Response.error();
  }
}
