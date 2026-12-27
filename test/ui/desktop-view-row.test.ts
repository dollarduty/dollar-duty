// @vitest-environment happy-dom
// The phone's Settings opens the desktop view and keeps it as this device's choice, so the main page
// opens the desktop from then on (the "Phone view" link on the desktop is the way back).
import { afterEach, expect, it, vi } from 'vitest';
import '../support/dom';
import { openSettings } from '../support/settings';
import { openTestBudget, phoneView } from '../support/provider';

const HOME = '/YNAB/Home~11111111.ynab4';

afterEach(() => vi.unstubAllGlobals());

it('“Desktop view” opens the desktop and keeps it as this phone’s choice; the demo stays the demo', async () => {
  const assign = vi.fn();
  vi.stubGlobal('location', { ...location, pathname: '/demo', search: '', assign });
  openTestBudget(HOME);
  expect(phoneView().get()).toBe('phone');
  const settings = await openSettings({ path: HOME });
  await settings.tap('Desktop view');
  expect(phoneView().get()).toBe('desktop');
  expect(assign).toHaveBeenCalledWith('/demo/budget');
  phoneView().choose('phone');
});
