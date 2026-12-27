// Switching views keeps the person's place. The place rides in the address (?at=…), is taken off
// it when the page loads, and becomes each view's own page, month and open account.
import { describe, expect, it } from 'vitest';
import { type Place, takePlace, withPlace } from '../../src/engine/prefs/place';
import {
  arrive as arriveDesktop,
  arrivedMonth,
  forgetArrivedMonth,
  placeHere,
  placeOf,
  routeOfPlace,
  showMonth,
} from '../../src/desktop/model/place';
import { arrive as arrivePhone, createUiMemory, here } from '../../src/ui/context';

const PLACES: Place[] = [
  { page: 'budget' },
  { page: 'budget', month: '2026-03' },
  { page: 'activity' },
  { page: 'accounts' },
  { page: 'accounts', account: 'A 1/é' },
  { page: 'reports' },
];

describe('the place in the address', () => {
  it('goes there and comes back as it was, after what the address had', () => {
    for (const place of PLACES) {
      for (const href of ['/', '/budget', '/demo', '/budget?demo=local', '/?demo&rows=100']) {
        const sent = withPlace(href, place);
        const [path, query = ''] = sent.split('?');
        expect(path).toBe(href.split('?')[0]);
        const back = takePlace(query ? `?${query}` : '');
        // The budget with no month is where both views open: it adds nothing, so it comes back as no place.
        expect(back.place, sent).toEqual(place.page === 'budget' && !place.month ? null : place);
        expect(back.search, sent).toBe(href.includes('?') ? `?${href.split('?')[1]}` : '');
      }
    }
  });

  it('leaves an address with no place as it is', () => {
    for (const search of ['', '?demo', '?demo=local', '?code=abc', '?q=rent&from=2026-01&to=2026-02'])
      expect(takePlace(search)).toEqual({ place: null, search });
  });

  it('takes off a place it cannot read, and a month that is no month', () => {
    expect(takePlace('?at=nowhere&demo')).toEqual({ place: null, search: '?demo' });
    expect(takePlace('?at=budget&month=2026-13')).toEqual({ place: { page: 'budget' }, search: '' });
    expect(takePlace('?at=budget&month=<script>')).toEqual({ place: { page: 'budget' }, search: '' });
  });
});

describe('the desktop', () => {
  it('opens each place on its own page: Activity is All accounts, an account its register', () => {
    expect(routeOfPlace({ page: 'budget', month: '2026-03' })).toEqual({ page: 'budget' });
    expect(routeOfPlace({ page: 'activity' })).toEqual({ page: 'accounts', accountId: 'all' });
    expect(routeOfPlace({ page: 'accounts' })).toEqual({ page: 'accounts', accountId: 'all' });
    expect(routeOfPlace({ page: 'accounts', account: 'A1' })).toEqual({ page: 'accounts', accountId: 'A1' });
    expect(routeOfPlace({ page: 'reports' })).toEqual({ page: 'reports' });
  });

  it('says where it is: a page with no phone tab is the budget, with its month', () => {
    expect(placeOf({ page: 'budget' }, '2026-03')).toEqual({ page: 'budget', month: '2026-03' });
    expect(placeOf({ page: 'budget' }, null)).toEqual({ page: 'budget' });
    expect(placeOf({ page: 'accounts', accountId: 'all' }, '2026-03')).toEqual({ page: 'activity' });
    expect(placeOf({ page: 'accounts', accountId: 'A1' }, null)).toEqual({ page: 'accounts', account: 'A1' });
    expect(placeOf({ page: 'reports' }, null)).toEqual({ page: 'reports' });
    for (const page of ['schedules', 'payees', 'settings'] as const)
      expect(placeOf({ page }, '2026-03')).toEqual({ page: 'budget', month: '2026-03' });
    showMonth('2026-05');
    expect(placeHere('/demo/budget', '?demo')).toEqual({ page: 'budget', month: '2026-05' });
    expect(placeHere('/accounts/A1', '?q=x')).toEqual({ page: 'accounts', account: 'A1' });
    showMonth(null);
  });

  it('arriving, turns the place into its route without a new step, keeps the query and the demo, and the month for the budget', () => {
    const went: string[] = [];
    arriveDesktop({ pathname: '/budget', search: '?at=accounts&account=A1', hash: '' }, (h) => went.push(h));
    arriveDesktop({ pathname: '/demo/budget', search: '?demo&at=activity', hash: '#x' }, (h) => went.push(h));
    arriveDesktop({ pathname: '/budget', search: '?demo=local&at=budget&month=2026-03', hash: '' }, (h) =>
      went.push(h),
    );
    // The desktop writes its query back as URLSearchParams does (routes.ts hrefOf): ?demo is ?demo= there, as on every page.
    expect(went).toEqual(['/accounts/A1', '/demo/accounts?demo=#x', '/budget?demo=local']);
    expect(arrivedMonth()).toBe('2026-03');
    forgetArrivedMonth();
    expect(arrivedMonth()).toBeNull();
  });

  it('arriving with no place, changes nothing', () => {
    const went: string[] = [];
    arriveDesktop({ pathname: '/accounts/A1', search: '?q=rent', hash: '' }, (h) => went.push(h));
    expect(went).toEqual([]);
    expect(arrivedMonth()).toBeNull();
  });
});

describe('the phone', () => {
  it('says where it is: its tab, the month picked, the account open', () => {
    const memory = createUiMemory();
    memory.shownPath = '/Home.ynab4';
    expect(here(memory)).toEqual({ page: 'budget' });
    memory.pickedMonth.set('/Home.ynab4', '2026-03');
    expect(here(memory)).toEqual({ page: 'budget', month: '2026-03' });
    memory.tab = 'accounts';
    expect(here(memory)).toEqual({ page: 'accounts' });
    memory.openAccount.set('/Home.ynab4', 'A1');
    expect(here(memory)).toEqual({ page: 'accounts', account: 'A1' });
    memory.tab = 'activity';
    expect(here(memory)).toEqual({ page: 'activity' });
    memory.tab = 'reports';
    expect(here(memory)).toEqual({ page: 'reports' });
  });

  it('arriving, opens the first budget on the place’s tab, month and account, and only the first', () => {
    const memory = Object.assign(createUiMemory(), { arrival: { page: 'accounts', account: 'A1' } as Place });
    expect(arrivePhone(memory, '/Home.ynab4')).toBe('accounts');
    expect(memory.openAccount.get('/Home.ynab4')).toBe('A1');
    // Another budget opened later starts where the tabs were left, not at the place again.
    expect(arrivePhone(memory, '/Other.ynab4')).toBe('accounts');
    expect(memory.openAccount.get('/Other.ynab4')).toBeUndefined();

    const months = Object.assign(createUiMemory(), { arrival: { page: 'budget', month: '2026-03' } as Place });
    expect(arrivePhone(months, '/Home.ynab4')).toBe('budget');
    expect(months.pickedMonth.get('/Home.ynab4')).toBe('2026-03');
    expect(arrivePhone(createUiMemory(), '/Home.ynab4')).toBe('budget');
  });
});
