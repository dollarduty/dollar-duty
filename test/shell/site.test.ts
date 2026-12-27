// Both views share one origin on every host, so one browser is one sign-in and one device. Where each view
// lives, and the link from one to the other.
import { describe, expect, it } from 'vitest';
import { isDemoPath, SITE, viewHref, withoutDemo } from '../../src/engine/prefs/site';

describe('the site', () => {
  it('keeps the phone at /, the desktop at /budget, each with its demo under /demo', () => {
    expect(SITE).toEqual({ phone: { app: '/', demo: '/demo' }, desktop: { app: '/budget', demo: '/demo/budget' } });
  });

  it('reads /demo and what is under it as the demo, and nothing else', () => {
    for (const path of ['/demo', '/demo/', '/demo/budget', '/demo/accounts/A1'])
      expect(isDemoPath(path), path).toBe(true);
    for (const path of ['/', '/budget', '/demos', '/demo-x', '/demosbudget', '/x/demo'])
      expect(isDemoPath(path), path).toBe(false);
    expect(withoutDemo('/demo')).toBe('/');
    expect(withoutDemo('/demo/accounts/A1')).toBe('/accounts/A1');
    expect(withoutDemo('/budget')).toBe('/budget');
  });
});

describe('the link to the other view', () => {
  it('is a path on this origin: the app, or the demo from a demo', () => {
    expect(viewHref(SITE, 'phone', '/budget', '')).toBe('/');
    expect(viewHref(SITE, 'desktop', '/', '')).toBe('/budget');
    expect(viewHref(SITE, 'phone', '/demo/budget', '')).toBe('/demo');
    expect(viewHref(SITE, 'desktop', '/demo', '')).toBe('/demo/budget');
  });

  it("takes a demo page's whole query along, so the other view opens the same sample", () => {
    expect(viewHref(SITE, 'desktop', '/', '?demo=local')).toBe('/budget?demo=local');
    expect(viewHref(SITE, 'phone', '/budget', '?demo&rows=100')).toBe('/?demo&rows=100');
    expect(viewHref(SITE, 'phone', '/demo/budget', '?rows=100')).toBe('/demo?rows=100');
  });

  it("leaves a real budget's query behind", () => {
    expect(viewHref(SITE, 'phone', '/accounts/A1', '?q=rent')).toBe('/');
  });
});
