// The page the desktop shows, kept in the address (src/desktop/model/routes.ts), as React state, and the desktop's Back
// and Forward over it. On the desktop's own pages (/budget, /accounts/…) the route is the path; anywhere else (a story's
// frame, /iframe.html) it is kept in the hash instead (#/accounts/…), so the page never leaves where it was loaded.
import type { MouseEvent } from 'react';
import { useSyncExternalStore } from 'react';
import { hrefOf, isDesktopPath, type PageRoute, parseRoute, type Route } from '../model/routes';

export { hrefOf, parseRoute, type Route };

/** Whether the route is kept in the hash: the page is not one of the desktop's own paths. */
const inHash = () => !isDesktopPath(window.location.pathname);

/** The route's address now: path and query, or the hash's. */
function address(): string {
  if (!inHash()) return window.location.pathname + window.location.search;
  return window.location.hash.replace(/^#/, '') || '/budget';
}

function routeAt(at: string): Route {
  const [path, query = ''] = at.split('?');
  return parseRoute(path, query);
}

// A page change: Back and Forward (popstate), a hash link, or navigate (which tells these itself).
const changes = new Set<() => void>();
const changed = () => {
  for (const c of changes) c();
};
const subscribe = (c: () => void) => {
  changes.add(c);
  return () => changes.delete(c);
};

/** The page shown: the address's, or under Settings, which is a window over it, the page it was opened from. */
export function useRoute(): PageRoute {
  const route = routeAt(useSyncExternalStore(subscribe, pageAddress));
  return route.page === 'settings' ? { page: 'budget' } : route;
}

/** Settings' part of the address while it is open, or null. */
export function useSettingsRoute(): Extract<Route, { page: 'settings' }> | null {
  const route = routeAt(useSyncExternalStore(subscribe, address));
  return route.page === 'settings' ? route : null;
}

const isSettings = (at: string) => routeAt(at).page === 'settings';

/** The address of the last page before Settings, or the budget when the tab opened on Settings. */
function pageAddress(): string {
  const at = address();
  if (!isSettings(at)) return at;
  return (
    trail.pages
      .slice(0, trail.at + 1)
      .filter((p) => !isSettings(p))
      .at(-1) ?? '/budget'
  );
}

/** Closes Settings: back a step to the page under it, so Back never reopens a window just closed. */
export function closeSettings(): void {
  if (!isSettings(address())) return;
  if (trail.at > 0 && !isSettings(trail.pages[trail.at - 1])) history.back();
  else replaceRoute(routeAt(pageAddress()));
}

/** The link to `route` from this page: it keeps the page's own query (?rows) and the demo's /demo along. */
export function hrefFor(route: Route): string {
  return inHash() ? `#${hrefOf(route)}` : hrefOf(route, window.location.search, window.location.pathname);
}

export function navigate(route: Route): void {
  if (inHash()) {
    window.location.hash = hrefOf(route);
    return;
  }
  const to = hrefOf(route, window.location.search, window.location.pathname);
  if (to === address()) return;
  history.pushState(null, '', to);
  placed();
}

/**
 * The same page with a detail changed (a report's row selected): the address changes without a new step in Back's
 * history, so the arrow keys never fill it.
 */
export function replaceRoute(route: Route): void {
  const to = inHash() ? hrefOf(route) : hrefOf(route, window.location.search, window.location.pathname);
  if (to === address()) return;
  history.replaceState(history.state, '', inHash() ? `${window.location.pathname}${window.location.search}#${to}` : to);
  if (trail.at >= 0) trail.pages[trail.at] = address();
  keep();
  changed();
}

/** A link's click: the page changes in place, unless the person asked for another tab or window. */
export function followLink(route: Route) {
  return (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(route);
  };
}

// Back and Forward. The pages this tab has shown, in order, kept in sessionStorage so a reload keeps them. Each history
// entry carries its place in that list (history.state), so Back and Forward follow the browser's own history exactly,
// and Back never leaves the app: at the first page it is disabled.
type Trail = { pages: string[]; at: number };
const KEY = 'dd.desktop.trail';
const PLACE = 'b4Place';

function kept(): Trail {
  try {
    const t = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Trail | null;
    if (
      t &&
      Array.isArray(t.pages) &&
      t.pages.length > 0 &&
      Number.isInteger(t.at) &&
      t.at >= 0 &&
      t.at < t.pages.length
    )
      return t;
  } catch {
    // Storage is blocked (a private window): the trail starts over at each load.
  }
  return { pages: [], at: -1 };
}

let trail = kept();
const listeners = new Set<() => void>();

function keep(): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    // Not kept: Back still works until the next load.
  }
}

/** A page change, by the browser's history or a link: a step back or forward, or a new page that drops Forward. */
function placed(): void {
  const at = address();
  const place = (history.state as Record<string, unknown> | null)?.[PLACE];
  if (typeof place === 'number' && trail.pages[place] === at) {
    trail = { ...trail, at: place };
  } else {
    const pages = [...trail.pages.slice(0, trail.at + 1), at];
    trail = { pages, at: pages.length - 1 };
    history.replaceState({ ...(history.state ?? {}), [PLACE]: trail.at }, '');
  }
  keep();
  for (const l of listeners) l();
  changed();
}

placed();
// popstate comes with Back and Forward, and with a hash link; hashchange alone with a hash set by script.
window.addEventListener('popstate', placed);
window.addEventListener('hashchange', placed);

const subscribeTrail = (c: () => void) => {
  listeners.add(c);
  return () => listeners.delete(c);
};

/** Whether Back and Forward have a page to go to, as the title bar's arrows show. */
export function useTrail(): { canBack: boolean; canForward: boolean } {
  const t = useSyncExternalStore(subscribeTrail, () => trail);
  return { canBack: t.at > 0, canForward: t.at < t.pages.length - 1 };
}

export function goBack(): void {
  if (trail.at > 0) history.back();
}

export function goForward(): void {
  if (trail.at < trail.pages.length - 1) history.forward();
}
