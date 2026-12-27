// The site's Worker. Everything is a static asset served by Cloudflare, except POST /feedback, which stores what the
// person wrote in D1 (worker/migrations), and the few paths that are not a file (src/engine/prefs/site.ts):
// the desktop's pages, the demo's front page, and the old demo host. wrangler.jsonc's run_worker_first lists them.
import { isDesktopPath } from '../src/desktop/model/routes';
import { cliSignInReturn, DEMO_PATH, HOST, OLD_DEMO_HOST, SIGN_IN_RETURN } from '../src/engine/prefs/site';
import { FEEDBACK_PATH, readFeedback } from '../src/feedback/message';

/** The parts of the Cloudflare bindings this Worker uses; typed here rather than pulling in the full workers types. */
export interface D1 {
  prepare(sql: string): { bind(...values: unknown[]): { run(): Promise<{ meta: { changes: number } }> } };
}
export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Missing until the database is created and bound in wrangler.jsonc. */
  FEEDBACK?: D1;
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname === FEEDBACK_PATH) return storeFeedback(request, env.FEEDBACK);
    return route(request, env.ASSETS);
  },
};

/** The desktop's one page, as the desktop build writes it (dist/desktop/index.html, served at /desktop/). */
const DESKTOP_PAGE = '/desktop/';

const redirect = (to: string | URL, status: 301 | 302) =>
  new Response(null, { status, headers: { Location: String(to) } });

/**
 * What a request is answered with (src/engine/prefs/site.ts). Both views share one origin:
 * - the desktop's pages (/budget, /accounts/…) are the desktop's page; the phone's app is the page at /, as Cloudflare
 *   serves it (index.html's inline script moves a signed-in computer on to /budget, and links the view's manifest);
 * - /demo is the phone's demo (the same page); /demo/ moves to /demo, as the page names its files relative to its own
 *   address; the desktop's demo is its pages under /demo;
 * - the phone's old demo address (/?demo) moves to /demo;
 * - every link on the old demo host (demo.dollarduty.org) goes to the same page under /demo here;
 * - Dropbox sending the command line's sign-in back to / goes on to the command line on this computer (cliSignInReturn);
 * - a page opened at /desktop/ (the old address) moves to /budget. Only a page: the offline worker keeps /desktop/
 *   as the desktop's page (service-worker/worker.js), and must not be answered with a redirect.
 * Anything else is the asset at that path, as Cloudflare serves it.
 */
export function route(request: Request, assets: Env['ASSETS']): Promise<Response> {
  const url = new URL(request.url);
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  const asset = (pathname: string) => {
    const at = new URL(url);
    at.pathname = pathname;
    at.search = '';
    return assets.fetch(new Request(at, request));
  };
  if (host === OLD_DEMO_HOST) {
    const page = isDesktopPath(path) ? path : '/budget';
    return Promise.resolve(redirect(`https://${HOST}${DEMO_PATH}${page}${url.search}`, 301));
  }
  // A navigation is what the address bar or a link asks for; the offline worker's precache fetches the page itself, which
  // must get the page, not a redirect (a redirected response is refused as a page offline).
  const navigate = request.headers.get('Sec-Fetch-Mode') === 'navigate';
  if (path === SIGN_IN_RETURN) {
    const cli = cliSignInReturn(url);
    if (cli) return Promise.resolve(redirect(cli, 302));
  }
  if (isDesktopPath(path)) return asset(DESKTOP_PAGE);
  // A page's file is asked for without .html: Cloudflare answers the .html name with a redirect to this very path.
  if (path === '/privacy' || path === '/privacy/') return asset('/privacy');
  // The AI assistants page there once was; the home page's setup prompt took its place. The npm package's older versions link to it.
  if (path === '/agents' || path === '/agents/') return Promise.resolve(redirect(new URL('/', url), 301));
  // The docs (docs.html) are one page that draws the one its address names; both views' Help opens them.
  if (path === '/docs' || path.startsWith('/docs/')) return asset('/docs');
  // Their old address. The browser keeps what follows its #, which the docs read as the page (ui/landing/docs-pages.tsx).
  if (path === '/help' || path === '/help/') return Promise.resolve(redirect(new URL('/docs', url), 301));
  if (path === DEMO_PATH) return asset('/');
  if (path === `${DEMO_PATH}/`)
    return navigate ? Promise.resolve(redirect(new URL(`${DEMO_PATH}${url.search}`, url), 301)) : asset('/');
  if (path === '/' && url.searchParams.has('demo')) {
    const rest = new URLSearchParams(url.search);
    rest.delete('demo');
    return Promise.resolve(redirect(new URL(`${DEMO_PATH}${rest.size ? `?${rest}` : ''}`, url), 301));
  }
  if ((path === '/desktop' || path === '/desktop/') && navigate)
    return Promise.resolve(redirect(new URL(`/budget${url.search}`, url), 301));
  return assets.fetch(request);
}

/** The most feedback stored in an hour, and the longest body read: a flood stops here, well inside Cloudflare's free plan. */
const HOURLY = 60;
const MAX_BODY = 32_000;

/** The request's body, or null once it passes `most` bytes: counted as it arrives, since the size a sender states may be missing. */
async function textUpTo(request: Request, most: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > most) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export async function storeFeedback(request: Request, db: D1 | undefined): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (!db) return new Response('Feedback is not set up yet.', { status: 503 });
  const body = await textUpTo(request, MAX_BODY);
  if (body === null) return new Response('That is too long.', { status: 413 });
  const feedback = readFeedback(parsed(body));
  if (!feedback) return new Response('That is not feedback this site takes.', { status: 400 });
  const now = Date.now();
  // The limit is on everyone together: telling senders apart would mean keeping their addresses, which the privacy page
  // says this site never does.
  const stored = await db
    .prepare(
      'INSERT INTO feedback (at, text, version, git_commit, built, device, home_screen, context) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM feedback WHERE at > ?) < ?',
    )
    .bind(
      new Date(now).toISOString(),
      feedback.text,
      feedback.version,
      feedback.commit,
      feedback.built,
      feedback.device,
      feedback.homeScreen ? 1 : 0,
      feedback.context ? JSON.stringify(feedback.context) : null,
      new Date(now - 3_600_000).toISOString(),
      HOURLY,
    )
    .run();
  if (stored.meta.changes === 0)
    return new Response('Too much feedback at once. Try again later.', {
      status: 429,
      headers: { 'Retry-After': '3600' },
    });
  return new Response(null, { status: 204 });
}
