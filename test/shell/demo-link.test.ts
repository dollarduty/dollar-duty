// The landing page's "Try the demo" opens the demo in the device's view: a computer gets the desktop's demo at
// /demo/budget, a phone the phone's at /demo, both on this origin.
import { describe, expect, it } from 'vitest';
import { SITE } from '../../src/engine/prefs/site';
import { demoHref } from '../../src/ui/shell/connect';

describe('the demo link', () => {
  it('opens the desktop demo on a device that gets the desktop', () => {
    expect(demoHref('desktop', SITE, true)).toBe('/demo/budget');
  });
  it('opens the phone demo on a phone', () => {
    expect(demoHref('phone', SITE, true)).toBe('/demo');
  });
  it('stays on the phone where the desktop is not served (the dev server)', () => {
    expect(demoHref('desktop', SITE, false)).toBe('/demo');
  });
});
