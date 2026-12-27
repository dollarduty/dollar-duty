// Where each view lives. Both views share one origin, on every host: the site (dollarduty.org), a local
// server and a preview alike. So one browser is one Dropbox sign-in and one YNAB device, whichever view it shows, and
// going from one view to the other is a page on the same site, with nothing to sign in to again.
//
//   /                  the phone's app; signed out, the landing page (a signed-in device that gets the desktop moves on
//                      to /budget, index.html's inline script)
//   /budget, /accounts/…, /reports, /schedules, /payees, /settings   the desktop (src/desktop/model/routes.ts)
//   /demo              the phone's demo;  /demo/budget  the desktop's demo
//
// The demo runs on an in-memory sample budget (src/adapters/browser/demo.ts) and never reads or writes this origin's
// budget, so it shares the origin safely. One old host only sends its links on here (worker/index.ts): the old demo
// host (demo.dollarduty.org).
//
// Pure, with no import.meta, so the Worker (worker/index.ts) and the build read the same table.

import type { View } from './view';

/** Where each view lives: its app and its demo, as paths on this origin. */
export interface Site {
  phone: { app: string; demo: string };
  desktop: { app: string; demo: string };
}

/** The site's one host. */
export const HOST = 'dollarduty.org';
/** The old demo host: the Worker sends each of its links on to the same page under /demo here. */
export const OLD_DEMO_HOST = `demo.${HOST}`;

/** The demo's path, before the view's own: /demo is the phone's demo, /demo/budget the desktop's. */
export const DEMO_PATH = '/demo';

/** Whether `pathname` is in the demo (/demo, /demo/…). Not /demos or /demo-x. */
export const isDemoPath = (pathname: string) => pathname === DEMO_PATH || pathname.startsWith(`${DEMO_PATH}/`);

/** `pathname` without the demo's path: what the view's own routes read. /demo is the phone's /. */
export const withoutDemo = (pathname: string) =>
  isDemoPath(pathname) ? pathname.slice(DEMO_PATH.length) || '/' : pathname;

/** The views, on every host. */
export const SITE: Site = {
  phone: { app: '/', demo: DEMO_PATH },
  desktop: { app: '/budget', demo: `${DEMO_PATH}/budget` },
};

/**
 * The address of `view` from a page at `pathname` with query `search`: its demo when this page is the demo (under
 * /demo), its app with the query when the page is the demo by its query (?demo, ?demo=local), else its app. The page's
 * query goes along with a demo (?demo=local, ?rows), so the other view opens the same sample.
 */
export function viewHref(s: Site, view: View, pathname: string, search: string): string {
  if (isDemoPath(pathname)) return `${s[view].demo}${search}`;
  if (!new URLSearchParams(search).has('demo')) return s[view].app;
  return `${s[view].app}${search}`;
}

/**
 * Where Dropbox sends every sign-in back to: the phone's app at /, so the Dropbox app allows one redirect URI per
 * origin (https://dollarduty.org/, http://localhost:<port>/). The page there finishes the sign-in, as it must: the code
 * is traded against the address it came back to. A device that gets the desktop then goes on to /budget, signed in,
 * without the phone's app drawing or reading a budget (src/main.tsx).
 */
export const SIGN_IN_RETURN = SITE.phone.app;

/**
 * The command line's sign-in (src/cli/sign-in.ts) comes back to SIGN_IN_RETURN too, as Dropbox allows no other address,
 * with a `state` of "cli:<port>:<nonce>": the site sends it on to the command line's one-time listener on this computer
 * (http://127.0.0.1:<port>/dropbox), query and all, before any page loads. The code is useless without the verifier the
 * command line kept (PKCE), so passing it on gives nothing away. Null for any other return.
 */
export function cliSignInReturn(url: URL): string | null {
  const state = url.searchParams.get('state') ?? '';
  const m = /^cli:(\d{4,5}):[A-Za-z0-9_-]{16,64}$/.exec(state);
  if (!m || !isSignInReturn(url.search)) return null;
  const port = Number(m[1]);
  if (port < 1024 || port > 65535) return null;
  return `http://127.0.0.1:${port}/dropbox${url.search}`;
}

/** Whether the address's query is Dropbox sending a sign-in back: its code, or why it failed. */
export function isSignInReturn(search: string): boolean {
  const q = new URLSearchParams(search);
  return q.has('code') || q.has('error') || q.has('error_description');
}
