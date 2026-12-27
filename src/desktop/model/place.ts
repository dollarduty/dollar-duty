// The desktop's side of keeping the person's place across views (src/engine/prefs/place.ts): which page and month it is
// on, for the link to the phone view, and the place the phone view sent, taken off the address when the page loads and
// turned into the desktop's own route and month.
import { type Place, takePlace } from '../../engine/prefs/place';
import { hrefOf, parseRoute, type Route } from './routes';

/** The desktop's page for a place: Activity is the All accounts register, an account its own register. */
export function routeOfPlace(place: Place): Route {
  if (place.page === 'activity') return { page: 'accounts', accountId: 'all' };
  if (place.page === 'accounts') return { page: 'accounts', accountId: place.account ?? 'all' };
  if (place.page === 'reports') return { page: 'reports' };
  return { page: 'budget' };
}

/** The place the desktop is at, on `route` with `month` the budget's month shown: a page with no phone tab is the budget. */
export function placeOf(route: Route, month: string | null): Place {
  if (route.page === 'accounts')
    return route.accountId === 'all' ? { page: 'activity' } : { page: 'accounts', account: route.accountId };
  if (route.page === 'reports') return { page: 'reports' };
  return month ? { page: 'budget', month } : { page: 'budget' };
}

/** The budget's month on show (BudgetPage), for the link to the phone view; null off the budget, or before it draws. */
let shown: string | null = null;
export const showMonth = (month: string | null) => {
  shown = month;
};
/** Where the desktop is now: the route in the address, and the budget's month on show. */
export const placeHere = (pathname: string, search: string): Place => placeOf(parseRoute(pathname, search), shown);

/** The month the phone view sent, for the budget's first draw; kept until the budget has drawn once. */
let arrived: string | null = null;
export const arrivedMonth = () => arrived;
export const forgetArrivedMonth = () => {
  arrived = null;
};

/**
 * Takes a place the phone view sent off the address (`?at=…`): the page becomes the desktop's own route, in the address
 * without a new step in history, and its month is kept for the budget's first draw. Run once, before the app draws.
 */
export function arrive(at: { pathname: string; search: string; hash: string }, replace: (href: string) => void): void {
  const { place, search } = takePlace(at.search);
  if (search === at.search) return;
  if (place?.page === 'budget') arrived = place.month ?? null;
  replace(`${place ? hrefOf(routeOfPlace(place), search, at.pathname) : `${at.pathname}${search}`}${at.hash}`);
}
