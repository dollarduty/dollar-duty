// The Reports page's state in the address (model/routes.ts): every view, filter and selection survives a reload and a
// shared link, defaults are left out, and none of it rides along to another page.
import { describe, expect, test } from 'vitest';
import {
  hrefOf,
  lastReportMonths,
  lastReports,
  parseRoute,
  rememberReports,
  type Route,
} from '../../src/desktop/model/routes';

const round = (r: Route) => {
  const [path, query] = hrefOf(r).split('?');
  return parseRoute(path, query);
};

describe('report routes', () => {
  test('bare /reports is Spending with every default', () => {
    expect(parseRoute('/reports')).toEqual({ page: 'reports' });
    expect(hrefOf({ page: 'reports' })).toBe('/reports');
  });

  test('a full view comes back as it was', () => {
    const r: Route = {
      page: 'reports',
      tab: 'spending',
      months: { from: '2026-09', to: '2026-11' },
      accounts: ['A1', 'A2'],
      categories: [],
      payees: ['', 'P/1'],
      by: 'group',
      vs: 'year',
      inside: 'M1',
      selected: 'Category/__Uncategorized__',
      sort: 'change',
    };
    const { tab: _, ...rest } = r;
    expect(round(r)).toEqual(rest);
    expect(round({ page: 'reports', tab: 'net-worth' })).toEqual({ page: 'reports', tab: 'net-worth' });
  });

  test('defaults are left out of the address', () => {
    expect(hrefOf({ page: 'reports', by: 'category', sort: 'spent', tab: 'spending' })).toBe('/reports');
    // A comparison chosen is kept even when it is typical: without it a new budget falls back to the months before.
    expect(hrefOf({ page: 'reports', vs: 'typical' })).toBe('/reports?vs=typical');
  });

  test('[No Payee] alone survives the address, distinct from no payees chosen', () => {
    expect(round({ page: 'reports', payees: [''] })).toEqual({ page: 'reports', payees: [''] });
    expect(round({ page: 'reports', payees: [] })).toEqual({ page: 'reports', payees: [] });
  });

  test('what is left out survives the address, apart from what is shown', () => {
    const r: Route = { page: 'reports', without: { categories: ['A2'], payees: ['', 'Payee/Transfer:A1'] } };
    expect(round(r)).toEqual(r);
    expect(hrefOf({ page: 'reports', without: { categories: ['A2'] } })).toBe('/reports?xcat=A2');
    expect(hrefOf({ page: 'budget' }, 'xcat=A2&rows=50')).toBe('/budget?rows=50');
  });

  test('bad values fall back to the defaults', () => {
    expect(parseRoute('/reports/nope', 'from=2026-13&to=2026-01&by=x&vs=y&sort=z')).toEqual({ page: 'reports' });
  });

  test('each budget’s reports reopen as they were left, less the row selected', () => {
    const month = { from: '2026-11', to: '2026-11' };
    const half = { from: '2026-06', to: '2026-11' };
    expect(lastReports('/a')).toEqual({ page: 'reports' });
    rememberReports('/a', { months: month, accounts: ['A1'], selected: 'X' });
    rememberReports('/a', { tab: 'trends', months: half, accounts: ['A1'] });
    expect(hrefOf(lastReports('/a'))).toBe('/reports/trends?from=2026-06&to=2026-11&acc=A1');
    expect(lastReportMonths('/a', 'spending')).toEqual(month);
    expect(lastReportMonths('/a', 'trends')).toEqual(half);
    expect(lastReports('/b')).toEqual({ page: 'reports' });
  });

  test('a report’s keys never ride along to another page', () => {
    expect(hrefOf({ page: 'budget' }, 'by=group&sel=X&rows=50')).toBe('/budget?rows=50');
  });
});
