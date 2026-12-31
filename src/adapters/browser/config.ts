// What this build and this page load are: whether it is the demo, the key prefix the phone's storage uses, and whether
// the app ships with its own Dropbox app key.

import { isDemoPath } from '../../engine/prefs/site';

/** Where each view lives on this origin (src/engine/prefs/site.ts). */
export { SITE } from '../../engine/prefs/site';
/**
 * A page under /demo (or with "?demo") runs the app on an in-memory sample budget. The only place that reads it. Read
 * once, when the page loads: a page that started as the demo stays the demo whatever its address later says.
 */
export const DEMO =
  typeof location !== 'undefined' &&
  (isDemoPath(location.pathname) || new URLSearchParams(location.search).has('demo'));
/** "?demo=local" runs the demo on a private copy of a real budget from the dev server, when it has one to hand over. Dev only, so no build has it. */
export const DEMO_LOCAL = import.meta.env.DEV && DEMO && new URLSearchParams(location.search).get('demo') === 'local';
/** "?demo=connect" (dev only): the phone's new-user connect flow on a demo account, with Dropbox's sign-in mocked by the dev server (src/adapters/browser/demo-connect.ts). */
export const DEMO_CONNECT =
  import.meta.env.DEV && DEMO && new URLSearchParams(location.search).get('demo') === 'connect';
/** "?demo&rows=100000" gives the demo budget that many transactions of made-up history, to feel and measure a long register. */
export const DEMO_ROWS = (DEMO && Number(new URLSearchParams(location.search).get('rows'))) || 0;
/** "?demo&rules=nynab" puts the demo budget on nYNAB's rules, for the landing page's screenshots. Dev only, so no build has it. */
export const DEMO_NYNAB = import.meta.env.DEV && DEMO && new URLSearchParams(location.search).get('rules') === 'nynab';
/** "?demo&budget=showcase" opens the showcase budget (demo-showcase.ts), for the landing page's pictures. Dev only, so no build has it. */
export const DEMO_SHOWCASE =
  import.meta.env.DEV && DEMO && new URLSearchParams(location.search).get('budget') === 'showcase';
/**
 * A build served by the self-hosted server (npm run build:server; server/), which keeps the budgets instead of Dropbox. The
 * site's own build never has it, so none of the server's client is in it.
 */
export const SELF_HOST = import.meta.env.VITE_SELF_HOST === '1';
/** What this app's keys in localStorage start with. */
export const STORAGE_PREFIX = 'dollar-duty.';
/** Whether the app ships with its own Dropbox app key (VITE_DROPBOX_APP_KEY at build time). */
export const builtInAppKey = Boolean(import.meta.env.VITE_DROPBOX_APP_KEY);
/** The app key a phone starts with: the built-in one, or none. */
export const DEFAULT_APP_KEY = import.meta.env.VITE_DROPBOX_APP_KEY ?? '';
