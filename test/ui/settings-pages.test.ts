// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../support/dom';
import { currencyOf } from '../../src/engine/core/currency';
import { openSettings } from '../support/settings';
import { MemoryIO } from '../../src/engine/sync';
import { startAppearance } from '../support/app';
import { Origin } from '../support/origin';

describe('plan formats', () => {
  /** The Plan Settings page of Settings, for a budget in the given locales: its rows by label. */
  async function planPage(locale: string, iso: string | null, dateLocale: string) {
    const settings = await openSettings({ currency: currencyOf(locale, iso, dateLocale) });
    await settings.tap('Plan Settings');
    const rows = Object.fromEntries(
      [...settings.page().querySelectorAll('.ios-row:has(.ios-row-value)')].map((r) => [
        r.querySelector('.ios-row-label')!.textContent!,
        r.querySelector('.ios-row-value')!.textContent!,
      ]),
    );
    await settings.close();
    return rows;
  }

  it('reads an Indian budget the way the settings screen of the desktop does', async () => {
    expect(await planPage('hi_IN', 'INR', 'en_IN')).toMatchObject({
      Currency: 'Indian Rupee',
      'Currency Placement': 'Before amount',
      'Number Format': '1,23,456.78',
      'Date Format': '30/12/2026',
    });
  });
  it('falls back to the region currency when YNAB4 stored no code', async () => {
    expect(await planPage('en_US', null, 'en_US')).toMatchObject({
      Currency: 'US Dollar',
      'Date Format': '12/30/2026',
    });
  });
});

describe('appearance', () => {
  const theme = () => document.documentElement.dataset.theme;
  /** A phone whose own setting is `dark` (or not). */
  const phoneIs = (dark: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: dark, addEventListener() {} }));
  /** A phone with its own settings, painted by the app's startAppearance. */
  function phone() {
    const origin = new Origin(new MemoryIO());
    startAppearance(origin.settings);
    return origin.settings;
  }
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('follows the phone only on "system"', () => {
    const device = phone();
    phoneIs(true);
    device.appearance.set('system');
    expect(theme()).toBe('dark');
    phoneIs(false);
    device.appearance.set('system');
    expect(theme()).toBe('light');
    phoneIs(true);
    device.appearance.set('light');
    expect(theme()).toBe('light');
    phoneIs(false);
    device.appearance.set('dark');
    expect(theme()).toBe('dark');
  });
  it('paints a choice the phone is set to on the next change', () => {
    const device = phone();
    device.appearance.set('dark');
    expect(theme()).toBe('dark');
    expect(device.appearance.get()).toBe('dark');
  });
});

describe('new budget', () => {
  it('is offered on Settings itself, under the budget, and opens the form', async () => {
    const settings = await openSettings();
    await settings.tap('New budget…');
    expect(settings.page().getAttribute('heading')).toBe('New Budget');
    expect(settings.page().querySelector('input[aria-label="Budget name"]')).not.toBeNull();
    await settings.close();
  });
});

describe('the open budget', () => {
  it('is renamed, exported, put back to a backup and deleted from Plan Settings, each once Settings has closed', async () => {
    for (const [label, act] of [
      ['Rename Budget', 'rename'],
      ['Export', 'export'],
      ['Load Another Version', 'versions'],
      ['Delete Budget', 'delete'],
    ]) {
      const asked: string[] = [];
      const settings = await openSettings(
        { currency: currencyOf('en_US', null, 'en_US') },
        { onBudget: (a) => asked.push(a) },
      );
      await settings.tap('Plan Settings');
      await settings.tap(label);
      const sheet = settings.host.querySelector('ios-sheet') as HTMLElement;
      sheet.dispatchEvent(new CustomEvent('closed'));
      expect(asked).toContain(act);
      expect(new Set(asked).size).toBe(1);
      await settings.close();
    }
  });
});
