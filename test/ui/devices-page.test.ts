// @vitest-environment happy-dom
// Settings → Devices in Budget (docs/sync/05-single-writer.md, W2 and W3).
import '../support/dom';
import { afterEach, expect, it } from 'vitest';
import type { LetterUsage } from '../../src/engine/budget/session';
import { openSettings } from '../support/settings';

// What the sync reports of a budget's devices (test/sync/letters.test.ts checks how it works that out).
type Row = LetterUsage['devices'][number];
const LETTER_LIMIT = 26;
const ourDevice = (letter: string, thisBrowser = false): Row => ({
  letter,
  name: 'iPhone (web)',
  kind: 'ours',
  thisBrowser,
});
const desktop: Row = { letter: 'A', name: 'Asha-MacBook-Pro-2', kind: 'desktop', thisBrowser: false };
const usage = (devices: Row[]): LetterUsage => ({
  used: devices.length,
  limit: LETTER_LIMIT,
  level: devices.length >= 26 ? 'full' : devices.length >= 20 ? 'warn' : 'ok',
  devices,
});
const many = (n: number) =>
  usage([desktop, ...Array.from({ length: n - 1 }, (_, i) => ourDevice(String.fromCharCode(66 + i)))]);

let settings: Awaited<ReturnType<typeof openSettings>>;
afterEach(() => settings.close());

/** Settings with the budget's devices as given; `open` goes to the Devices page, as a tap on its row does. */
async function settingsWith(devices: LetterUsage, open = false) {
  settings = await openSettings({ devices });
  if (open) await settings.tap('Devices in Budget');
  return settings.page();
}
const alertText = (el: HTMLElement) => el.querySelector('[role="alert"]')?.textContent ?? '';

it('lists each device with its kind, marks this browser, and says why the count matters (W2)', async () => {
  const el = await settingsWith(usage([desktop, ourDevice('B', true)]), true);
  const rows = [...el.querySelectorAll('.ios-row')].map((r) => r.textContent);
  // Name over kind (a subtitle cell), so long computer names wrap instead of being cut at phone width.
  expect(rows).toEqual(['AAsha-MacBook-Pro-2YNAB4 on a computer', 'BiPhone (web)Dollar Duty, this browser']);
  expect([...el.querySelectorAll('.ios-row-subtitle')].map((r) => r.textContent)).toEqual([
    'YNAB4 on a computer',
    'Dollar Duty, this browser',
  ]);
  expect(el.textContent).toContain('YNAB4 allows 26 devices per budget and never frees one');
  expect(el.querySelector('[role="alert"]')).toBeNull();
});

it('warns from 20 devices (W3)', async () => {
  const alert = alertText(await settingsWith(many(20), true));
  expect(alert).toContain('20 of 26 devices are used');
  // The steps measured on real YNAB 4: sync everything first, the Mac
  // shortcut, the button desktop's dialog shows, and what happens to each device afterwards.
  expect(alert).toContain('including this one');
  expect(alert).toContain('Command-Option-Shift-C');
  expect(alert).toContain('Compact Budget');
  expect(alert).toContain('Each device takes a new one when it next syncs');
});

it('says a new YNAB4 install cannot open the budget once all 26 are used (W3)', async () => {
  expect(alertText(await settingsWith(many(26), true))).toContain("YNAB4 on a new computer can't open this budget");
});

it('warns on the Settings page itself too, where the count is', async () => {
  expect(alertText(await settingsWith(many(20)))).toContain('20 of 26 devices are used');
});

it('shows the count on the Settings row, or a dash before the first sync', async () => {
  const row = (page: HTMLElement) =>
    [...page.querySelectorAll('button.ios-row')]
      .find((r) => r.textContent?.startsWith('Devices in Budget'))!
      .querySelector('.ios-row-value')!.textContent;
  expect(row(await settingsWith(many(6)))).toBe('6 of 26');
  await settings.close();
  expect(row(await settingsWith({ used: 0, limit: LETTER_LIMIT, level: 'ok', devices: [] }))).toBe('—');
});

it('says when the budget has not been synced yet', async () => {
  const el = await settingsWith({ used: 0, limit: LETTER_LIMIT, level: 'ok', devices: [] }, true);
  expect(el.textContent).toContain('Sync once to see');
});
